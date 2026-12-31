import { isValidUaTaxId } from '@/lib/country/ua/ids'
import crypto from 'crypto'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { buildInvoice, issueInvoice, saveItems, type InvoiceInput } from './invoice-service'
import { applyInvoiceProject, projectFields } from './projects'
import { lastInSequence, previewNextNumber } from './ksef-numbering'
import { numberingContext, resolveSeries, suggestedSeries } from './number-series'
import { cleanNip } from './validators'
import { IW_COUNTRY, IW_CURRENCY, IW_DEFAULT_VAT, IW_KSEF, IW_T, IW_ZERO_CODE } from './invoice-wa-texts'
import {
  buyerIdFields,
  buyerIdWarning,
  cleanBuyerId,
  isValidBuyerId,
  lookupBuyerRegistry,
  sendIssuedInvoice,
} from './invoice-wa-country'
import { ensureShareToken } from './invoice-email'
import type { ProtocolReading } from './protocol-ai'
import {
  addDays,
  daysBetween,
  mostCommon,
  MPP_THRESHOLD,
  nameScore,
  projectNamedIn,
  normContract,
  plDate,
  plMoney,
  projectNameFromProtocol,
  splitAddress,
  todayPl,
  protocolDateIssue,
  PROTOCOL_DATE_WARNING,
  PROTOCOL_DATE_OK_DAYS,
  ISSUE_DATE_NOTE,
  vatRateFromAmounts,
  findSimilarInvoice,
  type DraftSummary,
} from './protocol-core'
import { withCompany } from '@/lib/company-link'
import { dueDateByRule } from './payment-terms'
import { paymentRuleForBuyer } from './payment-terms-server'
import { PT_T } from './payment-terms-texts'
import { classificationInput } from './invoice-service'
import { classifyTransaction, cleanTransactionType, isoCountry, transactionLabel } from './foreign-trade'
import { FT_SPECIAL_RATES } from './foreign-trade-country'
import { checkVies, splitVatNumber } from './vies'
import { fetchHomeRate } from './fx-rate'
import { INVOICE_LANGUAGES, cleanInvoiceLanguage } from './bilingual'
import { safeErrorText } from '@/lib/security/safe-error'
import { allRows } from '@/lib/supabase/fetch-all'

/**
 * Szkic faktury sprzedaży z odczytanego protokołu odbioru:
 * nabywca z historii faktur (NIP, adres, zwykła stawka VAT i termin), projekt po numerze umowy / nazwie budowy,
 * domyślne konto i miejsce wystawienia. Szkic NIE jest wystawiany — robi to dopiero issueProtocolInvoice()
 * po potwierdzeniu (odpowiedź „TAK” na WhatsAppie albo przycisk „Wystaw” w aplikacji).
 */

const ATTACHMENTS_BUCKET = 'invoice-attachments'
const DEFAULT_DUE_DAYS = 14
const APP_URL = () => (process.env.NEXT_PUBLIC_APP_URL || 'https://mojasuperksiegowa.pl').replace(/\/$/, '')

interface BuyerMatch {
  name: string
  nip: string | null
  address: string | null
  postal_code: string | null
  city: string | null
  country: string
  email: string | null
  vatRate: number | null
  dueDays: number | null
  /** Skąd wiemy, kto to: nip = zgodny NIP, name = podobna nazwa z historii */
  matchedBy: 'nip' | 'name' | 'none'
  /** Nabywca jest w historii faktur albo w kontrahentach (dane sprawdzone wcześniej) */
  known: boolean
}

async function findBuyer(companyId: string, reading: ProtocolReading): Promise<BuyerMatch | null> {
  const supabase = createServiceRoleClient()
  const [app, ksef, contacts] = await Promise.all([
    allRows(
      supabase
        .from('sales_invoices')
        .select(
          'buyer_name, buyer_nip, buyer_address, buyer_postal_code, buyer_city, buyer_country, buyer_email, net_total, vat_total, issue_date, due_date',
        )
        .eq('company_id', companyId)
        .eq('status', 'issued')
        .not('buyer_name', 'is', null)
        .order('issue_date', { ascending: false }),
    ),
    allRows(
      supabase
        .from('ksef_imported_invoices')
        .select('buyer_name, buyer_nip, net_amount, vat_amount, issue_date, due_date')
        .eq('company_id', companyId)
        .eq('subject_type', 'Subject1')
        .not('buyer_name', 'is', null)
        .order('issue_date', { ascending: false }),
    ),
    allRows(
      supabase
        .from('invoice_contractors')
        .select('name, nip, address, postal_code, city, country, email')
        .eq('company_id', companyId),
    ),
  ])
  type Row = {
    name: string
    nip: string | null
    net: number
    vat: number
    issue: string | null
    due: string | null
    addr?: Partial<BuyerMatch>
  }
  const rows: Row[] = [
    ...(app.data ?? []).map(r => ({
      name: String(r.buyer_name),
      nip: cleanNip(r.buyer_nip) || null,
      net: Number(r.net_total),
      vat: Number(r.vat_total),
      issue: r.issue_date,
      due: r.due_date,
      addr: {
        address: r.buyer_address,
        postal_code: r.buyer_postal_code,
        city: r.buyer_city,
        country: r.buyer_country || 'UA',
        email: r.buyer_email,
      },
    })),
    ...(ksef.data ?? []).map(r => ({
      name: String(r.buyer_name),
      nip: cleanNip(r.buyer_nip) || null,
      net: Number(r.net_amount),
      vat: Number(r.vat_amount),
      issue: r.issue_date,
      due: r.due_date,
    })),
  ]
  const people = (contacts.error ? [] : (contacts.data ?? [])).map(c => ({ ...c, nip: cleanNip(c.nip) || null }))

  // 1. Zgodny NIP, 2. najbardziej podobna nazwa (co najmniej 60% słów)
  let nip = cleanBuyerId(reading.buyer_nip)
  let matchedBy: BuyerMatch['matchedBy'] = nip ? 'nip' : 'none'
  if (!nip && reading.buyer_name) {
    const scored = new Map<string, number>()
    for (const r of rows)
      if (r.nip) scored.set(r.nip, Math.max(scored.get(r.nip) ?? 0, nameScore(reading.buyer_name, r.name)))
    for (const c of people)
      if (c.nip) scored.set(c.nip, Math.max(scored.get(c.nip) ?? 0, nameScore(reading.buyer_name, c.name)))
    const best = [...scored.entries()].sort((a, b) => b[1] - a[1])
    if (best.length && best[0][1] >= 0.6 && (best.length === 1 || best[1][1] < best[0][1])) {
      nip = best[0][0]
      matchedBy = 'name'
    }
  }
  if (!nip && !reading.buyer_name) return null

  const mine = nip ? rows.filter(r => r.nip === nip) : []
  const contact = nip ? people.find(c => c.nip === nip) : null
  const withAddr = mine.find(r => r.addr?.address)
  const vatRate = mostCommon(
    mine
      .slice(0, 10)
      .map(r => vatRateFromAmounts(r.net, r.vat))
      .filter((v): v is number => v !== null),
  )
  const dueDays = mostCommon(
    mine
      .slice(0, 10)
      .filter(r => r.issue && r.due)
      .map(r => daysBetween(r.issue!, r.due!))
      .filter(d => d >= 0 && d <= 365),
  )
  const name = mine[0]?.name ?? contact?.name ?? reading.buyer_name!
  const fromReading = splitAddress(reading.buyer_address)
  return {
    name,
    nip,
    address: withAddr?.addr?.address ?? contact?.address ?? fromReading.address,
    postal_code: withAddr?.addr?.postal_code ?? contact?.postal_code ?? fromReading.postal_code,
    city: withAddr?.addr?.city ?? contact?.city ?? fromReading.city,
    country: IW_COUNTRY,
    email: withAddr?.addr?.email ?? contact?.email ?? null,
    vatRate,
    dueDays,
    matchedBy,
    known: mine.length > 0 || !!contact,
  }
}

/** Adres z rejestru kraju (PL: Biała lista VAT, bez klucza API). Nie rzuca. */
export async function whitelistAddress(
  nip: string,
): Promise<ReturnType<typeof splitAddress> & { name: string | null }> {
  const r = await lookupBuyerRegistry(nip)
  return r.status === 'found'
    ? { address: r.address, postal_code: r.postal_code, city: r.city, name: r.name }
    : { address: null, postal_code: null, city: null, name: null }
}

interface ProjectMatch {
  id: string
  name: string
  paymentDays: number | null
  /** Jak rozpoznano projekt — pokazujemy w podsumowaniu */
  how: string
}

async function companyProjects(companyId: string) {
  const supabase = createServiceRoleClient()
  const [{ data: projects }, contracts] = await Promise.all([
    supabase
      .from('projects')
      .select('id, name, buyer_name, buyer_nip, contract_number, notes, status, created_at')
      .eq('company_id', companyId)
      .neq('status', 'settled')
      .order('created_at', { ascending: false }),
    supabase
      .from('project_contracts')
      .select('project_id, contract_number, counterparty_nip, subject, payment_days, status')
      .eq('company_id', companyId),
  ])
  return { list: projects ?? [], cons: contracts.error ? [] : (contracts.data ?? []) }
}

/** Nazwy aktywnych projektów do podpowiedzi „PROJEKT nazwa”. */
export async function projectOptions(companyId: string, max = 6): Promise<string[]> {
  const { list } = await companyProjects(companyId)
  return list
    .filter(p => p.status === 'active')
    .slice(0, max)
    .map(p => p.name as string)
}

/**
 * Projekt dla faktury z protokołu, kolejno: numer umowy, nazwa / adres budowy (nazwa projektu, notatki,
 * przedmiot umowy), projekt, do którego przypisano poprzednie faktury tego nabywcy, jedyny aktywny projekt nabywcy.
 */
async function findProject(
  companyId: string,
  reading: ProtocolReading,
  buyerNip: string | null,
  /** Prośba o fakturę napisana przez użytkownika: projekt tylko po umowie / nazwie inwestycji, bez zgadywania po nabywcy */
  strict = false,
): Promise<ProjectMatch | null> {
  const { list, cons } = await companyProjects(companyId)
  if (!list.length) return null
  const payDays = (id: string) => {
    const c = cons
      .filter(x => x.project_id === id)
      .sort((a, b) => (a.status === 'confirmed' ? -1 : 0) - (b.status === 'confirmed' ? -1 : 0))[0]
    return typeof c?.payment_days === 'number' ? c.payment_days : null
  }
  const pick = (p: (typeof list)[number], how: string) => ({
    id: p.id as string,
    name: p.name as string,
    paymentDays: payDays(p.id),
    how,
  })

  const wanted = normContract(reading.contract_number)
  if (wanted) {
    const byContract =
      list.find(p => normContract(p.contract_number) === wanted) ??
      list.find(p => cons.some(c => c.project_id === p.id && normContract(c.contract_number) === wanted))
    if (byContract) return pick(byContract, IW_T.projectByContract(String(reading.contract_number)))
  }
  for (const site of [reading.site, reading.site_address].filter((x): x is string => !!x)) {
    const scored = list
      .map(p => {
        const subjects = cons.filter(c => c.project_id === p.id).map(c => c.subject as string | null)
        const best = Math.max(
          nameScore(site, p.name),
          ...[p.notes, ...subjects].map(t => (t ? nameScore(site, t) * 0.9 : 0)),
        )
        return { p, s: best }
      })
      .sort((a, b) => b.s - a.s)
    if (scored[0].s >= 0.6 && (scored.length === 1 || scored[1].s < scored[0].s))
      return pick(scored[0].p, IW_T.projectBySite(site))
  }
  if (strict) {
    // Nazwa inwestycji bywa tylko w treści pozycji („… na inwestycji HOSSA Chwarzno …”): wszystkie słowa nazwy projektu muszą w niej być
    const hit = projectNamedIn(list, reading.items.map(i => i.name).join(' '))
    return hit ? pick(hit, IW_T.projectByItems) : null
  }
  // Protokół podaje budowę, której nie ma w Projektach: to nowa budowa – nie zgadujemy po nabywcy (powstanie nowy projekt)
  if (reading.site) return null
  if (buyerNip) {
    // Poprzednie faktury tego nabywcy przypisane do projektu (z KSeF i z aplikacji)
    const supabase = createServiceRoleClient()
    const [k, a] = await Promise.all([
      supabase
        .from('ksef_imported_invoices')
        .select('project_id')
        .eq('company_id', companyId)
        .eq('buyer_nip', buyerNip)
        .not('project_id', 'is', null)
        .order('issue_date', { ascending: false })
        .limit(5),
      supabase
        .from('sales_invoices')
        .select('project_id')
        .eq('company_id', companyId)
        .eq('buyer_nip', buyerNip)
        .not('project_id', 'is', null)
        .order('issue_date', { ascending: false })
        .limit(5),
    ])
    const ids = [...new Set([...(a.data ?? []), ...(k.data ?? [])].map(r => r.project_id as string))]
    const active = ids
      .map(id => list.find(p => p.id === id))
      .filter((p): p is (typeof list)[number] => !!p && p.status === 'active')
    if (active.length === 1) return pick(active[0], IW_T.projectByHistory)
    const ofBuyer = list.filter(
      p =>
        p.status === 'active' &&
        (cleanNip(p.buyer_nip) === buyerNip ||
          cons.some(c => c.project_id === p.id && cleanNip(c.counterparty_nip) === buyerNip)),
    )
    if (ofBuyer.length === 1) return pick(ofBuyer[0], IW_T.projectOnly)
  }
  return null
}

/** Projekt dla protokołu (po umowie, nazwie budowy, historii nabywcy) – np. przy przenoszeniu do Protokołów. */
export async function projectForReading(
  companyId: string,
  reading: ProtocolReading,
  buyerNip: string | null,
): Promise<string | null> {
  return (await findProject(companyId, reading, buyerNip ? cleanNip(buyerNip) : null).catch(() => null))?.id ?? null
}

/**
 * Zmiana projektu szkicu z WhatsAppa: nazwa istniejącego projektu, nowy projekt (create) albo null = bez projektu.
 */
export async function setDraftProject(
  invoiceId: string,
  name: string | null,
  create: boolean,
  projectId?: string | null,
): Promise<{ ok: true; id: string | null; name: string | null } | { error: string }> {
  const supabase = createServiceRoleClient()
  const { data: inv } = await supabase
    .from('sales_invoices')
    .select('id, company_id, status, buyer_name, buyer_nip, source_protocol')
    .eq('id', invoiceId)
    .maybeSingle()
  if (!inv) return { error: IW_T.draftNotFound }
  if (inv.status !== 'draft') return { error: IW_T.draftIssuedProject }
  const sp = (inv.source_protocol ?? {}) as Record<string, unknown> & { warnings?: string[] }
  const save = async (projectId: string | null, label: string | null, how: string | null) => {
    await applyInvoiceProject(invoiceId, inv.company_id, projectId ?? '')
    await supabase
      .from('sales_invoices')
      .update({
        source_protocol: {
          ...sp,
          project_how: how,
          warnings: (sp.warnings ?? []).filter(w => !w.startsWith(IW_T.projectNotFoundPrefix)),
        },
      })
      .eq('id', invoiceId)
    return { ok: true as const, id: projectId, name: label }
  }
  const { list } = await companyProjects(inv.company_id)
  if (projectId) {
    const chosen = list.find(p => p.id === projectId)
    if (!chosen) return { error: IW_T.projectMissing }
    return save(chosen.id, chosen.name, IW_T.projectChosen)
  }
  if (!name) return save(null, null, null)

  if (create) {
    const existing = list.find(p => nameScore(name, p.name) === 1 && nameScore(p.name, name) === 1)
    if (existing) return save(existing.id, existing.name, IW_T.projectChosen)
    const { data: created, error } = await supabase
      .from('projects')
      .insert({
        ...projectFields({
          name,
          buyer_name: inv.buyer_name,
          buyer_nip: inv.buyer_nip,
          contract_number: typeof sp.contract_number === 'string' ? sp.contract_number : null,
          start_date: typeof sp.period_from === 'string' ? sp.period_from : null,
          notes: typeof sp.site_address === 'string' && sp.site_address ? IW_T.siteAddress(sp.site_address) : null,
        }),
        company_id: inv.company_id,
      })
      .select('id, name')
      .single()
    if (error || !created) return { error: IW_T.projectCreateFailed(error?.message ?? '') }
    return save(created.id, created.name, IW_T.projectCreated)
  }
  const scored = list.map(p => ({ p, s: nameScore(name, p.name) })).sort((a, b) => b.s - a.s)
  if (!scored.length || scored[0].s < 0.5 || (scored.length > 1 && scored[1].s === scored[0].s)) {
    const names = list
      .filter(p => p.status === 'active')
      .slice(0, 8)
      .map(p => p.name)
    return { error: IW_T.projectAmbiguous(name, names) }
  }
  return save(scored[0].p.id, scored[0].p.name, IW_T.projectChosen)
}

const monthIdx = (iso: string) => Number(iso.slice(5, 7)) - 1

/**
 * Data wystawienia faktury za sprzedaż z poprzedniego miesiąca (np. protokół z 30.11, prośba 1.12):
 * przy numeracji z miesiącem (nr/MM/RRRR) faktura dostaje datę sprzedaży i kolejny numer z tamtego miesiąca,
 * o ile w tej numeracji nie wystawiono już faktury z późniejszą datą. Numeracja ciągła bez miesiąca: dzisiaj.
 */
export async function chooseIssueDate(
  companyId: string,
  numberPattern: string | null,
  saleDate: string | null,
  today: string,
): Promise<{ date: string; note: string | null }> {
  const keep = { date: today, note: null }
  if (!saleDate || saleDate >= today || saleDate.slice(0, 7) === today.slice(0, 7)) return keep
  if (daysBetween(saleDate, today) > PROTOCOL_DATE_OK_DAYS) return keep
  try {
    const ser = resolveSeries(await numberingContext(companyId), numberPattern)
    if (ser.reset !== 'monthly' && !/\{MM\}/.test(ser.pattern)) return keep
    const supabase = createServiceRoleClient()
    const last = await lastInSequence(supabase, companyId, ser.pattern, ser.reset, saleDate)
    if (!last || last.date <= saleDate)
      return { date: saleDate, note: IW_T.issueAsSale(plDate(saleDate), monthIdx(saleDate)) }
    if (last.date.slice(0, 7) === saleDate.slice(0, 7) && last.date < today)
      return { date: last.date, note: IW_T.issueAsLast(plDate(last.date), String(last.number)) }
    return {
      date: today,
      note: IW_T.issueToday(String(last.number), plDate(last.date), monthIdx(saleDate)),
    }
  } catch (e) {
    console.error('[protocol-draft] data wystawienia:', (e as Error).message)
    return keep
  }
}

export interface ProtocolDraftResult {
  invoiceId: string
  summary: DraftSummary
}

export interface ForeignDraft {
  currency?: string | null
  docLanguage?: string | null
  buyerCountry?: string | null
  buyerVatUe?: string | null
  transactionType?: string | null
}

/**
 * Szkic zagraniczny: waluta z kursem z banku centralnego, język wydruku, nabywca z numerem VAT UE (VIES),
 * rodzaj transakcji. Stawki 0%/np nie są dobierane automatycznie; niejednoznaczna klasyfikacja = ostrzeżenie
 * „potwierdzi księgowa” (wystawienie TAK zablokuje buildInvoice do czasu potwierdzenia).
 */
async function applyForeign(
  input: InvoiceInput,
  fx: ForeignDraft,
  saleDate: string,
  companyId: string,
  warnings: string[],
) {
  const supabase = createServiceRoleClient()
  const cur = String(fx.currency ?? '')
    .trim()
    .toUpperCase()
  if (/^[A-Z]{3}$/.test(cur) && cur !== IW_CURRENCY) {
    input.currency = cur
    input.split_payment = false
    try {
      const r = await fetchHomeRate(cur, saleDate)
      Object.assign(input, {
        exchange_rate: r.rate,
        exchange_rate_date: r.date,
        exchange_rate_table: r.table,
        exchange_rate_source: r.source,
      })
      warnings.push(IW_T.rateFetched(cur, r.rate, r.table, r.date))
    } catch {
      warnings.push(IW_T.rateMissing(cur))
    }
  }
  if (fx.docLanguage) {
    const code = cleanInvoiceLanguage(fx.docLanguage)
    input.doc_language = code
    if (code !== 'pl') warnings.push(IW_T.docLanguage(INVOICE_LANGUAGES.find(l => l.code === code)?.label ?? code))
  }
  const vat = fx.buyerVatUe ? splitVatNumber(fx.buyerCountry, fx.buyerVatUe) : null
  if (vat) {
    Object.assign(input, {
      buyer_id_type: 'UE',
      buyer_nip: null,
      buyer_eu_code: vat.cc,
      buyer_tax_id: vat.num,
      buyer_country: isoCountry(vat.cc),
    })
    // Nabywca z UE ma numer VAT UE zamiast NIP – bez ostrzeżenia „nie znam NIP-u”
    const i = warnings.indexOf(IW_T.noBuyerId)
    if (i >= 0) warnings.splice(i, 1)
    const { data: company } = await supabase.from('companies').select('nip').eq('id', companyId).maybeSingle()
    const nip = String((company as { nip?: string | null } | null)?.nip ?? '').replace(/\D/g, '')
    const v = await checkVies(vat.cc, vat.num, nip ? { country: IW_COUNTRY, number: nip } : null)
    Object.assign(input, {
      vies_status: v.status,
      vies_checked_at: v.checkedAt,
      vies_request_id: v.requestId,
      vies_name: v.name,
      vies_address: v.address,
    })
    if (v.status === 'valid') {
      warnings.push(IW_T.viesValid(`${vat.cc}${vat.num}`, v.name))
      if (!input.buyer_address && v.address) input.buyer_address = v.address
    } else warnings.push(v.status === 'invalid' ? IW_T.viesInvalid(`${vat.cc}${vat.num}`) : IW_T.viesUnavailable)
  } else if (fx.buyerCountry) {
    const c = isoCountry(fx.buyerCountry)
    if (/^[A-Z]{2}$/.test(c)) {
      input.buyer_country = c
      if (c !== IW_COUNTRY && input.buyer_id_type === 'NIP')
        Object.assign(input, { buyer_id_type: 'NONE', buyer_nip: null })
    }
  }
  const type = cleanTransactionType(fx.transactionType)
  if (type) {
    input.transaction_type = type
    // „0%” od użytkownika → stawka właściwa dla rodzaju transakcji (nigdy bez jego słowa)
    const special = (FT_SPECIAL_RATES as Record<string, readonly string[]>)[type]?.[0]
    if (special) input.items = input.items.map(i => (i.vat_rate === IW_ZERO_CODE ? { ...i, vat_rate: special } : i))
  }
  const cls = classifyTransaction(classificationInput(input))
  if (cls.foreign && !type && input.items.some(i => i.vat_rate === IW_ZERO_CODE)) warnings.push(IW_T.zeroNotAuto)
  warnings.push(...cls.errors)
  if (cls.needsConfirmation)
    warnings.push(IW_T.needsAccountant(cls.type ? transactionLabel(cls.type) : '—', cls.reasons))
}

/** Tworzy szkic faktury z protokołu (status „draft”) i dołącza plik protokołu jako załącznik. */
export async function createProtocolDraft(opts: {
  companyId: string
  userId: string
  /** Skąd przyszedł protokół: przycisk „Z protokołu” w aplikacji albo WhatsApp. */
  via?: 'protocol' | 'whatsapp' | 'app'
  reading: ProtocolReading
  file?: { bytes: Uint8Array; mime: string; name: string } | null
  /** Dane podane wprost przez użytkownika (np. prośba o fakturę w wiadomości) – mają pierwszeństwo przed domysłami. */
  overrides?: {
    issueDate?: string | null
    saleDate?: string | null
    dueDays?: number | null
    notes?: string | null
    /** Faktura zagraniczna / walutowa: waluta, język wydruku, kraj i numer VAT UE nabywcy, rodzaj transakcji */
    foreign?: ForeignDraft | null
  }
  /** Projekt tylko przy pewnym dopasowaniu (umowa / nazwa inwestycji), bez przypisywania po poprzednich fakturach nabywcy */
  strictProject?: boolean
  /** Gdy nie ma projektu z tą budową – od razu utwórz nowy (domyślnie tak; false, gdy projekt ustawia wywołujący) */
  autoCreateProject?: boolean
}): Promise<ProtocolDraftResult | { error: string }> {
  const ov = opts.overrides ?? {}
  const { companyId, reading } = opts
  if (!reading.items.length) return { error: IW_T.noItems }
  const supabase = createServiceRoleClient()
  const warnings: string[] = []

  const buyer = await findBuyer(companyId, reading)
  if (buyer?.nip) warnings.push(...(await fillBuyerFromRegistry(buyer)))
  if (!buyer?.nip) warnings.push(IW_T.noBuyerId)
  else if (buyer.matchedBy === 'name') warnings.push(IW_T.buyerByName(buyer.nip))

  const project = await findProject(companyId, reading, buyer?.nip ?? null, !!opts.strictProject)
  // Budowa z protokołu, której nie ma na liście projektów: proponujemy założenie projektu jednym kliknięciem
  const projectSuggestion = project ? null : projectNameFromProtocol(reading)
  if (projectSuggestion) warnings.push(IW_T.projectNotFound(projectSuggestion))

  // Stawka VAT: z protokołu, potem jak na poprzednich fakturach dla tego nabywcy, na końcu 23%
  let vat = reading.vat_rate
  if (vat === null && buyer?.vatRate !== null && buyer?.vatRate !== undefined) {
    vat = buyer.vatRate
    warnings.push(IW_T.vatFromHistory(vat))
  }
  if (vat === null) {
    vat = IW_DEFAULT_VAT
    warnings.push(IW_T.vatDefault)
  }
  const vatCode = vat === 0 ? IW_ZERO_CODE : String(vat)

  const today = ov.issueDate ?? todayPl()
  const saleDate = ov.saleDate ?? reading.period_to ?? reading.protocol_date ?? today
  // Data z protokołu wyraźnie starsza niż kilka dni (np. skopiowana ze starego protokołu) albo z przyszłości: pytamy, zanim ktoś wystawi
  const dateIssue = ov.saleDate ? null : protocolDateIssue(reading, today)
  if (dateIssue) warnings.unshift(dateIssue)
  // Seria numeracji jak na ostatniej fakturze dla tego nabywcy (np. OBE/… albo FMPP/…)
  const numberPattern = buyer?.nip ? await suggestedSeries(companyId, buyer.nip).catch(() => null) : null
  // Sprzedaż z końca poprzedniego miesiąca: data wystawienia i numer z tamtego miesiąca (gdy numeracja na to pozwala)
  const chosenIssue =
    ov.issueDate || dateIssue
      ? { date: today, note: null }
      : await chooseIssueDate(companyId, numberPattern, saleDate, today)
  const issueDate = chosenIssue.date
  if (chosenIssue.note) warnings.push(chosenIssue.note)
  const dueDays = ov.dueDays ?? project?.paymentDays ?? buyer?.dueDays ?? DEFAULT_DUE_DAYS
  // Indywidualny termin z umowy z kontrahentem (kartoteka kontrahenta → „Opcje dodatkowe”), chyba że termin podano wprost
  const termRule =
    ov.dueDays == null
      ? await paymentRuleForBuyer(companyId, {
          nip: buyer?.nip ?? null,
          tax_id: buyer?.nip ?? null,
          name: buyer?.name ?? reading.buyer_name,
        }).catch(() => null)
      : null
  const dueDate = termRule ? dueDateByRule(issueDate, termRule) : addDays(issueDate, dueDays)
  if (termRule) warnings.push(PT_T.draftNote(PT_T.describe(termRule), dueDate))
  const [{ data: accounts }, { data: lastPlace }, { data: company }, { data: settings }] = await Promise.all([
    supabase
      .from('company_bank_accounts')
      .select('id, kind, is_default')
      .eq('company_id', companyId)
      .order('is_default', { ascending: false })
      .order('created_at'),
    supabase
      .from('sales_invoices')
      .select('place_of_issue')
      .eq('company_id', companyId)
      .not('place_of_issue', 'is', null)
      .neq('place_of_issue', '')
      .order('updated_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase.from('companies').select('name, city, invoicing_mode').eq('id', companyId).maybeSingle(),
    supabase.from('invoice_settings').select('*').eq('company_id', companyId).maybeSingle(),
  ])
  const account = (accounts ?? []).find(a => a.kind !== 'vat')
  if (!account) warnings.push(IW_T.noBankAccount)
  if ((company as { invoicing_mode?: string } | null)?.invoicing_mode === 'external')
    warnings.push(IW_T.externalInvoicing)

  const net = reading.items.reduce((s, i) => s + i.net, 0)
  const grossApprox = net * (1 + vat / 100)
  // Ten sam nabywca i ta sama kwota w ostatnich dniach (np. prośba wysłana dwa razy): ostrzeżenie przed „TAK”
  const dup = await similarInvoiceWarning(
    companyId,
    { nip: buyer?.nip ?? null, name: buyer?.name ?? reading.buyer_name },
    net,
  )
  if (dup) warnings.unshift(dup)
  const period =
    reading.period_from && reading.period_to
      ? IW_T.periodRange(plDate(reading.period_from), plDate(reading.period_to))
      : reading.period_to
        ? IW_T.periodTo(plDate(reading.period_to))
        : null
  const notes =
    ov.notes !== undefined
      ? (ov.notes ?? '')
      : IW_T.protocolNotes(
          reading.protocol_date ? plDate(reading.protocol_date) : null,
          reading.contract_number,
          reading.site,
          period,
        )

  const input: InvoiceInput & { project_id?: string | null } = {
    company_id: companyId,
    kind: 'VAT',
    issue_date: issueDate,
    sale_date: saleDate,
    due_date: dueDate,
    place_of_issue:
      (lastPlace?.place_of_issue as string | undefined) ??
      (settings as { default_place_of_issue?: string } | null)?.default_place_of_issue ??
      company?.city ??
      null,
    payment_method: 'transfer',
    bank_account_id: account?.id ?? null,
    currency: IW_CURRENCY,
    calc_from: 'net',
    ...buyerIdFields(buyer?.nip ?? null),
    buyer_name: buyer?.name ?? reading.buyer_name,
    buyer_address: buyer?.address ?? null,
    buyer_postal_code: buyer?.postal_code ?? null,
    buyer_city: buyer?.city ?? null,
    buyer_country: IW_COUNTRY,
    buyer_email: buyer?.email ?? null,
    split_payment: !!buyer?.nip && grossApprox > MPP_THRESHOLD,
    notes: notes.slice(0, 1000),
    number_pattern: numberPattern,
    items: reading.items.map(i => ({
      name: i.name,
      unit: i.unit,
      quantity: i.quantity,
      unit_price: i.unit_price,
      vat_rate: vatCode,
    })),
  }
  if (ov.foreign) await applyForeign(input, ov.foreign, saleDate, companyId, warnings)
  const built = buildInvoice(input, false)
  if ('errors' in built) return { error: built.errors[0] }

  const { data: row, error } = await supabase
    .from('sales_invoices')
    .insert({
      ...built.row,
      ...(input.buyer_id_type === 'UE' ? {} : buyerIdFields(buyer?.nip ?? null)),
      status: 'draft',
      created_by: opts.userId,
      created_via: opts.via ?? 'protocol',
      source_protocol: { ...reading, warnings },
    })
    .select('id')
    .single()
  if (error || !row) return { error: safeErrorText(error?.message) || IW_T.saveFailed }
  const itemsErr = await saveItems(row.id, built.items)
  if (itemsErr) {
    await supabase.from('sales_invoices').delete().eq('id', row.id)
    return { error: itemsErr }
  }
  if (project)
    await applyInvoiceProject(row.id, companyId, project.id).catch(e =>
      console.error('[protocol-draft] projekt:', (e as Error).message),
    )

  if (opts.file) {
    try {
      const ext = opts.file.mime === 'application/pdf' ? 'pdf' : opts.file.mime.split('/')[1] || 'jpg'
      const path = `${companyId}/app/${row.id}/${crypto.randomUUID().slice(0, 8)}-protokol.${ext}`
      const up = await supabase.storage
        .from(ATTACHMENTS_BUCKET)
        .upload(path, Buffer.from(opts.file.bytes), { contentType: opts.file.mime })
      if (!up.error) {
        await supabase.from('sales_invoice_attachments').insert({
          company_id: companyId,
          invoice_id: row.id,
          kind: 'work_protocol',
          file_name: (opts.file.name || `protokol.${ext}`).slice(0, 200),
          storage_path: path,
          mime_type: opts.file.mime,
          size_bytes: opts.file.bytes.length,
          uploaded_by: opts.userId,
        })
      } else console.error('[protocol-draft] załącznik:', up.error.message)
    } catch (e) {
      console.error('[protocol-draft] załącznik:', (e as Error).message)
    }
  }
  if (reading.confidence < 0.7 || reading.note) warnings.push(reading.note ?? IW_T.readingUncertain)
  await supabase
    .from('sales_invoices')
    .update({
      source_protocol: {
        ...reading,
        warnings,
        project_how: project?.how ?? null,
        project_suggestion: projectSuggestion,
      },
    })
    .eq('id', row.id)
  // Budowy z protokołu nie ma jeszcze w Projektach: tworzymy projekt od razu (z nabywcą i umową), faktura do niego trafia
  if (projectSuggestion && opts.autoCreateProject !== false) {
    const made = await setDraftProject(row.id, projectSuggestion, true).catch(e => ({ error: (e as Error).message }))
    if ('error' in made) console.error('[protocol-draft] nowy projekt:', made.error)
    else {
      const i = warnings.findIndex(w => w.startsWith(IW_T.projectNotFoundPrefix))
      if (i >= 0) warnings.splice(i, 1)
    }
  }

  return { invoiceId: row.id, summary: await draftSummary(row.id, warnings) }
}

/** Dane szkicu do podsumowania (WhatsApp / aplikacja). */
export async function draftSummary(invoiceId: string, warnings?: string[]): Promise<DraftSummary> {
  const supabase = createServiceRoleClient()
  const { data: inv } = await supabase.from('sales_invoices').select('*').eq('id', invoiceId).single()
  const [{ data: items }, { data: company }, project] = await Promise.all([
    supabase
      .from('sales_invoice_items')
      .select('*')
      .eq('invoice_id', invoiceId)
      .eq('is_before', false)
      .order('position'),
    supabase.from('companies').select('name').eq('id', inv.company_id).maybeSingle(),
    inv.project_id
      ? supabase.from('projects').select('name').eq('id', inv.project_id).maybeSingle()
      : Promise.resolve({ data: null }),
  ])
  let nextNumber: string | null = null
  try {
    const ser = resolveSeries(await numberingContext(inv.company_id), inv.number_pattern, {
      splitPayment: !!inv.split_payment,
    })
    nextNumber = await previewNextNumber(
      supabase,
      inv.company_id,
      ser.pattern,
      ser.reset,
      inv.issue_date ?? todayPl(),
      ser.key,
    )
  } catch {
    nextNumber = null
  }
  return {
    invoiceId,
    companyName: company?.name ?? '',
    buyerName: inv.buyer_name,
    buyerNip: inv.buyer_nip,
    items: (items ?? []).map(i => ({
      name: i.name,
      unit: i.unit,
      quantity: Number(i.quantity),
      unit_price: Number(i.unit_price),
      net: Number(i.net),
      vat_rate: i.vat_rate,
    })),
    net: Number(inv.net_total),
    vat: Number(inv.vat_total),
    gross: Number(inv.gross_total),
    currency: inv.currency,
    issueDate: inv.issue_date,
    saleDate: inv.sale_date,
    dueDate: inv.due_date,
    dueDays: inv.due_date ? daysBetween(inv.issue_date, inv.due_date) : null,
    splitPayment: !!inv.split_payment,
    projectName: (project as { data: { name?: string } | null }).data?.name ?? null,
    projectHow:
      (inv.project_id && (inv.source_protocol as { project_how?: string | null } | null)?.project_how) || null,
    projectOptions: inv.project_id ? [] : await projectOptions(inv.company_id),
    projectSuggestion: inv.project_id
      ? null
      : ((inv.source_protocol as { project_suggestion?: string | null } | null)?.project_suggestion ?? null),
    nextNumber,
    warnings: warnings ?? (inv.source_protocol as { warnings?: string[] } | null)?.warnings ?? [],
    link: withCompany(`${APP_URL()}/invoices/sales/${invoiceId}`, inv.company_id as string),
  }
}

async function loadDraft(invoiceId: string) {
  const supabase = createServiceRoleClient()
  const { data: inv } = await supabase.from('sales_invoices').select('*').eq('id', invoiceId).maybeSingle()
  if (!inv) return null
  const { data: items } = await supabase
    .from('sales_invoice_items')
    .select('*')
    .eq('invoice_id', invoiceId)
    .order('position')
  return { inv, items: items ?? [] }
}

/** Poprawka szkicu z WhatsAppa: stawka VAT wszystkich pozycji albo termin płatności (dni od wystawienia). */
export async function updateProtocolDraft(
  invoiceId: string,
  patch: { vat_rate?: string; due_days?: number; sale_date?: string; issue_date?: string },
): Promise<{ ok: true } | { error: string }> {
  const d = await loadDraft(invoiceId)
  if (!d) return { error: IW_T.draftNotFound }
  if (d.inv.status !== 'draft') return { error: IW_T.draftIssued }
  const input = {
    ...(d.inv as unknown as InvoiceInput),
    items: d.items.map(i => ({ ...i, vat_rate: patch.vat_rate ?? i.vat_rate })) as InvoiceInput['items'],
  }
  if (patch.due_days !== undefined) input.due_date = addDays(d.inv.issue_date, patch.due_days)
  // Termin z umowy z kontrahentem liczy się od nowa po zmianie daty wystawienia (zamiast przesuwać o tyle samo dni)
  const termRule =
    patch.due_days === undefined && (patch.issue_date || patch.sale_date)
      ? await paymentRuleForBuyer(d.inv.company_id as string, {
          nip: d.inv.buyer_nip,
          tax_id: d.inv.buyer_tax_id,
          name: d.inv.buyer_name,
        }).catch(() => null)
      : null
  if (patch.issue_date) {
    // Data wystawienia podana wprost (np. po odmowie wystawienia „wstecz”): termin płatności przesuwa się razem z nią
    const dueDays = d.inv.due_date ? daysBetween(d.inv.issue_date, d.inv.due_date) : DEFAULT_DUE_DAYS
    input.issue_date = patch.issue_date
    input.due_date = termRule ? dueDateByRule(patch.issue_date, termRule) : addDays(patch.issue_date, dueDays)
  }
  const sp0 = (d.inv.source_protocol ?? null) as
    ({ protocol_date?: string | null; warnings?: string[] } & Record<string, unknown>) | null
  let issueNote: string | null = null
  if (patch.sale_date) {
    input.sale_date = patch.sale_date
    // Poprawiona data sprzedaży może zmienić datę wystawienia (numer z poprzedniego miesiąca); termin płatności zostaje w dniach
    const chosen = await chooseIssueDate(
      d.inv.company_id,
      (d.inv.number_pattern as string | null) ?? null,
      patch.sale_date,
      todayPl(),
    )
    const dueDays = d.inv.due_date ? daysBetween(d.inv.issue_date, d.inv.due_date) : DEFAULT_DUE_DAYS
    input.issue_date = chosen.date
    input.due_date = termRule ? dueDateByRule(chosen.date, termRule) : addDays(chosen.date, patch.due_days ?? dueDays)
    issueNote = chosen.note
    // „Na podstawie protokołu odbioru robót z dnia …” – poprawiona data także w uwagach
    if (sp0?.protocol_date && typeof input.notes === 'string')
      input.notes = input.notes.replace(
        IW_T.protocolNotesDate(plDate(sp0.protocol_date)),
        IW_T.protocolNotesDate(plDate(patch.sale_date)),
      )
  }
  const built = buildInvoice(input, false)
  if ('errors' in built) return { error: built.errors[0] }
  // MPP: przelicz po zmianie stawki (brutto mogło przejść przez próg)
  const gross = Number(built.row.gross_total)
  built.row.split_payment = !!d.inv.buyer_nip && gross > MPP_THRESHOLD
  const supabase = createServiceRoleClient()
  const { error } = await supabase.from('sales_invoices').update(built.row).eq('id', invoiceId)
  if (error) return { error: safeErrorText(error.message) }
  const e2 = await saveItems(invoiceId, built.items)
  if (e2) return { error: e2 }
  // Użytkownik podał właściwą datę: pytanie o datę protokołu przestaje być aktualne
  if (patch.sale_date && sp0) {
    await supabase
      .from('sales_invoices')
      .update({
        source_protocol: {
          ...sp0,
          protocol_date: sp0.protocol_date ? patch.sale_date : (sp0.protocol_date ?? null),
          date_confirmed: patch.sale_date,
          warnings: [
            ...(sp0.warnings ?? []).filter(w => !w.startsWith(PROTOCOL_DATE_WARNING) && !w.startsWith(ISSUE_DATE_NOTE)),
            ...(issueNote ? [issueNote] : []),
          ],
        },
      })
      .eq('id', invoiceId)
  }
  if (patch.issue_date && !patch.sale_date && sp0) {
    await supabase
      .from('sales_invoices')
      .update({
        source_protocol: { ...sp0, warnings: (sp0.warnings ?? []).filter(w => !w.startsWith(ISSUE_DATE_NOTE)) },
      })
      .eq('id', invoiceId)
  }
  // Ostrzeżenie o stawce przestaje być aktualne
  if (patch.vat_rate && d.inv.source_protocol) {
    const sp = d.inv.source_protocol as { warnings?: string[] }
    await supabase
      .from('sales_invoices')
      .update({
        source_protocol: { ...sp, warnings: (sp.warnings ?? []).filter(w => !w.startsWith(IW_T.vatWarningPrefix)) },
      })
      .eq('id', invoiceId)
  }
  return { ok: true }
}

/** Usuwa szkic (odpowiedź „NIE”). Wystawionej faktury nie rusza. */
export async function deleteProtocolDraft(invoiceId: string): Promise<boolean> {
  const supabase = createServiceRoleClient()
  const { data: atts } = await supabase
    .from('sales_invoice_attachments')
    .select('storage_path')
    .eq('invoice_id', invoiceId)
  const { error, count } = await supabase
    .from('sales_invoices')
    .delete({ count: 'exact' })
    .eq('id', invoiceId)
    .eq('status', 'draft')
  if (error || !count) return false
  const paths = (atts ?? []).map(a => a.storage_path).filter(Boolean)
  if (paths.length)
    await supabase.storage
      .from(ATTACHMENTS_BUCKET)
      .remove(paths)
      .catch(() => undefined)
  return true
}

/**
 * Wystawia szkic po potwierdzeniu (pełna walidacja jak przy przycisku „Wystaw”), a gdy firma ma
 * połączenie z KSeF i ksef=true — wysyła fakturę do KSeF. Zwraca tekst dla użytkownika.
 */
export async function issueProtocolInvoice(
  invoiceId: string,
  opts: { ksef: boolean; userId?: string | null; links?: boolean },
): Promise<{ ok: boolean; message: string; number?: string }> {
  const d = await loadDraft(invoiceId)
  if (!d) return { ok: false, message: IW_T.noDraft }
  if (d.inv.status !== 'draft') return { ok: false, message: IW_T.alreadyIssued(d.inv.number ?? '') }
  const check = buildInvoice(
    {
      ...(d.inv as unknown as InvoiceInput),
      advance_refs: [],
      items: d.items.filter(i => !i.is_before) as InvoiceInput['items'],
    },
    true,
  )
  if ('errors' in check) return { ok: false, message: IW_T.cannotIssue(check.errors.join('; ')) }
  if (d.inv.buyer_id_type === 'NIP' && !isValidUaTaxId(d.inv.buyer_nip))
    return { ok: false, message: IW_T.invalidBuyerId }

  const r = await issueInvoice(invoiceId, opts.userId)
  if ('error' in r) {
    // Data wystawienia przed ostatnią fakturą w numeracji: na WhatsAppie można ją od razu zmienić
    const hint = r.error.startsWith(IW_T.issueDateErrorStart) ? IW_T.issueDateHint : ''
    return { ok: false, message: IW_T.issueFailed(r.error, hint) }
  }
  const gross = plMoney(Number(d.inv.gross_total), d.inv.currency)
  const lines = [IW_T.issued(r.number, d.inv.buyer_name, gross)]
  if (IW_KSEF && !opts.ksef) lines.push(IW_T.issuedNoKsef)
  else if (IW_KSEF) {
    // PL: KSeF; SK: eFaktúra (Peppol), gdy włączona – pusta linijka = nic do dopisania
    const sent = await sendIssuedInvoice(d.inv.company_id, invoiceId, opts.userId ?? null)
    if (sent) lines.push(sent)
  }
  // Faktura do przesłania dalej: link w aplikacji i publiczny link dla klienta (podgląd i PDF)
  if (opts.links !== false) lines.push(...(await issuedLinks(invoiceId, d.inv.company_id)))
  return { ok: true, number: r.number, message: lines.join('\n') }
}

/** Linki po wystawieniu: faktura w aplikacji i publiczny podgląd dla klienta (/f/token) z pobraniem PDF. */
async function issuedLinks(invoiceId: string, companyId: string): Promise<string[]> {
  const out = [IW_T.linkApp(withCompany(`${APP_URL()}/invoices/sales/${invoiceId}`, companyId))]
  try {
    const token = await ensureShareToken(invoiceId, companyId, { renew: true })
    if (token) out.push(IW_T.linkClient(`${APP_URL()}/f/${token}`))
  } catch (e) {
    console.error('[protocol-draft] link dla klienta:', (e as Error).message)
  }
  return out
}

/** Uzupełnia adres (i dla nowego nabywcy – oficjalną nazwę) z rejestru kraju. Zwraca ostrzeżenia. */
async function fillBuyerFromRegistry(buyer: BuyerMatch): Promise<string[]> {
  if (!buyer.nip) return []
  if (!isValidBuyerId(buyer.nip)) return [IW_T.buyerIdInvalid(buyer.nip)]
  const idNote = buyerIdWarning(buyer.nip)
  const out = await registryNotes(buyer)
  return idNote ? [...out, idNote] : out
}

async function registryNotes(buyer: BuyerMatch): Promise<string[]> {
  if (!buyer.nip) return []
  if (buyer.known && buyer.address) return []
  const reg = await lookupBuyerRegistry(buyer.nip)
  if (reg.status === 'not_found') return buyer.known ? [] : [IW_T.buyerNotInRegistry(buyer.nip)]
  if (reg.status !== 'found') return []
  if (!buyer.address) {
    buyer.address = reg.address
    buyer.postal_code = reg.postal_code
    buyer.city = reg.city
  }
  // Nowy nabywca: na fakturze pełna nazwa z rejestru zamiast skrótu z wiadomości („firma X”)
  if (!buyer.known && reg.name) {
    buyer.name = reg.name
    return [IW_T.buyerFromRegistry(reg.name)]
  }
  return []
}

/** Ostrzeżenie o możliwym dublu: ta sama kwota netto dla tego nabywcy w ostatnich 45 dniach (szkice i wystawione). */
async function similarInvoiceWarning(
  companyId: string,
  buyer: { nip: string | null; name: string | null },
  net: number,
  exceptId?: string | null,
): Promise<string | null> {
  // Identyfikator spoza kolumny NIP (np. SK IČO, UA ЄДРПОУ) – dubla szukamy po nazwie
  if (buyer.nip && !buyerIdFields(buyer.nip).buyer_nip) buyer = { nip: null, name: buyer.name }
  if (!buyer.nip && !buyer.name) return null
  try {
    const supabase = createServiceRoleClient()
    const since = new Date(Date.now() - 45 * 86_400_000).toISOString()
    let q = supabase
      .from('sales_invoices')
      .select('id, number, status, buyer_name, buyer_nip, net_total, gross_total, issue_date, created_at')
      .eq('company_id', companyId)
      .gte('created_at', since)
      .gte('net_total', net - 0.01)
      .lte('net_total', net + 0.01)
      .limit(50)
    if (buyer.nip) q = q.eq('buyer_nip', buyer.nip)
    const { data } = await q
    const hit = findSimilarInvoice(data ?? [], buyer, net, exceptId)
    if (!hit) return null
    const label = hit.status === 'draft' || !hit.number ? IW_T.draftLabel : hit.number
    return IW_T.duplicate(
      label,
      plDate((hit.issue_date ?? hit.created_at ?? '').slice(0, 10)),
      plMoney(Number(hit.gross_total), IW_CURRENCY),
    )
  } catch (e) {
    console.error('[protocol-draft] dubel:', (e as Error).message)
    return null
  }
}

/**
 * Uzupełnienie nabywcy w szkicu z WhatsAppa („NIP 1234567890”): identyfikator, dane z rejestru i ponowne sprawdzenie dubla.
 */
export async function setDraftBuyerId(invoiceId: string, rawId: string): Promise<{ ok: true } | { error: string }> {
  const id = cleanBuyerId(rawId)
  if (!id || !isValidBuyerId(id)) return { error: IW_T.buyerIdBad(rawId) }
  const d = await loadDraft(invoiceId)
  if (!d) return { error: IW_T.draftNotFound }
  if (d.inv.status !== 'draft') return { error: IW_T.draftIssued }
  const buyer: BuyerMatch = {
    name: d.inv.buyer_name,
    nip: id,
    address: null,
    postal_code: null,
    city: null,
    country: IW_COUNTRY,
    email: d.inv.buyer_email ?? null,
    vatRate: null,
    dueDays: null,
    matchedBy: 'nip',
    known: false,
  }
  const notes = await fillBuyerFromRegistry(buyer)
  const supabase = createServiceRoleClient()
  const sp = (d.inv.source_protocol ?? {}) as Record<string, unknown> & { warnings?: string[] }
  const keep = (sp.warnings ?? []).filter(
    w => w !== IW_T.noBuyerId && !w.startsWith(IW_T.duplicatePrefix) && !notes.includes(w),
  )
  const dup = await similarInvoiceWarning(
    d.inv.company_id,
    { nip: id, name: buyer.name },
    Number(d.inv.net_total),
    invoiceId,
  )
  const gross = Number(d.inv.gross_total)
  const { error } = await supabase
    .from('sales_invoices')
    .update({
      ...buyerIdFields(id),
      buyer_name: buyer.name,
      buyer_address: buyer.address ?? d.inv.buyer_address,
      buyer_postal_code: buyer.postal_code ?? d.inv.buyer_postal_code,
      buyer_city: buyer.city ?? d.inv.buyer_city,
      split_payment: gross > MPP_THRESHOLD,
      source_protocol: { ...sp, buyer_nip: id, warnings: [...(dup ? [dup] : []), ...keep, ...notes] },
    })
    .eq('id', invoiceId)
    .eq('status', 'draft')
  if (error) return { error: safeErrorText(error.message) }
  return { ok: true }
}

/** Numer faktury z tekstu, np. „protokół do faktury FMPP/95/10/2026” → „FMPP/95/10/2026”. */
export function invoiceNumberFromText(text: string): string | null {
  const m = text.match(/faktur\S*\s+(?:nr\.?|numer)?\s*:?\s*([A-Za-z0-9][\w\-.]*\/[\w\-./]*\d[\w\-./]*)/i)
  return m ? m[1].replace(/[.,;]+$/, '') : null
}

/**
 * Dołącza protokół do już istniejącej faktury sprzedaży (wystawionej w aplikacji albo pobranej z KSeF) po jej numerze.
 */
export async function attachProtocolToInvoice(opts: {
  companyId: string
  userId: string
  number: string
  file: { bytes: Uint8Array; mime: string; name: string }
}): Promise<{ ok: true; label: string } | { error: string }> {
  const supabase = createServiceRoleClient()
  const [{ data: app }, { data: ksef }] = await Promise.all([
    supabase
      .from('sales_invoices')
      .select('id, number, buyer_name, gross_total')
      .eq('company_id', opts.companyId)
      .ilike('number', opts.number)
      .neq('status', 'cancelled')
      .limit(2),
    supabase
      .from('ksef_imported_invoices')
      .select('id, invoice_number, buyer_name, gross_amount')
      .eq('company_id', opts.companyId)
      .eq('subject_type', 'Subject1')
      .ilike('invoice_number', opts.number)
      .limit(2),
  ])
  const own = app ?? []
  // Faktura wystawiona tutaj wraca też z KSeF – wtedy przypinamy do tej z aplikacji
  const target = own.length
    ? { source: 'app' as const, id: own[0].id as string, label: `${own[0].number} (${own[0].buyer_name ?? ''})` }
    : (ksef ?? []).length
      ? {
          source: 'ksef' as const,
          id: ksef![0].id as string,
          label: `${ksef![0].invoice_number} (${ksef![0].buyer_name ?? ''})`,
        }
      : null
  if (!target) return { error: IW_T.protocolInvoiceNotFound(opts.number) }
  const ext = opts.file.mime === 'application/pdf' ? 'pdf' : opts.file.mime.split('/')[1] || 'jpg'
  const path = `${opts.companyId}/${target.source}/${target.id}/${crypto.randomUUID().slice(0, 8)}-protokol.${ext}`
  const up = await supabase.storage
    .from(ATTACHMENTS_BUCKET)
    .upload(path, Buffer.from(opts.file.bytes), { contentType: opts.file.mime })
  if (up.error) return { error: IW_T.protocolFileSaveFailed(up.error.message) }
  const { error } = await supabase.from('sales_invoice_attachments').insert({
    company_id: opts.companyId,
    [target.source === 'app' ? 'invoice_id' : 'ksef_invoice_id']: target.id,
    kind: 'work_protocol',
    file_name: opts.file.name.slice(0, 200),
    storage_path: path,
    mime_type: opts.file.mime,
    size_bytes: opts.file.bytes.length,
    uploaded_by: opts.userId,
  })
  if (error) {
    await supabase.storage
      .from(ATTACHMENTS_BUCKET)
      .remove([path])
      .catch(() => undefined)
    return { error: safeErrorText(error.message) }
  }
  return { ok: true, label: target.label.replace(/ \(\)$/, '') }
}
