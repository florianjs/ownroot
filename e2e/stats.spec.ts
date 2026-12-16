import { expect, test } from '@playwright/test'

test('stats: totals shown, period can be changed', async ({ page }) => {
  await page.goto('/stats')
  await expect(page.getByRole('heading', { name: 'Stats', level: 1 })).toBeVisible()
  for (const total of ['Queries', 'From cache or rules', 'Average lookup', 'Failed lookups']) {
    await expect(page.getByRole('term').filter({ hasText: total })).toBeVisible()
  }

  const period = page.getByRole('radiogroup', { name: 'Period' })
  await expect(period.getByRole('radio', { name: '24 hours' })).toBeVisible()
  await period.getByRole('radio', { name: '7 days' }).click()
  await expect(period.getByRole('radio', { name: '7 days' })).toHaveAttribute('aria-checked', 'true')
  await period.getByRole('radio', { name: '1 hour' }).click()
  await expect(period.getByRole('radio', { name: '1 hour' })).toHaveAttribute('aria-checked', 'true')
  await expect(page.getByRole('alert')).toHaveCount(0)
})
