import { createDotServer, type DotServer } from '../lib/dot-server'

const CHECK_EVERY_MS = 12 * 60 * 60_000
const RETRY_AFTER_ERROR_MS = 60 * 60_000

/**
 * DNS over TLS for Android's private DNS, when a DNS API token is set:
 * gets the wildcard certificate, starts the TLS server, renews twice a day.
 */
export default defineNitroPlugin((nitro) => {
  if (!isDotConfigured()) return
  const { domain, dotPort } = useRuntimeConfig()
  let dot: DotServer | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  dotStatus.state = 'starting'

  const run = async (): Promise<void> => {
    let next = CHECK_EVERY_MS
    try {
      const pair = await ensureDotCertificate()
      if (!dot) {
        dot = createDotServer({ ...pair, domain, accept: acceptDotClient, answer: answerDotQuery })
        await new Promise<void>((resolve, reject) => {
          dot!.server.once('error', reject)
          dot!.server.listen(Number(dotPort), () => resolve())
        })
      }
      else if (pair.renewed) {
        dot.setCertificate(pair.key, pair.cert)
      }
      dotStatus.state = 'ready'
      dotStatus.message = pair.renewalError && `The certificate could not be renewed: ${pair.renewalError}`
      if (pair.renewalError) {
        console.error(`DNS over TLS: ${dotStatus.message}`)
        next = RETRY_AFTER_ERROR_MS
      }
    }
    catch (error) {
      dotStatus.state = 'error'
      dotStatus.message = error instanceof Error ? error.message : 'Could not start DNS over TLS'
      console.error(`DNS over TLS: ${dotStatus.message}`)
      if (dot && !dot.server.listening) dot = null
      next = RETRY_AFTER_ERROR_MS
    }
    timer = setTimeout(() => void run(), next)
  }

  void run()
  nitro.hooks.hook('close', () => {
    clearTimeout(timer)
    dot?.server.close()
  })
})
