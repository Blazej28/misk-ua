import { APP_TIME_ZONE } from '@/lib/country'

/** Data końca umowy: czerwona, gdy wygasła albo zostało ≤ 7 dni, pomarańczowa przy ≤ 30 dniach. */
export function ContractEnd({ end }: { end: string | null }) {
  if (!end) return <span className="text-muted-foreground">bezterminowo</span>
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: APP_TIME_ZONE }).format(new Date())
  const days = Math.round((Date.parse(end + 'T12:00:00Z') - Date.parse(today + 'T12:00:00Z')) / 86_400_000)
  const cls =
    days < 0 || days <= 7
      ? 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200'
      : days <= 30
        ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200'
        : ''
  const label = end.split('-').reverse().join('.')
  if (!cls) return <span>{label}</span>
  return (
    <span className={`whitespace-nowrap rounded px-1.5 py-0.5 text-sm ${cls}`}>
      {label} · {days < 0 ? 'wygasła' : days === 0 ? 'dziś' : `${days} dni`}
    </span>
  )
}
