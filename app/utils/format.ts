const numberFormat = new Intl.NumberFormat('en')

export function formatCount(value: number): string {
  return numberFormat.format(value)
}

/** "3 days, 4 hours", "12 minutes", "less than a minute". */
export function formatUptime(totalSeconds: number): string {
  const units: [label: string, seconds: number][] = [['day', 86400], ['hour', 3600], ['minute', 60]]
  const parts: string[] = []
  let remaining = totalSeconds

  for (const [label, seconds] of units) {
    const amount = Math.floor(remaining / seconds)
    remaining -= amount * seconds
    if (amount > 0) parts.push(`${amount} ${label}${amount === 1 ? '' : 's'}`)
    if (parts.length === 2) break
  }
  return parts.length > 0 ? parts.join(', ') : 'less than a minute'
}

export function formatPercent(ratio: number): string {
  return `${Math.round(ratio * 100)}%`
}

export function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en', { year: 'numeric', month: 'short', day: 'numeric' })
}

/** "just now", "5 minutes ago", "3 hours ago", "2 days ago". */
export function formatRelative(iso: string, now: Date = new Date()): string {
  const seconds = Math.max(0, Math.round((now.getTime() - new Date(iso).getTime()) / 1000))
  if (seconds < 60) return 'just now'
  const units: [label: string, seconds: number][] = [['day', 86400], ['hour', 3600], ['minute', 60]]
  for (const [label, size] of units) {
    const amount = Math.floor(seconds / size)
    if (amount > 0) return `${amount} ${label}${amount === 1 ? '' : 's'} ago`
  }
  return 'just now'
}
