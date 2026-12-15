import { compareVersions, fetchLatestRelease, type Release } from '../lib/releases'

let latest: Release | null = null
let checkedAt = 0

/** Updates the cached latest release. Never throws: a failed check keeps the last answer. */
export async function checkForUpdate(): Promise<void> {
  const { updateCheck, updateRepository } = useRuntimeConfig()
  if (!isUpdateCheckEnabled(updateCheck)) return
  try {
    latest = await fetchLatestRelease((url, init) => fetch(url, init), updateRepository)
    checkedAt = Date.now()
  }
  catch {
    // GitHub unreachable: try again at the next check.
  }
}

export function isUpdateCheckEnabled(value: unknown = useRuntimeConfig().updateCheck): boolean {
  return value !== false && value !== 'false' && value !== '0'
}

export function updateState(): { latest: Release | null, available: boolean, checkedAt: number } {
  const current = useRuntimeConfig().version
  const available = latest !== null && compareVersions(latest.version, current) > 0
  return { latest, available, checkedAt }
}
