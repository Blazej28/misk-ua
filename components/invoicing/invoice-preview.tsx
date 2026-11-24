'use client'

import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { amountInWords, formatMoney } from '@/lib/invoicing/calc'
import { getVatRate } from '@/lib/invoicing/vat'
import { PAYMENT_METHODS } from '@/lib/invoicing/labels'
import { formatAccount } from '@/lib/invoicing/validators'
import { INVOICE_KIND_LABEL, type SalesInvoice, type SalesInvoiceItem } from './api'

const n2 = (v: number | string | null | undefined) =>
  new Intl.NumberFormat('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(v ?? 0))
const qty = (v: number | string) => new Intl.NumberFormat('pl-PL', { maximumFractionDigits: 6 }).format(Number(v))

function buyerId(inv: SalesInvoice): string | null {
  if (inv.buyer_id_type === 'NIP' && inv.buyer_nip) return `NIP: ${inv.buyer_nip}`
  if (inv.buyer_id_type === 'UE' && inv.buyer_tax_id) return `VAT UE: ${inv.buyer_eu_code ?? ''}${inv.buyer_tax_id}`
  if (inv.buyer_id_type === 'OTHER' && inv.buyer_tax_id) return `Nr identyfikacyjny: ${inv.buyer_tax_id}`
  return null
}

function ItemsTable({ items, currency, title }: { items: SalesInvoiceItem[]; currency: string; title?: string }) {
  return (
    <div className="mt-4">
      {title && <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-neutral-500">{title}</p>}
      <table className="w-full border-collapse text-xs">
        <thead>
          <tr className="border-b border-neutral-300 text-left text-neutral-500">
            <th className="py-1.5 pr-2">Lp.</th>
            <th className="py-1.5 pr-2">Nazwa</th>
            <th className="py-1.5 pr-2 text-right">Ilość</th>
            <th className="py-1.5 pr-2">J.m.</th>
            <th className="py-1.5 pr-2 text-right">Cena</th>
            <th className="py-1.5 pr-2 text-right">Rabat</th>
            <th className="py-1.5 pr-2 text-right">Netto</th>
            <th className="py-1.5 pr-2 text-right">VAT</th>
            <th className="py-1.5 text-right">Brutto ({currency})</th>
          </tr>
        </thead>
        <tbody>
          {items.map((it, i) => (
            <tr key={it.id ?? i} className="border-b border-neutral-200 align-top">
              <td className="py-1.5 pr-2">{i + 1}</td>
              <td className="py-1.5 pr-2">
                {it.name}
                {(it.pkwiu || it.gtu) && (
                  <span className="block text-[10px] text-neutral-500">{[it.pkwiu && `PKWiU ${it.pkwiu}`, it.gtu].filter(Boolean).join(' · ')}</span>
                )}
              </td>
              <td className="py-1.5 pr-2 text-right">{qty(it.quantity)}</td>
              <td className="py-1.5 pr-2">{it.unit}</td>
              <td className="py-1.5 pr-2 text-right">{n2(it.unit_price)}</td>
              <td className="py-1.5 pr-2 text-right">{Number(it.discount_pct) ? `${qty(it.discount_pct)}%` : ''}</td>
              <td className="py-1.5 pr-2 text-right">{n2(it.net)}</td>
              <td className="py-1.5 pr-2 text-right">{getVatRate(it.vat_rate).label}</td>
              <td className="py-1.5 text-right">{n2(it.gross)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function KsefQr({ url, ksefNumber }: { url: string; ksefNumber: string }) {
  const [src, setSrc] = useState<string | null>(null)
  useEffect(() => {
    QRCode.toDataURL(url, { margin: 1, width: 132, errorCorrectionLevel: 'M' })
      .then(setSrc)
      .catch(() => setSrc(null))
  }, [url])
  if (!src) return null
  return (
    <a href={url} target="_blank" rel="noreferrer" className="flex w-[150px] flex-col items-center text-center">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt="Kod QR KSeF" width={132} height={132} />
      <span className="mt-1 break-all text-[9px] leading-tight text-neutral-700">{ksefNumber}</span>
    </a>
  )
}

/** Wizualizacja faktury do podglądu i druku (białe tło także w trybie ciemnym). */
export function InvoicePreview({
  invoice: inv,
  items,
  showAppFooter = true,
}: {
  invoice: SalesInvoice
  items: SalesInvoiceItem[]
  /** Dopisek o aplikacji (Ustawienia programu → Informacja o aplikacji na dokumentach). */
  showAppFooter?: boolean
}) {
  const isKor = inv.kind === 'KOR'
  const isZal = inv.kind === 'ZAL'
  const isRoz = inv.kind === 'ROZ'
  const after = items.filter(i => !i.is_before)
  const before = items.filter(i => i.is_before)
  const seller = inv.seller ?? {}
  const gross = Number(inv.gross_total)
  const due = gross - Number(inv.paid_amount ?? 0)

  return (
    <div className="invoice-sheet ksef-print mx-auto max-w-[210mm] bg-white p-8 text-[13px] leading-snug text-neutral-900 shadow-sm print:max-w-none print:p-0 print:shadow-none">
      {inv.seller_logo && (
        <div className="mb-4">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={inv.seller_logo} alt="Logo" className="max-h-16 max-w-[220px] object-contain" />
        </div>
      )}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs uppercase tracking-wide text-neutral-500">{INVOICE_KIND_LABEL[inv.kind] ?? 'Faktura VAT'}</p>
          <p className="text-2xl font-bold">{inv.number ?? 'SZKIC – bez numeru'}</p>
          {inv.ksef_number && <p className="mt-1 text-xs text-neutral-600">Numer KSeF: {inv.ksef_number}</p>}
          {inv.status === 'cancelled' && <p className="mt-1 font-semibold text-red-600">ANULOWANA</p>}
        </div>
        <div className="text-right text-xs">
          <p>
            Data wystawienia: <b>{inv.issue_date}</b>
            {inv.place_of_issue ? `, ${inv.place_of_issue}` : ''}
          </p>
          {inv.sale_date && (
            <p>
              {isZal ? 'Data otrzymania zaliczki' : 'Data sprzedaży'}: <b>{inv.sale_date}</b>
            </p>
          )}
        </div>
      </div>

      {isKor && (
        <div className="mt-4 rounded border border-neutral-300 p-3 text-xs">
          Korekta faktury <b>{inv.corrected_number}</b> z dnia {inv.corrected_issue_date}
          {inv.corrected_ksef_number ? ` (KSeF: ${inv.corrected_ksef_number})` : ''}.
          {inv.correction_reason && (
            <>
              {' '}
              Przyczyna: {inv.correction_reason}
            </>
          )}
        </div>
      )}

      <div className="mt-6 grid grid-cols-2 gap-6">
        <div>
          <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-neutral-500">Sprzedawca</p>
          <p className="font-semibold">{seller.name || '(dane firmy pojawią się po wystawieniu)'}</p>
          {seller.address && <p>{seller.address}</p>}
          {(seller.postal_code || seller.city) && (
            <p>
              {seller.postal_code} {seller.city}
            </p>
          )}
          {seller.nip && <p>NIP: {seller.nip}</p>}
          {seller.bdo && <p>Nr BDO: {seller.bdo}</p>}
          {seller.email && <p>{seller.email}</p>}
          {seller.phone && <p>tel. {seller.phone}</p>}
        </div>
        <div>
          <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-neutral-500">Nabywca</p>
          <p className="font-semibold">{inv.buyer_name}</p>
          {inv.buyer_address && <p>{inv.buyer_address}</p>}
          {(inv.buyer_postal_code || inv.buyer_city) && (
            <p>
              {inv.buyer_postal_code} {inv.buyer_city}
              {inv.buyer_country && inv.buyer_country !== 'PL' ? `, ${inv.buyer_country}` : ''}
            </p>
          )}
          {buyerId(inv) && <p>{buyerId(inv)}</p>}
        </div>
      </div>

      {isKor && before.length > 0 && <ItemsTable items={before} currency={inv.currency} title="Przed korektą" />}
      <ItemsTable
        items={after}
        currency={inv.currency}
        title={isKor ? 'Po korekcie' : isZal ? 'Zamówienie' : isRoz ? 'Pozycje zamówienia' : undefined}
      />

      {(isZal || isRoz) && (
        <div className="mt-3 rounded border border-neutral-300 p-3 text-xs">
          <p>
            Wartość zamówienia brutto: <b>{n2(inv.order_total)} {inv.currency}</b>
          </p>
          {isZal && (
            <p>
              Otrzymana zaliczka: <b>{n2(inv.advance_amount ?? inv.gross_total)} {inv.currency}</b>
            </p>
          )}
          {isRoz &&
            (inv.advance_invoices ?? []).map(a => (
              <p key={a.id}>
                Zaliczka: faktura {a.number} z {a.issue_date}
                {a.ksef_number ? ` (KSeF ${a.ksef_number})` : ''}: <b>{n2(a.gross_total)} {inv.currency}</b>
              </p>
            ))}
        </div>
      )}

      <div className="mt-4 flex justify-end">
        <table className="text-xs">
          <thead>
            <tr className="text-neutral-500">
              <th className="px-2 py-1 text-left">{isKor ? 'Różnica wg stawki' : isZal ? 'Zaliczka wg stawki' : isRoz ? 'Pozostało wg stawki' : 'Stawka'}</th>
              <th className="px-2 py-1 text-right">Netto</th>
              <th className="px-2 py-1 text-right">VAT</th>
              <th className="px-2 py-1 text-right">Brutto</th>
            </tr>
          </thead>
          <tbody>
            {inv.vat_breakdown.map(r => (
              <tr key={r.rate}>
                <td className="px-2 py-0.5">{getVatRate(r.rate).label}</td>
                <td className="px-2 py-0.5 text-right">{n2(r.net)}</td>
                <td className="px-2 py-0.5 text-right">{n2(r.vat)}</td>
                <td className="px-2 py-0.5 text-right">{n2(r.gross)}</td>
              </tr>
            ))}
            <tr className="border-t border-neutral-400 font-semibold">
              <td className="px-2 py-1">Razem</td>
              <td className="px-2 py-1 text-right">{n2(inv.net_total)}</td>
              <td className="px-2 py-1 text-right">{n2(inv.vat_total)}</td>
              <td className="px-2 py-1 text-right">{n2(inv.gross_total)}</td>
            </tr>
          </tbody>
        </table>
      </div>

      {inv.currency !== 'PLN' && inv.exchange_rate && (
        <p className="mt-2 text-right text-xs text-neutral-600">
          Kurs {inv.currency} {inv.exchange_rate} (NBP {inv.exchange_rate_table}, {inv.exchange_rate_date}); VAT w PLN:{' '}
          {n2(inv.vat_total_pln)} PLN
        </p>
      )}

      <div className="mt-6 grid grid-cols-2 gap-6 text-xs">
        <div className="space-y-1">
          <p>
            Sposób płatności: <b>{PAYMENT_METHODS[inv.payment_method] ?? inv.payment_method}</b>
          </p>
          {inv.due_date && (
            <p>
              Termin płatności: <b>{inv.due_date}</b>
            </p>
          )}
          {inv.bank_account && (
            <p>
              Konto: <b className="font-mono">{formatAccount(inv.bank_account)}</b>
            </p>
          )}
          {inv.split_payment && <p className="font-semibold">Mechanizm podzielonej płatności</p>}
          {inv.reverse_charge && <p className="font-semibold">Odwrotne obciążenie</p>}
          {inv.exemption_basis && <p>Podstawa zwolnienia z VAT: {inv.exemption_basis}</p>}
        </div>
        <div className="text-right">
          <p className="text-base font-bold">
            {isKor ? (gross < 0 ? 'Do zwrotu: ' : 'Do zapłaty: ') : inv.payment_status === 'paid' ? 'Zapłacono: ' : 'Do zapłaty: '}
            {formatMoney(Math.abs(inv.payment_status === 'paid' || isKor ? gross : due), inv.currency)}
          </p>
          <p className="text-neutral-600">Słownie: {amountInWords(Math.abs(gross), inv.currency)}</p>
        </div>
      </div>

      {inv.notes && <p className="mt-6 whitespace-pre-wrap border-t border-neutral-200 pt-3 text-xs">{inv.notes}</p>}

      {inv.ksef_qr_url && inv.ksef_number && (
        <div className="mt-6 flex items-end gap-4 border-t border-neutral-200 pt-4 text-xs text-neutral-600">
          <KsefQr url={inv.ksef_qr_url} ksefNumber={inv.ksef_number} />
          <p>Zeskanuj kod, aby sprawdzić fakturę w Krajowym Systemie e-Faktur.</p>
        </div>
      )}

      {showAppFooter && (
      <p className="mt-8 border-t border-neutral-200 pt-2 text-center text-[10px] text-neutral-400">
        Wygenerowano za pomocą aplikacji MiSKA – mojasuperksiegowa.pl
      </p>
      )}
    </div>
  )
}
