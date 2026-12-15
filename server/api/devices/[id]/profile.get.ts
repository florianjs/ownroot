import { buildMobileConfig } from '../../../lib/mobileconfig'

export default defineEventHandler(async (event) => {
  const state = await useStore().read()
  const device = state.devices.find(d => d.id === getRouterParam(event, 'id'))
  if (!device) throw createError({ statusCode: 404, message: 'Device not found' })

  const dohUrl = dohUrlFor(device)
  if (!dohUrl) throw createError({ statusCode: 409, message: 'Set a domain (public mode) to use encrypted DNS' })

  setHeader(event, 'content-type', 'application/x-apple-aspen-config')
  setHeader(event, 'content-disposition', 'attachment; filename="ownroot.mobileconfig"')
  setHeader(event, 'cache-control', 'no-store')
  return buildMobileConfig({ deviceId: device.id, deviceName: device.name, dohUrl })
})
