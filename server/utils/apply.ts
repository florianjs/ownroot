import { ConflictError } from '../lib/store'

/**
 * Saved rules are the source of truth. If the resolver is down while a rule
 * changes, the periodic sync (server/plugins/resolver-sync.ts) replays it.
 */
export async function applyToResolver(change: () => Promise<void>): Promise<{ applied: boolean }> {
  try {
    await change()
    return { applied: true }
  }
  catch {
    return { applied: false }
  }
}

export function rethrowConflict(error: unknown): never {
  if (error instanceof ConflictError) throw createError({ statusCode: 409, message: error.message })
  throw error
}
