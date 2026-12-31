'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Check, CheckCircle2, ChevronDown, Copy, Loader2, Undo2 } from 'lucide-react'
import { toast } from 'sonner'
import { PersonOverlapBanner } from '@/components/hr/person-overlaps'
import { AccountChangeNotice, AccountNotCheckedNotice } from '@/components/invoicing/account-change-notice'
import { NbuQr } from '@/components/invoicing/nbu-qr'
import { Button } from '@/components/ui/button'
import { DocThumb } from '@/components/documents/doc-thumb'
import { APP_LOCALE } from '@/lib/country'
import { accountTail } from '@/lib/bank/account-change'
import { copyFields, type NoQrReason } from '@/lib/invoicing/to-pay-core'
import type { KsefImportedInvoice } from '@/lib/types'
import { cn } from '@/lib/utils'

export type ToPayInvoice = Pick<
  KsefImportedInvoice,
  | 'id'
  | 'company_id'
  | 'invoice_number'
  | 'ksef_number'
  | 'origin'
  | 'seller_name'
  | 'seller_nip'
  | 'gross_amount'
  | 'vat_amount'
  | 'paid_amount'
  | 'currency'
  | 'payment_status'
  | 'pay_requested_by_name'
  | 'pay_request_note'
> & {
  issue_date: string | null
  due_date: string | null
  remaining: number
  ksef: string | null
  account: string | null
  manyAccounts: boolean
  qr: string | null
  noQr: NoQrReason | null
  lines: string[]
  overdue: boolean
  newAccount: string[] | null
  /** Nie udało się odczytać historii rachunków dostawcy */
  accountUnchecked?: boolean
  waiting: 'approval' | 'clarify' | null
  photo: { name: string; mime: string; fileUrl: string } | null
}

export const payMoney = (v: number, currency = 'UAH') => v.toLocaleString(APP_LOCALE, { style: 'currency', currency })
export const payDate = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(APP_LOCALE)

export function dueLabel(due: string | null, today: string): string {
  if (!due) return 'bez terminu'
  const d = Math.round((Date.parse(due) - Date.parse(today)) / 86_400_000)
  if (d < 0) return d === -1 ? '1 dzień po terminie' : `${-d} dni po terminie`
  if (d === 0) return 'dziś'
  return d === 1 ? 'jutro' : `za ${d} dni`
}

const NO_QR: Record<NoQrReason, { title: string; text: string }> = {
  loading: {
    title: 'Немає файлу рахунку з реквізитами',
    text: 'Код QR зʼявиться, коли програма прочитає номер рахунку в банку. Перевірте реквізити в документі.',
  },
  no_account: {
    title: 'У рахунку немає IBAN',
    text: 'Без номера рахунку в банку код QR створити не можна. Перевірте IBAN у документі або запитайте продавця.',
  },
  no_code: {
    title: 'Немає коду отримувача',
    text: 'Код QR банків потребує коду ЄДРПОУ або РНОКПП отримувача. Скопіюйте реквізити нижче.',
  },
  currency: {
    title: 'Рахунок в іноземній валюті',
    text: 'Код QR банків працює лише для гривні. Скопіюйте реквізити нижче.',
  },
  foreign_account: {
    title: 'Закордонний номер рахунку',
    text: 'Код QR банків працює лише для українських рахунків (IBAN UA). Скопіюйте реквізити нижче.',
  },
  factor: {
    title: 'Оплата факторинговій компанії',
    text: 'У рахунку вказано IBAN фактора, а не продавця. Перевірте реквізити в документі й зробіть переказ на рахунок нижче.',
  },
}

function PayQr({ payload, label }: { payload: string; label: string }) {
  const [src, setSrc] = useState<string | null>(null)
  useEffect(() => {
    let off = false
    import('qrcode')
      .then(m => m.default.toDataURL(payload, { margin: 4, width: 720, errorCorrectionLevel: 'M' }))
      .then(s => !off && setSrc(s))
      .catch(() => undefined)
    return () => {
      off = true
    }
  }, [payload])
  // Białe tło i stały rozmiar także w ciemnym motywie – inaczej aparat nie czyta kodu
  return (
    <div className="mx-auto flex aspect-square w-full max-w-[300px] items-center justify-center rounded-lg bg-white">
      {src ? (
        <span role="img" aria-label={label}>
          <NbuQr src={src} size={280} />
        </span>
      ) : (
        <Loader2 className="h-6 w-6 animate-spin text-neutral-500" />
      )}
    </div>
  )
}

/** Miniaturka: zdjęcie / PDF dokumentu, a dla faktury z KSeF (to plik XML, bez obrazka) – mała kartka z jej danymi. */
function InvoiceThumb({ inv }: { inv: ToPayInvoice }) {
  if (inv.photo) return <DocThumb doc={inv.photo} width={220} className="h-full w-full rounded-none border-0" />
  return (
    <span className="flex h-full w-full flex-col gap-1 overflow-hidden bg-white p-2 text-left text-[8px] leading-tight text-neutral-700">
      <span className="line-clamp-2 font-bold text-neutral-900">{inv.seller_name}</span>
      <span className="break-all">Faktura {inv.invoice_number}</span>
      <span className="my-0.5 h-px shrink-0 bg-neutral-300" />
      {inv.lines.map((l, i) => (
        <span key={i} className="truncate">
          {i + 1}. {l}
        </span>
      ))}
    </span>
  )
}

/** Dane przelewu z przyciskiem „Kopiuj” przy każdym polu; konto dopiero po potwierdzeniu, gdy jest inne niż dotychczas. */
function CopyRows({ inv, hideAccount }: { inv: ToPayInvoice; hideAccount: boolean }) {
  const [copied, setCopied] = useState<string | null>(null)
  const copy = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(key)
      setTimeout(() => setCopied(c => (c === key ? null : c)), 2000)
    } catch {
      toast.error('Nie udało się skopiować – zaznacz tekst i skopiuj ręcznie')
    }
  }
  return (
    <div className="space-y-2">
      <PersonOverlapBanner companyId={inv.company_id} invoiceId={inv.id} pay />
      <dl className="divide-y rounded-lg border">
        {copyFields(inv, inv)
          .filter(f => !(hideAccount && f.key === 'account'))
          .map(f => (
            <div key={f.key} className="flex items-center justify-between gap-2 px-3 py-2">
              <div className="min-w-0">
                <dt className="text-xs text-muted-foreground">{f.label}</dt>
                <dd className="break-all text-sm font-medium">
                  {f.key === 'account'
                    ? f.value.replace(/^(\d{2})(\d{24})$/, (_, a, b) => `${a} ${b.match(/.{4}/g).join(' ')}`)
                    : f.value}
                </dd>
              </div>
              <Button
                size="sm"
                variant="outline"
                className="shrink-0"
                aria-label={`Kopiuj: ${f.label}`}
                onClick={() => void copy(f.key, f.value)}
              >
                {copied === f.key ? <Check className="mr-1.5 h-4 w-4" /> : <Copy className="mr-1.5 h-4 w-4" />}
                {copied === f.key ? 'Skopiowano' : 'Kopiuj'}
              </Button>
            </div>
          ))}
      </dl>
    </div>
  )
}

/** Jedna faktura do zapłacenia: miniaturka z terminem, kwota, a pod nią duży kod QR przelewu. */
export function ToPayCard({
  inv,
  today,
  canEdit,
  busy,
  onPaid,
  onRemove,
}: {
  inv: ToPayInvoice
  today: string
  canEdit: boolean
  busy: boolean
  onPaid: () => void
  onRemove: () => void
}) {
  const [trusted, setTrusted] = useState(false)
  const href = `/ksef/${inv.id}?from=invoices&back=${encodeURIComponent('/invoices/do-zaplacenia')}`
  const soon = !inv.overdue && !!inv.due_date && Date.parse(inv.due_date) - Date.parse(today) <= 3 * 86_400_000
  const tone = inv.overdue ? 'bg-red-700' : soon ? 'bg-amber-700' : 'bg-neutral-800'
  const number = inv.invoice_number || 'bez numeru'
  const hold = !!inv.newAccount && !trusted
  const none = inv.noQr ? NO_QR[inv.noQr] : null
  // Bez kodu QR dane są widoczne od razu, przy kodzie – po kliknięciu „Dane do przelewu”
  const [open, setOpen] = useState(false)
  const rows = inv.noQr !== 'loading' && (!inv.qr || open)

  return (
    <article className="flex flex-col gap-4 rounded-xl border bg-card p-4 shadow-sm" aria-label={`Faktura ${number}`}>
      <div className="flex gap-3">
        <Link
          href={href}
          aria-label={`Otwórz fakturę ${number}`}
          className="relative block h-36 w-28 shrink-0 overflow-hidden rounded-md border bg-white shadow-sm hover:ring-2 hover:ring-primary"
        >
          <InvoiceThumb inv={inv} />
          <span className={cn('absolute inset-x-0 bottom-0 px-1 py-1 text-center text-white', tone)}>
            <span className="block text-[10px] leading-tight">termin</span>
            <span className="block text-sm font-bold leading-tight">
              {inv.due_date ? payDate(inv.due_date) : 'brak'}
            </span>
          </span>
        </Link>
        <div className="min-w-0 flex-1 space-y-1">
          <p className="line-clamp-2 font-semibold leading-snug">{inv.seller_name}</p>
          <p className="break-all text-sm text-muted-foreground">{number}</p>
          <p className="text-xl font-bold">{payMoney(inv.remaining, inv.currency || 'UAH')}</p>
          <p
            className={cn(
              'text-sm font-medium',
              inv.overdue
                ? 'text-red-700 dark:text-red-400'
                : soon
                  ? 'text-amber-700 dark:text-amber-400'
                  : 'text-muted-foreground',
            )}
          >
            {dueLabel(inv.due_date, today)}
          </p>
          {inv.payment_status === 'partial' && (
            <p className="text-xs text-muted-foreground">Reszta: część faktury jest już zapłacona</p>
          )}
          {inv.pay_requested_by_name && (
            <p className="text-xs text-muted-foreground">Do zapłaty dodał(a): {inv.pay_requested_by_name}</p>
          )}
          {inv.pay_request_note && <p className="text-xs">Uwaga: {inv.pay_request_note}</p>}
        </div>
      </div>

      {inv.waiting && (
        <p className="rounded-md border border-amber-500/40 bg-amber-500/10 p-2 text-xs">
          {inv.waiting === 'approval'
            ? 'Ta faktura czeka jeszcze na akceptację w firmie.'
            : 'Ta faktura ma status „Do wyjaśnienia”. Sprawdź ją przed zapłatą.'}
        </p>
      )}
      {inv.newAccount && (
        <AccountChangeNotice account={accountTail(inv.account ?? '')} previous={inv.newAccount.map(accountTail)}>
          {hold && (
            <Button size="sm" variant="outline" onClick={() => setTrusted(true)}>
              {inv.qr ? 'Konto potwierdzone, pokaż kod' : 'Konto potwierdzone, pokaż numer'}
            </Button>
          )}
        </AccountChangeNotice>
      )}
      {inv.accountUnchecked && <AccountNotCheckedNotice />}

      <div className="flex flex-1 flex-col justify-center">
        {inv.qr && !hold && (
          <div className="space-y-2 text-center">
            <PayQr payload={inv.qr} label={`Kod QR przelewu za fakturę ${number}`} />
            <p className="break-all text-xs text-muted-foreground">Призначення платежу: Рахунок {number}</p>
            {inv.manyAccounts && (
              <p className="text-xs text-muted-foreground">
                Faktura podaje kilka kont. Kod jest na konto {accountTail(inv.account ?? '')}.
              </p>
            )}
          </div>
        )}
        {none && (
          <div className="space-y-1 rounded-lg border border-amber-500/40 bg-amber-500/10 p-4 text-center">
            <p className="font-medium">{none.title}</p>
            <p className="text-sm">{none.text}</p>
          </div>
        )}
      </div>

      {rows && <CopyRows inv={inv} hideAccount={hold} />}

      <div className="grid gap-2">
        {canEdit && (
          <Button size="lg" className="h-12 text-base" onClick={onPaid} disabled={busy}>
            {busy ? <Loader2 className="mr-2 h-5 w-5 animate-spin" /> : <CheckCircle2 className="mr-2 h-5 w-5" />}
            Zapłacono
          </Button>
        )}
        <div className="flex flex-wrap gap-2">
          {inv.qr && (
            <Button variant="outline" className="flex-1" aria-expanded={open} onClick={() => setOpen(o => !o)}>
              <ChevronDown className={cn('mr-2 h-4 w-4 transition-transform', open && 'rotate-180')} />
              {open ? 'Ukryj dane' : 'Dane do przelewu'}
            </Button>
          )}
          {canEdit && (
            <Button variant="ghost" className="flex-1 text-muted-foreground" onClick={onRemove} disabled={busy}>
              <Undo2 className="mr-2 h-4 w-4" /> Usuń z listy
            </Button>
          )}
        </div>
      </div>
    </article>
  )
}
