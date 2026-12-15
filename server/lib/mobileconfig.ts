import { createHash } from 'node:crypto'

/**
 * Apple configuration profile that turns on encrypted DNS (DoH) system-wide
 * on iOS, iPadOS and macOS. Installed from Settings after download.
 * PayloadScope System: without it, macOS 26.1 and later refuse the profile
 * ("The VPN Service payload could not be installed"). iOS ignores the key.
 */

const escapeXml = (value: string): string =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** Stable UUID derived from a seed, so re-downloading replaces the same profile. */
function uuidFrom(seed: string): string {
  const hex = createHash('sha256').update(seed).digest('hex')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`.toUpperCase()
}

export function buildMobileConfig(options: { deviceId: string, deviceName: string, dohUrl: string }): string {
  const name = escapeXml(options.deviceName)
  const url = escapeXml(options.dohUrl)

  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>PayloadContent</key>
  <array>
    <dict>
      <key>DNSSettings</key>
      <dict>
        <key>DNSProtocol</key>
        <string>HTTPS</string>
        <key>ServerURL</key>
        <string>${url}</string>
      </dict>
      <key>PayloadDisplayName</key>
      <string>ownroot encrypted DNS</string>
      <key>PayloadIdentifier</key>
      <string>dev.ownroot.dns.${options.deviceId}.settings</string>
      <key>PayloadType</key>
      <string>com.apple.dnsSettings.managed</string>
      <key>PayloadUUID</key>
      <string>${uuidFrom(`settings:${options.deviceId}`)}</string>
      <key>PayloadVersion</key>
      <integer>1</integer>
    </dict>
  </array>
  <key>PayloadDescription</key>
  <string>Sends this device's DNS queries to your own resolver over HTTPS.</string>
  <key>PayloadDisplayName</key>
  <string>ownroot (${name})</string>
  <key>PayloadIdentifier</key>
  <string>dev.ownroot.dns.${options.deviceId}</string>
  <key>PayloadRemovalDisallowed</key>
  <false/>
  <key>PayloadScope</key>
  <string>System</string>
  <key>PayloadType</key>
  <string>Configuration</string>
  <key>PayloadUUID</key>
  <string>${uuidFrom(`profile:${options.deviceId}`)}</string>
  <key>PayloadVersion</key>
  <integer>1</integer>
</dict>
</plist>
`
}
