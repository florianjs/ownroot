import { execFileSync } from 'node:child_process'
import { expect, test } from '@playwright/test'

const UNBOUND = 'ownroot-e2e-unbound-1'

test('overview: empty the resolver cache', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByText('Resolver running')).toBeVisible()

  await page.getByRole('button', { name: 'Empty cache' }).click()
  const dialog = page.getByRole('dialog', { name: 'Empty the resolver cache?' })
  await dialog.getByRole('button', { name: 'Empty cache' }).click()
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
