import { normalizeDomain } from '../../lib/validation'

export default defineEventHandler(async (event) => {
  const domain = normalizeDomain(await readStringField(event, 'domain'))
  if (!domain) throw createError({ statusCode: 400, message: 'Enter a domain such as ads.example.com' })

  await useStore().addBlocked(domain).catch(rethrowConflict)
  return { domain, ...(await reconcileBlocks()) }
})
