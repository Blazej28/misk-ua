import { APP_LOCALE } from '@/lib/country'
import { Badge } from '@/components/ui/badge'
import type { OilStatus } from '@/lib/vehicles/core'

const km = (n: number) => n.toLocaleString(APP_LOCALE)
const pl = (iso: string) => iso.split('-').reverse().join('.')

export function OilBadge({ oil }: { oil: OilStatus }) {
  if (oil.state === 'unknown') return <Badge variant="outline">Olej: brak danych</Badge>
  const parts: string[] = []
  if (oil.kmLeft !== null) parts.push(oil.kmLeft >= 0 ? `za ${km(oil.kmLeft)} km` : `${km(-oil.kmLeft)} km po terminie`)
  if (oil.dueDate && (oil.kmLeft === null || oil.state !== 'ok')) parts.push(`do ${pl(oil.dueDate)}`)
  const cls =
    oil.state === 'overdue'
      ? 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200'
      : oil.state === 'soon'
        ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200'
        : ''
  return (
    <Badge variant={oil.state === 'ok' ? 'outline' : 'secondary'} className={cls}>
      Olej {parts.join(', ')}
    </Badge>
  )
}

export function InspectionBadge({
  due,
  state,
  daysLeft,
}: {
  due: string | null
  state: 'ok' | 'soon' | 'overdue' | 'unknown'
  daysLeft: number | null
}) {
  if (state === 'unknown' || !due) return <Badge variant="outline">Przegląd: brak daty</Badge>
  const cls =
    state === 'overdue'
      ? 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200'
      : state === 'soon'
        ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200'
        : ''
  const text =
    state === 'overdue'
      ? `Przegląd po terminie (${pl(due)})`
      : daysLeft !== null && daysLeft <= 30
        ? `Przegląd za ${daysLeft} dni`
        : `Przegląd do ${pl(due)}`
  return (
    <Badge variant={state === 'ok' ? 'outline' : 'secondary'} className={cls}>
      {text}
    </Badge>
  )
}
