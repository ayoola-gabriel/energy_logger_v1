import { createClient } from "npm:@supabase/supabase-js@2";

const SCHEMA = "energy_monitor";
const DEVICE_ID_MAX_LEN = 32;
const DISPLAY_NAME_MAX_LEN = 80;
const HEX_SHA256_RE = /^[0-9a-f]{64}$/;

function buildCorsHeaders(origin: string | null): Record<string, string> {
  return {
    "access-control-allow-origin": origin ?? "",
    "vary": "Origin",
    "access-control-allow-headers": "authorization, x-client-info, apikey, content-type",
    "access-control-allow-methods": "POST, OPTIONS",
    "access-control-max-age": "86400",
  };
}

function jsonResponse(
  status: number,
  body: Record<string, unknown>,
  corsHeaders: Record<string, string>,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

type RegisterRequestBody = {
  device_id: unknown;
  device_secret_hash: unknown;
  display_name?: unknown;
};

Deno.serve(async (request: Request): Promise<Response> => {
  const origin = request.headers.get("origin");
  const corsHeaders = buildCorsHeaders(origin);

  if (request.method === "OPTIONS") {
    return new Response("ok", { status: 200, headers: corsHeaders });
  }

  if (request.method !== "POST") {
    return jsonResponse(405, { error: "method_not_allowed", message: "Use POST." }, corsHeaders);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");

  if (!supabaseUrl || !serviceRoleKey || !anonKey) {
    console.error("Required Supabase function environment variables are missing.");
    return jsonResponse(
      500,
      { error: "function_configuration_error", message: "Server configuration is incomplete." },
      corsHeaders,
    );
  }

  const authHeader = request.headers.get("authorization") ?? "";
  if (!authHeader.startsWith("Bearer ")) {
    return jsonResponse(
      401,
      { error: "unauthorized", message: "A valid Supabase Auth bearer token is required." },
      corsHeaders,
    );
  }
  const accessToken = authHeader.slice("Bearer ".length).trim();
  if (!accessToken) {
    return jsonResponse(
      401,
      { error: "unauthorized", message: "Bearer token is empty." },
      corsHeaders,
    );
  }

  // Verify the caller JWT via Supabase Auth and derive user_uid exclusively from the verified session.
  const userClient = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: userData, error: authError } = await userClient.auth.getUser(accessToken);
  if (authError || !userData?.user?.id) {
    return jsonResponse(
      401,
      { error: "invalid_token", message: "Session is invalid or expired. Please sign in again." },
      corsHeaders,
    );
  }
  const verifiedUserUid = userData.user.id;

  let body: RegisterRequestBody;
  try {
    const parsed: unknown = await request.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("Body must be a JSON object");
    }
    body = parsed as RegisterRequestBody;
  } catch {
    return jsonResponse(
      400,
      { error: "invalid_json", message: "Request body must be valid JSON." },
      corsHeaders,
    );
  }

  const deviceId = typeof body.device_id === "string" ? body.device_id.trim() : "";
  if (!deviceId || deviceId.length > DEVICE_ID_MAX_LEN) {
    return jsonResponse(
      400,
      {
        error: "invalid_device_id",
        message: `device_id must be a non-empty string up to ${DEVICE_ID_MAX_LEN} characters.`,
      },
      corsHeaders,
    );
  }

  const deviceSecretHash =
    typeof body.device_secret_hash === "string" ? body.device_secret_hash : "";
  if (!HEX_SHA256_RE.test(deviceSecretHash)) {
    return jsonResponse(
      400,
      {
        error: "invalid_device_secret_hash",
        message: "device_secret_hash must be an exact 64-character lowercase SHA-256 hex digest.",
      },
      corsHeaders,
    );
  }

  let displayName: string | null = null;
  if (body.display_name !== undefined && body.display_name !== null) {
    if (typeof body.display_name !== "string") {
      return jsonResponse(
        400,
        { error: "invalid_display_name", message: "display_name must be a string." },
        corsHeaders,
      );
    }
    const trimmed = body.display_name.trim();
    if (trimmed.length > DISPLAY_NAME_MAX_LEN) {
      return jsonResponse(
        400,
        {
          error: "invalid_display_name",
          message: `display_name must be ${DISPLAY_NAME_MAX_LEN} characters or fewer.`,
        },
        corsHeaders,
      );
    }
    displayName = trimmed || null;
  }

  // Service-role client strictly inside the Edge Function to call atomic registration RPC.
  const admin = createClient(supabaseUrl, serviceRoleKey, {
    db: { schema: SCHEMA },
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: registered, error: rpcError } = await admin.rpc("register_device_atomic", {
    p_device_id: deviceId,
    p_user_uid: verifiedUserUid,
    p_device_secret_hash: deviceSecretHash,
    p_display_name: displayName,
  });

  if (rpcError) {
    if (rpcError.code === "P0409" || rpcError.message.includes("device_already_registered")) {
      return jsonResponse(
        409,
        {
          error: "device_already_registered",
          message: "This device ID is already registered to another account.",
        },
        corsHeaders,
      );
    }
    if (rpcError.code === "22023") {
      return jsonResponse(
        400,
        {
          error: "validation_failed",
          message: rpcError.message,
        },
        corsHeaders,
      );
    }
    console.error("register_device_atomic failed:", rpcError.code, rpcError.message);
    return jsonResponse(
      500,
      {
        error: "registration_failed",
        code: rpcError.code ?? null,
        message: `Could not register device (${rpcError.code ?? "db_error"}). Check Supabase Edge Function logs for details.`,
      },
      corsHeaders,
    );
  }

  const row = Array.isArray(registered) ? registered[0] : registered;
  if (!row) {
    return jsonResponse(
      500,
      { error: "registration_empty", message: "Registration completed without returning metadata." },
      corsHeaders,
    );
  }

  // Return strictly safe owner-readable metadata — NEVER return hashes or raw secrets.
  return jsonResponse(
    200,
    {
      device: {
        device_id: row.device_id,
        user_uid: row.user_uid,
        display_name: row.display_name,
        created_at: row.created_at,
      },
    },
    corsHeaders,
  );
});
