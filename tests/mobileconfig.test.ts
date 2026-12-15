import { describe, expect, it } from 'vitest'
import { buildMobileConfig } from '../server/lib/mobileconfig'

const options = { deviceId: 'abc', deviceName: 'Tom & Jerry <3', dohUrl: 'https://dns.example.com/tok/dns-query' }

describe('buildMobileConfig', () => {
  it('declares a DNS over HTTPS payload with the device URL', () => {
    const profile = buildMobileConfig(options)
    expect(profile).toContain('<string>com.apple.dnsSettings.managed</string>')
    expect(profile).toContain('<string>HTTPS</string>')
    expect(profile).toContain('<string>https://dns.example.com/tok/dns-query</string>')
  })

  it('installs system-wide, as macOS 26.1 and later require', () => {
    expect(buildMobileConfig(options)).toMatch(/<key>PayloadScope<\/key>\s*<string>System<\/string>/)
  })

  it('escapes the device name', () => {
    expect(buildMobileConfig(options)).toContain('ownroot (Tom &amp; Jerry &lt;3)')
  })

  it('keeps the same identifiers for the same device', () => {
    const uuids = (profile: string) => profile.match(/[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}/g)
    expect(uuids(buildMobileConfig(options))).toEqual(uuids(buildMobileConfig(options)))
    expect(uuids(buildMobileConfig(options))).not.toEqual(uuids(buildMobileConfig({ ...options, deviceId: 'other' })))
  })
})
