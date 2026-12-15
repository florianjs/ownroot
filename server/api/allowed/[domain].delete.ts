import { normalizeDomain } from '../../lib/validation'

export default defineEventHandler(async (event) => {
  const domain = normalizeDomain(decodeURIComponent(getRouterParam(event, 'domain') ?? ''))
  if (!domain || !(await useStore().removeAllowed(domain))) {
    throw createError({ statusCode: 404, message: 'This domain is not on the allowlist' })
  }
  return reconcileBlocks()
})
