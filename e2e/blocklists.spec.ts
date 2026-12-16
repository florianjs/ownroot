import { expect, test } from '@playwright/test'
import { addDevice, removeDevice } from './helpers/devices'
import { resolve } from './helpers/doh'

// Downloads a real list from GitHub: needs internet access, like the app itself.
test('blocklists: use a list, allow one of its domains, stop using it', async ({ page }) => {
  test.setTimeout(90_000)
  const list = 'HaGeZi Light'
  const tracker = 'google-analytics.com'
  const device = await addDevice(page.request, 'E2E blocklists')
  expect((await resolve(page.request, device.path, tracker)).rcode).toBe(0)

  await page.goto('/blocklists')
  await expect(page.getByRole('heading', { name: 'Blocklists', level: 1 })).toBeVisible()
  const entry = page.getByRole('listitem').filter({ hasText: list }).filter({ has: page.getByRole('button', { name: 'Use list' }) })
  await entry.getByRole('button', { name: 'Use list' }).click()

  const inUse = page.getByRole('region', { name: /Lists in use/ })
  const row = inUse.getByRole('listitem').filter({ hasText: list })
  await expect(row).toContainText(/domains · updated/, { timeout: 60_000 })
  expect((await resolve(page.request, device.path, tracker)).rcode).toBe(3)

  // The allowlist lets one domain through, whatever the lists say.
  await page.getByLabel('Domain', { exact: true }).fill(tracker)
  await page.getByRole('button', { name: 'Allow domain' }).click()
  const allowed = page.getByRole('region', { name: /Allowlist/ }).getByRole('listitem').filter({ hasText: tracker })
  await expect(allowed).toBeVisible()
  expect((await resolve(page.request, device.path, tracker)).rcode).toBe(0)

  await allowed.getByRole('button', { name: 'Remove' }).click()
  await page.getByRole('dialog', { name: 'Remove from allowlist?' }).getByRole('button', { name: 'Remove' }).click()
  await expect(page.getByText('No domain allowed.')).toBeVisible()
  expect((await resolve(page.request, device.path, tracker)).rcode).toBe(3)

  await row.getByRole('button', { name: `Stop using ${list}` }).click()
  await page.getByRole('dialog', { name: 'Stop using this list?' }).getByRole('button', { name: 'Stop using list' }).click()
  await expect(inUse.getByRole('listitem')).toHaveCount(0)
  expect((await resolve(page.request, device.path, tracker)).rcode).toBe(0)

  await removeDevice(page.request, device.id)
})
