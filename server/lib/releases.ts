/**
 * New-version check: reads the latest GitHub release of the ownroot repository.
 * Done by the server (never the browser), at most a few times a day, and it
 * can be turned off with NUXT_UPDATE_CHECK=false. It sends no data about the
 * install, only a plain request to the public GitHub API.
 */

export interface Release {
  version: string
  name: string
  url: string
  publishedAt: string
}

const VERSION = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/

/** Semver order: 1 when a > b, -1 when a < b, 0 when equal. A pre-release sorts before its release. */
export function compareVersions(a: string, b: string): number {
  const x = VERSION.exec(a.trim())
  const y = VERSION.exec(b.trim())
  if (!x || !y) throw new Error(`Not a version: ${!x ? a : b}`)
  for (let i = 1; i <= 3; i++) {
    const diff = Number(x[i]) - Number(y[i])
    if (diff !== 0) return Math.sign(diff)
  }
  if (x[4] === y[4]) return 0
  if (!x[4]) return 1
  if (!y[4]) return -1
  return x[4] < y[4] ? -1 : 1
}

export const isVersion = (value: string): boolean => VERSION.test(value.trim())

/** Reads GitHub's "latest release" answer. Drafts and pre-releases are ignored. */
export function parseRelease(body: unknown): Release | null {
  if (typeof body !== 'object' || body === null) return null
  const { tag_name: tag, name, html_url: url, published_at: publishedAt, draft, prerelease } = body as Record<string, unknown>
  if (draft === true || prerelease === true) return null
  if (typeof tag !== 'string' || !isVersion(tag) || typeof url !== 'string' || !url.startsWith('https://github.com/')) return null
  return {
    version: tag.replace(/^v/, ''),
    name: typeof name === 'string' && name.trim() ? name.trim().slice(0, 120) : tag,
    url,
    publishedAt: typeof publishedAt === 'string' ? publishedAt : '',
  }
}

type Fetch = (url: string, init: { headers: Record<string, string>, signal?: AbortSignal }) => Promise<{ ok: boolean, status: number, json: () => Promise<unknown> }>

/** Latest release of `owner/name`, or null when there is none (or the repository is private). Throws when GitHub is unreachable. */
export async function fetchLatestRelease(fetcher: Fetch, repository: string): Promise<Release | null> {
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository)) throw new Error(`Not a GitHub repository: ${repository}`)
  const response = await fetcher(`https://api.github.com/repos/${repository}/releases/latest`, {
    headers: { 'accept': 'application/vnd.github+json', 'user-agent': 'ownroot' },
    signal: AbortSignal.timeout(10_000),
  })
  if (response.status === 404) return null
  if (!response.ok) throw new Error(`GitHub answered ${response.status}`)
  return parseRelease(await response.json())
}
