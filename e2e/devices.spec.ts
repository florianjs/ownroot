import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { dohPath, resolve } from './helpers/doh'

test('devices: add a device, use its address, download its profile, remove it', async ({ page }) => {
  const name = 'E2E laptop'
  await page.goto('/devices')
  await expect(page.getByRole('heading', { name: 'Devices', level: 1 })).toBeVisible()

  await page.getByLabel('Device name').fill(name)
  await page.getByRole('button', { name: 'Add device' }).click()
  const row = page.getByRole('listitem').filter({ has: page.getByRole('heading', { name }) })
  await expect(row).toBeVisible()

  // The secret address stays hidden until asked for.
  await row.getByRole('button', { name: 'Show address' }).click()
  const address = (await row.locator('code').first().textContent())!.trim()
  expect(address).toMatch(/^https:\/\/dns\.example\.test\/[^/]+\/dns-query$/)
  const path = dohPath(address)

  // The address answers DNS over HTTPS through Unbound.
  const answer = await resolve(page.request, path, 'example.com')
  expect(answer.status).toBe(200)
  expect(answer.rcode).toBe(0)
  expect(answer.addresses.length).toBeGreaterThan(0)

  // Apple configuration profile with the same address.
  const downloading = page.waitForEvent('download')
  await row.getByRole('link', { name: 'Apple profile' }).click()
  const download = await downloading
  expect(download.suggestedFilename()).toBe('ownroot.mobileconfig')
  const profile = await readFile((await download.path())!, 'utf8')
  expect(profile).toContain(address)

  await row.getByRole('button', { name: `Remove ${name}` }).click()
  const dialog = page.getByRole('dialog', { name: 'Remove device?' })
  await dialog.getByRole('button', { name: 'Remove device' }).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByRole('heading', { name })).toBeHidden()

  // The old address stops working at once.
  expect((await resolve(page.request, path, 'example.com')).status).toBe(404)
})
