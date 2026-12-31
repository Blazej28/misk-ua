import { APP_LOCALE } from '@/lib/country'

/**
 * „To nie moja faktura” – faktura zakupowa z KSeF, która nie dotyczy firmy (część bez bazy danych).
 *
 * KSeF nie pozwala nabywcy odrzucić ani usunąć faktury. Zgłoszenie działa w MiSK: faktura wypada z kosztów, VAT
 * i płatności, księgowa ją potwierdza, a sprzedawca dostaje gotowe pismo z prośbą o korektę do zera.
 * Podejrzenie oszustwa zgłasza się do KAS tylko w Aplikacji Podatnika KSeF („Zgłoszenie nadużycia”) – API KSeF
 * tego nie udostępnia (stan na grudzień 2026), więc MiSK podaje tylko gotowe uzasadnienie i kroki.
 */
export type NotMineReason = 'seller_mistake' | 'private' | 'unknown' | 'fraud'

export const NOT_MINE_REASONS: { value: NotMineReason; label: string; hint: string }[] = [
  {
    value: 'seller_mistake',
    label: 'Помилка продавця',
    hint: 'Продавець помилково вказав код моєї компанії.',
  },
  {
    value: 'private',
    label: 'Моя приватна покупка',
    hint: 'Оплачено особисто, а рахунок виставили на компанію, бо в магазині був збережений її код.',
  },
  { value: 'unknown', label: 'Не знаю цього рахунку', hint: 'Не знаю, звідки він. Треба запитати продавця.' },
  { value: 'fraud', label: 'Підозра на шахрайство', hint: 'Ми нічого не купували, а хтось вимагає оплату.' },
]
export const isNotMineReason = (v: unknown): v is NotMineReason => NOT_MINE_REASONS.some(r => r.value === v)
export const notMineReasonLabel = (v: string | null | undefined) =>
  NOT_MINE_REASONS.find(r => r.value === v)?.label ?? 'Це не наш рахунок'

export interface NotMineInvoice {
  invoice_number?: string | null
  ksef_number?: string | null
  issue_date?: string | null
  seller_name?: string | null
  seller_nip?: string | null
  gross_amount?: number | string | null
  currency?: string | null
}

/** Zgłosić można tylko fakturę zakupową, która przyszła z KSeF (nie zdjęcie i nie fakturę dostarczoną w MiSK). */
export const canReportNotMine = (i: { subject_type?: string | null; origin?: string | null }) =>
  i.subject_type === 'Subject2' && (i.origin ?? 'ksef') === 'ksef'

const datePl = (d?: string | null) =>
  d && /^\d{4}-\d{2}-\d{2}/.test(d) ? d.slice(0, 10).split('-').reverse().join('.') : '—'
const money = (i: NotMineInvoice) =>
  `${Number(i.gross_amount ?? 0).toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${i.currency || 'UAH'}`

/** Gotowe pismo do sprzedawcy: prośba o korektę do zera (wysyła je użytkownik ze swojej poczty). */
export function sellerLetter(
  inv: NotMineInvoice,
  company: { name: string; nip?: string | null },
  reason: NotMineReason,
): { subject: string; body: string } {
  const nr = inv.invoice_number?.trim() || 'без номера'
  const why: Record<NotMineReason, string> = {
    seller_mistake: 'Наша компанія цього не купувала. Ймовірно, у рахунку помилково вказано наш код.',
    private:
      'Це була приватна покупка фізичної особи за власні кошти, а не покупка компанії. Код компанії потрапив у рахунок помилково, зі збережених даних клієнта.',
    unknown: 'Ми не впізнаємо цієї покупки. Просимо пояснити, чого стосується рахунок і хто зробив замовлення.',
    fraud: 'Наша компанія не замовляла цих товарів чи послуг і не укладала з вами договору. Рахунок ми не оплатимо.',
  }
  const ask =
    reason === 'private'
      ? 'Просимо скасувати рахунок на компанію (коригування до нуля) і виставити документ на приватну особу без коду компанії.'
      : reason === 'unknown'
        ? 'Якщо рахунок виставлено помилково, просимо надати коригування до нуля.'
        : 'Просимо надати коригування до нуля.'
  return {
    subject: `Рахунок ${nr} – прохання про ${reason === 'unknown' ? 'пояснення' : 'коригування до нуля'}`,
    body: [
      'Добрий день!',
      '',
      `Ми отримали рахунок на компанію ${company.name}${company.nip ? ` (код ${company.nip})` : ''}, який нас не стосується:`,
      '',
      `Номер рахунку: ${nr}`,
      `Дата виставлення: ${datePl(inv.issue_date)}`,
      `Сума з ПДВ: ${money(inv)}`,
      '',
      why[reason],
      '',
      ask,
      'Просимо підтвердити у відповіді на цей лист.',
      '',
      'З повагою',
      company.name,
    ].join('\n'),
  }
}

/** Uzasadnienie do wklejenia w Aplikacji Podatnika KSeF → „Zgłoszenie nadużycia” (tylko podejrzenie oszustwa). */
export function abuseJustification(inv: NotMineInvoice, note?: string | null): string {
  return [
    `Компанія не замовляла товарів чи послуг за рахунком ${inv.invoice_number?.trim() || 'без номера'} від ${datePl(inv.issue_date)} на суму ${money(inv)} і не співпрацювала з продавцем ${inv.seller_name?.trim() || '—'}${inv.seller_nip ? ` (код ${inv.seller_nip})` : ''}.`,
    'Операції не було.',
    note?.trim() || '',
  ]
    .filter(Boolean)
    .join(' ')
}

/** Stan sprzed zgłoszenia, który przywraca „To jednak nasza faktura”. */
export interface NotMinePrev {
  review_status: string
  refund_status: string | null
  refund_to: string | null
  pay_requested_at: string | null
  pay_requested_by: string | null
  pay_requested_by_name: string | null
  pay_request_note: string | null
}
type Row = Record<string, unknown>
const str = (v: unknown) => (typeof v === 'string' && v ? v : null)

/**
 * Zmiana faktury po zgłoszeniu. Zwykle od razu „Odrzucona” (poza kosztami, VAT i płatnościami). Gdy jest już
 * zaksięgowana albo zapłacona z konta firmy, zostaje „Do wyjaśnienia”, dopóki nie potwierdzi jej księgowa –
 * inaczej koszt zniknąłby z ksiąg bez jej wiedzy.
 */
export function reportUpdate(
  inv: Row,
  o: {
    reason: NotMineReason
    note: string
    userId: string
    userName: string
    byAccountant: boolean
    bankPaid: boolean
    now: string
  },
): Row {
  const held = (str(inv.booking_type) ?? 'none') !== 'none' || o.bankPaid
  const prev: NotMinePrev = {
    review_status: str(inv.review_status) ?? 'new',
    refund_status: str(inv.refund_status),
    refund_to: str(inv.refund_to),
    pay_requested_at: str(inv.pay_requested_at),
    pay_requested_by: str(inv.pay_requested_by),
    pay_requested_by_name: str(inv.pay_requested_by_name),
    pay_request_note: str(inv.pay_request_note),
  }
  const confirmed = o.byAccountant && !held
  return {
    not_mine_at: o.now,
    not_mine_by: o.userId,
    not_mine_by_name: o.userName,
    not_mine_reason: o.reason,
    not_mine_note: o.note || null,
    // Poprawka powodu: stan sprzed pierwszego zgłoszenia zostaje
    not_mine_prev: inv.not_mine_at ? (inv.not_mine_prev ?? prev) : prev,
    not_mine_confirmed_at: confirmed ? o.now : null,
    not_mine_confirmed_by_name: confirmed ? o.userName : null,
    review_status: held ? 'to_clarify' : 'rejected',
    reviewed_by: o.userId,
    reviewed_at: o.now,
    refund_status: null,
    refund_to: null,
    pay_requested_at: null,
    pay_requested_by: null,
    pay_requested_by_name: null,
    pay_request_note: null,
    own_check: null,
    updated_at: o.now,
  }
}

/** Potwierdzenie księgowej: poza kosztami i VAT (księgowanie zdjęte). */
export function confirmUpdate(o: { userId: string; userName: string; now: string }): Row {
  return {
    not_mine_confirmed_at: o.now,
    not_mine_confirmed_by_name: o.userName,
    review_status: 'rejected',
    reviewed_by: o.userId,
    reviewed_at: o.now,
    booking_type: 'none',
    kpir_category: null,
    gl_account: null,
    booking_date: null,
    booked_at: null,
    booked_by: null,
    vat_deduction: null,
    updated_at: o.now,
  }
}

export const NOT_MINE_CLEARED: Row = {
  not_mine_at: null,
  not_mine_by: null,
  not_mine_by_name: null,
  not_mine_reason: null,
  not_mine_note: null,
  not_mine_prev: null,
  not_mine_confirmed_at: null,
  not_mine_confirmed_by_name: null,
  not_mine_seller_notified_at: null,
  not_mine_ksef_reported_at: null,
}

/** „To jednak nasza faktura”: stan sprzed zgłoszenia; o płatność spoza konta firmy już nie pytamy. */
export function withdrawUpdate(inv: Row, now: string): Row {
  const p = (inv.not_mine_prev ?? null) as Partial<NotMinePrev> | null
  const status = p?.review_status
  return {
    ...NOT_MINE_CLEARED,
    // Odrzucona albo ukryta wcześniej wraca do przejrzenia, bo właśnie potwierdzono, że jest nasza
    review_status: status && !['rejected', 'hidden'].includes(status) ? status : 'new',
    refund_status: p?.refund_status ?? null,
    refund_to: p?.refund_to ?? null,
    pay_requested_at: p?.pay_requested_at ?? null,
    pay_requested_by: p?.pay_requested_by ?? null,
    pay_requested_by_name: p?.pay_requested_by_name ?? null,
    pay_request_note: p?.pay_request_note ?? null,
    own_check: 'ours',
    updated_at: now,
  }
}

/** Ile dni wstecz pytamy „Czy to zakup firmy?” (starsze faktury są zwykle dawno rozliczone). */
export const OWN_CHECK_DAYS = 60

/**
 * Czy zapytać „Czy to zakup firmy?”: faktura z KSeF jest zapłacona (tak mówi sam dokument), wyciąg firmy obejmuje
 * ten dzień, a wydatku na nim nie ma – więc zapłacono spoza konta firmy (np. prywatnie).
 */
export function shouldAskOwn(
  inv: {
    origin?: string | null
    subject_type?: string | null
    booking_type?: string | null
    review_status?: string | null
    private_status?: string | null
    not_mine_at?: string | null
    own_check?: string | null
    submitted_by?: string | null
    issue_date?: string | null
  },
  bank: { found: boolean; covers: boolean },
  today: string,
): boolean {
  if (bank.found || !bank.covers || !canReportNotMine(inv)) return false
  if (inv.own_check || inv.not_mine_at || inv.private_status || inv.submitted_by) return false
  if ((inv.booking_type ?? 'none') !== 'none' || ['rejected', 'hidden'].includes(inv.review_status ?? '')) return false
  if (!inv.issue_date) return false
  return (Date.parse(today) - Date.parse(inv.issue_date.slice(0, 10))) / 86_400_000 <= OWN_CHECK_DAYS
}
