'use client'

import { useEffect, useState } from 'react'
import { Loader2, MailCheck } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'

/** Okno „Wpisz kod z e-maila” (rejestracja, wejście właściciela do firmy). Kod: 6 cyfr, ważny 15 minut. */
export function EmailCodeDialog({
  open,
  email,
  error,
  busy,
  submitLabel = 'Potwierdź i załóż konto',
  onSubmit,
  onResend,
  onClose,
}: {
  open: boolean
  email: string
  error: string | null
  busy: boolean
  submitLabel?: string
  onSubmit: (code: string) => void
  onResend: () => void
  onClose: () => void
}) {
  const [code, setCode] = useState('')
  useEffect(() => {
    if (open) setCode('')
  }, [open])
  const clean = code.replace(/\D/g, '').slice(0, 6)
  return (
    <Dialog open={open} onOpenChange={v => !v && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <div className="mb-1 flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <MailCheck className="h-5 w-5" />
          </div>
          <DialogTitle>Potwierdź adres e-mail</DialogTitle>
          <DialogDescription>
            Wysłaliśmy 6-cyfrowy kod na <strong className="text-foreground">{email}</strong>. Wpisz go poniżej (kod jest
            ważny 15 minut).
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={e => {
            e.preventDefault()
            // W React zdarzenie z okna (portal) dochodzi też do formularza, w którym okno leży – wysłałoby nowy kod
            e.stopPropagation()
            if (clean.length === 6) onSubmit(clean)
          }}
          className="space-y-3"
        >
          <Input
            autoFocus
            inputMode="numeric"
            autoComplete="one-time-code"
            placeholder="000000"
            value={clean}
            onChange={e => setCode(e.target.value)}
            className="h-12 text-center font-mono text-2xl tracking-[0.4em]"
            aria-label="Kod z e-maila"
          />
          {error && <p className="text-sm text-destructive">{error}</p>}
          <DialogFooter className="flex-col gap-2 sm:flex-col">
            <Button type="submit" disabled={busy || clean.length !== 6} className="w-full">
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {submitLabel}
            </Button>
            <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={onResend}>
              Wyślij kod ponownie
            </Button>
          </DialogFooter>
        </form>
        <p className="text-xs text-muted-foreground">Nie widzisz wiadomości? Sprawdź folder Spam albo Oferty.</p>
      </DialogContent>
    </Dialog>
  )
}
