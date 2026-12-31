/**
 * Panel „Obsługa programu MiSK” – czyste funkcje (bez bazy), testowane w tests/service-panel.test.ts.
 */
import { DEFAULT_VAT_RATE } from '@/lib/country'
import { invoiceDeductions } from '@/lib/referral-program/core'
import { paidReplies, UNIT_COSTS } from '@/lib/billing/unit-costs'
import { hasOfficeClientPrice, OFFICE_CLIENT_DISCOUNT, withOfficeDiscount } from '@/lib/pricing/office-client'
import { round2 } from '@/lib/utils'

export interface MembershipRow {
  user_id: string
  company_id: string
  role: string
}

/** Właściciel / administrator firmy biura – jak w prowizji od biur (lib/office-commission/server.ts). */
const OFFICE_STAFF_ROLES = new Set(['company_owner', 'company_admin'])

/**
 * Które biuro obsługuje którą firmę: firma B jest biurem firmy K, gdy osoba będąca właścicielem
 * lub administratorem B ma w K rolę „Księgowa”. Zwraca mapę: id firmy → id biur (bez samej siebie).
 * Firma, w której ta sama osoba jest i właścicielem, i Księgową, to jej klient dodany ręcznie albo własna firma,
 * a nie biuro: „Klienci → Dodaj firmę” robiło z każdego klienta kolejne „biuro”. Wyjątek: księgowa prowadzi cudze
 * firmy i nie ma żadnej firmy bez tej podwójnej roli – wtedy jej firma to biuro.
 */
export function officeLinks(rows: MembershipRow[]): Map<string, string[]> {
  const staffOf = new Map<string, Set<string>>() // user → firmy, w których jest właścicielem/adminem
  for (const r of rows) {
    if (!OFFICE_STAFF_ROLES.has(r.role)) continue
    const s = staffOf.get(r.user_id) ?? new Set<string>()
    s.add(r.company_id)
    staffOf.set(r.user_id, s)
  }
  const served = new Map<string, Set<string>>() // user → firmy, które prowadzi jako Księgowa
  for (const r of rows) {
    if (r.role !== 'accountant' && r.role !== 'accountant_admin') continue
    served.set(r.user_id, (served.get(r.user_id) ?? new Set<string>()).add(r.company_id))
  }
  for (const [user, own] of staffOf) {
    const srv = served.get(user)
    if (!srv) continue
    const only = [...own].filter(c => !srv.has(c))
    if (only.length || ![...srv].some(c => !own.has(c))) staffOf.set(user, new Set(only))
  }
  const out = new Map<string, Set<string>>()
  for (const r of rows) {
    if (r.role !== 'accountant' && r.role !== 'accountant_admin') continue
    for (const office of staffOf.get(r.user_id) ?? []) {
      if (office === r.company_id) continue
      const s = out.get(r.company_id) ?? new Set<string>()
      s.add(office)
      out.set(r.company_id, s)
    }
  }
  return new Map([...out].map(([k, v]) => [k, [...v].sort()]))
}

/**
 * Księgowe bez firmy biura w MiSK: osoba ma w MiSK wyłącznie role „Księgowa” w firmach klientów
 * (jej biuro nie założyło konta firmy w MiSK).
 * Zwraca mapę: id osoby → id firm, które obsługuje.
 */
export function independentAccountants(rows: MembershipRow[]): Map<string, string[]> {
  // Ktoś z inną rolą w jakiejkolwiek firmie (właściciel, pracownik biura…) należy do firmy w MiSK – pomijamy.
  const staff = new Set(rows.filter(r => r.role !== 'accountant').map(r => r.user_id))
  const out = new Map<string, Set<string>>()
  for (const r of rows) {
    if (r.role !== 'accountant' || staff.has(r.user_id)) continue
    const s = out.get(r.user_id) ?? new Set<string>()
    s.add(r.company_id)
    out.set(r.user_id, s)
  }
  return new Map([...out].map(([k, v]) => [k, [...v].sort()]))
}

/** Domena e-maila, gdy to domena firmowa (np. biura), a nie poczta ogólna. */
const PUBLIC_MAIL = new Set([
  'gmail.com',
  'googlemail.com',
  'onet.pl',
  'op.pl',
  'poczta.onet.pl',
  'wp.pl',
  'o2.pl',
  'interia.pl',
  'interia.eu',
  'poczta.fm',
  'tlen.pl',
  'gazeta.pl',
  'outlook.com',
  'hotmail.com',
  'live.com',
  'yahoo.com',
  'icloud.com',
  'me.com',
  'proton.me',
  'protonmail.com',
  'vp.pl',
  'buziaczek.pl',
  'autograf.pl',
  'int.pl',
])
export function companyMailDomain(email: string | null | undefined): string | null {
  const d = String(email ?? '')
    .split('@')[1]
    ?.trim()
    .toLowerCase()
  return d && !PUBLIC_MAIL.has(d) ? d : null
}

/** Odwrotność officeLinks: biuro → liczba jego klientów (spośród podanych firm). */
export function officeClientCounts(links: Map<string, string[]>, companyIds: Set<string>): Map<string, number> {
  const out = new Map<string, number>()
  for (const [client, offices] of links) {
    if (!companyIds.has(client)) continue
    for (const o of offices) out.set(o, (out.get(o) ?? 0) + 1)
  }
  return out
}

// ---------------------------------------------------------------- koszty i marże

export interface MarginInput {
  /** Sumy zużycia wszystkich firm w miesiącu (bez kont demo). */
  qty: {
    subscription: number
    sales_invoices: number
    ksef_invoices: number
    cost_invoices: number
    whatsapp_in: number
    whatsapp_out: number
    whatsapp_notification: number
    whatsapp_marketing: number
    ai_tokens: number
    storage_bytes: number
  }
  /** Ceny netto z cennika wystawcy (Rozliczenia aplikacji). */
  pricing: {
    subscription_price: number
    sales_invoice_price: number
    ksef_invoice_price: number
    cost_invoice_price: number
    whatsapp_in_price: number
    whatsapp_out_price: number
    whatsapp_notification_price: number
    whatsapp_marketing_price: number
    ai_1k_tokens_price: number
    storage_gb_price: number
  }
  /** Rzeczywisty koszt AI w miesiącu (zł, wg cen modeli i kursu NBP). */
  ai_cost_pln: number
  /** Rzeczywisty koszt operatorów wiadomości (zł): WhatsApp (Meta) i SMS. */
  messages_cost_pln: number
  /** Ile wiadomości SMS i WhatsApp wysłano do klientów firm (do kosztu jednostkowego). */
  messages_count: number
  /** Dane wszystkich firm na serwerach (pliki + baza), bajty. */
  stored_bytes: number
  /** Założenia z kalkulatora kosztów (Rozliczenia aplikacji). */
  model: {
    usd_pln: number
    storage_usd_gb_month: number
    backup_factor: number
    server_copies: number
    invoice_kb: number
    archive_years: number
    /** Opłata Meta za odpowiedź ponad bezpłatny limit i za powiadomienie, zł (marketing 3×). */
    wa_out_direct_pln: number
  }
  /** Koszty stałe miesiąca (serwery, praca, inne), zł. */
  fixed_pln: number
}

export interface MarginLine {
  key: string
  label: string
  quantity: number
  unit: string
  /** Średnia cena jednostkowa z cennika (zł netto). */
  unit_price: number
  /** Koszt jednostkowy (zł). */
  unit_cost: number
  revenue: number
  cost: number
  margin: number
  /** Marża w % przychodu; null, gdy brak przychodu. */
  margin_pct: number | null
  /** Skąd koszt (do podpowiedzi w panelu). */
  source: string
}

export interface MarginReport {
  lines: MarginLine[]
  fixed_pln: number
  revenue: number
  direct_cost: number
  margin: number
  margin_pct: number | null
  /** Koszt 1 GB danych miesięcznie przy wszystkich kopiach (zł). */
  gb_month_cost: number
  copies: number
}

const GB = 1024 ** 3
const r2 = (n: number) => Math.round(n * 100) / 100
const r4 = (n: number) => Math.round(n * 10000) / 10000
const pct = (m: number, rev: number) => (rev > 0 ? Math.round((m / rev) * 1000) / 10 : null)

function line(
  key: string,
  label: string,
  quantity: number,
  unit: string,
  revenue: number,
  cost: number,
  source: string,
): MarginLine {
  const margin = revenue - cost
  return {
    key,
    label,
    quantity: r4(quantity),
    unit,
    unit_price: quantity > 0 ? r4(revenue / quantity) : 0,
    unit_cost: quantity > 0 ? r4(cost / quantity) : 0,
    revenue: r2(revenue),
    cost: r2(cost),
    margin: r2(margin),
    margin_pct: pct(margin, revenue),
    source,
  }
}

/**
 * Przychód (wg cennika), koszt bezpośredni i marża na każdej pozycji zużycia w miesiącu.
 * Dane trzymamy w kilku kopiach: kopie zapasowe × serwery (np. 2 × 2 = 4 kopie każdego bajtu).
 */
export function marginReport(i: MarginInput): MarginReport {
  const m = i.model
  const copies = Math.max(1, m.backup_factor) * Math.max(1, m.server_copies)
  const gbMonth = m.storage_usd_gb_month * m.usd_pln * copies
  // archiwum jednej faktury przez N lat we wszystkich kopiach
  const archive = (m.invoice_kb / (1024 * 1024)) * m.storage_usd_gb_month * m.usd_pln * 12 * m.archive_years * copies
  const q = i.qty
  const p = i.pricing
  const waQty = q.whatsapp_in + q.whatsapp_out + q.whatsapp_notification + q.whatsapp_marketing
  const waRev =
    q.whatsapp_in * p.whatsapp_in_price +
    q.whatsapp_out * p.whatsapp_out_price +
    q.whatsapp_notification * p.whatsapp_notification_price +
    q.whatsapp_marketing * p.whatsapp_marketing_price
  const kTokens = q.ai_tokens / 1000
  const storedGb = i.stored_bytes / GB
  const billedGb = q.storage_bytes / GB
  const lines: MarginLine[] = [
    line(
      'subscription',
      'Abonament aplikacji',
      q.subscription,
      'firm',
      q.subscription * p.subscription_price,
      0,
      'bez kosztu bezpośredniego (pokrywa koszty stałe)',
    ),
    line(
      'sales_invoices',
      'Faktury sprzedaży',
      q.sales_invoices,
      'szt.',
      q.sales_invoices * p.sales_invoice_price,
      q.sales_invoices * archive,
      'archiwum faktury przez lata we wszystkich kopiach',
    ),
    line(
      'ksef_invoices',
      'Faktury pobrane z KSeF',
      q.ksef_invoices,
      'szt.',
      q.ksef_invoices * p.ksef_invoice_price,
      q.ksef_invoices * archive,
      'archiwum faktury (KSeF jest bezpłatny)',
    ),
    line(
      'cost_invoices',
      'Faktury kosztowe z OCR',
      q.cost_invoices,
      'szt.',
      q.cost_invoices * p.cost_invoice_price,
      q.cost_invoices * archive,
      'archiwum; odczyt AI liczy się w tokenach',
    ),
    line(
      'whatsapp',
      'Wiadomości WhatsApp z MiSKą',
      waQty,
      'szt.',
      waRev,
      (paidReplies(q.whatsapp_out) +
        q.whatsapp_notification +
        q.whatsapp_marketing * (UNIT_COSTS.wa_marketing_usd / UNIT_COSTS.wa_utility_usd)) *
        m.wa_out_direct_pln,
      `Meta: pierwsze ${UNIT_COSTS.wa_free_replies} odpowiedzi w miesiącu bezpłatnie, kolejne i powiadomienia wg „Opłata operatora za wysłaną”, marketing 3×`,
    ),
    line(
      'messages',
      'Wiadomości firm do klientów (SMS, WhatsApp)',
      i.messages_count,
      'szt.',
      0,
      i.messages_cost_pln,
      'koszt operatora (Meta, bramka SMS) wg stawek w „Komunikacja klientów”',
    ),
    line(
      'ai',
      'Tokeny AI',
      kTokens,
      'tys. tokenów',
      kTokens * p.ai_1k_tokens_price,
      i.ai_cost_pln,
      'ceny modeli AI × kurs USD z NBP',
    ),
    line(
      'storage',
      'Dane na serwerach',
      storedGb,
      'GB',
      billedGb * p.storage_gb_price,
      storedGb * gbMonth,
      `cena 1 GB × ${copies} kopie (kopie zapasowe × serwery)`,
    ),
  ]
  const revenue = lines.reduce((a, l) => a + l.revenue, 0)
  const direct = lines.reduce((a, l) => a + l.cost, 0)
  const margin = revenue - direct - i.fixed_pln
  return {
    lines,
    fixed_pln: r2(i.fixed_pln),
    revenue: r2(revenue),
    direct_cost: r2(direct),
    margin: r2(margin),
    margin_pct: pct(margin, revenue),
    gb_month_cost: r4(gbMonth),
    copies,
  }
}

/** Promocja firmy z tabeli misk_company_promotions (np. „start-2027”). */
export interface CompanyPromotion {
  code: string
  free_until: string | null
  discount_pct: number
  discount_until: string | null
}

/**
 * Kwota do faktury za miesiąc RRRR-MM po promocji: miesiąc zaczynający się przed free_until = 0 zł,
 * miesiąc zaczynający się do discount_until = rabat %. Biur (opłata 11%) promocja nie dotyczy.
 */
export function promoAmount(amount: number, month: string, promo: CompanyPromotion | null): number {
  if (!promo || amount <= 0) return amount
  const start = `${month}-01`
  if (promo.free_until && start < promo.free_until) return 0
  if (promo.discount_until && start <= promo.discount_until && promo.discount_pct > 0) {
    return Math.round(amount * (1 - Math.min(promo.discount_pct, 100) / 100) * 100) / 100
  }
  return amount
}

/** Okres próbny dla każdego (decyzja 17.12.2026): 14 dni od założenia konta za darmo, w tym czasie można zrezygnować. */
export const FREE_TRIAL_DAYS = 14

/**
 * Promocja firmy z doliczonym okresem próbnym: „0 zł” trwa co najmniej do dnia rejestracji + 14 dni (wyłącznie).
 * Starsza promocja na start (3 miesiące za 0 zł, firmy sprzed 17.12.2026) jest dłuższa, więc wtedy nic się nie zmienia. Rozliczenie jest miesięczne:
 * miesiąc, który zaczyna się przed końcem okresu próbnego, jest za 0 zł.
 */
export function withFreeTrial(
  promo: CompanyPromotion | null,
  registeredOn: string | null | undefined,
): CompanyPromotion | null {
  const day = (registeredOn ?? '').slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return promo
  const d = new Date(`${day}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + FREE_TRIAL_DAYS)
  const trialEnd = d.toISOString().slice(0, 10)
  if (promo?.free_until && promo.free_until >= trialEnd) return promo
  return {
    code: promo?.code ?? 'proba-14-dni',
    free_until: trialEnd,
    discount_pct: promo?.discount_pct ?? 0,
    discount_until: promo?.discount_until ?? null,
  }
}

/** Klient biura rachunkowego ma 129 zł mniej zamiast promocji 50% (decyzja 28.12.2026); okres „0 zł” zostaje. */
export const officeClientPromotion = (promo: CompanyPromotion | null): CompanyPromotion | null =>
  promo && { ...promo, discount_pct: 0, discount_until: null }

/** Pakiet MiSK z cennika (misk_packages). */
export interface MiskPackage {
  code: string
  name: string
  price_net: number
  /** Płatność roczna: ile miesięcy kosztuje rok (np. 10 = 12 w cenie 10). */
  yearly_months: number
  /** Miejsce na dokumenty w cenie pakietu, GB. */
  included_gb: number
  /** Wiadomości WhatsApp od MiSKi (odpowiedzi i powiadomienia) w miesiącu w cenie. */
  included_wa: number
  /** Pytania do MiSKi w miesiącu w cenie. */
  included_questions: number
  /** Dokumenty i zdjęcia dodane w miesiącu w cenie. */
  included_docs: number
  included_photos: number
  sort: number
  description: string | null
  active: boolean
}

/** Pakiet firmy (misk_company_packages). */
export interface CompanyPackage {
  package_code: string
  price_override: number | null
  discount_pct: number
  billing_period: 'month' | 'year'
  office_pays: boolean
  since: string
  note: string | null
}

export interface PackageCharge {
  package: string
  /** Cena z cennika albo indywidualna, za miesiąc. */
  monthly: number
  /** Czy w tym miesiącu wystawiamy fakturę (roczna: raz w roku, w miesiącu pierwszego płatnego dnia). */
  billed: boolean
  /** Okres faktury w miesiącach (1 albo cena roczna w miesiącach). */
  months: number
  /** Kwota przed rabatami. */
  gross_list: number
  /** Łączny rabat % (indywidualny i z promocji), 100 = za darmo. */
  discount_pct: number
  /** Netto do faktury. */
  amount: number
  /** Dlaczego mniej: „promocja: 0 zł”, „promocja −50%”, „rabat −10%”. */
  reasons: string[]
  /** Okres usługi (RRRR-MM-DD, włącznie): miesiąc albo 12 miesięcy od pierwszego płatnego dnia. */
  period_from: string
  period_to: string
}

/** Cena pakietu od danego miesiąca (misk_package_prices). Obowiązuje do następnej ceny tego pakietu. */
export interface PackagePrice {
  package_code: string
  /** Pierwszy dzień miesiąca, RRRR-MM-01. */
  valid_from: string
  name: string
  price_net: number
  yearly_months: number
}

/**
 * Pakiet z ceną z miesiąca usługi, a nie z dnia tworzenia szkicu (audyt 22.12.2026, F02): cennik na 2027 r. nie
 * zmienia szkicu za grudzień 2026. Pakiet, którego w tym miesiącu jeszcze nie było, ma swoją pierwszą cenę.
 */
export function packageInMonth<P extends Pick<MiskPackage, 'code' | 'name' | 'price_net' | 'yearly_months'>>(
  pkg: P,
  prices: PackagePrice[],
  month: string,
): P & { price_from: string | null } {
  const own = prices.filter(p => p.package_code === pkg.code).sort((a, b) => a.valid_from.localeCompare(b.valid_from))
  const p = own.filter(x => x.valid_from <= `${month}-01`).pop() ?? own[0]
  if (!p) return { ...pkg, price_from: null }
  return { ...pkg, name: p.name, price_net: p.price_net, yearly_months: p.yearly_months, price_from: p.valid_from }
}

const daysIn = (month: string) =>
  new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate()
/** Ten dzień w podanym miesiącu (31 → ostatni dzień krótszego miesiąca). */
const dayIn = (month: string, day: number) => `${month}-${String(Math.min(day, daysIn(month))).padStart(2, '0')}`

/** Ostatni dzień roku usługi zaczętego danego dnia (15.01.2027 → 14.01.2028). */
export function yearEnd(from: string): string {
  const next = dayIn(`${Number(from.slice(0, 4)) + 1}${from.slice(4, 7)}`, Number(from.slice(8, 10)))
  const d = new Date(`${next}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() - 1)
  return d.toISOString().slice(0, 10)
}

/** Opłacony wcześniej rok tego pakietu, w który wpada nowy okres – żeby nie naliczyć go drugi raz. */
export function paidYearCovering<
  T extends { month: string; billing_period: string | null; period_from: string | null; period_to: string | null },
>(earlier: T[], month: string, periodFrom: string): T | null {
  return (
    earlier.find(
      e =>
        e.month !== month &&
        e.billing_period === 'year' &&
        !!e.period_from &&
        !!e.period_to &&
        e.period_from <= periodFrom &&
        periodFrom <= e.period_to,
    ) ?? null
  )
}

/**
 * Ile Goldfish fakturuje firmę za pakiet w miesiącu RRRR-MM. Rabat indywidualny i rabat z promocji łączą się
 * (np. 10% i 50% = 55%); miesiąc w okresie „0 zł” promocji = 100%. Przed datą rozpoczęcia pakietu nic.
 * Płatność roczna: rok zaczyna się pierwszego płatnego dnia (data pakietu, a w okresie „0 zł” – jego koniec) i w tym
 * miesiącu jest faktura, także gdy okres próbny kończy się w środku miesiąca (audyt 22.12.2026, F01: rok był za 0 zł).
 * Klient biura rachunkowego: 129 zł mniej miesięcznie od ceny z cennika, przed rabatami; cena indywidualna bez zmian.
 */
export function packageCharge(
  month: string,
  pkg: Pick<MiskPackage, 'code' | 'name' | 'price_net' | 'yearly_months'>,
  cp: CompanyPackage,
  promo: CompanyPromotion | null,
  officeClient = false,
): PackageCharge {
  const officePrice = officeClient && cp.price_override == null && hasOfficeClientPrice(pkg.code, Number(pkg.price_net))
  const list = cp.price_override != null ? Number(cp.price_override) : Number(pkg.price_net)
  const monthly = officePrice ? withOfficeDiscount(list) : list
  const yearly = cp.billing_period === 'year'
  const since = cp.since || ''
  const start = yearly && promo?.free_until && promo.free_until > since ? promo.free_until : since
  const startMonth = start.slice(0, 7)
  const billed = month >= startMonth && (!yearly || month.slice(5, 7) === startMonth.slice(5, 7))
  const period_from = yearly && billed && start ? dayIn(month, Number(start.slice(8, 10)) || 1) : `${month}-01`
  const period_to = yearly && billed ? yearEnd(period_from) : dayIn(month, 31)
  const months = yearly ? Number(pkg.yearly_months) || 12 : 1
  const gross_list = billed ? r2(monthly * months) : 0
  const reasons: string[] = []
  if (officePrice) reasons.push(`z biurem rachunkowym −${OFFICE_CLIENT_DISCOUNT} zł`)
  let keep = 1
  const own = Math.min(Math.max(Number(cp.discount_pct) || 0, 0), 100)
  if (own > 0) {
    keep *= 1 - own / 100
    reasons.push(`rabat −${own}%`)
  }
  if (promo && gross_list > 0) {
    if (promo.free_until && period_from < promo.free_until) {
      keep = 0
      reasons.push(`promocja: 0 zł do ${promo.free_until}`)
    } else if (promo.discount_until && period_from <= promo.discount_until && promo.discount_pct > 0) {
      keep *= 1 - Math.min(promo.discount_pct, 100) / 100
      reasons.push(`promocja −${promo.discount_pct}% do ${promo.discount_until}`)
    }
  }
  const discount_pct = r2((1 - keep) * 100)
  return {
    package: pkg.name,
    monthly,
    billed,
    months,
    gross_list,
    discount_pct,
    amount: r2(gross_list * keep),
    reasons,
    period_from,
    period_to,
  }
}

/** Pakiet na okres próbny (każda nowa firma ma od razu najwyższy pakiet przez czas promocji „0 zł”). */
export const TRIAL_PACKAGE = 'firma_pro'
/** Pakiet po okresie próbnym, gdy firma nic nie wybrała (i przy braku zapłaty – etap 3). */
export const FREE_PACKAGE = 'start'

export interface EffectivePackage {
  code: string
  /** Okres próbny: najwyższy pakiet za 0 zł do tej daty. */
  trial_until: string | null
  /** Pakiet wybrany przez firmę (albo obsługę), który obowiązuje albo zacznie obowiązywać. */
  chosen: string | null
  chosen_since: string | null
}

/**
 * Jaki pakiet firma ma dziś: w okresie promocji „0 zł” – najwyższy (próbny); potem pakiet wybrany
 * (od jego daty „od kiedy”), a bez wyboru – pakiet 0 zł.
 */
export function effectivePackage(
  today: string,
  cp: Pick<CompanyPackage, 'package_code' | 'since'> | null,
  promo: Pick<CompanyPromotion, 'free_until'> | null,
): EffectivePackage {
  const trial = promo?.free_until && today < promo.free_until ? promo.free_until : null
  const chosen = cp?.package_code ?? null
  const chosen_since = cp?.since ?? null
  if (trial) return { code: TRIAL_PACKAGE, trial_until: trial, chosen, chosen_since }
  if (chosen && chosen_since && chosen_since <= today) return { code: chosen, trial_until: null, chosen, chosen_since }
  return { code: FREE_PACKAGE, trial_until: null, chosen, chosen_since }
}

export interface PackageReferralItems {
  /** Pozycje z minusem na fakturze za pakiet (rabat z polecenia, odliczenie prowizji). */
  items: {
    name: string
    quantity: number
    unit: string
    unit_price: number
    discount_pct: number
    vat_rate: string
  }[]
  /** Wpisy do referral_invoice_lines (kwoty netto). */
  lines: { kind: 'discount' | 'credit'; codeId: string | null; amountNet: number; currency: string }[]
  /** Razem odjęto netto. */
  deducted: number
}

/**
 * Program polecający na fakturze za pakiet (od netto, PLN): jak przy fakturach cyklicznych MiSK najpierw rabat
 * poleconej firmy, potem saldo prowizji z linku tej firmy – razem najwyżej do zera.
 */
export function packageReferralItems(
  subtotalNet: number,
  ded: { discountPct: number; credit: { codeId: string; balance: number } | null },
  names: { discount: string; credit: string },
): PackageReferralItems {
  const { discount, credit } = invoiceDeductions(subtotalNet, ded.discountPct, ded.credit?.balance ?? 0)
  const line = (name: string, amount: number) => ({
    name,
    quantity: 1,
    unit: 'usł.',
    unit_price: -amount,
    discount_pct: 0,
    vat_rate: DEFAULT_VAT_RATE,
  })
  const out: PackageReferralItems = { items: [], lines: [], deducted: 0 }
  if (discount > 0) {
    out.items.push(line(names.discount, discount))
    out.lines.push({ kind: 'discount', codeId: null, amountNet: discount, currency: 'UAH' })
  }
  if (ded.credit && credit > 0) {
    out.items.push(line(names.credit, credit))
    out.lines.push({ kind: 'credit', codeId: ded.credit.codeId, amountNet: credit, currency: 'UAH' })
  }
  out.deducted = round2(discount + credit)
  return out
}
