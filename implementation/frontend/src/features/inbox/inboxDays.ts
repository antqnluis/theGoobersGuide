import type { ActivityItem } from './inboxTypes'

/** "Today", "Yesterday", or a short date, by the viewer's calendar day. */
export function dayLabel(iso: string, now: Date = new Date()) {
  const date = new Date(iso)
  const startOf = (value: Date) =>
    new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime()
  const days = Math.round((startOf(now) - startOf(date)) / 86_400_000)
  if (days <= 0) return 'Today'
  if (days === 1) return 'Yesterday'
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    ...(date.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }),
  })
}

export function groupByDay(items: ActivityItem[], now: Date = new Date()) {
  const groups: { label: string; items: ActivityItem[] }[] = []
  for (const item of items) {
    const label = dayLabel(item.created_at, now)
    const last = groups.at(-1)
    if (last?.label === label) last.items.push(item)
    else groups.push({ label, items: [item] })
  }
  return groups
}
