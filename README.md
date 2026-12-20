# EnergyMeter — ESP32 IoT Energy Meter PWA

Minimalist React + Vite Progressive Web App for provisioning ESP32 PZEM energy meters over Web Bluetooth and monitoring power telemetry stored in Supabase (`energy_monitor` schema).

## 1. Prerequisites & Environment Variables

Create a `.env.local` file for local development (never commit secrets):

```bash
VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
VITE_SUPABASE_ANON_KEY=YOUR_SUPABASE_ANON_OR_PUBLISHABLE_KEY
```

> **Security**: Never put `SUPABASE_SERVICE_ROLE_KEY` or any private server credential into client code or `VITE_*` variables.

## 2. Local Development

```bash
npm install
npm run dev
```

For production builds:

```bash
npm run build
```

## 3. Supabase Setup & Deployment

1. **Expose the schema**: In the Supabase Dashboard, go to **Project Settings → Data API → Exposed schemas** and add `energy_monitor`.
2. **Link project & apply migrations**:

```bash
npx supabase link --project-ref YOUR_PROJECT_REF
npx supabase db push
```

   Migrations included:
   - `supabase/migrations/20261218000000_device_ingest.sql` — existing private `device_registry` and shared `telemetry` tables + RLS.
   - `supabase/migrations/20261219000000_device_profiles_summary.sql` — owner-readable `device_profiles`, RLS policies, composite telemetry index, atomic `register_device_atomic` helper, and reset-safe `get_energy_summary` RPC.

3. **Deploy Edge Functions**:

```bash
npx supabase functions deploy telemetry-ingest --no-verify-jwt
npx supabase functions deploy register-device --no-verify-jwt
```

   Edge Functions automatically receive `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` from the Supabase runtime. `register-device` still strictly verifies the caller's Supabase Auth bearer token via `auth.getUser()` before accessing the database; `--no-verify-jwt` prevents the gateway from blocking browser CORS `OPTIONS` preflight requests or newer asymmetric JWTs.

## 4. Telemetry Ingestion Contract (`telemetry-ingest`)

The ESP32 posts **one JSON object per request** to:

```text
https://YOUR_PROJECT_REF.supabase.co/functions/v1/telemetry-ingest
```

Headers:
- `apikey`: Supabase anon/publishable key
- `x-device-id`: meter device ID (1–32 chars)
- `x-device-secret`: raw per-device secret (32–512 chars)
- `Content-Type`: `application/json`

Body:
```json
{
  "id": "A1B2C3D4E5F6-01234567",
  "device_id": "A1B2C3D4E5F6",
  "timestamp": "2026-12-17T12:43:00",
  "voltage": 229.4,
  "current": 1.245,
  "power": 284.6,
  "energy": 14.328,
  "frequency": 50.0,
  "power_factor": 0.99
}
```

`telemetry-ingest` hashes `x-device-secret` using SHA-256, verifies it in constant time against `energy_monitor.device_registry`, derives `user_uid` exclusively from the registry row, and upserts idempotently on `id`.

## 5. HTTPS, PWA & Service Worker Caching

- Installability and Web Bluetooth require a **secure context** (`https://` or `http://localhost`).
- `vite-plugin-pwa` caches **only** static application shell assets (HTML, JS, CSS, icons, fonts).
- Supabase Auth, REST API, and Edge Function origins are strictly configured as `NetworkOnly` so credentials, bearer tokens, and telemetry responses are **never** stored in the service worker cache.
- Android/Chrome/Edge show an in-app **Install App** button; iOS Safari shows guided **Share → Add to Home Screen** steps.

## 6. Web Bluetooth Support & Pairing

| Platform / Browser | Web Bluetooth Support | Notes |
|---|---|---|
| Chrome / Edge (Desktop & Android) | Supported | Requires HTTPS or `localhost`. OS handles 6-digit passkey bonding. |
| Firefox | Not supported | Use Manual Registration. |
| iOS Safari / iPadOS Safari | Not supported | Use Manual Registration or Bluefy/desktop Chromium. |

See [`docs/ble_provisioning_protocol.md`](docs/ble_provisioning_protocol.md) for all UUIDs, payload schemas, validation limits, and firmware state strings.

## 7. Manual Device Registration

If Web Bluetooth is unavailable, use **+ Add device → Manual Registration**:
- Provide the meter's **Device ID**, **Device Secret** (32–512 chars), and optional display name.
- EnergyMeter computes the SHA-256 digest in your browser and sends **only** the hash + metadata to `register-device`.
- Manual registration **does not** write to the ESP32—the exact same secret must already be provisioned on the meter.

## 8. Firmware Note (from Repository Inspection)

In `multi_enery_monitor_harware/src/supabase_client.cpp`, the TLS client currently calls `tls.setInsecure()` even though `include/supabase_root_ca.h` exists in the repository. For production hardening on the hardware side, configure `tls.setCACert(...)` with the Supabase root CA certificate.
