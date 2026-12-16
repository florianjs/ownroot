import { expect, test } from '@playwright/test'

test('headers: pages run only their own scripts, and every answer is protected', async ({ page, request }) => {
  const violations: string[] = []
  page.on('console', message => message.text().includes('Content Security Policy') && violations.push(message.text()))

  for (const path of ['/', '/devices', '/rules', '/blocklists', '/stats']) {
    await page.goto(path)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  }
  expect(violations).toEqual([])

  // A script added to the page by an attacker stays inert.
  const ran = await page.evaluate(() => {
    const script = document.createElement('script')
    script.textContent = 'window.injected = true'
    document.body.append(script)
    return 'injected' in window
  })
  expect(ran).toBe(false)

  for (const path of ['/', '/api/auth/me', '/favicon.svg']) {
    const headers = (await request.get(path)).headers()
    expect(headers['x-frame-options'], path).toBe('DENY')
    expect(headers['x-content-type-options'], path).toBe('nosniff')
    expect(headers['x-powered-by'], path).toBeUndefined()
  }
  expect((await request.get('/')).headers()['content-security-policy']).toContain('frame-ancestors \'none\'')
})
