import crypto from 'crypto'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { buildInvoice, issueInvoice, saveItems, type InvoiceInput } from './invoice-service'
import { applyInvoiceProject, projectFields } from './projects'
import { lastInSequence, previewNextNumber } from './ksef-numbering'
import { numberingContext, resolveSeries, suggestedSeries } from './number-series'
import { cleanNip, isValidNip } from './validators'
import { sendInvoicesToKsef } from '@/lib/ksef/send-invoices'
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
  type DraftSummary,
} from './protocol-core'
import { withCompany } from '@/lib/company-link'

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
}

async function findBuyer(companyId: string, reading: ProtocolReading): Promise<BuyerMatch | null> {
  const supabase = createServiceRoleClient()
  const [app, ksef, contacts] = await Promise.all([
    supabase
      .from('sales_invoices')
      .select('buyer_name, buyer_nip, buyer_address, buyer_postal_code, buyer_city, buyer_country, buyer_email, net_total, vat_total, issue_date, due_date')
      .eq('company_id', companyId)
      .eq('status', 'issued')
      .not('buyer_name', 'is', null)
      .order('issue_date', { ascending: false })
      .limit(1000),
    supabase
      .from('ksef_imported_invoices')
      .select('buyer_name, buyer_nip, net_amount, vat_amount, issue_date, due_date')
      .eq('company_id', companyId)
      .eq('subject_type', 'Subject1')
      .not('buyer_name', 'is', null)
      .order('issue_date', { ascending: false })
      .limit(1000),
    supabase.from('invoice_contractors').select('name, nip, address, postal_code, city, country, email').eq('company_id', companyId).limit(2000),
  ])
  type Row = { name: string; nip: string | null; net: number; vat: number; issue: string | null; due: string | null; addr?: Partial<BuyerMatch> }
  const rows: Row[] = [
    ...(app.data ?? []).map(r => ({
      name: String(r.buyer_name),
      nip: cleanNip(r.buyer_nip) || null,
      net: Number(r.net_total),
      vat: Number(r.vat_total),
      issue: r.issue_date,
      due: r.due_date,
      addr: { address: r.buyer_address, postal_code: r.buyer_postal_code, city: r.buyer_city, country: r.buyer_country || 'PL', email: r.buyer_email },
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
  const people = (contacts.error ? [] : contacts.data ?? []).map(c => ({ ...c, nip: cleanNip(c.nip) || null }))

  // 1. Zgodny NIP, 2. najbardziej podobna nazwa (co najmniej 60% słów)
  let nip = reading.buyer_nip
  let matchedBy: BuyerMatch['matchedBy'] = nip ? 'nip' : 'none'
  if (!nip && reading.buyer_name) {
    const scored = new Map<string, number>()
    for (const r of rows) if (r.nip) scored.set(r.nip, Math.max(scored.get(r.nip) ?? 0, nameScore(reading.buyer_name, r.name)))
    for (const c of people) if (c.nip) scored.set(c.nip, Math.max(scored.get(c.nip) ?? 0, nameScore(reading.buyer_name, c.name)))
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
  const vatRate = mostCommon(mine.slice(0, 10).map(r => vatRateFromAmounts(r.net, r.vat)).filter((v): v is number => v !== null))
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
    country: 'PL',
    email: withAddr?.addr?.email ?? contact?.email ?? null,
    vatRate,
    dueDays,
    matchedBy,
  }
}

/** Adres z Białej Listy VAT (bez klucza API). Nie rzuca. */
export async function whitelistAddress(nip: string): Promise<ReturnType<typeof splitAddress> & { name: string | null }> {
  const empty = { address: null, postal_code: null, city: null, name: null }
  try {
    const res = await fetch(`https://wl-api.mf.gov.pl/api/search/nip/${nip}?date=${todayPl()}`, { signal: AbortSignal.timeout(6000) })
    if (!res.ok) return empty
    const j = (await res.json()) as { result?: { subject?: { name?: string; workingAddress?: string; residenceAddress?: string } } }
    const s = j.result?.subject
    if (!s) return empty
    return { ...splitAddress(s.workingAddress || s.residenceAddress), name: s.name ?? null }
  } catch {
    return empty
  }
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
    supabase.from('project_contracts').select('project_id, contract_number, counterparty_nip, subject, payment_days, status').eq('company_id', companyId),
  ])
  return { list: projects ?? [], cons: contracts.error ? [] : contracts.data ?? [] }
}

/** Nazwy aktywnych projektów do podpowiedzi „PROJEKT nazwa”. */
export async function projectOptions(companyId: string, max = 6): Promise<string[]> {
  const { list } = await companyProjects(companyId)
  return list.filter(p => p.status === 'active').slice(0, max).map(p => p.name as string)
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
    const c = cons.filter(x => x.project_id === id).sort((a, b) => (a.status === 'confirmed' ? -1 : 0) - (b.status === 'confirmed' ? -1 : 0))[0]
    return typeof c?.payment_days === 'number' ? c.payment_days : null
  }
  const pick = (p: (typeof list)[number], how: string) => ({ id: p.id as string, name: p.name as string, paymentDays: payDays(p.id), how })

  const wanted = normContract(reading.contract_number)
  if (wanted) {
    const byContract =
      list.find(p => normContract(p.contract_number) === wanted) ??
      list.find(p => cons.some(c => c.project_id === p.id && normContract(c.contract_number) === wanted))
    if (byContract) return pick(byContract, `po numerze umowy ${reading.contract_number}`)
  }
  for (const site of [reading.site, reading.site_address].filter((x): x is string => !!x)) {
    const scored = list
      .map(p => {
        const subjects = cons.filter(c => c.project_id === p.id).map(c => c.subject as string | null)
        const best = Math.max(nameScore(site, p.name), ...[p.notes, ...subjects].map(t => (t ? nameScore(site, t) * 0.9 : 0)))
        return { p, s: best }
      })
      .sort((a, b) => b.s - a.s)
    if (scored[0].s >= 0.6 && (scored.length === 1 || scored[1].s < scored[0].s)) return pick(scored[0].p, `po budowie „${site}”`)
  }
  if (strict) {
    // Nazwa inwestycji bywa tylko w treści pozycji („… na inwestycji HOSSA Chwarzno …”): wszystkie słowa nazwy projektu muszą w niej być
    const hit = projectNamedIn(list, reading.items.map(i => i.name).join(' '))
    return hit ? pick(hit, 'po nazwie inwestycji w treści pozycji') : null
  }
  if (buyerNip) {
    // Poprzednie faktury tego nabywcy przypisane do projektu (z KSeF i z aplikacji)
    const supabase = createServiceRoleClient()
    const [k, a] = await Promise.all([
      supabase.from('ksef_imported_invoices').select('project_id').eq('company_id', companyId).eq('buyer_nip', buyerNip).not('project_id', 'is', null).order('issue_date', { ascending: false }).limit(5),
      supabase.from('sales_invoices').select('project_id').eq('company_id', companyId).eq('buyer_nip', buyerNip).not('project_id', 'is', null).order('issue_date', { ascending: false }).limit(5),
    ])
    const ids = [...new Set([...(a.data ?? []), ...(k.data ?? [])].map(r => r.project_id as string))]
    const active = ids.map(id => list.find(p => p.id === id)).filter((p): p is (typeof list)[number] => !!p && p.status === 'active')
    if (active.length === 1) return pick(active[0], 'po poprzednich fakturach dla tego nabywcy')
    const ofBuyer = list.filter(
      p => p.status === 'active' && (cleanNip(p.buyer_nip) === buyerNip || cons.some(c => c.project_id === p.id && cleanNip(c.counterparty_nip) === buyerNip)),
    )
    if (ofBuyer.length === 1) return pick(ofBuyer[0], 'jako jedyny projekt tego nabywcy')
  }
  return null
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
  const { data: inv } = await supabase.from('sales_invoices').select('id, company_id, status, buyer_name, buyer_nip, source_protocol').eq('id', invoiceId).maybeSingle()
  if (!inv) return { error: 'Nie znalazłem szkicu' }
  if (inv.status !== 'draft') return { error: 'Ta faktura jest już wystawiona – projekt zmienisz w aplikacji' }
  const sp = (inv.source_protocol ?? {}) as Record<string, unknown> & { warnings?: string[] }
  const save = async (projectId: string | null, label: string | null, how: string | null) => {
    await applyInvoiceProject(invoiceId, inv.company_id, projectId ?? '')
    await supabase
      .from('sales_invoices')
      .update({ source_protocol: { ...sp, project_how: how, warnings: (sp.warnings ?? []).filter(w => !w.startsWith('Nie znalazłem projektu')) } })
      .eq('id', invoiceId)
    return { ok: true as const, id: projectId, name: label }
  }
  const { list } = await companyProjects(inv.company_id)
  if (projectId) {
    const chosen = list.find(p => p.id === projectId)
    if (!chosen) return { error: 'Nie znalazłem tego projektu' }
    return save(chosen.id, chosen.name, 'wybrany przez Ciebie')
  }
  if (!name) return save(null, null, null)

  if (create) {
    const existing = list.find(p => nameScore(name, p.name) === 1 && nameScore(p.name, name) === 1)
    if (existing) return save(existing.id, existing.name, 'wybrany przez Ciebie')
    const { data: created, error } = await supabase
      .from('projects')
      .insert({
        ...projectFields({
          name,
          buyer_name: inv.buyer_name,
          buyer_nip: inv.buyer_nip,
          contract_number: typeof sp.contract_number === 'string' ? sp.contract_number : null,
          start_date: typeof sp.period_from === 'string' ? sp.period_from : null,
          notes: typeof sp.site_address === 'string' && sp.site_address ? `Adres budowy: ${sp.site_address}` : null,
        }),
        company_id: inv.company_id,
      })
      .select('id, name')
      .single()
    if (error || !created) return { error: `Nie udało się założyć projektu: ${error?.message ?? ''}`.trim() }
    return save(created.id, created.name, 'nowy, założony przez Ciebie')
  }
  const scored = list.map(p => ({ p, s: nameScore(name, p.name) })).sort((a, b) => b.s - a.s)
  if (!scored.length || scored[0].s < 0.5 || (scored.length > 1 && scored[1].s === scored[0].s)) {
    const names = list.filter(p => p.status === 'active').slice(0, 8).map(p => p.name)
    return {
      error: `Nie znalazłem jednoznacznie projektu „${name}”.${names.length ? ` Twoje projekty: ${names.join(', ')}.` : ''} Możesz założyć nowy: PROJEKT NOWY ${name}`,
    }
  }
  return save(scored[0].p.id, scored[0].p.name, 'wybrany przez Ciebie')
}

const MONTHS_GEN = ['stycznia', 'lutego', 'marca', 'kwietnia', 'maja', 'czerwca', 'lipca', 'sierpnia', 'września', 'października', 'listopada', 'grudnia']
const MONTH_NAMES = ['styczniowy', 'lutowy', 'marcowy', 'kwietniowy', 'majowy', 'czerwcowy', 'lipcowy', 'sierpniowy', 'wrześniowy', 'październikowy', 'listopadowy', 'grudniowy']
const monthName = (iso: string) => MONTH_NAMES[Number(iso.slice(5, 7)) - 1] ?? ''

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
      return { date: saleDate, note: `${ISSUE_DATE_NOTE} ${plDate(saleDate)} (jak data sprzedaży), więc faktura dostanie kolejny ${monthName(saleDate)} numer.` }
    if (last.date.slice(0, 7) === saleDate.slice(0, 7) && last.date < today)
      return { date: last.date, note: `${ISSUE_DATE_NOTE} ${plDate(last.date)}, taka jak ostatniej faktury ${last.number} – wcześniejszej nie można, bo numery muszą iść po kolei datami.` }
    return {
      date: today,
      note: `${ISSUE_DATE_NOTE} dzisiejsza: w tej numeracji jest już faktura ${last.number} z ${plDate(last.date)}, więc tej nie można wystawić z datą z ${MONTHS_GEN[Number(saleDate.slice(5, 7)) - 1] ?? 'poprzedniego miesiąca'} ani ${monthName(saleDate)}m numerem.`,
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

/** Tworzy szkic faktury z protokołu (status „draft”) i dołącza plik protokołu jako załącznik. */
export async function createProtocolDraft(opts: {
  companyId: string
  userId: string
  /** Skąd przyszedł protokół: przycisk „Z protokołu” w aplikacji albo WhatsApp. */
  via?: 'protocol' | 'whatsapp' | 'app'
  reading: ProtocolReading
  file?: { bytes: Uint8Array; mime: string; name: string } | null
  /** Dane podane wprost przez użytkownika (np. prośba o fakturę w wiadomości) – mają pierwszeństwo przed domysłami. */
  overrides?: { issueDate?: string | null; saleDate?: string | null; dueDays?: number | null; notes?: string | null }
  /** Projekt tylko przy pewnym dopasowaniu (umowa / nazwa inwestycji), bez przypisywania po poprzednich fakturach nabywcy */
  strictProject?: boolean
}): Promise<ProtocolDraftResult | { error: string }> {
  const ov = opts.overrides ?? {}
  const { companyId, reading } = opts
  if (!reading.items.length) return { error: 'Nie znalazłem w protokole kwot do zafakturowania' }
  const supabase = createServiceRoleClient()
  const warnings: string[] = []

  const buyer = await findBuyer(companyId, reading)
  if (buyer?.nip && !buyer.address) {
    const wl = await whitelistAddress(buyer.nip)
    buyer.address = wl.address
    buyer.postal_code = wl.postal_code
    buyer.city = wl.city
  }
  if (!buyer?.nip) warnings.push('Nie znam NIP-u nabywcy – uzupełnij go w aplikacji przed wystawieniem.')
  else if (buyer.matchedBy === 'name') warnings.push(`Nabywcę dopasowałem po nazwie do faktur z historii (NIP ${buyer.nip}).`)

  const project = await findProject(companyId, reading, buyer?.nip ?? null, !!opts.strictProject)
  // Budowa z protokołu, której nie ma na liście projektów: proponujemy założenie projektu jednym kliknięciem
  const projectSuggestion = project ? null : projectNameFromProtocol(reading)
  if (projectSuggestion) warnings.push(`Nie znalazłem projektu „${projectSuggestion}” na liście projektów – możesz go założyć jednym kliknięciem i przypisać do niego tę fakturę.`)

  // Stawka VAT: z protokołu, potem jak na poprzednich fakturach dla tego nabywcy, na końcu 23%
  let vat = reading.vat_rate
  if (vat === null && buyer?.vatRate !== null && buyer?.vatRate !== undefined) {
    vat = buyer.vatRate
    warnings.push(`Stawka VAT ${vat}% jak na poprzednich fakturach dla tego nabywcy.`)
  }
  if (vat === null) {
    vat = 23
    warnings.push('Stawka VAT 23% (domyślna) – sprawdź, czy nie 8% (budownictwo mieszkaniowe).')
  }
  const vatCode = vat === 0 ? '0 KR' : String(vat)

  const today = ov.issueDate ?? todayPl()
  const saleDate = ov.saleDate ?? reading.period_to ?? reading.protocol_date ?? today
  // Data z protokołu wyraźnie starsza niż kilka dni (np. skopiowana ze starego protokołu) albo z przyszłości: pytamy, zanim ktoś wystawi
  const dateIssue = ov.saleDate ? null : protocolDateIssue(reading, today)
  if (dateIssue) warnings.unshift(dateIssue)
  // Seria numeracji jak na ostatniej fakturze dla tego nabywcy (np. OBE/… albo FMPP/…)
  const numberPattern = buyer?.nip ? await suggestedSeries(companyId, buyer.nip).catch(() => null) : null
  // Sprzedaż z końca poprzedniego miesiąca: data wystawienia i numer z tamtego miesiąca (gdy numeracja na to pozwala)
  const chosenIssue = ov.issueDate || dateIssue ? { date: today, note: null } : await chooseIssueDate(companyId, numberPattern, saleDate, today)
  const issueDate = chosenIssue.date
  if (chosenIssue.note) warnings.push(chosenIssue.note)
  const dueDays = ov.dueDays ?? project?.paymentDays ?? buyer?.dueDays ?? DEFAULT_DUE_DAYS
  const [{ data: accounts }, { data: lastPlace }, { data: company }, { data: settings }] = await Promise.all([
    supabase.from('company_bank_accounts').select('id, kind, is_default').eq('company_id', companyId).order('is_default', { ascending: false }).order('created_at'),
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
  if (!account) warnings.push('Firma nie ma konta bankowego w aplikacji – faktura będzie bez numeru rachunku.')
  if ((company as { invoicing_mode?: string } | null)?.invoicing_mode === 'external')
    warnings.push('Firma jest oznaczona jako fakturująca w innym programie – numer będzie kontynuacją numeracji z KSeF.')

  const net = reading.items.reduce((s, i) => s + i.net, 0)
  const grossApprox = net * (1 + vat / 100)
  const period =
    reading.period_from && reading.period_to
      ? `okres ${plDate(reading.period_from)}–${plDate(reading.period_to)}`
      : reading.period_to
        ? `do ${plDate(reading.period_to)}`
        : null
  const notes = ov.notes !== undefined ? (ov.notes ?? '') : [
    `Na podstawie protokołu odbioru robót${reading.protocol_date ? ` z dnia ${plDate(reading.protocol_date)}` : ''}`,
    reading.contract_number ? `umowa nr ${reading.contract_number}` : null,
    reading.site ? `budowa: ${reading.site}` : null,
    period,
  ]
    .filter(Boolean)
    .join(', ')

  const input: InvoiceInput & { project_id?: string | null } = {
    company_id: companyId,
    kind: 'VAT',
    issue_date: issueDate,
    sale_date: saleDate,
    due_date: addDays(issueDate, dueDays),
    place_of_issue: (lastPlace?.place_of_issue as string | undefined) ?? (settings as { default_place_of_issue?: string } | null)?.default_place_of_issue ?? company?.city ?? null,
    payment_method: 'transfer',
    bank_account_id: account?.id ?? null,
    currency: 'PLN',
    calc_from: 'net',
    buyer_id_type: buyer?.nip ? 'NIP' : 'NONE',
    buyer_nip: buyer?.nip ?? null,
    buyer_name: buyer?.name ?? reading.buyer_name,
    buyer_address: buyer?.address ?? null,
    buyer_postal_code: buyer?.postal_code ?? null,
    buyer_city: buyer?.city ?? null,
    buyer_country: 'PL',
    buyer_email: buyer?.email ?? null,
    split_payment: !!buyer?.nip && grossApprox > MPP_THRESHOLD,
    notes: notes.slice(0, 1000),
    number_pattern: numberPattern,
    items: reading.items.map(i => ({ name: i.name, unit: i.unit, quantity: i.quantity, unit_price: i.unit_price, vat_rate: vatCode })),
  }
  const built = buildInvoice(input, false)
  if ('errors' in built) return { error: built.errors[0] }

  const { data: row, error } = await supabase
    .from('sales_invoices')
    .insert({ ...built.row, status: 'draft', created_by: opts.userId, created_via: opts.via ?? 'protocol', source_protocol: { ...reading, warnings } })
    .select('id')
    .single()
  if (error || !row) return { error: error?.message ?? 'Nie udało się zapisać szkicu' }
  const itemsErr = await saveItems(row.id, built.items)
  if (itemsErr) {
    await supabase.from('sales_invoices').delete().eq('id', row.id)
    return { error: itemsErr }
  }
  if (project) await applyInvoiceProject(row.id, companyId, project.id).catch(e => console.error('[protocol-draft] projekt:', (e as Error).message))

  if (opts.file) {
    try {
      const ext = opts.file.mime === 'application/pdf' ? 'pdf' : opts.file.mime.split('/')[1] || 'jpg'
      const path = `${companyId}/app/${row.id}/${crypto.randomUUID().slice(0, 8)}-protokol.${ext}`
      const up = await supabase.storage.from(ATTACHMENTS_BUCKET).upload(path, Buffer.from(opts.file.bytes), { contentType: opts.file.mime })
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
  if (reading.confidence < 0.7 || reading.note) warnings.push(reading.note ?? 'Odczyt protokołu jest niepewny – sprawdź kwoty.')
  await supabase.from('sales_invoices').update({ source_protocol: { ...reading, warnings, project_how: project?.how ?? null, project_suggestion: projectSuggestion } }).eq('id', row.id)

  return { invoiceId: row.id, summary: await draftSummary(row.id, warnings) }
}

/** Dane szkicu do podsumowania (WhatsApp / aplikacja). */
export async function draftSummary(invoiceId: string, warnings?: string[]): Promise<DraftSummary> {
  const supabase = createServiceRoleClient()
  const { data: inv } = await supabase.from('sales_invoices').select('*').eq('id', invoiceId).single()
  const [{ data: items }, { data: company }, project] = await Promise.all([
    supabase.from('sales_invoice_items').select('*').eq('invoice_id', invoiceId).eq('is_before', false).order('position'),
    supabase.from('companies').select('name').eq('id', inv.company_id).maybeSingle(),
    inv.project_id ? supabase.from('projects').select('name').eq('id', inv.project_id).maybeSingle() : Promise.resolve({ data: null }),
  ])
  let nextNumber: string | null = null
  try {
    const ser = resolveSeries(await numberingContext(inv.company_id), inv.number_pattern)
    nextNumber = await previewNextNumber(supabase, inv.company_id, ser.pattern, ser.reset, inv.issue_date ?? todayPl(), ser.key)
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
    projectHow: (inv.project_id && (inv.source_protocol as { project_how?: string | null } | null)?.project_how) || null,
    projectOptions: inv.project_id ? [] : await projectOptions(inv.company_id),
    projectSuggestion: inv.project_id ? null : ((inv.source_protocol as { project_suggestion?: string | null } | null)?.project_suggestion ?? null),
    nextNumber,
    warnings: warnings ?? ((inv.source_protocol as { warnings?: string[] } | null)?.warnings ?? []),
    link: withCompany(`${APP_URL()}/invoices/sales/${invoiceId}`, inv.company_id as string),
  }
}

async function loadDraft(invoiceId: string) {
  const supabase = createServiceRoleClient()
  const { data: inv } = await supabase.from('sales_invoices').select('*').eq('id', invoiceId).maybeSingle()
  if (!inv) return null
  const { data: items } = await supabase.from('sales_invoice_items').select('*').eq('invoice_id', invoiceId).order('position')
  return { inv, items: items ?? [] }
}

/** Poprawka szkicu z WhatsAppa: stawka VAT wszystkich pozycji albo termin płatności (dni od wystawienia). */
export async function updateProtocolDraft(
  invoiceId: string,
  patch: { vat_rate?: string; due_days?: number; sale_date?: string; issue_date?: string },
): Promise<{ ok: true } | { error: string }> {
  const d = await loadDraft(invoiceId)
  if (!d) return { error: 'Nie znalazłem szkicu' }
  if (d.inv.status !== 'draft') return { error: 'Ta faktura jest już wystawiona' }
  const input = {
    ...(d.inv as unknown as InvoiceInput),
    items: d.items.map(i => ({ ...i, vat_rate: patch.vat_rate ?? i.vat_rate })) as InvoiceInput['items'],
  }
  if (patch.due_days !== undefined) input.due_date = addDays(d.inv.issue_date, patch.due_days)
  if (patch.issue_date) {
    // Data wystawienia podana wprost (np. po odmowie wystawienia „wstecz”): termin płatności przesuwa się razem z nią
    const dueDays = d.inv.due_date ? daysBetween(d.inv.issue_date, d.inv.due_date) : DEFAULT_DUE_DAYS
    input.issue_date = patch.issue_date
    input.due_date = addDays(patch.issue_date, dueDays)
  }
  const sp0 = (d.inv.source_protocol ?? null) as ({ protocol_date?: string | null; warnings?: string[] } & Record<string, unknown>) | null
  let issueNote: string | null = null
  if (patch.sale_date) {
    input.sale_date = patch.sale_date
    // Poprawiona data sprzedaży może zmienić datę wystawienia (numer z poprzedniego miesiąca); termin płatności zostaje w dniach
    const chosen = await chooseIssueDate(d.inv.company_id, (d.inv.number_pattern as string | null) ?? null, patch.sale_date, todayPl())
    const dueDays = d.inv.due_date ? daysBetween(d.inv.issue_date, d.inv.due_date) : DEFAULT_DUE_DAYS
    input.issue_date = chosen.date
    input.due_date = addDays(chosen.date, patch.due_days ?? dueDays)
    issueNote = chosen.note
    // „Na podstawie protokołu odbioru robót z dnia …” – poprawiona data także w uwagach
    if (sp0?.protocol_date && typeof input.notes === 'string') input.notes = input.notes.replace(`z dnia ${plDate(sp0.protocol_date)}`, `z dnia ${plDate(patch.sale_date)}`)
  }
  const built = buildInvoice(input, false)
  if ('errors' in built) return { error: built.errors[0] }
  // MPP: przelicz po zmianie stawki (brutto mogło przejść przez próg)
  const gross = Number(built.row.gross_total)
  built.row.split_payment = !!d.inv.buyer_nip && gross > MPP_THRESHOLD
  const supabase = createServiceRoleClient()
  const { error } = await supabase.from('sales_invoices').update(built.row).eq('id', invoiceId)
  if (error) return { error: error.message }
  const e2 = await saveItems(invoiceId, built.items)
  if (e2) return { error: e2 }
  // Użytkownik podał właściwą datę: pytanie o datę protokołu przestaje być aktualne
  if (patch.sale_date && sp0) {
    await supabase
      .from('sales_invoices')
      .update({
        source_protocol: {
          ...sp0,
          protocol_date: sp0.protocol_date ? patch.sale_date : sp0.protocol_date ?? null,
          date_confirmed: patch.sale_date,
          warnings: [...(sp0.warnings ?? []).filter(w => !w.startsWith(PROTOCOL_DATE_WARNING) && !w.startsWith(ISSUE_DATE_NOTE)), ...(issueNote ? [issueNote] : [])],
        },
      })
      .eq('id', invoiceId)
  }
  if (patch.issue_date && !patch.sale_date && sp0) {
    await supabase
      .from('sales_invoices')
      .update({ source_protocol: { ...sp0, warnings: (sp0.warnings ?? []).filter(w => !w.startsWith(ISSUE_DATE_NOTE)) } })
      .eq('id', invoiceId)
  }
  // Ostrzeżenie o stawce przestaje być aktualne
  if (patch.vat_rate && d.inv.source_protocol) {
    const sp = d.inv.source_protocol as { warnings?: string[] }
    await supabase
      .from('sales_invoices')
      .update({ source_protocol: { ...sp, warnings: (sp.warnings ?? []).filter(w => !w.startsWith('Stawka VAT')) } })
      .eq('id', invoiceId)
  }
  return { ok: true }
}

/** Usuwa szkic (odpowiedź „NIE”). Wystawionej faktury nie rusza. */
export async function deleteProtocolDraft(invoiceId: string): Promise<boolean> {
  const supabase = createServiceRoleClient()
  const { data: atts } = await supabase.from('sales_invoice_attachments').select('storage_path').eq('invoice_id', invoiceId)
  const { error, count } = await supabase.from('sales_invoices').delete({ count: 'exact' }).eq('id', invoiceId).eq('status', 'draft')
  if (error || !count) return false
  const paths = (atts ?? []).map(a => a.storage_path).filter(Boolean)
  if (paths.length) await supabase.storage.from(ATTACHMENTS_BUCKET).remove(paths).catch(() => undefined)
  return true
}

/**
 * Wystawia szkic po potwierdzeniu (pełna walidacja jak przy przycisku „Wystaw”), a gdy firma ma
 * połączenie z KSeF i ksef=true — wysyła fakturę do KSeF. Zwraca tekst dla użytkownika.
 */
export async function issueProtocolInvoice(invoiceId: string, opts: { ksef: boolean; userId?: string | null }): Promise<{ ok: boolean; message: string; number?: string }> {
  const d = await loadDraft(invoiceId)
  if (!d) return { ok: false, message: 'Nie znalazłem szkicu faktury.' }
  if (d.inv.status !== 'draft') return { ok: false, message: `Faktura ${d.inv.number ?? ''} jest już wystawiona.`.replace('  ', ' ') }
  const check = buildInvoice(
    { ...(d.inv as unknown as InvoiceInput), advance_refs: [], items: d.items.filter(i => !i.is_before) as InvoiceInput['items'] },
    true,
  )
  if ('errors' in check) return { ok: false, message: `Nie mogę wystawić: ${check.errors.join('; ')}. Popraw szkic w aplikacji.` }
  if (d.inv.buyer_id_type === 'NIP' && !isValidNip(d.inv.buyer_nip)) return { ok: false, message: 'NIP nabywcy jest nieprawidłowy – popraw go w aplikacji.' }

  const r = await issueInvoice(invoiceId, opts.userId)
  if ('error' in r) {
    // Data wystawienia przed ostatnią fakturą w numeracji: na WhatsAppie można ją od razu zmienić
    const hint = r.error.startsWith('Nie można wystawić faktury z datą')
      ? '\nOdpisz *DATA WYSTAWIENIA DZIS* albo *DATA WYSTAWIENIA dd.mm.rrrr*, a potem *TAK*.'
      : ''
    return { ok: false, message: `Nie udało się wystawić: ${r.error}${hint}` }
  }
  const gross = plMoney(Number(d.inv.gross_total), d.inv.currency)
  let message = `✅ Wystawiono fakturę *${r.number}* dla ${d.inv.buyer_name} na ${gross} brutto.`
  if (!opts.ksef) return { ok: true, number: r.number, message: `${message}\nNie wysłałem jej do KSeF – zrobisz to w aplikacji.` }

  const supabase = createServiceRoleClient()
  const { data: integration } = await supabase.from('ksef_integrations').select('id').eq('company_id', d.inv.company_id).maybeSingle()
  if (!integration) return { ok: true, number: r.number, message: `${message}\nFirma nie ma połączenia z KSeF – wyślij fakturę z aplikacji po jego ustawieniu.` }
  try {
    const [res] = await sendInvoicesToKsef(d.inv.company_id, [invoiceId], { actorUserId: opts.userId ?? null })
    if (res?.status === 'accepted') message += `\n📨 KSeF przyjął fakturę: ${res.ksef_number}.`
    else if (res?.status === 'processing') message += '\n📨 Wysłana do KSeF, czeka na przyjęcie – status sprawdzisz w aplikacji.'
    else message += `\n⚠️ KSeF: ${res?.message ?? 'nie udało się wysłać'}. Spróbuj ponownie w aplikacji.`
  } catch (e) {
    message += `\n⚠️ Nie udało się wysłać do KSeF: ${(e as Error).message}. Spróbuj ponownie w aplikacji.`
  }
  return { ok: true, number: r.number, message }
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
    supabase.from('sales_invoices').select('id, number, buyer_name, gross_total').eq('company_id', opts.companyId).ilike('number', opts.number).neq('status', 'cancelled').limit(2),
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
      ? { source: 'ksef' as const, id: ksef![0].id as string, label: `${ksef![0].invoice_number} (${ksef![0].buyer_name ?? ''})` }
      : null
  if (!target) return { error: `Nie znalazłem faktury sprzedaży ${opts.number}.` }
  const ext = opts.file.mime === 'application/pdf' ? 'pdf' : opts.file.mime.split('/')[1] || 'jpg'
  const path = `${opts.companyId}/${target.source}/${target.id}/${crypto.randomUUID().slice(0, 8)}-protokol.${ext}`
  const up = await supabase.storage.from(ATTACHMENTS_BUCKET).upload(path, Buffer.from(opts.file.bytes), { contentType: opts.file.mime })
  if (up.error) return { error: `Nie udało się zapisać pliku: ${up.error.message}` }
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
    await supabase.storage.from(ATTACHMENTS_BUCKET).remove([path]).catch(() => undefined)
    return { error: error.message }
  }
  return { ok: true, label: target.label.replace(/ \(\)$/, '') }
}
