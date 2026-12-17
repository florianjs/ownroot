export type Mode = 'public' | 'lan'
export type RecordType = 'A' | 'AAAA'

export interface ResolverSummary {
  uptimeSeconds: number
  queries: number
  cacheHits: number
  cacheMisses: number
  cacheHitRatio: number | null
  staleAnswers: number
  prefetches: number
  averageRecursionMs: number
  medianRecursionMs: number
  p95RecursionMs: number | null
  dnssecSecure: number
  dnssecBogus: number
  nxdomain: number
  servfail: number
  cachedMessages: number
  cachedRecords: number
}

export interface Overview {
  mode: Mode
  domain: string
  resolver: { reachable: true, summary: ResolverSummary } | { reachable: false }
  counts: { devices: number, blocked: number, records: number }
  dot: DotStatus
  /**
   * DoH and DoT answers stopped by a block or a list since the app started.
   * Null in LAN mode: devices ask Unbound on port 53 directly and the app cannot count them.
   */
  blockedAnswers: number | null
}

export interface DeviceView {
  id: string
  name: string
  createdAt: string
  /** Null until a domain is configured (LAN mode has no HTTPS endpoint). */
  dohUrl: string | null
  /** Hostname for Android's private DNS (DNS over TLS). Null while DoT is not set up. */
  dotHost: string | null
}

export interface LocalRecordView {
  id: string
  name: string
  type: RecordType
  value: string
}

export interface Rules {
  blocked: string[]
  /** Domains subscribed lists must not block. Manual blocks still apply. */
  allowed: string[]
  records: LocalRecordView[]
}

export type BlocklistStrictness = 'light' | 'balanced' | 'strict'

export interface BlocklistCatalogEntry {
  id: string
  name: string
  description: string
  strictness: BlocklistStrictness
  url: string
  approxDomains: number
  /** Id of the subscription using this entry, or null. */
  subscriptionId: string | null
}

export interface BlocklistSubscriptionView {
  id: string
  catalogId: string | null
  name: string
  url: string
  addedAt: string
  updatedAt: string | null
  checkedAt: string | null
  domainCount: number
  /** Lines of the list that DNS cannot apply (IP rules, URL patterns...). */
  skipped: number
  /** Why the last update failed; the previous copy stays in use. */
  error: string | null
}

export interface Blocklists {
  catalog: BlocklistCatalogEntry[]
  subscriptions: BlocklistSubscriptionView[]
}

export interface BlocklistChange {
  subscription: BlocklistSubscriptionView
  /** False when the resolver could not be updated now; it is retried automatically. */
  applied: boolean
}

export type StatsRange = '1h' | '24h' | '7d' | '30d'

/** One period of the stats history. Counts are for the period, not totals. */
export interface StatsPoint {
  /** Start of the period, Unix seconds. */
  t: number
  queries: number
  cacheHits: number
  cacheMisses: number
  /** Answered from an expired cache entry while it was refreshed. */
  stale: number
  prefetches: number
  recursions: number
  nxdomain: number
  servfail: number
  secure: number
  bogus: number
  /** DoH and DoT answers stopped by a block or a list (counted by the app, public mode only). */
  blocked: number
  /** Total recursion time in the period, in milliseconds. */
  recursionMs: number
  medianMs: number | null
  p95Ms: number | null
}

export interface StatsHistory {
  range: StatsRange
  /** Width of one point, in seconds. */
  step: number
  /** Start of the first period of the range and current time, Unix seconds. */
  from: number
  now: number
  /** False in LAN mode, where blocked answers cannot be counted (see `StatsPoint.blocked`). */
  blockedCounted: boolean
  /** Oldest first. Periods without data (app or resolver down) are absent. */
  points: StatsPoint[]
}

export interface UpdateStatus {
  current: string
  /** Newest release on GitHub, null when unknown or the check is off. */
  latest: { version: string, name: string, url: string, publishedAt: string } | null
  available: boolean
  checkEnabled: boolean
  /** Shell command that updates the install. */
  command: string
}

/** What the sign-in page and the router need to know. */
export interface AuthStatus {
  authenticated: boolean
  /** No sign-in method yet: the first-run wizard is open. */
  setupNeeded: boolean
  methods: { password: boolean, github: boolean }
}

export interface SetupState {
  needed: boolean
  /** The setup code was accepted in this browser. */
  unlocked: boolean
  mode: Mode
  /** Paste into the GitHub OAuth App as "Authorization callback URL". */
  githubCallbackUrl: string
  /** Paste into the GitHub OAuth App as "Homepage URL". */
  homepageUrl: string
  /** GitHub App created from the wizard, waiting for "Finish setup". */
  githubApp: { name: string, htmlUrl: string } | null
}

/** Form the wizard posts to github.com to create a GitHub App. */
export interface GithubAppForm {
  action: string
  manifest: string
}

export interface SetupFinish {
  /** Where the browser goes next: the dashboard, or GitHub to connect the admin account. */
  redirect: string
}

/** Open DoH endpoint for anyone (public mode only). Counters are since the app started. */
export interface PublicResolverView {
  /** False in LAN mode or without a domain: the option cannot be turned on. */
  available: boolean
  open: boolean
  /** https://<domain>/dns-query, or null without a domain. */
  url: string | null
  sinceStart: { answered: number, refused: number, limited: number }
}

/** DNS over TLS (Android private DNS). Off without a DNS API token. */
export interface DotStatus {
  state: 'off' | 'starting' | 'ready' | 'error'
  /** Why it failed, or why the certificate was not renewed while 'ready', in words the dashboard can show. */
  message: string | null
  /** Certificate expiry, ISO date. */
  expiresAt: string | null
}
