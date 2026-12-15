import { describe, expect, it } from 'vitest'
import { compareVersions, fetchLatestRelease, isVersion, parseRelease } from '../server/lib/releases'

describe('compareVersions', () => {
  it('orders versions like semver', () => {
    expect(compareVersions('0.2.0', '0.1.9')).toBe(1)
    expect(compareVersions('v1.0.0', '1.0.0')).toBe(0)
    expect(compareVersions('1.0.10', '1.0.9')).toBe(1)
    expect(compareVersions('0.9.0', '1.0.0')).toBe(-1)
    expect(compareVersions('1.0.0-beta.1', '1.0.0')).toBe(-1)
    expect(compareVersions('1.0.0', '1.0.0-rc.1')).toBe(1)
  })

  it('refuses things that are not versions', () => {
    expect(() => compareVersions('latest', '1.0.0')).toThrow()
    expect(isVersion('1.2')).toBe(false)
    expect(isVersion('v1.2.3')).toBe(true)
  })
})

describe('parseRelease', () => {
  const release = { tag_name: 'v0.2.0', name: 'Blocklists', html_url: 'https://github.com/florianjs/ownroot/releases/tag/v0.2.0', published_at: '2026-12-20T10:00:00Z', draft: false, prerelease: false }

  it('reads a published release', () => {
    expect(parseRelease(release)).toEqual({ version: '0.2.0', name: 'Blocklists', url: release.html_url, publishedAt: '2026-12-20T10:00:00Z' })
  })

  it('ignores drafts, pre-releases, odd tags and foreign links', () => {
    expect(parseRelease({ ...release, draft: true })).toBeNull()
    expect(parseRelease({ ...release, prerelease: true })).toBeNull()
    expect(parseRelease({ ...release, tag_name: 'nightly' })).toBeNull()
    expect(parseRelease({ ...release, html_url: 'https://evil.example/x' })).toBeNull()
    expect(parseRelease(null)).toBeNull()
  })

  it('falls back to the tag when the name is empty', () => {
    expect(parseRelease({ ...release, name: '' })?.name).toBe('v0.2.0')
  })
})

describe('fetchLatestRelease', () => {
  const answer = (status: number, body: unknown = {}) => () => Promise.resolve({ ok: status < 300, status, json: () => Promise.resolve(body) })

  it('asks the GitHub API for the latest release', async () => {
    let asked = ''
    await fetchLatestRelease((url) => {
      asked = url
      return answer(200, { tag_name: 'v1.0.0', html_url: 'https://github.com/a/b/releases/tag/v1.0.0' })()
    }, 'florianjs/ownroot')
    expect(asked).toBe('https://api.github.com/repos/florianjs/ownroot/releases/latest')
  })

  it('returns null without releases, throws on other errors', async () => {
    expect(await fetchLatestRelease(answer(404), 'a/b')).toBeNull()
    await expect(fetchLatestRelease(answer(500), 'a/b')).rejects.toThrow(/500/)
    await expect(fetchLatestRelease(answer(200), 'not a repo')).rejects.toThrow(/repository/)
  })
})
