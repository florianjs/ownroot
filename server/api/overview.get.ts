import { parseStats, summarize } from '../lib/unbound-control'
import type { Overview } from '#shared/types/api'

export default defineEventHandler(async (): Promise<Overview> => {
  const state = await useStore().read()
  const base = {
    mode: useMode(),
    domain: useRuntimeConfig().domain,
    counts: { devices: state.devices.length, blocked: state.blocked.length, records: state.records.length },
    dot: { ...dotStatus },
    blockedAnswers: useMode() === 'public' ? blockedAnswers.count : null,
  }
  try {
    const summary = summarize(parseStats(await runControl('stats_noreset')))
    return { ...base, resolver: { reachable: true, summary } }
  }
  catch {
    return { ...base, resolver: { reachable: false } }
  }
})
