import { findBySecret } from '../../lib/auth'

/**
 * DNS over HTTPS (RFC 8484). Each device has its own secret URL:
 *   https://<domain>/<device token>/dns-query
 * Nothing about the query is logged or stored.
 */
export default defineEventHandler(async (event) => {
  const state = await useStore().read()
  const device = findBySecret(state.devices, getRouterParam(event, 'token') ?? '', d => d.token)
  if (!device) throw createError({ statusCode: 404 })
  if (!takeDeviceAllowance(device.id)) {
    setResponseStatus(event, 429)
    setHeader(event, 'retry-after', 1)
    return ''
  }

  const query = await readDohQuery(event)
  return sendDnsAnswer(event, await askResolver(query))
})
