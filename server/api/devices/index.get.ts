import type { DeviceView } from '#shared/types/api'

export default defineEventHandler(async (): Promise<DeviceView[]> => {
  const state = await useStore().read()
  return state.devices.map(toDeviceView)
})
