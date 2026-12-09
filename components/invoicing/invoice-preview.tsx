'use client'

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { amountInWords } from '@/lib/invoicing/calc'
import { getVatRate } from '@/lib/invoicing/vat'
import { PAYMENT_METHODS } from '@/lib/invoicing/labels'
import { formatAccount } from '@/lib/invoicing/validators'
import { amountInWordsIn, docBi, docLang, docLocale, docMain, docSecond, labelInLang, type DocLang } from '@/lib/invoicing/bilingual'
import { classifyTransaction } from '@/lib/invoicing/foreign-trade'
import { FT_ANNOTATIONS, FT_HOME_CURRENCY, FT_RATE_SOURCE } from '@/lib/invoicing/foreign-trade-country'
import { INVOICE_KIND_LABEL, type SalesInvoice, type SalesInvoiceItem } from './api'
import { roleLabel, thirdPartyIdText } from '@/lib/invoicing/third-parties'
import { transferTitle, zbpQrPayload } from '@/lib/invoicing/payment-link'
import { customerNotes } from '@/lib/invoicing/internal-notes'
import { invoicePrintTemplate } from '@/lib/invoicing/print-template'
import { A4Pages } from '@/components/print/a4-pages'

type Lang = DocLang

/*
 * Wygląd faktury „premium”: granatowy tusz (kolor MiSK), złote linie, ciepłe jasne tło sekcji.
 * Kolory wpisane na stałe (faktura ma zawsze białą kartkę, także w trybie ciemnym i na wydruku).
 */
const INK = 'text-[#0b1f3a]'
// inv-muted / inv-gold / inv-hair: zaczepienia dla szablonu „premium-2” (ciemniejsze w druku, app/globals.css)
const MUTED = 'inv-muted text-[#6b6f7a]'
const GOLD_TEXT = 'inv-gold text-[#9a7b45]'
const PANEL = 'bg-[#f7f5f0]'
const HAIR = 'inv-hair border-[#e6e0d4]'
const LABEL = `text-[10px] font-semibold uppercase tracking-[0.14em] ${GOLD_TEXT}`

/** Nagłówek kolumny: polski, a pod nim (mniejszy) drugi język. */
function Th({ pl, lang, className }: { pl: string; lang: Lang; className: string }) {
  const second = docSecond(pl, lang)
  return (
    <th className={className}>
      {docMain(pl, lang)}
      {second && <span className="block text-[8px] font-normal normal-case italic tracking-normal opacity-80">{second}</span>}
    </th>
  )
}

/** Etykieta sekcji (małe złote kapitaliki), w fakturze dwujęzycznej z drugim językiem pod spodem. */
function Label({ pl, lang, className = '' }: { pl: string; lang: Lang; className?: string }) {
  const second = docSecond(pl, lang)
  return (
    <p className={`${LABEL} ${className}`}>
      {docMain(pl, lang)}
      {second && <span className="ml-1 font-normal normal-case italic tracking-normal opacity-80">/ {second}</span>}
    </p>
  )
}

/** Kwoty i ilości w formacie języka wydruku (PL/DE: 1 234,56 / 1.234,56; EN: 1,234.56). */
const fmt2 = (v: number | string | null | undefined, loc = 'pl-PL') =>
  new Intl.NumberFormat(loc, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(v ?? 0))
const fmtQty = (v: number | string, loc = 'pl-PL') => new Intl.NumberFormat(loc, { maximumFractionDigits: 6 }).format(Number(v))
/** 2026-11-30 → 30.11.2026 (polski zapis daty na dokumencie). */
export const plDate = (d: string | null | undefined) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d ?? '')
  return m ? `${m[3]}.${m[2]}.${m[1]}` : (d ?? '')
}
/** Stawka w wierszu pozycji: krótko (pełna nazwa jest w podsumowaniu i w adnotacji), żeby tabela mieściła się na A4. */
const ITEM_RATE_SHORT: Record<string, string> = { '0 WDT': '0%', '0 EX': '0%', '0 KR': '0%', 'np I': 'np', 'np II': 'np', oo: 'oo' }
const gtuLabel = (g: string | null | undefined) => (g ? g.replace(/^GTU_?0?/i, 'GTU ') : '')

/** Status płatności widoczny na fakturze. */
export function paymentStatusLabel(status: string | null | undefined): string {
  if (status === 'paid') return 'Opłacona'
  if (status === 'partial') return 'Częściowo opłacona'
  return 'Nieopłacona'
}

function buyerId(inv: SalesInvoice, lang: Lang): string | null {
  if (inv.buyer_id_type === 'NIP' && inv.buyer_nip) return `${docBi('NIP', lang)}: ${inv.buyer_nip}`
  if (inv.buyer_id_type === 'UE' && inv.buyer_tax_id) return `${docBi('VAT UE', lang)}: ${inv.buyer_eu_code ?? ''}${inv.buyer_tax_id}`
  if (inv.buyer_id_type === 'OTHER' && inv.buyer_tax_id) return `${docBi('Nr identyfikacyjny', lang)}: ${inv.buyer_tax_id}`
  return null
}

function ItemsTable({
  items,
  currency,
  title,
  lang,
  grossPrices,
}: {
  items: SalesInvoiceItem[]
  currency: string
  title?: string
  lang: Lang
  grossPrices: boolean
}) {
  const hasPkwiu = items.some(i => i.pkwiu)
  const hasGtu = items.some(i => i.gtu)
  const hasDiscount = items.some(i => Number(i.discount_pct))
  const th = 'inv-cell px-1.5 py-1.5 align-top font-semibold'
  const loc = docLocale(lang)
  const n2 = (v: number | string | null | undefined) => fmt2(v, loc)
  const qty = (v: number | string) => fmtQty(v, loc)
  return (
    // data-pdf-break: strona może się zacząć przed tytułem tabeli; data-repeat-head: nagłówek kolumn na każdej stronie
    <div className="inv-sec mt-4" data-pdf-break>
      {title && <Label pl={title} lang={lang} className="mb-2" />}
      <div className="overflow-x-auto print:overflow-visible">
        <table className="inv-items w-full border-collapse text-[11px] tabular-nums" data-repeat-head>
          <thead>
            <tr className="bg-[#0b1f3a] text-left text-[9.5px] uppercase tracking-[0.06em] text-white">
              <Th lang={lang} pl="Lp." className={`${th} w-7 pl-2.5 text-center`} />
              <Th lang={lang} pl="Nazwa towaru lub usługi" className={`${th} min-w-[190px]`} />
              {hasPkwiu && <Th lang={lang} pl="PKWiU" className={`${th} text-center`} />}
              {hasGtu && <Th lang={lang} pl="GTU" className={`${th} text-center`} />}
              <Th lang={lang} pl="Ilość" className={`${th} text-right`} />
              <Th lang={lang} pl="J.m." className={`${th} text-center`} />
              <Th lang={lang} pl={grossPrices ? 'Cena brutto' : 'Cena netto'} className={`${th} text-right`} />
              {hasDiscount && <Th lang={lang} pl="Rabat" className={`${th} text-right`} />}
              <Th lang={lang} pl="Wartość netto" className={`${th} text-right`} />
              <Th lang={lang} pl="Stawka" className={`${th} text-center`} />
              <Th lang={lang} pl="Kwota VAT" className={`${th} text-right`} />
              <th className={`${th} pr-2.5 text-right`}>
                {`${docMain('Wartość brutto', lang)} (${currency})`}
                {docSecond('Wartość brutto', lang) && (
                  <span className="block text-[8px] font-normal normal-case italic tracking-normal opacity-80">{docSecond('Wartość brutto', lang)}</span>
                )}
              </th>
            </tr>
          </thead>
          <tbody>
            {items.map((it, i) => {
              const vat = it.vat ?? (it.gross != null && it.net != null ? Number(it.gross) - Number(it.net) : null)
              return (
                <tr key={it.id ?? i} className={`border-b ${HAIR} align-top ${i % 2 ? 'bg-[#fbfaf7]' : ''}`}>
                  <td className={`inv-cell px-1.5 py-1.5 pl-2.5 text-center ${MUTED}`}>{i + 1}</td>
                  <td className={`inv-cell px-1.5 py-1.5 font-medium ${INK}`}>{it.name}</td>
                  {hasPkwiu && <td className="inv-cell whitespace-nowrap px-1.5 py-1.5 text-center">{it.pkwiu ?? ''}</td>}
                  {hasGtu && <td className="inv-cell whitespace-nowrap px-1.5 py-1.5 text-center">{gtuLabel(it.gtu)}</td>}
                  <td className="inv-cell whitespace-nowrap px-1.5 py-1.5 text-right">{qty(it.quantity)}</td>
                  <td className="inv-cell px-1.5 py-1.5 text-center">{it.unit}</td>
                  <td className="inv-cell whitespace-nowrap px-1.5 py-1.5 text-right">{n2(it.unit_price)}</td>
                  {hasDiscount && <td className="inv-cell whitespace-nowrap px-1.5 py-1.5 text-right">{Number(it.discount_pct) ? `${qty(it.discount_pct)}%` : ''}</td>}
                  <td className="inv-cell whitespace-nowrap px-1.5 py-1.5 text-right">{n2(it.net)}</td>
                  <td className="inv-cell whitespace-nowrap px-1.5 py-1.5 text-center">{docBi(ITEM_RATE_SHORT[getVatRate(it.vat_rate).code] ?? getVatRate(it.vat_rate).label, lang)}</td>
                  <td className="inv-cell whitespace-nowrap px-1.5 py-1.5 text-right">{vat == null ? '' : n2(vat)}</td>
                  <td className={`inv-cell whitespace-nowrap px-1.5 py-1.5 pr-2.5 text-right font-semibold ${INK}`}>{n2(it.gross)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function KsefQr({ url, ksefNumber }: { url: string; ksefNumber: string }) {
  // undefined = kod jeszcze się rysuje (PDF czeka), null = nie udało się
  const [src, setSrc] = useState<string | null | undefined>(undefined)
  useEffect(() => {
    // qrcode ładowany dopiero przy rysowaniu kodu (mniejszy JavaScript stron bez podglądu faktury)
    import('qrcode')
      .then(m => m.default.toDataURL(url, { margin: 1, width: 132, errorCorrectionLevel: 'M', color: { dark: '#0b1f3a', light: '#ffffff' } }))
      .then(setSrc)
      .catch(() => setSrc(null))
  }, [url])
  if (src === undefined) return <span data-render-pending className="block h-[100px] w-[100px] shrink-0" />
  if (!src) return null
  return (
    <a href={url} target="_blank" rel="noreferrer" className="flex shrink-0 flex-col items-center text-center">
      <span className={`mb-1 whitespace-nowrap font-mono text-[7.5px] font-semibold leading-tight ${INK}`}>{ksefNumber}</span>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt="Kod QR KSeF" width={100} height={100} className="inv-qr" />
    </a>
  )
}

/**
 * Link „Zapłać” na fakturze: kod QR do przelewu (standard ZBP – aplikacja banku wypełnia przelew sama)
 * albo, gdy go nie da się zrobić (waluta, zagraniczne konto), kod QR z adresem strony płatności.
 */
function PaymentBox({ inv, url, lang }: { inv: SalesInvoice; url: string; lang: Lang }) {
  const [src, setSrc] = useState<string | null | undefined>(undefined)
  const bankQr = zbpQrPayload(inv)
  useEffect(() => {
    import('qrcode')
      .then(m => m.default.toDataURL(bankQr ?? url, { margin: 1, width: 116, errorCorrectionLevel: 'M', color: { dark: '#0b1f3a', light: '#ffffff' } }))
      .then(setSrc)
      .catch(() => setSrc(null))
  }, [bankQr, url])
  return (
    <div className={`flex items-center gap-3 rounded-md border ${HAIR} ${PANEL} p-3 text-[11px]`} data-payment-link>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {src && <img src={src} alt="Kod QR do zapłaty" width={96} height={96} className="inv-qr shrink-0 rounded bg-white p-1" />}
      {src === undefined && <span data-render-pending className="block h-[96px] w-[96px] shrink-0" />}
      <div className="min-w-0 space-y-1">
        <p className={`text-[12px] font-bold ${INK}`}>{docBi('Zapłać szybko', lang)}</p>
        <p className="text-neutral-700">
          {docBi(
            bankQr
              ? 'Zeskanuj kod w aplikacji swojego banku (płatność kodem QR) – dane przelewu wypełnią się same. Albo otwórz link:'
              : 'Zeskanuj kod telefonem albo otwórz link z danymi do przelewu:',
            lang,
          )}
        </p>
        <a href={url} target="_blank" rel="noreferrer" className="block break-all font-medium text-[#0b1f3a] underline decoration-[#b08d57]">
          {url}
        </a>
      </div>
    </div>
  )
}

/** Wysokość strony A4 w stosunku do szerokości kartki (jak w pliku PDF: A4 z marginesem 24 pt). */
export const A4_HEIGHT_PER_WIDTH = (841.89 - 48) / (595.28 - 48)
/** Do ilu procent ponad jedną stronę faktura jest ściskana, żeby zmieściła się na jednej kartce. */
export const SQUEEZE_LIMIT = 1.2

/** Ściśnięcie, gdy treść wystaje poza miejsce na jednej stronie, ale najwyżej o 20%. */
export function squeezeForPage(height: number, pageHeight: number): boolean {
  if (!pageHeight) return false
  return height > pageHeight && height <= pageHeight * SQUEEZE_LIMIT
}

/**
 * Gęstość faktury: „ściśnięta”, gdy w zwykłym układzie wystaje nieco poza jedną stronę A4
 * (do 20%) – wtedy mniejsze odstępy i wiersze pozwalają zmieścić ją na jednej kartce.
 * Dłuższe faktury zostają w zwykłym układzie i dzielą się na strony między pozycjami.
 */
export function shouldSqueeze(height: number, width: number): boolean {
  if (!width) return false
  return squeezeForPage(height, width * A4_HEIGHT_PER_WIDTH)
}

/**
 * Liczy ściśnięcie na pierwszej kopii faktury (miejsce na treść = okno strony A4 bez paska i stopki)
 * i zgłasza wynik, żeby wszystkie strony rysowały się tak samo.
 */
function useAutoDensity(onDense: ((dense: boolean) => void) | null) {
  const ref = useRef<HTMLDivElement>(null)
  const cb = useRef(onDense)
  cb.current = onDense
  const active = !!onDense
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || !active) return
    let frame = 0
    const evaluate = () => {
      const page = el.closest<HTMLElement>('[data-a4-slot]')?.clientHeight || el.offsetWidth * A4_HEIGHT_PER_WIDTH
      // Pomiar zawsze w zwykłym układzie, potem decyzja (bez przeskakiwania tam i z powrotem)
      el.removeAttribute('data-dense')
      let dense = squeezeForPage(el.offsetHeight, page)
      if (dense) {
        el.setAttribute('data-dense', '')
        // Ściśnięcie nie wystarczyło – zostaje zwykły układ na dwóch stronach (bez niepotrzebnego ścisku)
        if (el.offsetHeight > page) {
          el.removeAttribute('data-dense')
          dense = false
        }
      }
      cb.current?.(dense)
    }
    evaluate()
    const schedule = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(evaluate)
    }
    const ro = new ResizeObserver(schedule)
    // Zmiana treści (pozycje, logo, kody QR) zmienia wysokość
    const mo = new MutationObserver(schedule)
    mo.observe(el, { childList: true, subtree: true, characterData: true })
    el.addEventListener('load', schedule, true)
    ro.observe(el)
    return () => {
      cancelAnimationFrame(frame)
      ro.disconnect()
      mo.disconnect()
      el.removeEventListener('load', schedule, true)
    }
  }, [active])
  return ref
}

/** Wiersz szczegółów płatności (etykieta nad wartością). */
function Detail({ pl, lang, children, wide }: { pl: string; lang: Lang; children: React.ReactNode; wide?: boolean }) {
  return (
    <div className={`border-b ${HAIR} py-1 ${wide ? 'col-span-2' : ''}`}>
      <p className={`text-[10px] ${MUTED}`}>{docBi(pl, lang)}</p>
      <div className={`font-semibold ${INK}`}>{children}</div>
    </div>
  )
}

/**
 * Wizualizacja faktury do podglądu i druku (białe tło także w trybie ciemnym), zawsze jako kartki A4:
 * widać granice stron, długa faktura dzieli się na 2–3 strony między pozycjami (nagłówek tabeli powtórzony),
 * na każdej stronie pasek u góry, stopka MiSK i numer strony „1/2”. To samo w podglądzie, „Pobierz PDF” i „Drukuj”.
 */
export function InvoicePreview({
  invoice,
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
  const [dense, setDense] = useState(false)
  const lang = docLang(invoice.doc_language)
  const template = invoicePrintTemplate(invoice)
  return (
    <A4Pages
      band={
        // Górny pasek: granat i złota linia (na każdej stronie)
        <div className="shrink-0">
          <div className="h-1.5 bg-[#0b1f3a]" />
          <div className="mb-5 h-px bg-[#b08d57]" />
        </div>
      }
      footer={(page, total) =>
        showAppFooter || total > 1 ? (
          <div className={`mx-8 mt-auto grid shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-2 border-t ${HAIR} pt-2.5 text-[9.5px] ${MUTED}`} data-invoice-footer data-print-template={template}>
            <span />
            {showAppFooter ? (
              <span className="flex items-center justify-center gap-2">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/images/misk-napis.png" alt="MiSK" width={52} height={21} className="h-[21px] w-auto" />
                <span>{docMain('Wystawiono w MiSK – Moja Interaktywna Super Księgowa', lang)} · misk.work</span>
              </span>
            ) : (
              <span />
            )}
            <span className="text-right tabular-nums" data-page-number>
              {total > 1 ? `${page}/${total}` : ''}
            </span>
          </div>
        ) : null
      }
      render={primary => <InvoiceSheet invoice={invoice} items={items} duplicateDate={duplicateDate} dense={dense} onDense={primary ? setDense : null} />}
    />
  )
}

/** Treść faktury (bez paska i stopki, które są na każdej stronie A4). */
function InvoiceSheet({
  invoice: inv,
  items,
  duplicateDate,
  dense,
  onDense,
}: {
  invoice: SalesInvoice
  items: SalesInvoiceItem[]
  duplicateDate?: string
  dense: boolean
  /** Tylko na pierwszej kopii: zgłasza, czy fakturę trzeba ścisnąć */
  onDense: ((dense: boolean) => void) | null
}) {
  const isKor = inv.kind === 'KOR'
  const isZal = inv.kind === 'ZAL'
  const isRoz = inv.kind === 'ROZ'
  const after = items.filter(i => !i.is_before)
  const before = items.filter(i => i.is_before)
  const seller = inv.seller ?? {}
  const gross = Number(inv.gross_total)
  const due = gross - Number(inv.paid_amount ?? 0)
  const lang = docLang(inv.doc_language)
  const L = (pl: string) => docBi(pl, lang)
  const loc = docLocale(lang)
  const n2 = (v: number | string | null | undefined) => fmt2(v, loc)
  // Adnotacje sprzedaży zagranicznej (WDT, eksport, usługi art. 28b) wg rodzaju transakcji zapisanego na fakturze
  const annotations = inv.transaction_type
    ? classifyTransaction({ ...inv, items: after.map(i => ({ vat_rate: i.vat_rate })) }).annotations.filter(a => a !== FT_ANNOTATIONS.reverse)
    : []
  // Kurs: źródło, data i tabela (albo „wpisany ręcznie” / „z faktury pierwotnej” przy korekcie)
  const rateSource =
    inv.exchange_rate_source === 'manual'
      ? L('kurs wpisany ręcznie')
      : inv.exchange_rate_source === 'original'
        ? `${L('kurs z faktury pierwotnej')}${inv.exchange_rate_table ? `, ${inv.exchange_rate_table}` : ''}`
        : `${L(`kurs średni ${FT_RATE_SOURCE.short} z dnia`)} ${plDate(inv.exchange_rate_date)}${inv.exchange_rate_table ? `, ${L('tabela')} ${inv.exchange_rate_table}` : ''}`
  const grossPrices = inv.calc_from === 'gross'
  const issued = inv.status === 'issued'
  const methodLabel = PAYMENT_METHODS[inv.payment_method] ? L(PAYMENT_METHODS[inv.payment_method]) : inv.payment_method
  // Sugerowany tytuł przelewu: numer faktury i numer KSeF (od 2027 płatności za faktury po numerze KSeF)
  const showTransferTitle = issued && inv.payment_method === 'transfer' && !!inv.number && inv.payment_status !== 'paid' && !(isKor && gross <= 0)
  const payLabel = isKor ? (gross < 0 ? 'Do zwrotu' : 'Do zapłaty') : inv.payment_status === 'paid' ? 'Zapłacono' : 'Do zapłaty'
  const payAmount = Math.abs(inv.payment_status === 'paid' || isKor ? gross : due)
  const sheetRef = useAutoDensity(onDense)
  // Szablon zapisany przy fakturze (stare faktury: szablon z wdrożenia). Jest jeden wygląd – 'premium-1';
  // kolejny szablon dostanie własny klucz i gałąź tutaj, a faktury wystawione wcześniej zostaną przy swoim.
  const template = invoicePrintTemplate(inv)

  return (
    <div
      ref={sheetRef}
      translate="no"
      data-no-i18n
      lang={loc.slice(0, 2)}
      data-print-template={template}
      data-dense={dense ? '' : undefined}
      className="invoice-sheet ksef-print relative overflow-hidden bg-white px-8 pb-2 pt-0 text-[12px] leading-snug text-neutral-800"
    >

      {/* Nagłówek: logo (albo nazwa sprzedawcy) i numer faktury; po prawej daty i numer KSeF jak na wzorze KSeF */}
      <div className="flex flex-wrap items-stretch justify-between gap-6 border-b-2 border-[#0b1f3a] pb-4" data-pdf-block>
        <div className="flex min-w-0 max-w-[55%] flex-col justify-between gap-4">
          {inv.seller_logo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={inv.seller_logo} alt="Logo" className="max-h-16 max-w-[220px] object-contain object-left" />
          ) : (
            <p className={`text-[15px] font-bold uppercase leading-tight tracking-[0.08em] ${INK}`}>{seller.name || ''}</p>
          )}
          <div>
            <Label pl={INVOICE_KIND_LABEL[inv.kind] ?? 'Faktura VAT'} lang={lang} />
            <p className={`mt-1 text-[26px] font-bold leading-none tracking-tight ${INK}`}>{inv.number ?? L('SZKIC – bez numeru')}</p>
            {inv.status === 'cancelled' && (
              <p className="mt-2 inline-block rounded border border-red-600 px-2 py-0.5 text-[11px] font-bold tracking-[0.2em] text-red-600">{L('ANULOWANA')}</p>
            )}
            {duplicateDate && (
              <p className={`mt-2 inline-block rounded border border-[#0b1f3a] px-2 py-0.5 text-[11px] font-bold tracking-[0.2em] ${INK}`}>
                {L('DUPLIKAT')} · {L('z dnia')} {plDate(duplicateDate)}
              </p>
            )}
          </div>
        </div>
        <div className="w-[300px] shrink-0">
          <dl className={`overflow-hidden rounded-md border ${HAIR} text-[11px]`}>
            {inv.place_of_issue && (
              <div className={`flex items-baseline justify-between gap-3 border-b ${HAIR} px-3 py-1`}>
                <dt className={MUTED}>{L('Miejsce wystawienia')}</dt>
                <dd className={`text-right font-semibold ${INK}`}>{inv.place_of_issue}</dd>
              </div>
            )}
            <div className={`flex items-baseline justify-between gap-3 px-3 py-1 ${inv.sale_date ? `border-b ${HAIR}` : ''}`}>
              <dt className={MUTED}>{L('Data wystawienia')}</dt>
              <dd className={`text-right font-semibold ${INK}`}>{plDate(inv.issue_date)}</dd>
            </div>
            {inv.sale_date && (
              <div className="flex items-baseline justify-between gap-3 px-3 py-1">
                <dt className={MUTED}>{L(isZal ? 'Data otrzymania zaliczki' : 'Data sprzedaży')}</dt>
                <dd className={`text-right font-semibold ${INK}`}>{plDate(inv.sale_date)}</dd>
              </div>
            )}
          </dl>
          {inv.ksef_number && (
            <div className="mt-2 rounded-md bg-[#0b1f3a] px-3 py-2 text-white" data-ksef-number>
              <p className="text-[9px] font-semibold uppercase tracking-[0.18em] text-[#d9c08f]">{L('Numer KSeF')}</p>
              <p className="mt-0.5 whitespace-nowrap font-mono text-[12px] font-bold tracking-wide">{inv.ksef_number}</p>
            </div>
          )}
        </div>
      </div>

      {isKor && (
        <div className={`inv-sec mt-4 rounded-md border-l-4 border-[#b08d57] ${PANEL} p-3 text-[11px]`} data-pdf-block>
          {L('Korekta faktury')} <b className={INK}>{inv.corrected_number}</b> {L('z dnia')} {plDate(inv.corrected_issue_date)}
          {inv.corrected_ksef_number ? (
            <>
              {' '}
              ({L('Numer KSeF')}: <b className="font-mono">{inv.corrected_ksef_number}</b>)
            </>
          ) : null}
          .
          {inv.correction_reason && (
            <>
              {' '}
              {L('Przyczyna')}: {inv.correction_reason}
            </>
          )}
        </div>
      )}

      {/* Sprzedawca i nabywca obok siebie */}
      <div className="inv-sec mt-4 grid grid-cols-2 gap-4" data-pdf-block>
        <div className={`inv-party inv-seller rounded-md ${PANEL} px-4 py-3`}>
          <Label pl="Sprzedawca" lang={lang} className="mb-1.5" />
          <p className={`font-bold ${INK}`}>{seller.name || L('(dane firmy pojawią się po wystawieniu)')}</p>
          {seller.address && <p>{seller.address}</p>}
          {(seller.postal_code || seller.city) && (
            <p>
              {seller.postal_code} {seller.city}
            </p>
          )}
          {seller.nip && (
            <p className="mt-1">
              {L('NIP')}: <b className={INK}>{seller.nip}</b>
            </p>
          )}
          {seller.bdo && <p>{L('Nr BDO')}: {seller.bdo}</p>}
          {seller.eori && <p>{L('Nr EORI')}: {seller.eori}</p>}
          {(seller.email || seller.phone) && (
            <p className={`mt-1 text-[11px] ${MUTED}`}>
              {[seller.email, seller.phone && `${lang.primary === 'home' && !lang.second ? 'tel.' : docBi('tel', lang)} ${seller.phone}`].filter(Boolean).join(' · ')}
            </p>
          )}
        </div>
        <div className={`inv-party inv-buyer rounded-md border ${HAIR} px-4 py-3`}>
          <Label pl="Nabywca" lang={lang} className="mb-1.5" />
          <p className={`font-bold ${INK}`}>{inv.buyer_name}</p>
          {inv.buyer_address && <p>{inv.buyer_address}</p>}
          {(inv.buyer_postal_code || inv.buyer_city) && (
            <p>
              {inv.buyer_postal_code} {inv.buyer_city}
              {inv.buyer_country && inv.buyer_country !== 'PL' ? `, ${inv.buyer_country}` : ''}
            </p>
          )}
          {buyerId(inv, lang) && <p className={`mt-1 font-semibold ${INK}`}>{buyerId(inv, lang)}</p>}
          {inv.buyer_eori && <p>{L('Nr EORI')}: {inv.buyer_eori}</p>}
        </div>
      </div>

      {(inv.third_parties ?? []).length > 0 && (
        <div className="inv-sec mt-4 grid grid-cols-2 gap-4" data-pdf-block>
          {(inv.third_parties ?? []).map((p, i) => (
            <div key={i} className={`rounded-md border ${HAIR} p-4`}>
              <p className={`${LABEL} mb-2`}>
                {L('Podmiot trzeci')}: {roleLabel(p.role, p.role_other)}
              </p>
              <p className={`font-bold ${INK}`}>{p.name}</p>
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
        <div className="inv-sec mt-3 flex flex-wrap gap-x-6 text-[11px]" data-pdf-block>
          {(inv.contract_number || inv.contract_date) && (
            <p>
              {L('Umowa nr')} <b className={INK}>{inv.contract_number || '—'}</b>
              {inv.contract_date ? ` ${L('z dnia')} ${plDate(inv.contract_date)}` : ''}
            </p>
          )}
          {(inv.order_number || inv.order_date) && (
            <p>
              {L('Zamówienie nr')} <b className={INK}>{inv.order_number || '—'}</b>
              {inv.order_date ? ` ${L('z dnia')} ${plDate(inv.order_date)}` : ''}
            </p>
          )}
        </div>
      )}

      {isKor && before.length > 0 && <ItemsTable items={before} currency={inv.currency} title="Przed korektą" lang={lang} grossPrices={grossPrices} />}
      <ItemsTable
        items={after}
        currency={inv.currency}
        lang={lang}
        grossPrices={grossPrices}
        title={isKor ? 'Po korekcie' : isZal ? 'Zamówienie' : isRoz ? 'Pozycje zamówienia' : undefined}
      />

      {(isZal || isRoz) && (
        <div className={`inv-sec mt-3 rounded-md ${PANEL} p-3 text-[11px]`} data-pdf-block>
          <p>
            {L('Wartość zamówienia brutto')}: <b className={INK}>{n2(inv.order_total)} {inv.currency}</b>
          </p>
          {isZal && (
            <p>
              {L('Otrzymana zaliczka')}: <b className={INK}>{n2(inv.advance_amount ?? inv.gross_total)} {inv.currency}</b>
            </p>
          )}
          {isRoz &&
            (inv.advance_invoices ?? []).map(a => (
              <p key={a.id}>
                {L('Zaliczka')}: {L('faktura')} {a.number} {L('z')} {plDate(a.issue_date)}
                {a.ksef_number ? ` (KSeF ${a.ksef_number})` : ''}: <b className={INK}>{n2(a.gross_total)} {inv.currency}</b>
              </p>
            ))}
        </div>
      )}

      {/* Podsumowanie stawek i kwota słownie */}
      <div className="inv-sec mt-3 flex justify-end" data-pdf-block>
        <table className="inv-totals w-[62%] min-w-[300px] border-collapse text-[11px] tabular-nums">
          <thead>
            <tr className={`border-b ${HAIR} ${MUTED}`}>
              <Th lang={lang} pl={isKor ? 'Różnica wg stawki' : isZal ? 'Zaliczka wg stawki' : isRoz ? 'Pozostało wg stawki' : 'Stawka'} className="px-2 py-1.5 text-left align-top font-medium" />
              <Th lang={lang} pl="Netto" className="px-2 py-1.5 text-right align-top font-medium" />
              <Th lang={lang} pl="VAT" className="px-2 py-1.5 text-right align-top font-medium" />
              <Th lang={lang} pl="Brutto" className="px-2 py-1.5 text-right align-top font-medium" />
            </tr>
          </thead>
          <tbody>
            {inv.vat_breakdown.map(r => (
              <tr key={r.rate} className={`border-b ${HAIR}`}>
                <td className="px-2 py-1">
                  {L('Razem')} {L(getVatRate(r.rate).label)}
                </td>
                <td className="px-2 py-1 text-right">{n2(r.net)}</td>
                <td className="px-2 py-1 text-right">{n2(r.vat)}</td>
                <td className="px-2 py-1 text-right">{n2(r.gross)}</td>
              </tr>
            ))}
            <tr className="bg-[#0b1f3a] font-bold text-white">
              <td className="px-2 py-1.5">
                {L('Razem')} ({inv.currency})
              </td>
              <td className="px-2 py-1.5 text-right">{n2(inv.net_total)}</td>
              <td className="px-2 py-1.5 text-right">{n2(inv.vat_total)}</td>
              <td className="px-2 py-1.5 text-right">{n2(inv.gross_total)}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <div className="mt-2 flex justify-end text-right text-[11px]" data-pdf-block>
        <div className="max-w-[62%]">
          <p>
            <span className={MUTED}>{L('Razem brutto słownie')}: </span>
            <span className={`font-semibold ${INK}`}>
              {lang.primary === 'home' ? amountInWords(Math.abs(gross), inv.currency) : amountInWordsIn(Math.abs(gross), inv.currency, lang.primary)}
            </span>
          </p>
          {lang.second && (
            <p className={MUTED}>
              {labelInLang('Słownie', lang.second)}: {amountInWordsIn(Math.abs(gross), inv.currency, lang.second)}
            </p>
          )}
        </div>
      </div>

      {inv.currency !== FT_HOME_CURRENCY && inv.exchange_rate && (
        <p className={`mt-2 text-right text-[11px] ${MUTED}`} data-pdf-block data-exchange-rate>
          {L('Kurs')} {inv.currency} {inv.exchange_rate} ({rateSource})
          {Number(inv.vat_total_pln) ? `; ${L('VAT w PLN')}: ${n2(inv.vat_total_pln)} грн` : ''}
        </p>
      )}

      {/* Szczegóły płatności i kwota do zapłaty */}
      <div className="inv-sec mt-4 grid grid-cols-[1fr_auto] items-start gap-6" data-pdf-block>
        <div>
          <Label pl="Szczegóły płatności" lang={lang} className="mb-1" />
          <div className="grid grid-cols-3 gap-x-5 text-[11px]">
            <Detail pl="Forma płatności" lang={lang}>
              {methodLabel}
            </Detail>
            {issued && !isKor ? (
              <Detail pl="Status płatności" lang={lang}>
                {L(paymentStatusLabel(inv.payment_status))}
              </Detail>
            ) : (
              <Detail pl="Waluta" lang={lang}>
                {inv.currency}
              </Detail>
            )}
            {inv.due_date && (
              <Detail pl="Termin płatności" lang={lang}>
                {plDate(inv.due_date)}
              </Detail>
            )}
            {issued && !isKor && (
              <Detail pl="Waluta" lang={lang}>
                {inv.currency}
              </Detail>
            )}
            {inv.bank_account && (
              <Detail pl="Numer konta" lang={lang} wide>
                <span className="font-mono tracking-wide">{formatAccount(inv.bank_account)}</span>
              </Detail>
            )}
          </div>
          {showTransferTitle && (
            <div className={`mt-2.5 rounded-md border-l-4 border-[#b08d57] ${PANEL} px-3 py-1.5 text-[11px]`} data-transfer-title>
              <p className={`text-[10px] ${MUTED}`}>{L('Tytuł przelewu')}</p>
              <p className={`select-all break-all font-mono font-bold ${INK}`}>{transferTitle(inv)}</p>
            </div>
          )}
          {(inv.split_payment || inv.reverse_charge || inv.oss_country) && (
            <div className="mt-3 flex flex-wrap gap-1.5 text-[10.5px] font-semibold">
              {inv.split_payment && <span className={`rounded border border-[#0b1f3a] px-2 py-0.5 ${INK}`}>{L('Mechanizm podzielonej płatności')}</span>}
              {inv.reverse_charge && <span className={`rounded border border-[#0b1f3a] px-2 py-0.5 ${INK}`}>{L('Odwrotne obciążenie')}</span>}
              {inv.oss_country && (
                <span className={`rounded border border-[#0b1f3a] px-2 py-0.5 ${INK}`}>
                  {L('Procedura OSS')} ({inv.oss_country})
                </span>
              )}
            </div>
          )}
          {annotations.length > 0 && (
            <div className="mt-2 space-y-0.5 text-[10.5px] font-semibold" data-annotations>
              {annotations.map(a => (
                <p key={a} className={INK}>
                  {L(a)}
                </p>
              ))}
            </div>
          )}
          {inv.exemption_basis && (
            <p className="mt-2 text-[11px]">
              {L('Podstawa zwolnienia z VAT')}: {inv.exemption_basis}
            </p>
          )}
        </div>
        <div className="min-w-[210px] rounded-md bg-[#0b1f3a] px-5 py-4 text-right text-white" data-amount-due>
          <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[#d9c08f]">{L(payLabel)}</p>
          <p className="mt-1 whitespace-nowrap text-[24px] font-bold leading-none tabular-nums">{`${n2(payAmount)} ${inv.currency}`}</p>
          {inv.due_date && payLabel === 'Do zapłaty' && (
            <p className="mt-2 text-[10px] text-white/70">
              {L('Termin płatności')}: {plDate(inv.due_date)}
            </p>
          )}
        </div>
      </div>

      {customerNotes(inv.notes) && (
        <div className={`inv-sec mt-4 border-t ${HAIR} pt-2.5 text-[11px]`} data-pdf-block>
          <p className="whitespace-pre-wrap">
            <span className={`${LABEL} mr-2`}>{L('Uwagi')}</span>
            {customerNotes(inv.notes)}
          </p>
        </div>
      )}

      {/* Dół: kod QR KSeF (z numerem KSeF) i, gdy jest, szybka płatność – obok siebie, żeby faktura mieściła się na stronie */}
      {((inv.ksef_qr_url && inv.ksef_number) || inv.payment_url) && (
        <div data-pdf-block className={`inv-sec mt-4 grid gap-4 border-t ${HAIR} pt-4 ${inv.ksef_qr_url && inv.ksef_number && inv.payment_url ? 'grid-cols-2' : 'grid-cols-1'}`}>
          {inv.ksef_qr_url && inv.ksef_number && (
            <div className={`flex items-center gap-4 text-[11px] ${MUTED}`}>
              <KsefQr url={inv.ksef_qr_url} ksefNumber={inv.ksef_number} />
              <div className="min-w-0">
                <Label pl="Weryfikacja w KSeF" lang={lang} className="mb-1" />
                <p>
                  {docMain('Zeskanuj kod, aby sprawdzić fakturę w Krajowym Systemie e-Faktur.', lang)}
                  {docSecond('Zeskanuj kod, aby sprawdzić fakturę w Krajowym Systemie e-Faktur.', lang) && (
                    <span className="block italic">{docSecond('Zeskanuj kod, aby sprawdzić fakturę w Krajowym Systemie e-Faktur.', lang)}</span>
                  )}
                </p>
                {!inv.payment_url && (
                  <a href={inv.ksef_qr_url} target="_blank" rel="noreferrer" className="mt-1 block break-all text-[9px] text-[#0b1f3a] underline decoration-[#b08d57]">
                    {inv.ksef_qr_url}
                  </a>
                )}
              </div>
            </div>
          )}
          {inv.payment_url && <PaymentBox inv={inv} url={inv.payment_url} lang={lang} />}
        </div>
      )}

    </div>
  )
}
