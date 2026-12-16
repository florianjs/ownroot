import { expect, test } from '@playwright/test'
import { resolve } from './helpers/doh'

test('public resolver: open to everyone, answers without a token, closed again', async ({ page }) => {
  // Off by default: the tokenless address does not exist.
  expect((await resolve(page.request, '/dns-query', 'example.com')).status).toBe(404)

  // A local record must never leak through the public address.
  const record = await page.request.post('/api/records', { data: { name: 'secret.home.arpa', type: 'A', value: '192.168.1.77' } })
  expect(record.ok()).toBe(true)
  const { record: { id: recordId } } = await record.json() as { record: { id: string } }

  await page.goto('/devices')
  const section = page.getByRole('region', { name: /Public resolver/ })
  await expect(section).toContainText('Off')
  await section.getByRole('button', { name: 'Open to everyone' }).click()
  await page.getByRole('dialog', { name: 'Open the resolver to everyone?' }).getByRole('button', { name: 'Open to everyone' }).click()
  await expect(section).toContainText('On')
  await expect(section.locator('code')).toHaveText('https://dns.example.test/dns-query')

  const answer = await resolve(page.request, '/dns-query', 'example.com')
  expect(answer.status).toBe(200)
  expect(answer.rcode).toBe(0)
  expect(answer.addresses.length).toBeGreaterThan(0)
  expect((await resolve(page.request, '/dns-query', 'secret.home.arpa')).addresses).toEqual([])

  await section.getByRole('button', { name: 'Close to the public' }).click()
  await expect(section).toContainText('Off')
  expect((await resolve(page.request, '/dns-query', 'example.com')).status).toBe(404)

  await page.request.delete(`/api/records/${recordId}`)
})
