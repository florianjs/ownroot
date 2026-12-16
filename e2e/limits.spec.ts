import { request as httpRequest } from 'node:http'
import { expect, test } from '@playwright/test'

/** Sends `bytes` without announcing a length, the way a client that wants to fill the memory would. */
function postChunked(url: string, bytes: number): Promise<number> {
  return new Promise((resolve, reject) => {
    let answered = false
    const outgoing = httpRequest(url, { method: 'POST', headers: { 'content-type': 'application/json' } }, (response) => {
      answered = true
      response.resume()
      resolve(response.statusCode ?? 0)
    })
    // The server closes the connection while we are still sending.
    outgoing.on('error', error => answered || reject(error))
    const chunk = Buffer.alloc(16 * 1024, 'a')
    let sent = 0
    const next = (): void => {
      if (answered || outgoing.destroyed) return
      if (sent >= bytes) return void outgoing.end()
      sent += chunk.length
      outgoing.write(chunk, next)
    }
    next()
  })
}

test('limits: a request that is too big is refused', async ({ baseURL, request }) => {
  expect(await postChunked(`${baseURL}/api/auth/login`, 2 * 1024 * 1024)).toBe(413)
  const announced = await request.post('/dns-query', { data: Buffer.alloc(200_000), headers: { 'content-type': 'application/dns-message' } })
  expect(announced.status()).toBe(413)
})

test('limits: a DNS query to an unknown address gets an error, not silence', async ({ request }) => {
  const response = await request.post('/not-a-device-token/dns-query', {
    data: Buffer.alloc(29),
    headers: { 'content-type': 'application/dns-message', 'accept': 'application/dns-message' },
    timeout: 5_000,
  })
  expect(response.status()).toBe(404)
})
