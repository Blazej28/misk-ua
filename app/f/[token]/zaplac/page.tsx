import type { Metadata } from 'next'
import QRCode from 'qrcode'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { formatMoney } from '@/lib/invoicing/calc'
import { formatAccount } from '@/lib/invoicing/validators'
import { amountDue, transferTitle, zbpQrPayload, type PaymentInvoice } from '@/lib/invoicing/payment-link'
import { CopyRow } from './copy-row'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Zapłać za fakturę',
  robots: { index: false, follow: false },
}

/**
 * Strona płatności z linku „Zapłać” na fakturze (bez logowania): kwota, dane do przelewu z przyciskami „Kopiuj”
 * i kod QR do przelewu w standardzie ZBP (aplikacja banku wypełnia przelew sama). Bez bramki płatności.
 */
export default async function PayInvoicePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const inv =
    token && token.length >= 16
      ? (
          await createServiceRoleClient()
            .from('sales_invoices')
            .select('status, kind, number, ksef_number, currency, gross_total, paid_amount, payment_status, bank_account, payment_link, split_payment, due_date, seller')
            .eq('share_token', token)
            .maybeSingle()
        ).data
      : null

  if (!inv || inv.status !== 'issued') {
    return <Shell><p className="text-center text-neutral-600">Link wygasł albo jest nieprawidłowy.</p></Shell>
  }

  const p = inv as PaymentInvoice & { split_payment?: boolean; due_date?: string | null }
  const due = amountDue(p)
  const currency = String(p.currency ?? 'PLN')
  const seller = p.seller ?? {}
  const invoiceUrl = `/f/${encodeURIComponent(token)}`
  const qrText = due > 0 ? zbpQrPayload(p) : null
  const qr = qrText ? await QRCode.toDataURL(qrText, { margin: 1, width: 220, errorCorrectionLevel: 'M' }).catch(() => null) : null
  const title = transferTitle(p)
  const amountPlain = due.toFixed(2).replace('.', ',')

  return (
    <Shell>
      <p className="text-sm text-neutral-500">{seller.name}</p>
      <h1 className="text-xl font-bold">Faktura {p.number}</h1>

      {due <= 0 ? (
        <div className="mt-6 rounded-lg bg-green-50 p-4 text-center text-green-800">Ta faktura jest już zapłacona. Dziękujemy!</div>
      ) : !p.bank_account ? (
        <div className="mt-6 rounded-lg bg-amber-50 p-4 text-amber-900">
          Do zapłaty: <b>{formatMoney(due, currency)}</b>. Na fakturze nie ma numeru konta – skontaktuj się ze sprzedawcą.
        </div>
      ) : (
        <>
          <div className="mt-5 rounded-lg bg-neutral-50 p-4 text-center">
            <p className="text-sm text-neutral-500">Do zapłaty</p>
            <p className="text-3xl font-bold">{formatMoney(due, currency)}</p>
            {p.due_date && <p className="mt-1 text-sm text-neutral-600">Termin płatności: {p.due_date}</p>}
          </div>

          {qr && (
            <div className="mt-5 flex flex-col items-center gap-2 text-center">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={qr} alt="Kod QR do przelewu" width={220} height={220} />
              <p className="max-w-sm text-sm text-neutral-600">
                Otwórz aplikację swojego banku, wybierz płatność kodem QR i zeskanuj kod – odbiorca, konto
                {Math.round(due * 100) <= 999_999 ? ', kwota' : ''} i tytuł wypełnią się same.
                {Math.round(due * 100) > 999_999 && ' Kwotę wpisz ręcznie (kod QR banków mieści kwoty do 9 999,99 zł).'}
              </p>
            </div>
          )}

          <div className="mt-5">
            <p className="mb-1 text-sm font-semibold">Dane do przelewu</p>
            <CopyRow label="Odbiorca" value={seller.name ?? ''} />
            <CopyRow label="Numer konta" value={formatAccount(p.bank_account)} copyValue={String(p.bank_account).replace(/\s+/g, '')} mono />
            <CopyRow label="Kwota" value={formatMoney(due, currency)} copyValue={amountPlain} />
            <CopyRow label="Tytuł przelewu" value={title} />
          </div>

          {p.split_payment && (
            <p className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
              Faktura objęta mechanizmem podzielonej płatności: zapłać przelewem MPP (komunikat VAT) w aplikacji banku.
            </p>
          )}
        </>
      )}

      <a href={invoiceUrl} className="mt-6 block text-center text-sm font-medium text-blue-700 underline">
        Zobacz fakturę
      </a>
    </Shell>
  )
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-neutral-100 px-4 py-8 text-neutral-900">
      <div className="mx-auto max-w-md rounded-xl bg-white p-6 shadow-sm">{children}</div>
      <p className="mt-4 text-center text-xs text-neutral-400">MiSK – Moja Interaktywna Super Księgowa · mojasuperksiegowa.pl</p>
    </div>
  )
}
