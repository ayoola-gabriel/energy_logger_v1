/**
 * Logs technical error details strictly to the browser console and returns a
 * brief, plain-language message safe to display in app notifications.
 * Never pass raw secrets or credentials into this helper.
 */
export function reportError(context: string, err: unknown, fallback: string): string {
  console.error(`[${context}]`, err);
  return toUserFriendlyError(err, fallback);
}

/**
 * Maps common technical/API/BLE errors to short, non-technical messages.
 * Unknown or internal errors fall back to the concise caller-provided message.
 */
export function toUserFriendlyError(err: unknown, fallback: string): string {
  const raw = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  const lower = raw.toLowerCase();

  if (!raw.trim()) return fallback;

  // Auth errors
  if (/invalid login credentials|invalid email or password/.test(lower)) {
    return 'Incorrect email or password.';
  }
  if (/email not confirmed/.test(lower)) {
    return 'Please confirm your email address first.';
  }
  if (/user already registered|email already in use/.test(lower)) {
    return 'An account with this email already exists.';
  }
  if (/password should be at least|password must be at least/.test(lower)) {
    return 'Password must be at least 6 characters.';
  }
  if (/rate limit|too many requests/.test(lower)) {
    return 'Too many attempts. Please wait a moment and try again.';
  }
  if (/session expired|jwt|not authenticated|unauthorized|\b401\b/.test(lower)) {
    return 'Your session expired. Please sign in again.';
  }

  // Network / timeout
  if (/failed to fetch|networkerror|load failed|cors|preflight|unable to connect|could not reach/.test(lower)) {
    return 'Connection problem. Check your internet and try again.';
  }
  if (/timeout|timed out/.test(lower)) {
    return 'The request took too long. Please try again.';
  }

  // Device registration & validation
  if (/already owned|already registered|another account|\b409\b/.test(lower)) {
    return 'This meter is already registered to another account.';
  }
  if (/device id must be/.test(lower)) {
    return 'Enter a valid Device ID.';
  }
  if (/device secret must be/.test(lower)) {
    return 'Device secret must be 32–512 characters.';
  }
  if (/display name/.test(lower)) {
    return 'Enter a valid display name.';
  }

  // Bluetooth / provisioning
  if (/permissions policy|securityerror|not allowed in this document|disallowed by permissions/.test(lower)) {
    return 'Bluetooth is blocked here. Open the app in a new tab or use manual entry.';
  }
  if (/does not support the web bluetooth|bluetooth is unavailable|bluetooth isn't available/.test(lower)) {
    return 'Bluetooth is unavailable in this browser. Try Chrome or Edge.';
  }
  if (/pairing|passkey|bond|security_failed/.test(lower)) {
    return 'Pairing failed. Check the 6-digit code and try again.';
  }
  if (/does not expose|not expose the energymeter|service not found/.test(lower)) {
    return 'Selected device is not an EnergyMeter.';
  }
  if (/disconnected|gatt|lost connection/.test(lower)) {
    return 'Lost connection to the meter. Move closer and try again.';
  }
  if (/wi-fi ssid|wifi ssid|both wi-fi/.test(lower)) {
    return 'Enter both your Wi-Fi name and password.';
  }
  if (/exceeds firmware limit|bytes or fewer/.test(lower)) {
    return 'One of the entered values is too long.';
  }
  if (/supabase url|anon\/publishable|api key/.test(lower)) {
    return 'Check your cloud settings and try again.';
  }

  // Hide raw technical errors (SQL/PostgREST/HTTP codes, migration hints, UUIDs, underscores)
  const looksTechnical =
    /\b(pgrst|sql|postgres|migration|schema|rpc|edge function|http\s*\d{3}|42\d{3}|5\d{2}|internal server|unexpected|undefined|null|syntaxerror|typeerror|referenceerror|uuid|json)\b/.test(
      lower,
    ) ||
    /[0-9a-f]{8}-[0-9a-f]{4}/i.test(raw) ||
    /[a-z]+_[a-z]+/.test(raw) ||
    raw.length > 90;

  if (looksTechnical) {
    return fallback;
  }

  return raw;
}
