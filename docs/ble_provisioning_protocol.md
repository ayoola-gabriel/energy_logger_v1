# ESP32 EnergyMeter — BLE Provisioning Protocol

This document mirrors the verified firmware implementation in `multi_enery_monitor_harware` (`src/ble_provisioning.cpp` and `include/preferences_store.h`).

## Advertising & Transport

- **Advertised Device Name**: `EnergyMeter`
- **Custom GATT Service UUID**: `4c721000-9c47-4fd2-a272-85eb00000000`
- **Preferred MTU**: `517` bytes (negotiated by NimBLE)
- **Encoding**: UTF-8 JSON object
- **Maximum JSON payload length**: `768` bytes (`MAX_JSON_LENGTH`) — strictly enforce `new TextEncoder().encode(json).length < 768`

## Pairing & Security Requirements

- **Bonding / MITM / LE Secure Connections**: Enabled (`NimBLEDevice::setSecurityAuth(true, true, true)`)
- **I/O Capability**: `BLE_HS_IO_DISPLAY_ONLY`
- **Passkey**: Fresh random 6-digit passkey generated on each ESP32 boot and printed to the serial console when pairing starts (`[BLE] Pairing passkey for this boot: XXXXXX`).
- **Authentication gating**:
  - Only **Device Information** (`...1001`) permits unauthenticated reads.
  - All writes (`...1002`, `...1003`, `...1005`, `...1008`, `...1009`) require an encrypted, MITM-authenticated bond (`WRITE_AUTHEN`).
  - Status reads/notifications (`...1004`, `...1006`, `...1007`) require an encrypted, MITM-authenticated bond (`READ_AUTHEN`).
- After a successful write callback, the firmware immediately clears the GATT characteristic value buffer so credential JSON is not retained.
- **Browser note**: Web Bluetooth delegates pairing to the host OS Bluetooth stack. HTTPS secures the web app origin and Supabase requests; it does **not** encrypt the BLE radio link itself—link encryption comes from BLE LE Secure Connections bonding.

## GATT Characteristics

| Characteristic | UUID | Properties | Security | Payload Schema | Firmware Constraints |
|---|---|---|---|---|---|
| Device information | `4c721001-9c47-4fd2-a272-85eb00000000` | READ | Open | `{"deviceId":"A1B2C3D4E5F6","protocolVersion":2,"chip":"ESP32"}` | `deviceId`: 1–32 chars (default 12-char uppercase MAC hex) |
| Wi-Fi configuration | `4c721002-9c47-4fd2-a272-85eb00000000` | WRITE | `WRITE_AUTHEN` | `{"ssid":"HomeWiFi","password":"your-wifi-password"}` | `ssid`: max 32 bytes; `password`: max 64 bytes; firmware `validateConfig()` requires both empty or both non-empty |
| Supabase configuration | `4c721003-9c47-4fd2-a272-85eb00000000` | WRITE | `WRITE_AUTHEN` | `{"supabaseUrl":"https://ref.supabase.co","supabaseApiKey":"your-anon-key"}` | `supabaseUrl`: max 128 bytes, must start with `https://`; `supabaseApiKey`: max 256 bytes, non-empty |
| Provisioning status | `4c721004-9c47-4fd2-a272-85eb00000000` | READ, NOTIFY | `READ_AUTHEN` | `{"state":"saved","wifiConfigured":true,"wifiConnected":true,"internetConnected":true,"timeSynchronized":true}` | `state` is one of the firmware strings listed below |
| Time synchronization | `4c721005-9c47-4fd2-a272-85eb00000000` | WRITE | `WRITE_AUTHEN` | `{"timestamp":"2026-12-17T12:43:00"}` | Exact 19 chars, UTC, `YYYY-MM-DDTHH:mm:ss`, no timezone suffix |
| Wi-Fi status | `4c721006-9c47-4fd2-a272-85eb00000000` | READ, NOTIFY | `READ_AUTHEN` | `{"connected":true}` | Boolean |
| Internet status | `4c721007-9c47-4fd2-a272-85eb00000000` | READ, NOTIFY | `READ_AUTHEN` | `{"reachable":true}` | Boolean |
| Device commands | `4c721008-9c47-4fd2-a272-85eb00000000` | WRITE | `WRITE_AUTHEN` | `{"command":"restart"}` or `{"command":"clearWifi"}` | Only `"restart"` and `"clearWifi"` are accepted |
| Device authentication | `4c721009-9c47-4fd2-a272-85eb00000000` | WRITE | `WRITE_AUTHEN` | `{"deviceId":"A1B2C3D4E5F6","deviceSecret":"<secret>"}` | `deviceSecret`: **32–512 chars**; store only its lowercase 64-char SHA-256 hex digest in `energy_monitor.device_registry` |

## Firmware Provisioning States (`...1004` `state` field)

| State | Meaning |
|---|---|
| `ready` | Connected idle / advertising ready |
| `pairing` | Client connected; awaiting LE Secure Connections pairing |
| `paired` | Encrypted MITM pairing completed successfully |
| `security_failed` | Pairing failed encryption/authentication; firmware disconnects |
| `write_rejected` | Write attempted on unencrypted/unauthenticated link |
| `write_busy` | Previous write still being processed; retry shortly |
| `invalid_json` | Empty body, malformed JSON, or payload ≥ 768 bytes |
| `saving_wifi` | Valid Wi-Fi JSON queued for NVS save |
| `invalid_wifi` | Missing field, oversized string, or mismatched SSID/password |
| `saving_cloud` | Valid Supabase JSON queued for NVS save |
| `invalid_cloud` | Missing field, URL not `https://`, or oversized string |
| `saving_device_secret` | Valid device auth JSON queued for NVS save |
| `invalid_device_secret` | Missing field, secret < 32 chars, or oversized string |
| `saved` | Configuration persisted to NVS; Wi-Fi reconnect triggered |
| `save_failed` | NVS save failed |
| `syncing_time` | Valid UTC timestamp queued for RTC update |
| `invalid_time` | Timestamp does not match `YYYY-MM-DDTHH:mm:ss` |
| `time_synced` | Hardware RTC updated successfully |
| `time_sync_failed` | Hardware RTC rejected timestamp |
| `command_accepted` | Command (`restart` or `clearWifi`) queued |
| `unknown_command` | Unrecognized command string |
| `wifi_cleared` | Saved Wi-Fi SSID/password cleared; other config preserved |

## Recommended Provisioning Sequence

1. User triggers `navigator.bluetooth.requestDevice({ filters: [{ services: ['4c721000-9c47-4fd2-a272-85eb00000000'] }] })`.
2. Connect GATT and get service `4c721000-9c47-4fd2-a272-85eb00000000`.
3. Read Device Information (`...1001`) to obtain `deviceId`.
4. Read / subscribe to Provisioning Status (`...1004`), Wi-Fi Status (`...1006`), and Internet Status (`...1007`) — this triggers OS passkey bonding if not already paired.
5. Generate 32 cryptographically random bytes via `crypto.getRandomValues` (64 lowercase hex chars), compute its SHA-256 hex digest with `crypto.subtle.digest`, write `{"deviceId","deviceSecret"}` to `...1009`.
6. Call the authenticated `register-device` Supabase Edge Function with **only** `{ device_id, device_secret_hash, display_name }`.
7. Optionally write Wi-Fi (`...1002`), Supabase URL/publishable key (`...1003`), and UTC time (`...1005`).
8. Immediately zero/clear raw secret text from application memory and disconnect cleanly.
