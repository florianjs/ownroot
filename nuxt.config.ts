import tailwindcss from '@tailwindcss/vite'
import { version } from './package.json'
import { blocksWorkerPlugin } from './scripts/blocks-worker-plugin'

export default defineNuxtConfig({
  compatibilityDate: '2026-12-01',
  // The dashboard is an authenticated single-page app; nothing to render on the server.
  ssr: false,
  devtools: { enabled: false },
  modules: ['@nuxt/eslint'],
  css: ['~/assets/css/main.css'],
  vite: { plugins: [tailwindcss()] },
  nitro: { rollupConfig: { plugins: [blocksWorkerPlugin()] } },
  // On every answer, files included. LAN mode has no Caddy in front to add them.
  // The Content-Security-Policy comes from server/plugins/page-policy.ts.
  routeRules: {
    '/**': {
      headers: {
        'x-content-type-options': 'nosniff',
        'x-frame-options': 'DENY',
        'referrer-policy': 'no-referrer',
      },
    },
  },

  // Each key is overridden by its NUXT_* environment variable (see .env.example).
  runtimeConfig: {
    mode: 'public',
    domain: '',
    adminPassword: '',
    sessionPassword: '',
    apiKey: '',
    setupCode: '',
    /** Version of this build, from package.json. */
    version,
    /** Daily check for a new GitHub release (server side). NUXT_UPDATE_CHECK=false turns it off. */
    updateCheck: true,
    updateRepository: 'florianjs/ownroot',
    /** Command the update banner shows. install.sh sets it to the real path. */
    updateCommand: 'cd ownroot && scripts/update.sh',
    unboundHost: '127.0.0.1',
    unboundPort: 53,
    controlSocket: '/run/ownroot/control.sock',
    dataDir: './.data',
    /** DNS over TLS (port 853): Cloudflare API token (Zone.DNS:Edit) for the wildcard certificate. Empty = off. */
    dotCloudflareToken: '',
    /** Optional contact address for the Let's Encrypt account. */
    dotAcmeEmail: '',
    /** Use Let's Encrypt's staging server (untrusted certificates, for tests). */
    dotAcmeStaging: false,
    /** Port the DoT server listens on inside the container (published as 853). */
    dotPort: 8853,
  },

  app: {
    head: {
      title: 'ownroot',
      htmlAttrs: { lang: 'en' },
      meta: [
        { name: 'viewport', content: 'width=device-width, initial-scale=1' },
        { name: 'robots', content: 'noindex, nofollow' },
        { name: 'referrer', content: 'no-referrer' },
      ],
      link: [{ rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' }],
    },
  },
})
