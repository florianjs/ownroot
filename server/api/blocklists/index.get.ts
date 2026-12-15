import { BLOCKLIST_CATALOG } from '../../lib/blocklist-catalog'
import type { Blocklists } from '#shared/types/api'

export default defineEventHandler(async (): Promise<Blocklists> => {
  const { subscriptions } = await useStore().read()
  return {
    catalog: BLOCKLIST_CATALOG.map(entry => ({
      ...entry,
      subscriptionId: subscriptions.find(s => s.catalogId === entry.id)?.id ?? null,
    })),
    subscriptions: subscriptions.map(toSubscriptionView),
  }
})
