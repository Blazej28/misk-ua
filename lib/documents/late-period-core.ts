/**
 * Dokument zatwierdzony za okres już rozliczony (VAT/JPK, PIT/CIT): czysta logika bez bazy.
 * Wyliczenie różnicy i opis możliwych rozwiązań. Decyzję podatkową podejmuje księgowa: tu tylko alarm i opcje.
 */

import { hasCompanyCodeLength, hasTaxIdLength, isValidUaTaxId } from '@/lib/country/ua/ids'
import { APP_LOCALE } from '@/lib/country'
import { round2 } from '@/lib/utils'

export type LateKind = 'sale' | 'purchase'

export interface SettledReason {
  code: 'closed' | 'jpk' | 'tax_sent' | 'checklist' | 'deadline'
  label: string
}

export interface LateOption {
  key: 'correction' | 'current_period' | 'declaration' | 'none'
  title: string
  text: string
}

export interface LateDeltas {
  vat: number
  revenue: number
  cost: number
  tax: number
  taxLabel: string
}

export const monthLabel = (m: string) => `${m.slice(5, 7)}.${m.slice(0, 4)}`

/** Miesiąc następny po podanym (RRRR-MM) */
export function nextMonth(m: string): string {
  const y = Number(m.slice(0, 4))
  const mo = Number(m.slice(5, 7))
  return mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, '0')}`
}

/** Termin JPK_V7 za miesiąc: 25. dzień następnego miesiąca (RRRR-MM-DD) */
export function vatDeadline(month: string): string {
  return `${nextMonth(month)}-20`
}

/** Czy termin JPK_V7 (i zaliczki PIT/CIT, 20.) za miesiąc już minął */
export function deadlinePassed(month: string, today: string): boolean {
  return today > vatDeadline(month)
}

/** Miesiąc, do którego trafia dokument po zatwierdzeniu: sprzedaż wg daty sprzedaży (albo wystawienia), zakup wg daty wystawienia */
export function documentMonth(
  dates: { saleDate?: string | null; issueDate?: string | null },
  basis: 'sale' | 'issue' = 'sale',
): string | null {
  const d = basis === 'issue' ? (dates.issueDate ?? dates.saleDate) : (dates.saleDate ?? dates.issueDate)
  return d && /^\d{4}-\d{2}/.test(d) ? d.slice(0, 7) : null
}

/** Ile pełnych miesięcy dzieli okres dokumentu od bieżącego (0 = ten sam miesiąc) */
export function monthsBetween(from: string, to: string): number {
  return (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(to.slice(5, 7)) - Number(from.slice(5, 7))
}

/** Różnica w rozliczeniu okresu po dołożeniu dokumentu. VAT: + do zapłaty więcej, − mniej. */
export function lateDeltas(
  kind: LateKind,
  amounts: { net: number; vat: number; vatDeduction?: number; vatPayer?: boolean },
  rule: { label: string; rate: number; base: 'income' | 'revenue' | 'none' },
): LateDeltas {
  const vatPayer = amounts.vatPayer !== false
  if (kind === 'sale') {
    const revenue = round2(vatPayer ? amounts.net : amounts.net + amounts.vat)
    const vat = vatPayer ? round2(amounts.vat) : 0
    const tax = rule.base === 'none' ? 0 : round2(revenue * rule.rate)
    return { vat, revenue, cost: 0, tax, taxLabel: rule.label }
  }
  const deduction = amounts.vatDeduction ?? 1
  const deducted = vatPayer ? round2(amounts.vat * deduction) : 0
  const cost = round2(amounts.net + (amounts.vat - deducted))
  const tax = rule.base === 'income' ? round2(-cost * rule.rate) : 0
  return { vat: -deducted, revenue: 0, cost, tax, taxLabel: rule.label }
}

const zl = (n: number) =>
  `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toLocaleString('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} грн`

/** Krótki opis wpływu na rozliczenie, np. „VAT +230,00 zł, PIT +228,00 zł (szacunek)” */
export function deltaSummary(d: LateDeltas): string {
  const parts = [`ПДВ ${zl(d.vat)}`]
  if (d.revenue) parts.push(`дохід ${zl(d.revenue)}`)
  if (d.cost) parts.push(`витрати ${zl(d.cost)}`)
  parts.push(`${d.taxLabel} ${zl(d.tax)} (оцінка)`)
  return parts.join(', ')
}

/**
 * Możliwe rozwiązania dla księgowej. Nie wybieramy za nią: to opis opcji z podstawą.
 * receivedMonth: miesiąc otrzymania dokumentu (dodania zdjęcia) – dla zakupu decyduje o prawie do odliczenia VAT.
 */
export function lateOptions(
  kind: LateKind,
  opts: { month: string; receivedMonth: string; deltas: LateDeltas; deadlinePassed: boolean },
): LateOption[] {
  const { month, receivedMonth, deltas, deadlinePassed: late } = opts
  const m = monthLabel(month)
  const t = deltas.taxLabel
  const none = (text: string): LateOption => ({ key: 'none', title: 'Інше рішення / без змін', text })
  if (kind === 'sale')
    return [
      {
        key: 'correction',
        title: `Уточнення ПДВ за ${m}`,
        text:
          `Продаж показують у періоді, в якому виникли податкові зобов’язання (${m}), перенести його на поточний місяць не можна. ` +
          (opts.deadlinePassed
            ? `Строк уже минув: подайте уточнюючий розрахунок до декларації з ПДВ за ${m} і доплатіть різницю (ст. 50 ПКУ). Перевірте також реєстрацію податкової накладної.`
            : `Строк ще не минув: включіть продаж до декларації за ${m} або подайте звітну нову декларацію.`),
      },
      {
        key: 'declaration',
        title: `${t}: дохід за ${m}`,
        text: `Дохід належить до ${m}. Якщо звітність за цей період уже подано, потрібна уточнююча декларація і доплата різниці.`,
      },
      none('Наприклад, рахунок уже враховано іншим способом. Коротко запишіть причину.'),
    ]
  return [
    {
      key: 'current_period',
      title: 'Податковий кредит у поточному періоді',
      text:
        `Податковий кредит дає зареєстрована податкова накладна. Якщо її не включили в періоді складання, кредит можна показати пізніше, у межах строку з п. 198.6 ПКУ. ` +
        `Рахунок за ${m} надійшов у ${monthLabel(receivedMonth)}, тому зазвичай уточнення за ${m} не потрібне. ` +
        'Цей варіант переносить закупівлю на поточний місяць.',
    },
    {
      key: 'correction',
      title: `Уточнюючий розрахунок з ПДВ за ${m}`,
      text: `Збільшує податковий кредит за ${m} (різниця на користь компанії).`,
    },
    {
      key: 'declaration',
      title: `Витрати: ${t}`,
      text: `У бухгалтерському обліку витрати належать до періоду, якого стосуються (${m}). На єдиному податку витрати не зменшують податок. Рішення приймає бухгалтер.`,
    },
    none('Наприклад, документ не є витратою або вже врахований. Коротко запишіть причину.'),
  ]
}

// Pewny odczyt = od razu dokument, wątpliwy = szkic do sprawdzenia

const validNip = isValidUaTaxId

/** Plik wgrany przez osobę bez prawa wystawiania faktur (np. Pracownik) */
export const UPLOADER_CANNOT_INVOICE = 'Файл додала особа без права виставляти рахунки – перевірте й затвердьте'
/** Komunikat dla faktury z maila na adres firmy, której nikt jeszcze nie sprawdził. */
export const EMAIL_SOURCE_DOUBT =
  'Рахунок із листа на адресу компанії – відправника не можна підтвердити, перевірте, чи це справжня закупівля'

/** Bez NIP-u firmy na fakturze nie ma pewności, że to jej zakup – VAT nie odlicza się sam. */
export const MISSING_BUYER_NIP_DOUBT =
  'У рахунку немає коду компанії – перевірте, чи це закупівля компанії, а не приватної особи'

/**
 * PL: paragon z NIP od 2027 r. wymaga faktury w KSeF, a paragon bez NIP od 2026 r. nie jest dowodem w KPiR.
 * W Ukrainie takich zasad nie ma: фіскальний чек jest dokumentem zakupu także bez kodu nabywcy.
 */
export function receiptNeedsKsefInvoice(_r: unknown): boolean {
  return false
}

/**
 * Wątpliwości ze źródła dokumentu (S-02): plik z maila na adres firmy (nadawca niepotwierdzony)
 * i faktura wystawiona na inny NIP nabywcy niż NIP firmy albo bez NIP-u nabywcy (np. na osobę prywatną). Każda zatrzymuje automatyczne księgowanie.
 */
export function purchaseSourceDoubts(o: {
  fromEmail?: boolean
  buyerNip?: string | null
  companyNip?: string | null
  kind?: 'invoice' | 'simplified' | 'receipt'
  /** Faktura zagraniczna: nabywcę poznajemy po numerze VAT albo nazwie, nie po NIP-ie */
  foreign?: boolean
}): string[] {
  const out: string[] = []
  if (o.fromEmail) out.push(EMAIL_SOURCE_DOUBT)
  const buyer = String(o.buyerNip ?? '').replace(/\D/g, '')
  const ours = String(o.companyNip ?? '').replace(/\D/g, '')
  if (hasCompanyCodeLength(buyer) && hasCompanyCodeLength(ours) && buyer !== ours)
    out.push(`Код покупця в рахунку (${buyer}) – це не код компанії, перевірте, чи рахунок для цієї компанії`)
  if (!hasTaxIdLength(buyer) && hasCompanyCodeLength(ours) && (o.kind ?? 'invoice') === 'invoice' && !o.foreign)
    out.push(MISSING_BUYER_NIP_DOUBT)
  return out
}

/**
 * Wątpliwości co do odczytu zakupu. Pusta lista = odczyt pewny: faktura od razu trafia do kosztów i VAT
 * (jak dawniej). Coś na liście = zostaje szkicem do zatwierdzenia, a lista mówi, co sprawdzić.
 */
export function purchaseDoubts(
  r: {
    kind: 'invoice' | 'simplified' | 'receipt'
    number: string | null
    issueDate: string | null
    sellerNip: string | null
    sellerName: string | null
    lines: { gross: number; name?: string | null }[]
    net: number
    vat: number
    gross: number
    currency: string
    confidence: number
    note: string | null
    /** Faktura zagraniczna: zamiast polskiego NIP-u sprawdzamy numer VAT sprzedawcy */
    foreign?: boolean
    sellerVatId?: string | null
    summary?: string | null
  },
  opts: { today: string; isPdf?: boolean },
): string[] {
  const out: string[] = []
  const minConf = opts.isPdf ? 0.8 : 0.9
  if (r.confidence < minConf)
    out.push(
      r.kind === 'receipt' ? 'Чек погано читається – перевірте суми' : 'Розпізнано невпевнено – перевірте дані та суми',
    )
  if (r.note) out.push(r.note)
  if (!r.issueDate) out.push('Немає дати виставлення')
  else if (r.issueDate > opts.today) out.push('Дата виставлення в майбутньому')
  if (r.kind === 'invoice') {
    if (!r.number) out.push('Немає номера рахунку')
    if (r.foreign) {
      if (!r.sellerVatId) out.push('Немає податкового номера іноземного продавця')
    } else if (!validNip(r.sellerNip)) out.push('Немає коду продавця або він неправильний')
  }
  if (!r.sellerName) out.push('Немає назви продавця')
  if (Math.abs(r.net + r.vat - r.gross) > 0.02) out.push('Сума без ПДВ + ПДВ не збігається із загальною сумою')
  const linesGross = r.lines.reduce((t, l) => t + l.gross, 0)
  if (r.lines.length && Math.abs(linesGross - r.gross) > 0.05) out.push('Сума позицій відрізняється від суми документа')
  if ((r.currency || 'UAH') !== 'UAH') out.push(`Валюта ${r.currency} – перевірте курс`)
  return out
}

/** Wątpliwości co do odczytu sprzedaży (oprócz ostrzeżeń z odczytu zdjęcia) */
export function saleDoubts(
  p: {
    number: string | null
    issueDate: string | null
    buyerNip: string | null
    buyerName: string | null
    confidence: number
    note: string | null
    currency: string
  },
  warnings: string[],
  opts: { today: string; isPdf?: boolean },
): string[] {
  const out = [...warnings]
  if (p.confidence < (opts.isPdf ? 0.8 : 0.9) && !out.some(w => /niepewny/.test(w)))
    out.push('Розпізнано невпевнено – перевірте позиції та суми')
  if (!p.issueDate) out.push('Немає дати виставлення')
  else if (p.issueDate > opts.today) out.push('Дата виставлення в майбутньому')
  if (p.buyerNip && !validNip(p.buyerNip)) out.push('Неправильний код покупця')
  if (!p.buyerName) out.push('Немає назви покупця')
  if ((p.currency || 'UAH') !== 'UAH') out.push(`Валюта ${p.currency} – перевірте курс`)
  return out
}
