import type { PublicResolverView } from '#shared/types/api'

export async function publicResolverView(): Promise<PublicResolverView> {
  const { domain } = useRuntimeConfig()
  const available = useMode() === 'public' && domain.length > 0
  return {
    available,
    open: available && (await useStore().read()).openResolver,
    url: domain ? `https://${domain}/dns-query` : null,
    sinceStart: { ...publicTraffic },
  }
}
