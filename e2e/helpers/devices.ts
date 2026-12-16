import { expect } from '@playwright/test'
import type { APIRequestContext } from '@playwright/test'
import { dohPath } from './doh'

/** Adds a device through the API (signed-in request) and returns its id and DoH path. */
export async function addDevice(request: APIRequestContext, name: string): Promise<{ id: string, path: string }> {
  const response = await request.post('/api/devices', { data: { name } })
  expect(response.ok(), await response.text()).toBe(true)
  const device = await response.json() as { id: string, dohUrl: string }
  return { id: device.id, path: dohPath(device.dohUrl) }
}

export async function removeDevice(request: APIRequestContext, id: string): Promise<void> {
  await request.delete(`/api/devices/${id}`)
}
