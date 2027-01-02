import { execFileSync } from 'node:child_process'
import { expect, test } from '@playwright/test'

const UNBOUND = 'ownroot-e2e-unbound-1'

test('overview: clear one domain and optionally its subdomains', async ({ page }) => {
  // Seed the throwaway resolver directly so the test needs no public DNS or timing assumptions.
  execFileSync('docker', ['exec', '-i', UNBOUND, 'unbound-control', 'load_cache'], {
    input: `START_RRSET_CACHE
;rrset 600 1 0 8 0
cache.example. 600 IN A 192.0.2.1
;rrset 600 1 0 8 0
cache.example. 600 IN TXT "cache-test"
;rrset 600 1 0 8 0
www.cache.example. 600 IN A 192.0.2.2
;rrset 600 1 0 8 0
other.example. 600 IN A 192.0.2.3
END_RRSET_CACHE
START_MSG_CACHE
END_MSG_CACHE
EOF
`,
  })
  const cached = () => execFileSync('docker', ['exec', UNBOUND, 'unbound-control', 'cache_lookup', 'cache.example', 'other.example'], { encoding: 'utf8' })
  const before = cached()
  expect(before).toContain('192.0.2.1')
  expect(before).toContain('cache-test')

  for (const data of [{}, { domain: 'cache.example', includeSubdomains: 'false' }]) {
    const response = await page.request.post('/api/cache/flush-domain', { data })
    expect(response.status()).toBe(400)
  }

  await page.goto('/')
  const domain = page.getByLabel('Domain', { exact: true })
  const clear = page.getByRole('button', { name: 'Clear domain cache' })
  await domain.fill('.')
  await clear.click()
  await expect(page.getByRole('alert')).toContainText('Enter a domain')
  expect(cached()).toContain('192.0.2.1')

  await domain.fill('Cache.Example.')
  await clear.click()
  await expect(page.getByText('Cache cleared for cache.example', { exact: true })).toBeVisible()
  await expect(domain).toBeEmpty()
  const after = cached()
  expect(after).not.toContain('192.0.2.1')
  expect(after).not.toContain('cache-test')
  expect(after).toContain('192.0.2.2')
  expect(after).toContain('192.0.2.3')

  await domain.fill('cache.example')
  await page.getByLabel('Include subdomains').check()
  await clear.click()
  await expect(page.getByText('Cache cleared for cache.example and its subdomains')).toBeVisible()
  const afterZone = cached()
  expect(afterZone).not.toContain('192.0.2.2')
  expect(afterZone).toContain('192.0.2.3')
})

test('overview: empty the resolver cache', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByText('Resolver running')).toBeVisible()

  await page.getByRole('button', { name: 'Empty entire cache' }).click()
  const dialog = page.getByRole('dialog', { name: 'Empty the resolver cache?' })
  await dialog.getByRole('button', { name: 'Empty entire cache' }).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByRole('status').filter({ hasText: 'Cache emptied' })).toBeVisible()
})

test('overview: resolver down, then back', async ({ page }) => {
  test.setTimeout(90_000)
  try {
    execFileSync('docker', ['stop', UNBOUND])
    await page.goto('/')
    await expect(page.getByText('Resolver unreachable')).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Check the resolver' })).toBeVisible()
  }
  finally {
    execFileSync('docker', ['start', UNBOUND])
  }
  // The page retries by itself every 10 seconds.
  await expect(page.getByText('Resolver running')).toBeVisible({ timeout: 60_000 })
})
