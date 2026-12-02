'use client'

import { useEffect, useState } from 'react'
import { amountInWords, formatMoney } from '@/lib/invoicing/calc'
import { getVatRate } from '@/lib/invoicing/vat'
import { PAYMENT_METHODS } from '@/lib/invoicing/labels'
import { formatAccount } from '@/lib/invoicing/validators'
import { amountInWordsIn, biLabel, labelIn, secondLanguage, type SecondLanguage } from '@/lib/invoicing/bilingual'
import { INVOICE_KIND_LABEL, type SalesInvoice, type SalesInvoiceItem } from './api'
import { roleLabel, thirdPartyIdText } from '@/lib/invoicing/third-parties'
import { zbpQrPayload } from '@/lib/invoicing/payment-link'
import { customerNotes } from '@/lib/invoicing/internal-notes'

type Lang = SecondLanguage | null

/** Nagłówek kolumny: polski, a pod nim (mniejszy) drugi język. */
function Th({ pl, lang, className }: { pl: string; lang: Lang; className: string }) {
  const second = labelIn(pl, lang)
  return (
    <th className={className}>
      {pl}
      {second && <span className="block text-[9px] font-normal italic">{second}</span>}
    </th>
  )
}

const n2 = (v: number | string | null | undefined) =>
  new Intl.NumberFormat('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(v ?? 0))
const qty = (v: number | string) => new Intl.NumberFormat('pl-PL', { maximumFractionDigits: 6 }).format(Number(v))

function buyerId(inv: SalesInvoice, lang: Lang = null): string | null {
  if (inv.buyer_id_type === 'NIP' && inv.buyer_nip) return `${biLabel('NIP', lang)}: ${inv.buyer_nip}`
  if (inv.buyer_id_type === 'UE' && inv.buyer_tax_id) return `${biLabel('VAT UE', lang)}: ${inv.buyer_eu_code ?? ''}${inv.buyer_tax_id}`
  if (inv.buyer_id_type === 'OTHER' && inv.buyer_tax_id) return `${biLabel('Nr identyfikacyjny', lang)}: ${inv.buyer_tax_id}`
  return null
}

function ItemsTable({ items, currency, title, lang }: { items: SalesInvoiceItem[]; currency: string; title?: string; lang: Lang }) {
  return (
    <div className="mt-4">
      {title && <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-neutral-500">{biLabel(title, lang)}</p>}
      <table className="w-full border-collapse text-xs">
        <thead>
          <tr className="border-b border-neutral-300 text-left text-neutral-500">
            <Th lang={lang} pl="Lp." className="py-1.5 pr-2 align-top" />
            <Th lang={lang} pl="Nazwa" className="py-1.5 pr-2 align-top" />
            <Th lang={lang} pl="Ilość" className="py-1.5 pr-2 text-right align-top" />
            <Th lang={lang} pl="J.m." className="py-1.5 pr-2 align-top" />
            <Th lang={lang} pl="Cena" className="py-1.5 pr-2 text-right align-top" />
            <Th lang={lang} pl="Rabat" className="py-1.5 pr-2 text-right align-top" />
            <Th lang={lang} pl="Netto" className="py-1.5 pr-2 text-right align-top" />
            <Th lang={lang} pl="VAT" className="py-1.5 pr-2 text-right align-top" />
            <th className="py-1.5 text-right align-top">
              Brutto ({currency})
              {labelIn('Brutto', lang) && <span className="block text-[9px] font-normal italic">{labelIn('Brutto', lang)}</span>}
            </th>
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
              <td className="py-1.5 pr-2 text-right">{biLabel(getVatRate(it.vat_rate).label, lang)}</td>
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
    // qrcode ładowany dopiero przy rysowaniu kodu (mniejszy JavaScript stron bez podglądu faktury)
    import('qrcode')
      .then(m => m.default.toDataURL(url, { margin: 1, width: 132, errorCorrectionLevel: 'M' }))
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

/**
 * Link „Zapłać” na fakturze: kod QR do przelewu (standard ZBP – aplikacja banku wypełnia przelew sama)
 * albo, gdy go nie da się zrobić (waluta, zagraniczne konto), kod QR z adresem strony płatności.
 */
function PaymentBox({ inv, url, lang }: { inv: SalesInvoice; url: string; lang: Lang }) {
  const [src, setSrc] = useState<string | null>(null)
  const bankQr = zbpQrPayload(inv)
  useEffect(() => {
    import('qrcode')
      .then(m => m.default.toDataURL(bankQr ?? url, { margin: 1, width: 116, errorCorrectionLevel: 'M' }))
      .then(setSrc)
      .catch(() => setSrc(null))
  }, [bankQr, url])
  return (
    <div className="mt-6 flex items-center gap-4 rounded-md border border-neutral-300 p-3 text-xs" data-payment-link>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {src && <img src={src} alt="Kod QR do zapłaty" width={116} height={116} className="shrink-0" />}
      <div className="min-w-0 space-y-1">
        <p className="text-sm font-bold">{biLabel('Zapłać szybko', lang)}</p>
        <p className="text-neutral-700">
          {bankQr
            ? 'Zeskanuj kod w aplikacji swojego banku (płatność kodem QR) – dane przelewu wypełnią się same. Albo otwórz link:'
            : 'Zeskanuj kod telefonem albo otwórz link z danymi do przelewu:'}
        </p>
        <a href={url} target="_blank" rel="noreferrer" className="block break-all font-medium text-blue-700 underline">
          {url}
        </a>
      </div>
    </div>
  )
}

/** Wizualizacja faktury do podglądu i druku (białe tło także w trybie ciemnym). */
export function InvoicePreview({
  invoice: inv,
  items,
  showAppFooter = true,
  duplicateDate,
}: {
  invoice: SalesInvoice
  items: SalesInvoiceItem[]
  /** Wydruk jako duplikat (art. 106l ustawy o VAT): oznaczenie „DUPLIKAT” i data jego wystawienia */
  duplicateDate?: string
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
  const lang = secondLanguage(inv.doc_language)
  const L = (pl: string) => biLabel(pl, lang)

  return (
    <div translate="no" data-no-i18n lang="pl" className="invoice-sheet ksef-print mx-auto max-w-[210mm] bg-white p-8 text-[13px] leading-snug text-neutral-900 shadow-sm print:max-w-none print:p-0 print:shadow-none">
      {inv.seller_logo && (
        <div className="mb-4">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={inv.seller_logo} alt="Logo" className="max-h-16 max-w-[220px] object-contain" />
        </div>
      )}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs uppercase tracking-wide text-neutral-500">{L(INVOICE_KIND_LABEL[inv.kind] ?? 'Faktura VAT')}</p>
          <p className="text-2xl font-bold">{inv.number ?? L('SZKIC – bez numeru')}</p>
          {inv.ksef_number && <p className="mt-1 text-xs text-neutral-600">{L('Numer KSeF')}: {inv.ksef_number}</p>}
          {inv.status === 'cancelled' && <p className="mt-1 font-semibold text-red-600">{L('ANULOWANA')}</p>}
          {duplicateDate && (
            <p className="mt-1 font-semibold tracking-wide">
              {L('DUPLIKAT')} · {L('z dnia')} {duplicateDate}
            </p>
          )}
        </div>
        <div className="text-right text-xs">
          <p>
            {L('Data wystawienia')}: <b>{inv.issue_date}</b>
            {inv.place_of_issue ? `, ${inv.place_of_issue}` : ''}
          </p>
          {inv.sale_date && (
            <p>
              {L(isZal ? 'Data otrzymania zaliczki' : 'Data sprzedaży')}: <b>{inv.sale_date}</b>
            </p>
          )}
        </div>
      </div>

      {isKor && (
        <div className="mt-4 rounded border border-neutral-300 p-3 text-xs">
          {L('Korekta faktury')} <b>{inv.corrected_number}</b> {L('z dnia')} {inv.corrected_issue_date}
          {inv.corrected_ksef_number ? ` (KSeF: ${inv.corrected_ksef_number})` : ''}.
          {inv.correction_reason && (
            <>
              {' '}
              {L('Przyczyna')}: {inv.correction_reason}
            </>
          )}
        </div>
      )}

      <div className="mt-6 grid grid-cols-2 gap-6">
        <div>
          <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-neutral-500">{L('Sprzedawca')}</p>
          <p className="font-semibold">{seller.name || L('(dane firmy pojawią się po wystawieniu)')}</p>
          {seller.address && <p>{seller.address}</p>}
          {(seller.postal_code || seller.city) && (
            <p>
              {seller.postal_code} {seller.city}
            </p>
          )}
          {seller.nip && <p>{L('NIP')}: {seller.nip}</p>}
          {seller.bdo && <p>{L('Nr BDO')}: {seller.bdo}</p>}
          {seller.eori && <p>{L('Nr EORI')}: {seller.eori}</p>}
          {seller.email && <p>{seller.email}</p>}
          {seller.phone && <p>{lang ? `tel. / ${labelIn('tel', lang) ?? 'tel.'}` : 'tel.'} {seller.phone}</p>}
        </div>
        <div>
          <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-neutral-500">{L('Nabywca')}</p>
          <p className="font-semibold">{inv.buyer_name}</p>
          {inv.buyer_address && <p>{inv.buyer_address}</p>}
          {(inv.buyer_postal_code || inv.buyer_city) && (
            <p>
              {inv.buyer_postal_code} {inv.buyer_city}
              {inv.buyer_country && inv.buyer_country !== 'PL' ? `, ${inv.buyer_country}` : ''}
            </p>
          )}
          {buyerId(inv, lang) && <p>{buyerId(inv, lang)}</p>}
          {inv.buyer_eori && <p>{L('Nr EORI')}: {inv.buyer_eori}</p>}
        </div>
      </div>

      {(inv.third_parties ?? []).length > 0 && (
        <div className="mt-4 grid grid-cols-2 gap-6">
          {(inv.third_parties ?? []).map((p, i) => (
            <div key={i}>
              <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-neutral-500">
                {L('Podmiot trzeci')}: {roleLabel(p.role, p.role_other)}
              </p>
              <p className="font-semibold">{p.name}</p>
              {p.address && <p>{p.address}</p>}
              {(p.postal_code || p.city) && (
                <p>
                  {p.postal_code} {p.city}
                  {p.country && p.country !== 'PL' ? `, ${p.country}` : ''}
                </p>
              )}
              {thirdPartyIdText(p) && <p>{thirdPartyIdText(p)}</p>}
              {p.share && <p>{p.share}%</p>}
              {p.client_number && <p>{L('Nr klienta')}: {p.client_number}</p>}
            </div>
          ))}
        </div>
      )}

      {(inv.contract_number || inv.contract_date || inv.order_number || inv.order_date) && (
        <div className="mt-3 text-xs">
          {(inv.contract_number || inv.contract_date) && (
            <p>
              {L('Umowa nr')} <b>{inv.contract_number || '—'}</b>
              {inv.contract_date ? ` ${L('z dnia')} ${inv.contract_date}` : ''}
            </p>
          )}
          {(inv.order_number || inv.order_date) && (
            <p>
              {L('Zamówienie nr')} <b>{inv.order_number || '—'}</b>
              {inv.order_date ? ` ${L('z dnia')} ${inv.order_date}` : ''}
            </p>
          )}
        </div>
      )}

      {isKor && before.length > 0 && <ItemsTable items={before} currency={inv.currency} title="Przed korektą" lang={lang} />}
      <ItemsTable
        items={after}
        currency={inv.currency}
        lang={lang}
        title={isKor ? 'Po korekcie' : isZal ? 'Zamówienie' : isRoz ? 'Pozycje zamówienia' : undefined}
      />

      {(isZal || isRoz) && (
        <div className="mt-3 rounded border border-neutral-300 p-3 text-xs">
          <p>
            {L('Wartość zamówienia brutto')}: <b>{n2(inv.order_total)} {inv.currency}</b>
          </p>
          {isZal && (
            <p>
              {L('Otrzymana zaliczka')}: <b>{n2(inv.advance_amount ?? inv.gross_total)} {inv.currency}</b>
            </p>
          )}
          {isRoz &&
            (inv.advance_invoices ?? []).map(a => (
              <p key={a.id}>
                {L('Zaliczka')}: {L('faktura')} {a.number} {L('z')} {a.issue_date}
                {a.ksef_number ? ` (KSeF ${a.ksef_number})` : ''}: <b>{n2(a.gross_total)} {inv.currency}</b>
              </p>
            ))}
        </div>
      )}

      <div className="mt-4 flex justify-end">
        <table className="text-xs">
          <thead>
            <tr className="text-neutral-500">
              <Th lang={lang} pl={isKor ? 'Różnica wg stawki' : isZal ? 'Zaliczka wg stawki' : isRoz ? 'Pozostało wg stawki' : 'Stawka'} className="px-2 py-1 text-left align-top" />
              <Th lang={lang} pl="Netto" className="px-2 py-1 text-right align-top" />
              <Th lang={lang} pl="VAT" className="px-2 py-1 text-right align-top" />
              <Th lang={lang} pl="Brutto" className="px-2 py-1 text-right align-top" />
            </tr>
          </thead>
          <tbody>
            {inv.vat_breakdown.map(r => (
              <tr key={r.rate}>
                <td className="px-2 py-0.5">{L(getVatRate(r.rate).label)}</td>
                <td className="px-2 py-0.5 text-right">{n2(r.net)}</td>
                <td className="px-2 py-0.5 text-right">{n2(r.vat)}</td>
                <td className="px-2 py-0.5 text-right">{n2(r.gross)}</td>
              </tr>
            ))}
            <tr className="border-t border-neutral-400 font-semibold">
              <td className="px-2 py-1">{L('Razem')}</td>
              <td className="px-2 py-1 text-right">{n2(inv.net_total)}</td>
              <td className="px-2 py-1 text-right">{n2(inv.vat_total)}</td>
              <td className="px-2 py-1 text-right">{n2(inv.gross_total)}</td>
            </tr>
          </tbody>
        </table>
      </div>

      {inv.currency !== 'PLN' && inv.exchange_rate && (
        <p className="mt-2 text-right text-xs text-neutral-600">
          {L('Kurs')} {inv.currency} {inv.exchange_rate} (NBP {inv.exchange_rate_table}, {inv.exchange_rate_date}); {L('VAT w PLN')}:{' '}
          {n2(inv.vat_total_pln)} PLN
        </p>
      )}

      <div className="mt-6 grid grid-cols-2 gap-6 text-xs">
        <div className="space-y-1">
          <p>
            {L('Sposób płatności')}: <b>{PAYMENT_METHODS[inv.payment_method] ? L(PAYMENT_METHODS[inv.payment_method]) : inv.payment_method}</b>
          </p>
          {inv.due_date && (
            <p>
              {L('Termin płatności')}: <b>{inv.due_date}</b>
            </p>
          )}
          {inv.bank_account && (
            <p>
              {L('Konto')}: <b className="font-mono">{formatAccount(inv.bank_account)}</b>
            </p>
          )}
          {inv.split_payment && <p className="font-semibold">{L('Mechanizm podzielonej płatności')}</p>}
          {inv.reverse_charge && <p className="font-semibold">{L('Odwrotne obciążenie')}</p>}
          {inv.oss_country && <p className="font-semibold">{L('Procedura OSS')} ({inv.oss_country})</p>}
          {inv.exemption_basis && <p>{L('Podstawa zwolnienia z VAT')}: {inv.exemption_basis}</p>}
        </div>
        <div className="text-right">
          <p className="text-base font-bold">
            {L(isKor ? (gross < 0 ? 'Do zwrotu' : 'Do zapłaty') : inv.payment_status === 'paid' ? 'Zapłacono' : 'Do zapłaty')}:{' '}
            {formatMoney(Math.abs(inv.payment_status === 'paid' || isKor ? gross : due), inv.currency)}
          </p>
          <p className="text-neutral-600">Słownie: {amountInWords(Math.abs(gross), inv.currency)}</p>
          {lang && <p className="text-neutral-600">{labelIn('Słownie', lang)}: {amountInWordsIn(Math.abs(gross), inv.currency, lang)}</p>}
        </div>
      </div>

      {inv.payment_url && <PaymentBox inv={inv} url={inv.payment_url} lang={lang} />}

      {customerNotes(inv.notes) && <p className="mt-6 whitespace-pre-wrap border-t border-neutral-200 pt-3 text-xs">{customerNotes(inv.notes)}</p>}

      {inv.ksef_qr_url && inv.ksef_number && (
        <div className="mt-6 flex items-end gap-4 border-t border-neutral-200 pt-4 text-xs text-neutral-600">
          <KsefQr url={inv.ksef_qr_url} ksefNumber={inv.ksef_number} />
          <p>
            Zeskanuj kod, aby sprawdzić fakturę w Krajowym Systemie e-Faktur.
            {lang && <span className="block italic">{labelIn('Zeskanuj kod, aby sprawdzić fakturę w Krajowym Systemie e-Faktur.', lang)}</span>}
          </p>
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
