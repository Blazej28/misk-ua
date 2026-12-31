import type { ReactNode } from 'react'
import { AlertTriangle } from 'lucide-react'

/** Ostrzeżenie „zmieniliśmy numer konta”: rachunek z faktury inny niż te, na które firma już płaciła dostawcy. */
export function AccountChangeNotice({
  account,
  previous,
  children,
}: {
  /** Końcówki numerów (accountTail) */
  account: string
  previous: string[]
  children?: ReactNode
}) {
  return (
    <div className="space-y-2 rounded-md border border-red-500/50 bg-red-500/10 p-3 text-sm">
      <p className="flex items-start gap-2 font-medium">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
        Inny numer konta niż dotychczas
      </p>
      <p className="text-xs">
        Na fakturze jest konto {account}, a wcześniej płaciliście temu dostawcy na {previous.join(', ')}. Zadzwoń do
        dostawcy pod znany Ci numer i potwierdź zmianę.
      </p>
      {children}
    </div>
  )
}

/** Historia płatności się nie odczytała: brak ostrzeżenia nie znaczy, że rachunek jest znany. */
export function AccountNotCheckedNotice() {
  return (
    <p className="rounded-md border border-amber-500/40 bg-amber-500/10 p-2.5 text-xs">
      Nie udało się sprawdzić, czy płaciliście już na to konto. Przed zapłatą porównaj numer z poprzednim przelewem do
      tego dostawcy.
    </p>
  )
}
