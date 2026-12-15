import { normalizeDomain } from '../../lib/validation'

/** Allows a domain and its subdomains even when a subscribed list blocks them. */
export default defineEventHandler(async (event) => {
  const domain = normalizeDomain(await readStringField(event, 'domain'))
  if (!domain || !domain.includes('.')) throw createError({ statusCode: 400, message: 'Enter a domain such as cdn.example.com' })

  await useStore().addAllowed(domain).catch(rethrowConflict)
  return { domain, ...(await reconcileBlocks()) }
})
