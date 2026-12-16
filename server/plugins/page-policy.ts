import { pagePolicy } from '../lib/page-policy'

/** Adds the Content-Security-Policy to every page. Not in development: Vite needs inline styles and a socket. */
export default defineNitroPlugin((nitro) => {
  nitro.hooks.hook('render:response', (response, { event }) => {
    removeResponseHeader(event, 'x-powered-by')
    delete response.headers?.['x-powered-by']
    if (import.meta.dev || typeof response.body !== 'string') return
    response.headers = { ...response.headers, 'content-security-policy': pagePolicy(response.body) }
  })
})
