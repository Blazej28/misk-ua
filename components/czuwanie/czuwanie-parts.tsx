'use client'

import Image from 'next/image'
import { useState } from 'react'
import { toast } from 'sonner'
import { Loader2, Send } from 'lucide-react'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { APP_LOCALE } from '@/lib/country'
import { askClientText, type CzuwanieAlert } from '@/lib/czuwanie/core'
import { monthLabelPl } from '@/lib/ksef/booking-month'
import { miskaImageSrc, useChristmasSeason } from '@/lib/swieta'
import { cn } from '@/lib/utils'

export async function postCzuwanie(payload: Record<string, unknown>) {
  try {
    const r = await fetch('/api/czuwanie', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
    const d = await r.json().catch(() => ({}))
    if (r.ok) return d as { emails?: number }
    toast.error(d.error ?? 'Nie udało się')
  } catch {
    toast.error('Brak połączenia, spróbuj ponownie')
  }
  return null
}

export function MiskaFace() {
  const xmas = useChristmasSeason()
  return (
    <span className="relative h-11 w-11 shrink-0 overflow-hidden rounded-full bg-primary/10 ring-2 ring-primary/15">
      <Image src={miskaImageSrc('miska-avatar.webp', xmas)} alt="" fill sizes="44px" className="object-cover" />
    </span>
  )
}

const shortMonth = (m: string) =>
  new Date(`${m}-15T12:00:00Z`).toLocaleDateString(APP_LOCALE, { month: 'short', timeZone: 'UTC' })

/** Pasek miesięcy: ile faktur było w każdym, a ostatni (sprawdzany) z przerwaną ramką, gdy ich brakuje. */
export function MonthStrip({ alert: a }: { alert: CzuwanieAlert }) {
  return (
    <span className="flex gap-1" aria-hidden>
      {a.history.map((h, i) => {
        const now = i === a.history.length - 1
        return (
          <span key={h.month} className="flex w-8 flex-col items-center gap-0.5">
            <span
              className={cn(
                'flex h-6 w-full items-center justify-center rounded-md text-xs font-semibold tabular-nums',
                now
                  ? 'border border-dashed border-amber-500 text-amber-800 dark:text-amber-300'
                  : h.count
                    ? 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-300'
                    : 'bg-muted text-muted-foreground',
              )}
            >
              {h.count}
            </span>
            <span className="text-[11px] leading-none text-muted-foreground">{shortMonth(h.month)}</span>
          </span>
        )
      })}
    </span>
  )
}

/** „Zapytaj klienta”: najpierw podgląd wiadomości, dopiero potem wysyłka (Wiadomości i e-mail). */
export function AskClientButton({
  companyId,
  companyName,
  month,
  alerts,
  variant = 'default',
}: {
  companyId: string
  companyName?: string
  month: string
  alerts: CzuwanieAlert[]
  variant?: 'default' | 'outline'
}) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [sent, setSent] = useState(false)
  const text = askClientText(alerts, monthLabelPl(`${month}-01`))

  const send = async () => {
    setBusy(true)
    const ok = await postCzuwanie({ action: 'ask', company_id: companyId, month })
    setBusy(false)
    if (!ok) return
    setOpen(false)
    setSent(true)
    toast.success(ok.emails ? 'Wysłane w Wiadomościach i e-mailem' : 'Wysłane w Wiadomościach')
  }

  return (
    <AlertDialog open={open} onOpenChange={v => !busy && setOpen(v)}>
      <AlertDialogTrigger asChild>
        <Button size="sm" variant={variant} disabled={sent}>
          <Send /> {sent ? 'Wysłane' : 'Zapytaj klienta'}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Wysłać to pytanie?</AlertDialogTitle>
          <AlertDialogDescription>
            {companyName ?? 'Klient'} dostanie je w Wiadomościach i e-mailem.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <div className="max-h-[50vh] overflow-y-auto rounded-lg bg-muted/60 p-3 text-sm" data-no-i18n>
          <p className="mb-2 font-medium">{text.subject}</p>
          <p className="whitespace-pre-line">{text.body}</p>
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Anuluj</AlertDialogCancel>
          <AlertDialogAction
            disabled={busy}
            onClick={e => {
              e.preventDefault()
              void send()
            }}
          >
            {busy ? <Loader2 className="animate-spin" /> : <Send />} Wyślij
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
