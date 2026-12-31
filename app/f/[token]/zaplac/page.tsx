import { NbuQr } from '@/components/invoicing/nbu-qr'
import type { Metadata } from 'next'
import QRCode from 'qrcode'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { formatMoney } from '@/lib/invoicing/calc'
import { formatAccount } from '@/lib/invoicing/validators'
import {
  amountDue,
  nbuQrPayload,
  retentionHeld,
  transferTitle,
  type PaymentInvoice,
} from '@/lib/invoicing/payment-link'
import { CopyRow } from './copy-row'
import { shareLinkExpired } from '@/lib/invoicing/share-link'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Оплата рахунку',
  robots: { index: false, follow: false },
}

/**
 * Strona płatności z linku „Zapłać” na fakturze (bez logowania): kwota, dane do przelewu z przyciskami „Kopiuj”
 * i kod QR do przelewu wg zasad НБУ (aplikacja banku wypełnia przelew sama). Bez bramki płatności.
 */
export default async function PayInvoicePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const inv =
    token && token.length >= 16
      ? (
          await createServiceRoleClient()
            .from('sales_invoices')
            .select(
              'status, kind, number, ksef_number, currency, gross_total, vat_total, corrections_total, paid_amount, payment_status, retention_amount, retention_due_date, bank_account, payment_link, split_payment, due_date, seller, share_token_expires_at, issue_date',
            )
            .eq('share_token', token)
            .maybeSingle()
        ).data
      : null

  if (!inv || inv.status !== 'issued' || shareLinkExpired(inv)) {
    return (
      <Shell>
        <p className="text-center text-neutral-600">Посилання недійсне або його термін минув.</p>
      </Shell>
    )
  }

  const p = inv as PaymentInvoice & { due_date?: string | null }
  const due = amountDue(p)
  const currency = String(p.currency ?? 'UAH')
  const seller = p.seller ?? {}
  const invoiceUrl = `/f/${encodeURIComponent(token)}`
  const qrText = due > 0 ? nbuQrPayload(p) : null
  const qr = qrText
    ? await QRCode.toDataURL(qrText, { margin: 1, width: 480, errorCorrectionLevel: 'M' }).catch(() => null)
    : null
  const title = transferTitle(p)
  const held = retentionHeld(p)
  const amountPlain = due.toFixed(2).replace('.', ',')

  return (
    <Shell>
      <p className="text-sm text-neutral-500">{seller.name}</p>
      <h1 className="text-xl font-bold">Рахунок {p.number}</h1>

      {due <= 0 ? (
        <div className="mt-6 rounded-lg bg-green-50 p-4 text-center text-green-800">
          Цей рахунок уже оплачено. Дякуємо!
        </div>
      ) : !p.bank_account ? (
        <div className="mt-6 rounded-lg bg-amber-50 p-4 text-amber-900">
          До сплати: <b>{formatMoney(due, currency)}</b>. У рахунку немає номера рахунку в банку: зверніться до
          продавця.
        </div>
      ) : (
        <>
          <div className="mt-5 rounded-lg bg-neutral-50 p-4 text-center">
            <p className="text-sm text-neutral-500">До сплати</p>
            <p className="text-3xl font-bold">{formatMoney(due, currency)}</p>
            {held > 0 && <HeldNote held={held} currency={currency} date={p.retention_due_date} />}
            {p.due_date && <p className="mt-1 text-sm text-neutral-600">Сплатити до: {p.due_date}</p>}
          </div>

          {qr && (
            <div className="mt-5 flex flex-col items-center gap-2 text-center">
              <NbuQr src={qr} size={240} />
              <p className="max-w-sm text-sm text-neutral-600">
                Відскануйте код у застосунку свого банку: отримувач, рахунок, сума та призначення заповняться самі.
              </p>
              <a href={qrText!} className="text-sm font-medium text-blue-700 underline">
                Відкрити в застосунку банку
              </a>
            </div>
          )}

          <div className="mt-5">
            <p className="mb-1 text-sm font-semibold">Реквізити для переказу</p>
            <CopyRow label="Отримувач" value={seller.name ?? ''} />
            <CopyRow
              label="Рахунок (IBAN)"
              value={formatAccount(p.bank_account)}
              copyValue={String(p.bank_account).replace(/\s+/g, '')}
              mono
            />
            {seller.nip && <CopyRow label="Код ЄДРПОУ / РНОКПП" value={String(seller.nip)} mono />}
            <CopyRow label="Сума" value={formatMoney(due, currency)} copyValue={amountPlain} />
            <CopyRow label="Призначення платежу" value={title} />
          </div>
        </>
      )}

      <a href={invoiceUrl} className="mt-6 block text-center text-sm font-medium text-blue-700 underline">
        Переглянути рахунок
      </a>
    </Shell>
  )
}

/** Kaucja zatrzymana przez klienta: ile i do kiedy, żeby kwota na stronie zgadzała się z fakturą. */
function HeldNote({ held, currency, date }: { held: number; currency: string; date?: string | null }) {
  return (
    <p className="mt-1 text-sm">
      Без гарантійного утримання {formatMoney(held, currency)}
      {date ? `, яке сплачується після ${date}` : ''}.
    </p>
  )
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-neutral-100 px-4 py-8 text-neutral-900">
      <div className="mx-auto max-w-md rounded-xl bg-white p-6 shadow-sm">{children}</div>
      <p className="mt-4 text-center text-xs text-neutral-400">MiSK</p>
    </div>
  )
}
