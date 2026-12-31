'use client'

import { useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { CLOSE_REASON_MIN } from '@/lib/closing/steps-core'

export interface CloseBlocker {
  key: string
  label: string
  detail: string
}

/**
 * Potwierdzenie „Zamknij miesiąc” / „Otwórz ponownie”. Gdy serwer odpowie, że nie wszystkie kroki są zrobione,
 * okno pokazuje ich listę i prosi o powód zamknięcia mimo to.
 */
export function CloseMonthDialog({
  action,
  month,
  busy,
  blockers,
  onCancel,
  onConfirm,
}: {
  action: 'close' | 'reopen' | null
  month: string
  busy: boolean
  blockers: CloseBlocker[] | null
  onCancel: () => void
  onConfirm: (reason?: string) => void
}) {
  const [reason, setReason] = useState('')
  useEffect(() => {
    if (!action) setReason('')
  }, [action])

  const exception = action === 'close' && !!blockers?.length
  return (
    <AlertDialog open={!!action} onOpenChange={o => !o && !busy && onCancel()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {exception
              ? 'Nie wszystkie kroki są zrobione'
              : action === 'close'
                ? `Zamknąć ${month}?`
                : `Otworzyć ${month} ponownie?`}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {exception
              ? 'Dokończ poniższe kroki albo wpisz, dlaczego zamykasz miesiąc mimo to. Powód zostanie przy zamkniętym miesiącu i zobaczy go też właściciel firmy.'
              : action === 'close'
                ? 'Zapiszemy obecny wynik (VAT i dochód). Każdy nowy, zmieniony albo usunięty dokument z tego miesiąca zgłosimy Ci w powiadomieniach z kwotą zmiany VAT i podatku.'
                : 'Zmiany w dokumentach przestaną być zgłaszane, dopóki nie zamkniesz miesiąca ponownie.'}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {exception && (
          <div className="space-y-3 text-sm">
            <ul className="space-y-1.5">
              {blockers.map(b => (
                <li key={b.key}>
                  <span className="font-medium">{b.label}</span>
                  <span className="block text-xs text-muted-foreground">{b.detail}</span>
                </li>
              ))}
            </ul>
            <div className="space-y-1">
              <Label htmlFor="close-reason">Powód zamknięcia mimo braków</Label>
              <Textarea
                id="close-reason"
                value={reason}
                maxLength={500}
                rows={3}
                onChange={e => setReason(e.target.value)}
              />
            </div>
          </div>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Anuluj</AlertDialogCancel>
          <Button
            onClick={() => onConfirm(exception ? reason.trim() : undefined)}
            disabled={busy || (exception && reason.trim().length < CLOSE_REASON_MIN)}
          >
            {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            {exception ? 'Zamknij z wyjątkiem' : action === 'close' ? 'Zamknij miesiąc' : 'Otwórz ponownie'}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
