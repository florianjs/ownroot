import { ConflictError } from '../../lib/store'
import { normalizeDeviceName } from '../../lib/validation'
import type { DeviceView } from '#shared/types/api'

export default defineEventHandler(async (event): Promise<DeviceView> => {
  const name = normalizeDeviceName(await readStringField(event, 'name'))
  if (!name) throw createError({ statusCode: 400, message: 'Use a name of 1 to 40 characters' })
  try {
    return toDeviceView(await useStore().addDevice(name))
  }
  catch (error) {
    if (error instanceof ConflictError) throw createError({ statusCode: 409, message: error.message })
    throw error
  }
})
