import { normalizeCacheDomain } from '../../lib/validation'

export default defineEventHandler(async (event) => {
  const body = await readBody<{ domain?: unknown, includeSubdomains?: unknown }>(event)
  const domain = typeof body?.domain === 'string' ? normalizeCacheDomain(body.domain) : null
  if (!domain) throw createError({ statusCode: 400, message: 'Enter a domain such as example.com' })

  const { includeSubdomains = false } = body
  if (typeof includeSubdomains !== 'boolean') throw createError({ statusCode: 400, message: 'Invalid subdomain option' })

  try {
    if (includeSubdomains) {
      await runControl(`flush_zone ${domain}`)
    }
    else {
      await runControl(`flush ${domain}`)
      // Unbound's exact-name flush skips TXT and CAA records.
      await runControl(`flush_type ${domain} TXT`)
      await runControl(`flush_type ${domain} CAA`)
    }
  }
  catch {
    throw createError({ statusCode: 502, message: 'Could not clear the domain cache. Try again.' })
  }
  return { domain, includeSubdomains }
})
