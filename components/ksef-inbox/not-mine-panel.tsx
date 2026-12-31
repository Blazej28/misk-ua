'use client'

import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { CheckCircle2, CircleHelp, Copy, FileX2, Mail } from 'lucide-react'
import { APP_LOCALE } from '@/lib/country'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  abuseJustification,
  canReportNotMine,
  isNotMineReason,
  notMineReasonLabel,
  sellerLetter,
  type NotMineReason,
} from '@/lib/ksef/not-mine-core'
import { NotMineDialog, postNotMine } from './not-mine-dialog'

export interface NotMineMeta {
  id: string
  ksef_number: string
  invoice_number: string
  issue_date: string | null
  seller_nip: string | null
  seller_name?: string | null
  gross_amount?: number | string | null
  currency?: string | null
  subject_type?: string | null
  origin?: string | null
  review_status?: string | null
  own_check?: string | null
  not_mine_at?: string | null
  not_mine_by_name?: string | null
  not_mine_reason?: string | null
  not_mine_note?: string | null
  not_mine_confirmed_at?: string | null
  not_mine_confirmed_by_name?: string | null
  not_mine_seller_notified_at?: string | null
  not_mine_ksef_reported_at?: string | null
}

interface Info {
  can_confirm: boolean
  has_accountant: boolean
  company: { name: string; nip: string | null }
}

const day = (v: string) => new Date(v).toLocaleDateString(APP_LOCALE)

async function copy(text: string, what: string) {
  try {
    await navigator.clipboard.writeText(text)
    toast.success(`Skopiowano: ${what}`)
  } catch {
    toast.error('Nie udało się skopiować – zaznacz tekst i użyj Ctrl+C')
  }
}

/**
 * Karta faktury zakupowej z KSeF: przycisk „To nie moja faktura”, pytanie „Czy to zakup firmy?” (płatności nie ma na
 * koncie firmy), a po zgłoszeniu – potwierdzenie księgowej i kroki: pismo do sprzedawcy, zgłoszenie nadużycia w KSeF.
 */
export function NotMinePanel({
  meta,
  sellerEmail,
  onChange,
}: {
  meta: NotMineMeta
  sellerEmail?: string | null
  onChange: () => void
}) {
  const [info, setInfo] = useState<Info | null>(null)
  const [dialog, setDialog] = useState<NotMineReason | 'open' | null>(null)
  const [busy, setBusy] = useState(false)
  const allowed = canReportNotMine(meta)

  useEffect(() => {
    if (!allowed || !meta.not_mine_at) return
    let off = false
    fetch(`/api/ksef/inbox/${meta.id}/not-mine`, { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then(d => !off && setInfo(d))
      .catch(() => null)
    return () => {
      off = true
    }
  }, [allowed, meta.id, meta.not_mine_at])

  if (!allowed) return null

  const act = async (body: Record<string, unknown>, ok?: string) => {
    setBusy(true)
    try {
      await postNotMine(meta.id, body)
      if (ok) toast.success(ok)
      onChange()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const dialogEl = (
    <NotMineDialog
      invoice={dialog ? { ...meta, seller_name: meta.seller_name ?? null } : null}
      initialReason={dialog === 'open' ? null : dialog}
      onOpenChange={o => !o && setDialog(null)}
      onDone={onChange}
    />
  )

  if (!meta.not_mine_at)
    return meta.own_check === 'ask' ? (
      <section className="mx-auto max-w-4xl space-y-2 rounded-lg border border-rose-300/70 bg-rose-50/40 p-4 text-sm dark:border-rose-500/30 dark:bg-rose-500/5 print:hidden">
        <h2 className="flex items-center gap-2 font-semibold text-rose-700 dark:text-rose-300">
          <CircleHelp className="h-4 w-4" /> Czy to zakup firmy?
        </h2>
        <p>
          Рахунок уже оплачено, але цієї оплати немає на рахунку компанії. Можливо, це приватна покупка, а документ
          виставили на компанію, бо в магазині був збережений її код.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" disabled={busy} onClick={() => act({ action: 'ours' }, 'Zapisano: to zakup firmy')}>
            Tak, to zakup firmy
          </Button>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => setDialog('private')}>
            To nie moja faktura
          </Button>
        </div>
        {dialogEl}
      </section>
    ) : (
      <div className="mx-auto flex max-w-4xl justify-end print:hidden">
        <Button size="sm" variant="outline" onClick={() => setDialog('open')}>
          <FileX2 className="mr-2 h-4 w-4 text-rose-600" /> To nie moja faktura
        </Button>
        {dialogEl}
      </div>
    )

  const reason: NotMineReason = isNotMineReason(meta.not_mine_reason) ? meta.not_mine_reason : 'unknown'
  const letter = info ? sellerLetter(meta, info.company, reason) : null
  const justification = abuseJustification(meta, meta.not_mine_note)
  const confirmed = !!meta.not_mine_confirmed_at

  return (
    <section className="mx-auto max-w-4xl space-y-4 rounded-lg border border-rose-300/70 bg-card p-4 text-sm dark:border-rose-500/30 print:hidden">
      <div className="space-y-1">
        <h2 className="flex items-center gap-2 font-semibold text-rose-700 dark:text-rose-300">
          <FileX2 className="h-4 w-4" /> Zgłoszona: to nie nasza faktura
        </h2>
        <p>
          <span className="font-medium">{notMineReasonLabel(reason)}</span>
          {meta.not_mine_note ? ` – ${meta.not_mine_note}` : ''}
        </p>
        <p className="text-xs text-muted-foreground">
          {meta.not_mine_by_name ?? 'Osoba z firmy'}, {day(meta.not_mine_at)}
        </p>
        {confirmed ? (
          <p className="flex items-center gap-1 text-emerald-700 dark:text-emerald-300">
            <CheckCircle2 className="h-4 w-4" /> Potwierdzone{' '}
            {meta.not_mine_confirmed_by_name ? `(${meta.not_mine_confirmed_by_name})` : ''}. Faktura jest poza kosztami,
            VAT i płatnościami.
          </p>
        ) : meta.review_status === 'to_clarify' ? (
          <p className="text-amber-800 dark:text-amber-300">
            {info && !info.has_accountant
              ? 'Faktura jest już zaksięgowana albo zapłacona, więc zostaje w kosztach, dopóki nie potwierdzisz zgłoszenia.'
              : 'Czeka na decyzję księgowej. Jeśli faktura jest już zaksięgowana, do tego czasu zostaje w kosztach.'}
          </p>
        ) : (
          <p className="text-muted-foreground">
            Faktura jest poza kosztami, VAT i płatnościami.
            {info?.has_accountant ? ' Czeka na potwierdzenie księgowej.' : ''}
          </p>
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        {!confirmed && info?.can_confirm && (
          <Button
            size="sm"
            disabled={busy}
            onClick={() => act({ action: 'confirm' }, 'Potwierdzone. Faktura jest poza kosztami i VAT.')}
          >
            Potwierdź: to nie faktura firmy
          </Button>
        )}
        {(!confirmed || info?.can_confirm) && (
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => act({ action: 'withdraw' }, 'Zgłoszenie cofnięte. Faktura wróciła na listę zakupów.')}
          >
            To jednak nasza faktura
          </Button>
        )}
      </div>

      <div className="space-y-2 border-t pt-3">
        <h3 className="font-medium">Napisz do sprzedawcy</h3>
        <p className="text-muted-foreground">
          Скасувати рахунок може лише продавець, надавши коригування до нуля. Коли воно надійде, позначте його так само:
          «Це не мій рахунок».
          {reason === 'private'
            ? ' Видаліть також код компанії зі свого акаунта в цьому магазині, щоб це не повторилося.'
            : ''}
        </p>
        {letter && (
          <>
            <details className="rounded-md border bg-muted/30 px-3 py-2">
              <summary className="cursor-pointer font-medium">Pokaż gotowe pismo</summary>
              <pre className="mt-2 whitespace-pre-wrap font-sans text-sm">{letter.body}</pre>
            </details>
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="outline" onClick={() => copy(letter.body, 'pismo do sprzedawcy')}>
                <Copy className="mr-2 h-4 w-4" /> Kopiuj pismo
              </Button>
              <Button size="sm" variant="outline" asChild>
                <a
                  href={`mailto:${encodeURIComponent(sellerEmail ?? '')}?subject=${encodeURIComponent(letter.subject)}&body=${encodeURIComponent(letter.body.replace(/\n/g, '\r\n'))}`}
                >
                  <Mail className="mr-2 h-4 w-4" /> Otwórz w poczcie
                </a>
              </Button>
              {!sellerEmail && (
                <span className="text-xs text-muted-foreground">Na fakturze nie ma adresu e-mail sprzedawcy.</span>
              )}
            </div>
          </>
        )}
        <label className="flex items-center gap-2">
          <Checkbox
            checked={!!meta.not_mine_seller_notified_at}
            disabled={busy}
            onCheckedChange={v => act({ action: 'step', step: 'seller', done: v === true })}
          />
          Pismo wysłane do sprzedawcy
          {meta.not_mine_seller_notified_at ? ` (${day(meta.not_mine_seller_notified_at)})` : ''}
        </label>
      </div>

      {reason === 'fraud' && (
        <div className="space-y-2 border-t pt-3">
          <h3 className="font-medium">Повідомте про шахрайство</h3>
          <p className="text-muted-foreground">
            Не оплачуйте цей рахунок. Про підозру на шахрайство повідомте поліцію (кіберполіцію), MiSK не може зробити
            це за вас. Про звичайну помилку продавця так не повідомляють.
          </p>
          <p className="rounded-md border bg-muted/30 px-3 py-2">{justification}</p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => copy(justification, 'опис')}>
              <Copy className="mr-2 h-4 w-4" /> Копіювати опис
            </Button>
          </div>
          <label className="flex items-center gap-2">
            <Checkbox
              checked={!!meta.not_mine_ksef_reported_at}
              disabled={busy}
              onCheckedChange={v => act({ action: 'step', step: 'ksef', done: v === true })}
            />
            Поліцію повідомлено
            {meta.not_mine_ksef_reported_at ? ` (${day(meta.not_mine_ksef_reported_at)})` : ''}
          </label>
        </div>
      )}
    </section>
  )
}
