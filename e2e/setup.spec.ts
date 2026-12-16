import { expect, test } from '@playwright/test'
import { ADMIN_PASSWORD, ADMIN_STATE, SETUP_CODE } from './helpers/env'

test('setup: first run with a password lands on the overview', async ({ page }) => {
  await page.goto('/')
  await expect(page).toHaveURL(/\/setup/)
  await expect(page.getByRole('heading', { name: 'Set up ownroot' })).toBeVisible()

  await page.getByLabel('Setup code').fill('0000-0000-0000')
  await page.getByRole('button', { name: 'Continue' }).click()
  await expect(page.getByRole('alert')).toContainText('Wrong setup code')

  await page.getByLabel('Setup code').fill(SETUP_CODE)
  await page.getByRole('button', { name: 'Continue' }).click()
  await expect(page.getByRole('heading', { name: 'How will you sign in?' })).toBeVisible()

  await page.getByLabel('Password', { exact: true }).fill(ADMIN_PASSWORD)
  await page.getByLabel('Same password again').fill(ADMIN_PASSWORD)
  await page.getByRole('button', { name: 'Finish setup' }).click()

  await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible()
  await page.context().storageState({ path: ADMIN_STATE })

  // The wizard is closed for good.
  await page.goto('/setup')
  await expect(page).toHaveURL(/\/(login)?$/)
})
