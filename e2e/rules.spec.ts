import { expect, test } from '@playwright/test'
import { addDevice, removeDevice } from './helpers/devices'
import { resolve } from './helpers/doh'

test('rules: block a domain, its DoH answer changes, then unblock it', async ({ page }) => {
  const domain = 'example.org'
  const device = await addDevice(page.request, 'E2E rules')
  expect((await resolve(page.request, device.path, domain)).rcode).toBe(0)

  await page.goto('/rules')
  await page.getByLabel('Domain', { exact: true }).fill(domain)
  await page.getByRole('button', { name: 'Block domain' }).click()
  const row = page.getByRole('listitem').filter({ hasText: domain })
  await expect(row).toBeVisible()

  // Blocked: NXDOMAIN for the domain and its subdomains.
  expect((await resolve(page.request, device.path, domain)).rcode).toBe(3)
  expect((await resolve(page.request, device.path, `www.${domain}`)).rcode).toBe(3)

  await row.getByRole('button', { name: 'Unblock' }).click()
  const dialog = page.getByRole('dialog', { name: 'Unblock domain?' })
  await dialog.getByRole('button', { name: 'Unblock' }).click()
  await expect(row).toBeHidden()
  await expect(page.getByText('No domains blocked.')).toBeVisible()
  expect((await resolve(page.request, device.path, domain)).rcode).toBe(0)

  await removeDevice(page.request, device.id)
})

test('rules: add a local record, DoH answers it, then remove it', async ({ page }) => {
  const name = 'nas.home.arpa'
  const value = '192.168.1.10'
  const device = await addDevice(page.request, 'E2E records')

  await page.goto('/rules')
  await page.getByLabel('Name', { exact: true }).fill(name)
  await page.getByLabel('Type').selectOption('A')
  await page.getByLabel('IPv4 address').fill(value)
  await page.getByRole('button', { name: 'Add record' }).click()
  const remove = page.getByRole('button', { name: `Remove ${name} ${value}` })
  await expect(remove).toBeVisible()

  const answer = await resolve(page.request, device.path, name)
  expect(answer.rcode).toBe(0)
  expect(answer.addresses).toEqual([value])

  await remove.click()
  const dialog = page.getByRole('dialog', { name: 'Remove local record?' })
  await dialog.getByRole('button', { name: 'Remove record' }).click()
  await expect(page.getByText('No local records yet.')).toBeVisible()
  expect((await resolve(page.request, device.path, name)).addresses).toEqual([])

  await removeDevice(page.request, device.id)
})
