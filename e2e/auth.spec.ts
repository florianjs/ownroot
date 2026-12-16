import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { ADMIN_PASSWORD, ADMIN_STATE } from './helpers/env'

async function signIn(page: Page, password: string) {
  await page.getByLabel('Admin password').fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
}

async function changePassword(page: Page, current: string, next: string) {
  await page.getByRole('button', { name: 'Password', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Change password' })
  await dialog.getByLabel('Current password').fill(current)
  await dialog.getByLabel('New password').fill(next)
  await dialog.getByRole('button', { name: 'Save password' }).click()
  return dialog
}

test.describe('auth', () => {
  test.use({ storageState: { cookies: [], origins: [] } })

  test('auth: wrong password refused, right password signs in', async ({ page }) => {
    await page.goto('/')
    await expect(page).toHaveURL(/\/login/)

    await signIn(page, 'not the password at all')
    await expect(page.getByRole('alert')).toHaveText('Wrong password')
    await expect(page).toHaveURL(/\/login/)

    await signIn(page, ADMIN_PASSWORD)
    await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible()
  })

  test('auth: sign out goes back to the sign-in page', async ({ page }) => {
    await page.goto('/login')
    await signIn(page, ADMIN_PASSWORD)
    await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible()

    await page.getByRole('button', { name: 'Sign out' }).click()
    await expect(page).toHaveURL(/\/login/)

    // The dashboard is closed again.
    await page.goto('/devices')
    await expect(page).toHaveURL(/\/login/)
  })

  test('auth: change password, then sign in with the new one', async ({ page, browser }) => {
    const next = 'e2e brand new password 42'
    await page.goto('/login')
    await signIn(page, ADMIN_PASSWORD)
    await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible()

    const refused = await changePassword(page, 'wrong current password', next)
    await expect(refused.getByRole('alert')).toBeVisible()

    await refused.getByLabel('Current password').fill(ADMIN_PASSWORD)
    await refused.getByLabel('New password').fill(next)
    await refused.getByRole('button', { name: 'Save password' }).click()
    await expect(refused.getByRole('status')).toContainText('Password saved')
    await refused.getByRole('button', { name: 'Done' }).click()

    // Another browser: the old password no longer works, the new one does.
    const other = await browser.newPage({ storageState: { cookies: [], origins: [] } })
    await other.goto('/login')
    await signIn(other, ADMIN_PASSWORD)
    await expect(other.getByRole('alert')).toHaveText('Wrong password')
    await signIn(other, next)
    await expect(other.getByRole('heading', { name: 'Overview' })).toBeVisible()
    await other.close()

    // Put the password back. Saving signs out every other session, so save this one for the next tests.
    const back = await changePassword(page, next, ADMIN_PASSWORD)
    await expect(back.getByRole('status')).toContainText('Password saved')
    await back.getByRole('button', { name: 'Done' }).click()
    await page.context().storageState({ path: ADMIN_STATE })
  })
})
