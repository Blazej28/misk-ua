'use client'

import { checkPesel } from '@/lib/hr/pesel'

/** Podpowiedź pod polem PESEL: ostrzeżenie przy błędnym numerze, informacja gdy data z PESEL różni się od wpisanej. */
export function PeselHint({ pesel, birthDate }: { pesel?: string | null; birthDate?: string | null }) {
  const check = checkPesel(pesel)
  if (check.status === 'empty') return null
  if (check.status === 'incomplete') {
    return <p className="text-xs text-muted-foreground">{check.message}</p>
  }
  if (check.status === 'invalid') {
    return (
      <p role="alert" className="text-xs font-medium text-amber-700 dark:text-amber-400">
        ⚠ {check.message}
      </p>
    )
  }
  const current = (birthDate ?? '').slice(0, 10)
  if (current && current !== check.birthDate) {
    return (
      <p className="text-xs text-amber-700 dark:text-amber-400">
        ⚠ Data urodzenia z PESEL to {check.birthDate}, a w polu jest {current}.
      </p>
    )
  }
  return <p className="text-xs text-muted-foreground">Data urodzenia wpisana z PESEL: {check.birthDate}.</p>
}
