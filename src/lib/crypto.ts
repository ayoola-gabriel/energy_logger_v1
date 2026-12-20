const encoder = new TextEncoder();
const HEX_SHA256_RE = /^[0-9a-f]{64}$/;

/**
 * Generates a cryptographically random 32-byte per-device secret encoded as
 * 64 lowercase hexadecimal characters (meets firmware >= 32 and <= 512 char rule).
 */
export function generateDeviceSecret(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  try {
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  } finally {
    bytes.fill(0);
  }
}

/**
 * Computes a lowercase 64-character SHA-256 hex digest using Web Crypto.
 * Never logs or persists the input secret.
 */
export async function sha256Hex(value: string): Promise<string> {
  const encoded = encoder.encode(value);
  try {
    const digest = await crypto.subtle.digest('SHA-256', encoded);
    const bytes = new Uint8Array(digest);
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  } finally {
    encoded.fill(0);
  }
}

export function isValidSha256Hex(value: string): boolean {
  return HEX_SHA256_RE.test(value);
}

export function utf8ByteLength(value: string): number {
  return encoder.encode(value).length;
}

/**
 * Formats a Date as UTC `YYYY-MM-DDTHH:mm:ss` with no timezone suffix,
 * matching ESP32 time-sync characteristic `4c721005-...` validation.
 */
export function formatUtcTimestampNoSuffix(date: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return [
    date.getUTCFullYear(),
    '-',
    pad(date.getUTCMonth() + 1),
    '-',
    pad(date.getUTCDate()),
    'T',
    pad(date.getUTCHours()),
    ':',
    pad(date.getUTCMinutes()),
    ':',
    pad(date.getUTCSeconds()),
  ].join('');
}
