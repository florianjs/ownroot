import { join } from 'node:path'
import type { H3Event } from 'h3'
import { Store, type Device } from '../lib/store'
import { control } from '../lib/unbound-control'
import type { Run } from '../lib/rules'
import type { DeviceView, Mode } from '#shared/types/api'

let store: Store | null = null

export function useStore(): Store {
  store ??= new Store(join(useRuntimeConfig().dataDir, 'ownroot.json'))
  return store
}

/** Runs one unbound-control command on the resolver. */
export const runControl: Run = (command, input) =>
  control(command, { socketPath: useRuntimeConfig().controlSocket, input })

export function useMode(): Mode {
  return useRuntimeConfig().mode === 'lan' ? 'lan' : 'public'
}

export function dohUrlFor(device: Device): string | null {
  const { domain } = useRuntimeConfig()
  return domain ? `https://${domain}/${device.token}/dns-query` : null
}

export function toDeviceView(device: Device): DeviceView {
  return { id: device.id, name: device.name, createdAt: device.createdAt, dohUrl: dohUrlFor(device), dotHost: dotHostOf(device) }
}

/** Reads a required string field from a JSON body. */
export async function readStringField(event: H3Event, field: string): Promise<string> {
  const body: unknown = await readBody(event)
  const value = typeof body === 'object' && body !== null ? (body as Record<string, unknown>)[field] : undefined
  if (typeof value !== 'string') throw createError({ statusCode: 400, message: `Missing field: ${field}` })
  return value
}
