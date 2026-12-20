-- Additive migration for owner-readable device profiles,
-- atomic device registration, and reset-safe interval energy summaries.
-- Does NOT modify energy_monitor.device_registry access restrictions.

create schema if not exists energy_monitor;

-- 1. Device profiles (owner-readable safe metadata only — NEVER stores secret hashes)
create table if not exists energy_monitor.device_profiles (
  device_id text primary key check (char_length(device_id) between 1 and 32),
  user_uid uuid not null references auth.users(id) on delete cascade,
  display_name text not null check (char_length(btrim(display_name)) between 1 and 80),
  created_at timestamptz not null default now()
);

create index if not exists device_profiles_user_idx
  on energy_monitor.device_profiles (user_uid, created_at desc);

alter table energy_monitor.device_profiles enable row level security;

revoke all on energy_monitor.device_profiles from anon;
grant select, insert, update, delete on energy_monitor.device_profiles to authenticated;
grant all on energy_monitor.device_profiles to service_role;

drop policy if exists device_profiles_owner_select on energy_monitor.device_profiles;
create policy device_profiles_owner_select on energy_monitor.device_profiles
  for select to authenticated
  using (user_uid = (select auth.uid()));

drop policy if exists device_profiles_owner_insert on energy_monitor.device_profiles;
create policy device_profiles_owner_insert on energy_monitor.device_profiles
  for insert to authenticated
  with check (user_uid = (select auth.uid()));

drop policy if exists device_profiles_owner_update on energy_monitor.device_profiles;
create policy device_profiles_owner_update on energy_monitor.device_profiles
  for update to authenticated
  using (user_uid = (select auth.uid()))
  with check (user_uid = (select auth.uid()));

drop policy if exists device_profiles_owner_delete on energy_monitor.device_profiles;
create policy device_profiles_owner_delete on energy_monitor.device_profiles
  for delete to authenticated
  using (user_uid = (select auth.uid()));

-- 2. Composite telemetry index for fast per-device History, Trends, and Summary queries
create index if not exists telemetry_user_device_timestamp_idx
  on energy_monitor.telemetry (user_uid, device_id, timestamp desc);

-- 3. Ensure RLS policies enforce authenticated owner reads on telemetry
drop policy if exists telemetry_owner_read on energy_monitor.telemetry;
create policy telemetry_owner_read on energy_monitor.telemetry
  for select to authenticated
  using (user_uid = (select auth.uid()));

-- 4. Service-role-only atomic device registration helper
-- Prevents claiming a device already registered to a different user_uid.
-- Returns safe metadata only (never device_secret_hash).
create or replace function energy_monitor.register_device_atomic(
  p_device_id text,
  p_user_uid uuid,
  p_device_secret_hash text,
  p_display_name text default null
)
returns table (
  device_id text,
  user_uid uuid,
  display_name text,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = energy_monitor, public
as $$
#variable_conflict use_column
declare
  v_existing_owner uuid;
  v_resolved_name text;
begin
  if p_device_id is null or char_length(btrim(p_device_id)) < 1 or char_length(btrim(p_device_id)) > 32 then
    raise exception 'invalid_device_id' using errcode = '22023';
  end if;

  if p_device_secret_hash is null or p_device_secret_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid_device_secret_hash' using errcode = '22023';
  end if;

  -- Serialize concurrent claims for the same device_id
  perform pg_advisory_xact_lock(hashtext(btrim(p_device_id)));

  select dr.user_uid
    into v_existing_owner
    from energy_monitor.device_registry dr
   where dr.device_id = btrim(p_device_id)
   for update;

  if v_existing_owner is not null and v_existing_owner <> p_user_uid then
    raise exception 'device_already_registered' using errcode = 'P0409';
  end if;

  v_resolved_name := coalesce(nullif(btrim(p_display_name), ''), btrim(p_device_id));
  if char_length(v_resolved_name) > 80 then
    v_resolved_name := left(v_resolved_name, 80);
  end if;

  insert into energy_monitor.device_registry as dr (device_id, user_uid, device_secret_hash, enabled)
  values (btrim(p_device_id), p_user_uid, p_device_secret_hash, true)
  on conflict (device_id) do update
    set device_secret_hash = excluded.device_secret_hash,
        enabled = true
    where dr.user_uid = p_user_uid;

  insert into energy_monitor.device_profiles as dp (device_id, user_uid, display_name)
  values (btrim(p_device_id), p_user_uid, v_resolved_name)
  on conflict (device_id) do update
    set display_name = coalesce(nullif(btrim(p_display_name), ''), dp.display_name)
    where dp.user_uid = p_user_uid;

  return query
    select dp.device_id, dp.user_uid, dp.display_name, dp.created_at
      from energy_monitor.device_profiles dp
     where dp.device_id = btrim(p_device_id)
       and dp.user_uid = p_user_uid;
end;
$$;

revoke all on function energy_monitor.register_device_atomic(text, uuid, text, text) from public, anon, authenticated;
grant execute on function energy_monitor.register_device_atomic(text, uuid, text, text) to service_role;

-- 5. Interval energy summary RPC (SECURITY INVOKER so RLS applies strictly to caller)
-- Computes interval kWh as sum of cumulative counter increments while safely handling
-- counter resets / rollovers (when curr_energy < prev_energy, adds curr_energy).
create or replace function energy_monitor.get_energy_summary(
  p_start timestamptz,
  p_end timestamptz,
  p_device_ids text[] default null
)
returns table (
  device_id text,
  display_name text,
  sample_count bigint,
  first_ts timestamptz,
  last_ts timestamptz,
  energy_kwh double precision,
  avg_power_w double precision,
  peak_power_w double precision,
  avg_voltage_v double precision,
  avg_current_a double precision,
  min_energy_kwh double precision,
  max_energy_kwh double precision,
  reset_count bigint
)
language sql
stable
security invoker
set search_path = energy_monitor, public
as $$
  with owned_devices as (
    select dp.device_id, dp.display_name
      from energy_monitor.device_profiles dp
     where dp.user_uid = (select auth.uid())
       and (p_device_ids is null or cardinality(p_device_ids) = 0 or dp.device_id = any(p_device_ids))
  ),
  ordered as (
    select
      t.device_id,
      t.timestamp,
      t.energy,
      t.power,
      t.voltage,
      t.current,
      lag(t.energy) over (partition by t.device_id order by t.timestamp asc, t.id asc) as prev_energy
    from energy_monitor.telemetry t
    join owned_devices od on od.device_id = t.device_id
    where t.user_uid = (select auth.uid())
      and t.timestamp >= p_start
      and t.timestamp <= p_end
  ),
  deltas as (
    select
      device_id,
      timestamp,
      energy,
      power,
      voltage,
      current,
      case
        when prev_energy is null then 0.0
        when energy >= prev_energy then energy - prev_energy
        else greatest(energy, 0.0)
      end as delta_kwh,
      case
        when prev_energy is not null and energy < prev_energy then 1
        else 0
      end as is_reset
    from ordered
  )
  select
    od.device_id,
    od.display_name,
    count(d.device_id)::bigint as sample_count,
    min(d.timestamp) as first_ts,
    max(d.timestamp) as last_ts,
    coalesce(sum(d.delta_kwh), 0.0)::double precision as energy_kwh,
    avg(d.power)::double precision as avg_power_w,
    max(d.power)::double precision as peak_power_w,
    avg(d.voltage)::double precision as avg_voltage_v,
    avg(d.current)::double precision as avg_current_a,
    min(d.energy)::double precision as min_energy_kwh,
    max(d.energy)::double precision as max_energy_kwh,
    coalesce(sum(d.is_reset), 0)::bigint as reset_count
  from owned_devices od
  left join deltas d on d.device_id = od.device_id
  group by od.device_id, od.display_name
  order by energy_kwh desc, od.display_name asc;
$$;

revoke all on function energy_monitor.get_energy_summary(timestamptz, timestamptz, text[]) from public, anon;
grant execute on function energy_monitor.get_energy_summary(timestamptz, timestamptz, text[]) to authenticated;
