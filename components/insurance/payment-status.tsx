import { Badge } from '@/components/ui/badge'
import { daysUntil, todayInPoland } from '@/lib/insurance/status'
import type { InsurancePolicy } from '@/lib/types'

const pl = (iso: string) => iso.split('-').reverse().join('.')

/** Status brakującego potwierdzenia płatności: termin 7 dni („dołączę później”) albo zwykły brak. */
export function PaymentStatus({ policy }: { policy: Pick<InsurancePolicy, 'payment_due_date'> }) {
  const due = policy.payment_due_date
  if (!due) return <Badge variant="destructive">Brak potwierdzenia płatności</Badge>
  const days = daysUntil(due, todayInPoland())
  if (days < 0) {
    return (
      <Badge variant="destructive" className="whitespace-normal">
        Minął termin potwierdzenia płatności ({pl(due)})
      </Badge>
    )
  }
  const left = days === 0 ? 'dziś ostatni dzień' : days === 1 ? 'został 1 dzień' : `zostało ${days} dni`
  return (
    <Badge variant="outline" className="whitespace-normal border-amber-400 bg-amber-50 text-amber-800">
      Potwierdzenie płatności do {pl(due)} ({left})
    </Badge>
  )
}
