import { createServiceRoleClient } from '@/lib/supabase/server'
import { chunks, distinctValues, allRows, fetchAll, PAGE_SIZE } from '@/lib/supabase/fetch-all'
import { effectivePermissions } from '@/lib/team'
import { logMailError } from '@/lib/email/log'
import { emailConfigured, sendEmail } from '@/lib/email/send'
import { notificationEmailHtml } from '@/lib/email/brand-layout'
import { withCompany } from '@/lib/company-link'
import { companiesWithModuleDisabled } from '@/lib/modules/server'
import {
  cleanAccount,
  cleanId,
  detectDuplicates,
  detectInvoiceOverlaps,
  duplicateKeys,
  isReimbursement,
  personNameKey,
  mergeMonths,
  pKey,
  personAccounts,
  type HrPerson,
  type MatchKind,
  type OutgoingTx,
  type PersonKind,
  type PurchaseInvoiceLite,
  type Strength,
} from './core'
import { PO } from './texts'
import { todayInCountry } from '@/lib/today'

type Sb = ReturnType<typeof createServiceRoleClient>

export interface OverlapRow {
  id: string
  company_id: string
  kind: 'invoice_seller' | 'duplicate'
  person_kind: PersonKind
  person_id: string
  person_label: string | null
  other_key: string
  other_label: string | null
  other_nip: string | null
  match_kinds: MatchKind[]
  strength: Strength
  invoice_ids: string[]
  invoice_total: number
  last_invoice_date: string | null
  status: 'open' | 'ok'
  ok_note: string | null
  ok_by: string | null
  ok_by_name: string | null
  ok_at: string | null
  notified_at: string | null
  gone_at: string | null
  first_seen_at: string
}

const QUICK_EVERY_MS = 10 * 60_000

/** Osoby z Kadr: lista obecności i rachunki (attendance_workers) oraz Pracownicy (employees). */
export async function loadPeople(sb: Sb, companyId: string): Promise<HrPerson[]> {
  const [w, e] = await Promise.all([
    allRows(
      sb
        .from('attendance_workers')
        .select('id, first_name, last_name, pesel, nip, bank_account, contract_type, active, archived_at')
        .eq('company_id', companyId),
    ),
    allRows(
      sb
        .from('employees')
        .select('id, first_name, last_name, pesel, nip, bank_account, contract_type, status')
        .eq('company_id', companyId),
    ),
  ])
  if (w.error) throw new Error(w.error.message)
  if (e.error) throw new Error(e.error.message)
  type W = {
    id: string
    first_name: string
    last_name: string
    pesel: string | null
    nip: string | null
    bank_account: string | null
    contract_type: string | null
    active: boolean | null
    archived_at: string | null
  }
  type E = Omit<W, 'active' | 'archived_at'> & { status: string | null }
  return [
    ...((w.data ?? []) as W[]).map(r => ({
      kind: 'attendance' as const,
      id: r.id,
      first_name: r.first_name,
      last_name: r.last_name,
      pesel: r.pesel,
      nip: r.nip,
      bank_account: r.bank_account,
      contract_type: r.contract_type,
      active: r.active,
      archived: !!r.archived_at,
    })),
    ...((e.data ?? []) as E[]).map(r => ({
      kind: 'employee' as const,
      id: r.id,
      first_name: r.first_name,
      last_name: r.last_name,
      pesel: r.pesel,
      nip: r.nip,
      bank_account: r.bank_account,
      contract_type: r.contract_type ?? 'employment_contract',
      active: r.status !== 'terminated',
    })),
  ]
}

const fullName = (p: Pick<HrPerson, 'first_name' | 'last_name'>) => `${p.first_name} ${p.last_name}`.trim()

/**
 * Sprawdza firmę: faktury kosztowe (wszystkie źródła, także wstecz) i Kadry.
 * full = też PESEL i numery kont w treści faktur KSeF (wolniejsze: codziennie i „Sprawdź teraz”);
 * szybkie sprawdzenie (np. przy wejściu do Zakupów) tylko dokłada nowe dopasowania, niczego nie gasi.
 * Zwraca liczbę nowych par do sprawdzenia.
 */
export async function scanCompany(
  companyId: string,
  opts: { full?: boolean; deadline?: number; notify?: boolean } = {},
) {
  const sb = createServiceRoleClient()
  const people = await loadPeople(sb, companyId)
  const now = new Date().toISOString()
  await sb
    .from('person_overlap_scans')
    .upsert({ company_id: companyId, scanned_at: now, ...(opts.full && { full_scanned_at: now }) })
  const { data: existingData, error: exErr } = await allRows(
    sb.from('person_overlaps').select('*').eq('company_id', companyId),
  )
  if (exErr) throw new Error(exErr.message)
  const existing = new Map(
    ((existingData ?? []) as OverlapRow[]).map(r => [`${r.kind}|${r.person_kind}:${r.person_id}|${r.other_key}`, r]),
  )
  if (!people.length && !existing.size) return { people: 0, found: 0, fresh: 0, notified: 0 }

  const invoices = people.length
    ? await fetchAll<PurchaseInvoiceLite>((f, t) =>
        sb
          .from('ksef_imported_invoices')
          .select('id, seller_nip, seller_name, gross_amount, issue_date')
          .eq('company_id', companyId)
          .eq('subject_type', 'Subject2')
          .not('review_status', 'in', '(hidden,rejected)')
          .order('id')
          .range(f, t),
      )
    : []
  const outgoing = people.length
    ? await fetchAll<OutgoingTx>((f, t) =>
        sb
          .from('bank_transactions')
          .select('id, counterparty_name, counterparty_account, title')
          .eq('company_id', companyId)
          .lt('amount', 0)
          .not('counterparty_account', 'is', null)
          .order('id')
          .range(f, t),
      ).catch(() => [] as OutgoingTx[])
    : []
  // Faktura → rachunek, na który ją zapłacono (płatności dopasowane do przelewów z wyciągu)
  const invoiceAccounts = new Map<string, string[]>()
  if (outgoing.length) {
    // Zwroty pracownikom za zakupy („ZWROT ZA FV …”) nie znaczą, że to ta osoba wystawiła fakturę
    const txAcc = new Map(
      outgoing.filter(t => !isReimbursement(t)).map(t => [t.id, cleanAccount(t.counterparty_account)]),
    )
    const pays = await fetchAll<{ ksef_invoice_id: string; bank_transaction_id: string }>((f, t) =>
      sb
        .from('purchase_invoice_payments')
        .select('ksef_invoice_id, bank_transaction_id')
        .eq('company_id', companyId)
        .not('bank_transaction_id', 'is', null)
        .order('id')
        .range(f, t),
    ).catch(() => [])
    for (const p of pays) {
      const acc = txAcc.get(p.bank_transaction_id)
      if (acc) invoiceAccounts.set(p.ksef_invoice_id, [...(invoiceAccounts.get(p.ksef_invoice_id) ?? []), acc])
    }
  }

  // Pełne sprawdzenie: PESEL osoby i jej numer konta w treści faktury (XML z KSeF / odczyt zdjęcia)
  const peselInXml = new Map<string, Set<string>>()
  const invoiceXmlAccounts = new Map<string, string[]>()
  if (opts.full) {
    // Jedno zapytanie na ~30 wzorców (PESEL-e i numery kont wszystkich osób), potem dopasowanie w kodzie na trafieniach
    const patterns = new Map<string, { person: HrPerson; kind: 'pesel' | 'account'; accs: string[] }[]>()
    for (const p of people) {
      if (p.contract_type === 'b2b') continue
      const pesel = cleanId(p.pesel)
      const accs = [...personAccounts(p, outgoing)].filter(a => /^\d{26}$/.test(a)).slice(0, 5)
      if (pesel.length >= 9) patterns.set(pesel, [...(patterns.get(pesel) ?? []), { person: p, kind: 'pesel', accs }])
      for (const a of accs) patterns.set(a, [...(patterns.get(a) ?? []), { person: p, kind: 'account', accs }])
    }
    const keys = [...patterns.keys()]
    const hits = new Set<string>()
    for (let i = 0; i < keys.length; i += 30) {
      if (opts.deadline && Date.now() > opts.deadline) break
      const { data } = await allRows(
        sb
          .from('ksef_imported_invoices')
          .select('id')
          .eq('company_id', companyId)
          .eq('subject_type', 'Subject2')
          .not('xml_content', 'is', null)
          .or(
            keys
              .slice(i, i + 30)
              .map(k => `xml_content.ilike.%${k}%`)
              .join(','),
          ),
      )
      for (const r of (data ?? []) as { id: string }[]) hits.add(r.id)
    }
    const hitIds = [...hits].slice(0, 300)
    for (let i = 0; i < hitIds.length; i += 50) {
      const { data } = await sb
        .from('ksef_imported_invoices')
        .select('id, xml_content')
        .in('id', hitIds.slice(i, i + 50))
      for (const r of (data ?? []) as { id: string; xml_content: string | null }[]) {
        const xml = (r.xml_content ?? '').replace(/\s+/g, '')
        for (const [k, owners] of patterns) {
          if (!xml.includes(k)) continue
          for (const o of owners) {
            if (o.kind === 'pesel') {
              const set = peselInXml.get(pKey(o.person)) ?? new Set<string>()
              set.add(r.id)
              peselInXml.set(pKey(o.person), set)
            } else invoiceXmlAccounts.set(r.id, [...new Set([...(invoiceXmlAccounts.get(r.id) ?? []), k])])
          }
        }
      }
    }
  }

  const invoicePairs = detectInvoiceOverlaps({
    people,
    invoices,
    outgoing,
    invoiceAccounts,
    invoiceXmlAccounts,
    peselInXml,
  })
  const dupPairs = detectDuplicates(people)
  const seen = new Set<string>()
  const inserts: Record<string, unknown>[] = []
  const updates: { id: string; patch: Record<string, unknown> }[] = []

  const upsert = (row: {
    kind: OverlapRow['kind']
    person: HrPerson
    other_key: string
    other_label: string
    other_nip: string | null
    kinds: MatchKind[]
    strength: Strength
    invoice_ids: string[]
    total: number
    last: string | null
  }) => {
    const key = `${row.kind}|${pKey(row.person)}|${row.other_key}`
    seen.add(key)
    const cur = existing.get(key)
    if (!cur) {
      inserts.push({
        company_id: companyId,
        kind: row.kind,
        person_kind: row.person.kind,
        person_id: row.person.id,
        person_label: fullName(row.person),
        other_key: row.other_key,
        other_label: row.other_label,
        other_nip: row.other_nip,
        match_kinds: row.kinds,
        strength: row.strength,
        invoice_ids: row.invoice_ids,
        invoice_total: row.total,
        last_invoice_date: row.last,
      })
      return
    }
    // Szybkie sprawdzenie nie widzi treści XML – dokłada, nie zabiera
    const kinds = opts.full ? row.kinds : [...new Set([...(cur.match_kinds ?? []), ...row.kinds])]
    const ids = opts.full ? row.invoice_ids : [...new Set([...(cur.invoice_ids ?? []), ...row.invoice_ids])]
    const total =
      opts.full || ids.length === row.invoice_ids.length
        ? row.total
        : Math.max(Number(cur.invoice_total) || 0, row.total)
    updates.push({
      id: cur.id,
      patch: {
        person_label: fullName(row.person),
        other_label: row.other_label,
        other_nip: row.other_nip,
        match_kinds: kinds,
        strength: kinds.some(k => k !== 'name') ? 'sure' : 'likely',
        invoice_ids: ids,
        invoice_total: total,
        last_invoice_date: row.last ?? cur.last_invoice_date,
        last_seen_at: now,
        gone_at: null,
      },
    })
  }

  for (const p of invoicePairs) {
    upsert({
      kind: 'invoice_seller',
      person: p.person,
      other_key: p.otherKey,
      other_label: p.otherLabel,
      other_nip: p.otherNip,
      kinds: p.kinds,
      strength: p.strength,
      invoice_ids: p.invoiceIds,
      total: p.total,
      last: p.lastDate,
    })
  }
  for (const d of dupPairs) {
    const { person, other, otherKey } = duplicateKeys(d)
    upsert({
      kind: 'duplicate',
      person,
      other_key: otherKey,
      other_label: fullName(other),
      other_nip: null,
      kinds: d.kinds,
      strength: d.strength,
      invoice_ids: [],
      total: 0,
      last: null,
    })
  }
  if (inserts.length) {
    const { error } = await sb
      .from('person_overlaps')
      .upsert(inserts, { onConflict: 'company_id,kind,person_kind,person_id,other_key', ignoreDuplicates: true })
    if (error) throw new Error(error.message)
  }
  for (const u of updates) await sb.from('person_overlaps').update(u.patch).eq('id', u.id)
  // Pełne sprawdzenie: pary, których już nie ma (np. poprawione dane, usunięta faktura), znikają z ostrzeżeń
  if (opts.full) {
    const gone = [...existing.entries()].filter(([k, r]) => !seen.has(k) && !r.gone_at).map(([, r]) => r.id)
    if (gone.length) await sb.from('person_overlaps').update({ gone_at: now }).in('id', gone)
  }
  const out = {
    people: people.length,
    found: invoicePairs.length + dupPairs.length,
    fresh: inserts.length,
    notified: 0,
  }
  if (opts.notify !== false)
    out.notified = await notifyNew(companyId).catch(
      e => (console.error('[person-overlap] notify:', (e as Error).message), 0),
    )
  return out
}

/** Szybkie sprawdzenie najwyżej co 10 minut na firmę (np. przy każdym wejściu do Zakupów). Błędy tylko w logu. */
export async function quickScanQuietly(companyId: string) {
  try {
    const sb = createServiceRoleClient()
    const { data, error } = await sb
      .from('person_overlap_scans')
      .select('scanned_at')
      .eq('company_id', companyId)
      .maybeSingle()
    if (error) return // brak tabeli (przed migracją)
    const last = (data as { scanned_at: string | null } | null)?.scanned_at
    if (last && Date.now() - Date.parse(last) < QUICK_EVERY_MS) return
    await scanCompany(companyId, { full: false })
  } catch (e) {
    console.error('[person-overlap] quick scan:', (e as Error).message)
  }
}

/** Osoby, które dostają ostrzeżenie: z dostępem do Kadr (osoba od Kadr, Księgowa, Właściciel, Administrator). */
async function recipients(companyId: string): Promise<{ id: string; email: string }[]> {
  const sb = createServiceRoleClient()
  const { data } = await sb
    .from('company_users')
    .select('user_id, role, permissions, users:user_id (email)')
    .eq('company_id', companyId)
  const out = new Map<string, string>()
  for (const r of (data ?? []) as unknown as {
    user_id: string
    role: string
    permissions: string[] | null
    users: { email: string } | null
  }[]) {
    if (r.role === 'employee') continue
    const perms = effectivePermissions(r.role, r.permissions)
    if (perms.includes('hr') || r.role === 'accountant' || r.role === 'accountant_admin')
      out.set(r.user_id, r.users?.email ?? '')
  }
  return [...out].map(([id, email]) => ({ id, email }))
}

/** Jedno powiadomienie (dzwonek + push + e-mail) o nowych parach do sprawdzenia. */
async function notifyNew(companyId: string): Promise<number> {
  const sb = createServiceRoleClient()
  const { data } = await sb
    .from('person_overlaps')
    .select('id, kind, person_kind, person_id, person_label, other_key, other_label, invoice_ids, invoice_total')
    .eq('company_id', companyId)
    .eq('status', 'open')
    .is('gone_at', null)
    .is('notified_at', null)
    .limit(50)
  const rows = (data ?? []) as Pick<
    OverlapRow,
    | 'id'
    | 'kind'
    | 'person_kind'
    | 'person_id'
    | 'person_label'
    | 'other_key'
    | 'other_label'
    | 'invoice_ids'
    | 'invoice_total'
  >[]
  if (!rows.length) return 0
  if ((await companiesWithModuleDisabled([companyId], 'hr')).has(companyId)) {
    await sb
      .from('person_overlaps')
      .update({ notified_at: new Date().toISOString() })
      .in(
        'id',
        rows.map(r => r.id),
      )
    return 0
  }
  const contracts = await contractTypes(sb, rows)
  // Ta sama osoba w liście obecności i w Pracownikach (np. „ANDRII KOWALCZUK” i „Andrii Kowalczuk”) = jedna linia w mailu
  const groups = new Map<
    string,
    { label: string; seller: string; contracts: string[]; invoices: Set<string>; total: number }
  >()
  const lines: string[] = []
  for (const r of rows) {
    if (r.kind === 'duplicate') {
      lines.push(PO.notifyDupLine(r.person_label ?? '', r.other_label ?? ''))
      continue
    }
    const [first = '', ...rest] = (r.person_label ?? '').split(' ')
    const key = `${personNameKey(first, rest.join(' ')) || r.person_label}|${r.other_key}`
    const g = groups.get(key) ?? {
      label: r.person_label ?? '',
      seller: r.other_label ?? '',
      contracts: [],
      invoices: new Set<string>(),
      total: 0,
    }
    if (g.label === g.label.toUpperCase() && r.person_label && r.person_label !== r.person_label.toUpperCase())
      g.label = r.person_label
    const c = PO.contract(contracts.get(`${r.person_kind}:${r.person_id}`))
    if (!g.contracts.includes(c)) g.contracts.push(c)
    for (const id of r.invoice_ids ?? []) g.invoices.add(id)
    g.total = Math.max(g.total, Number(r.invoice_total) || 0)
    groups.set(key, g)
  }
  lines.unshift(
    ...[...groups.values()].map(g =>
      PO.notifyLine(g.label, g.contracts.join(', '), g.seller, g.invoices.size, g.total),
    ),
  )
  const title = PO.notifyTitle(lines.length)
  const body = PO.notifyBody(lines)
  const link = PO.pageLink
  const { error } = await sb.from('client_notifications').insert({
    company_id: companyId,
    title,
    body,
    type: 'system',
    status: 'unread',
    metadata: { kind: 'person_overlap', link, overlap_ids: rows.map(r => r.id) },
  })
  if (error) throw new Error(error.message)
  await sb
    .from('person_overlaps')
    .update({ notified_at: new Date().toISOString() })
    .in(
      'id',
      rows.map(r => r.id),
    )
  const people = await recipients(companyId)
  const { sendPushToUser } = await import('@/lib/push/send')
  await Promise.all(
    people.map(u =>
      sendPushToUser(u.id, {
        title: title.slice(0, 120),
        body: body.slice(0, 200),
        url: link,
        companyId,
        tag: `person-overlap-${companyId}`,
      }).catch(() => 0),
    ),
  )
  const emails = [...new Set(people.map(u => u.email).filter(Boolean))]
  if (emailConfigured() && emails.length) {
    const baseUrl = (process.env.NEXT_PUBLIC_APP_URL || 'https://mojasuperksiegowa.pl').replace(/\/$/, '')
    const res = await sendEmail({
      to: emails,
      subject: title,
      text: body,
      html: notificationEmailHtml(title, body, {
        label: PO.notifyButton,
        url: withCompany(`${baseUrl}${link}`, companyId),
      }),
    })
    if ('error' in res) logMailError('[person-overlap] email failed:', res.error)
  }
  return rows.length
}

async function contractTypes(sb: Sb, rows: { person_kind: PersonKind; person_id: string }[]) {
  const ids = (k: PersonKind) => [...new Set(rows.filter(r => r.person_kind === k).map(r => r.person_id))]
  const [a, e] = await Promise.all([
    ids('attendance').length
      ? sb.from('attendance_workers').select('id, contract_type').in('id', ids('attendance'))
      : Promise.resolve({ data: [] }),
    ids('employee').length
      ? sb.from('employees').select('id, contract_type').in('id', ids('employee'))
      : Promise.resolve({ data: [] }),
  ])
  const m = new Map<string, string | null>()
  for (const r of (a.data ?? []) as { id: string; contract_type: string | null }[])
    m.set(`attendance:${r.id}`, r.contract_type)
  for (const r of (e.data ?? []) as { id: string; contract_type: string | null }[])
    m.set(`employee:${r.id}`, r.contract_type ?? 'employment_contract')
  return m
}

/** Codzienne pełne sprawdzenie wszystkich firm, które mają kogoś w Kadrach (Vercel Cron, /api/cron/daily). */
export async function runPersonOverlapScan(deadline?: number) {
  const sb = createServiceRoleClient()
  // Firmy z osobami w Kadrach: różne company_id po indeksie (wcześniej wiersze osób z.limit(20000),
  // a Supabase oddaje najwyżej 1000 – firmy spoza pierwszego tysiąca osób nigdy nie były sprawdzane)
  const companiesIn = (table: 'attendance_workers' | 'employees') =>
    distinctValues(after => {
      const q = sb.from(table).select('company_id').order('company_id').limit(PAGE_SIZE)
      return after === null ? q : q.gt('company_id', after)
    }, 'company_id')
  let a: string[]
  try {
    a = await companiesIn('attendance_workers')
  } catch (err) {
    return { skipped: (err as Error).message }
  }
  const e = await companiesIn('employees').catch(() => [] as string[])
  const companies = [...new Set([...a, ...e])]
  // Najdawniej sprawdzone najpierw (limit czasu crona); porcjami – długi adres zapytania zwraca błąd
  const scans = (
    await Promise.all(
      chunks(companies).map(part =>
        sb.from('person_overlap_scans').select('company_id, full_scanned_at').in('company_id', part),
      ),
    )
  ).flatMap(r => (r.data ?? []) as { company_id: string; full_scanned_at: string | null }[])
  const last = new Map(scans.map(s => [s.company_id, s.full_scanned_at ?? '']))
  companies.sort((x, y) => (last.get(x) ?? '').localeCompare(last.get(y) ?? ''))
  const out = { companies: companies.length, scanned: 0, fresh: 0, notified: 0 }
  const today = todayInCountry()
  for (const c of companies) {
    if (deadline && Date.now() > deadline) break
    const scannedAt = last.get(c)
    if (scannedAt && todayInCountry(new Date(scannedAt)) === today) continue
    try {
      const r = await scanCompany(c, { full: true, deadline })
      out.scanned++
      out.fresh += r.fresh
      out.notified += r.notified ?? 0
    } catch (err) {
      console.error('[person-overlap] scan', c, (err as Error).message)
    }
  }
  return out
}

export type PublicOverlap = Omit<OverlapRow, 'invoice_ids' | 'ok_by'> & {
  invoice_count: number
  contract_type: string | null
  other_person_kind?: PersonKind
  other_person_id?: string
}

function toPublic(r: OverlapRow, contracts: Map<string, string | null>): PublicOverlap {
  const { invoice_ids, ok_by: _okBy, ...rest } = r
  void _okBy
  const other = r.kind === 'duplicate' ? (r.other_key.split(':') as [PersonKind, string]) : null
  return {
    ...rest,
    invoice_count: invoice_ids?.length ?? 0,
    invoice_total: Number(r.invoice_total) || 0,
    contract_type: contracts.get(`${r.person_kind}:${r.person_id}`) ?? null,
    ...(other && { other_person_kind: other[0], other_person_id: other[1] }),
  }
}

/** Lista par firmy (do strony w Kadrach) albo jednej osoby / jednej faktury. */
export async function listOverlaps(
  companyId: string,
  filter: { invoiceId?: string; person?: { kind: PersonKind; id: string }; includeOk?: boolean } = {},
) {
  const sb = createServiceRoleClient()
  let q = sb
    .from('person_overlaps')
    .select('*')
    .eq('company_id', companyId)
    .is('gone_at', null)
    .order('first_seen_at', { ascending: false })
    .limit(500)
  if (!filter.includeOk) q = q.eq('status', 'open')
  if (filter.invoiceId) q = q.eq('kind', 'invoice_seller').contains('invoice_ids', [filter.invoiceId])
  if (filter.person)
    q = q.or(
      `and(person_kind.eq.${filter.person.kind},person_id.eq.${filter.person.id}),other_key.eq.${filter.person.kind}:${filter.person.id}`,
    )
  const { data, error } = await q
  if (error) throw new Error(error.message)
  const rows = (data ?? []) as OverlapRow[]
  const contracts = await contractTypes(sb, rows)
  return rows.map(r => toPublic(r, contracts))
}

/** Faktury z listy (strona Zakupów): id faktury → ostrzeżenie (osoba, umowa). */
export async function warningsForInvoices(companyId: string, invoiceIds: string[]) {
  if (!invoiceIds.length) return {}
  const sb = createServiceRoleClient()
  const { data, error } = await sb
    .from('person_overlaps')
    .select('id, person_kind, person_id, person_label, match_kinds, strength, invoice_ids')
    .eq('company_id', companyId)
    .eq('kind', 'invoice_seller')
    .eq('status', 'open')
    .is('gone_at', null)
    .overlaps('invoice_ids', invoiceIds)
    .limit(200)
  if (error) return {}
  const rows = (data ?? []) as Pick<
    OverlapRow,
    'id' | 'person_kind' | 'person_id' | 'person_label' | 'match_kinds' | 'strength' | 'invoice_ids'
  >[]
  const contracts = await contractTypes(sb, rows)
  const want = new Set(invoiceIds)
  const out: Record<
    string,
    { id: string; person: string; contract: string | null; strength: Strength; kinds: MatchKind[] }
  > = {}
  for (const r of rows) {
    for (const inv of r.invoice_ids) {
      if (!want.has(inv) || out[inv]?.strength === 'sure') continue
      out[inv] = {
        id: r.id,
        person: r.person_label ?? '',
        contract: contracts.get(`${r.person_kind}:${r.person_id}`) ?? null,
        strength: r.strength,
        kinds: r.match_kinds,
      }
    }
  }
  return out
}

/** „To w porządku – inna usługa” (status ok) albo przywrócenie ostrzeżenia. */
export async function setOverlapStatus(
  companyId: string,
  id: string,
  status: 'open' | 'ok',
  by: { id: string; name: string },
  note?: string | null,
) {
  const sb = createServiceRoleClient()
  const patch =
    status === 'ok'
      ? {
          status,
          ok_note: (note ?? '').trim().slice(0, 500) || null,
          ok_by: by.id,
          ok_by_name: by.name.slice(0, 120),
          ok_at: new Date().toISOString(),
        }
      : { status, ok_note: null, ok_by: null, ok_by_name: null, ok_at: null }
  const { data, error } = await sb
    .from('person_overlaps')
    .update(patch)
    .eq('id', id)
    .eq('company_id', companyId)
    .select('id')
    .maybeSingle()
  if (error) throw new Error(error.message)
  return !!data
}

/** Zestawienie kwot zapłaconych tej osobie z obu źródeł: Kadry (rachunki / listy płac) i faktury, plus przelewy z wyciągu. */
export async function overlapSummary(companyId: string, id: string) {
  const sb = createServiceRoleClient()
  const { data: row } = await sb
    .from('person_overlaps')
    .select('*')
    .eq('id', id)
    .eq('company_id', companyId)
    .maybeSingle()
  if (!row) return null
  const r = row as OverlapRow
  const hr: { period: string; amount: number }[] = []
  let person: HrPerson | null = null
  if (r.person_kind === 'attendance') {
    const { data: w } = await sb
      .from('attendance_workers')
      .select('id, first_name, last_name, bank_account, hourly_rate, contract_type')
      .eq('id', r.person_id)
      .eq('company_id', companyId)
      .maybeSingle()
    if (w) {
      const wr = w as {
        id: string
        first_name: string
        last_name: string
        bank_account: string | null
        hourly_rate: number | null
        contract_type: string | null
      }
      person = {
        kind: 'attendance',
        id: wr.id,
        first_name: wr.first_name,
        last_name: wr.last_name,
        bank_account: wr.bank_account,
        contract_type: wr.contract_type,
      }
      const months = await fetchAll<{
        period: string
        rows: { worker_id: string; hours?: number; amount?: number }[] | null
      }>((f, t) =>
        sb
          .from('attendance_months')
          .select('period, rows')
          .eq('company_id', companyId)
          .order('period')
          .order('id')
          .range(f, t),
      )
      for (const m of months) {
        for (const x of m.rows ?? []) {
          if (x.worker_id !== wr.id) continue
          const amount = x.amount != null ? Number(x.amount) : (Number(x.hours) || 0) * (Number(wr.hourly_rate) || 0)
          if (amount > 0) hr.push({ period: m.period, amount: Math.round(amount * 100) / 100 })
        }
      }
    }
  } else {
    const { data: e } = await sb
      .from('employees')
      .select('id, first_name, last_name, bank_account, contract_type')
      .eq('id', r.person_id)
      .eq('company_id', companyId)
      .maybeSingle()
    if (e) {
      const er = e as {
        id: string
        first_name: string
        last_name: string
        bank_account: string | null
        contract_type: string | null
      }
      person = {
        kind: 'employee',
        id: er.id,
        first_name: er.first_name,
        last_name: er.last_name,
        bank_account: er.bank_account,
        contract_type: er.contract_type,
      }
      const { data: entries } = await allRows(
        sb
          .from('payroll_entries')
          .select('payroll_list_id, gross_salary, bonuses, other_earnings')
          .eq('company_id', companyId)
          .eq('employee_id', er.id),
      )
      const listIds = [...new Set(((entries ?? []) as { payroll_list_id: string }[]).map(x => x.payroll_list_id))]
      const { data: lists } = listIds.length
        ? await sb.from('payroll_lists').select('id, pay_period_start, payment_date').in('id', listIds)
        : { data: [] }
      const period = new Map(
        ((lists ?? []) as { id: string; pay_period_start: string | null; payment_date: string | null }[]).map(l => [
          l.id,
          (l.pay_period_start ?? l.payment_date ?? '').slice(0, 7),
        ]),
      )
      for (const x of (entries ?? []) as {
        payroll_list_id: string
        gross_salary: number | null
        bonuses: number | null
        other_earnings: number | null
      }[]) {
        const amount = (Number(x.gross_salary) || 0) + (Number(x.bonuses) || 0) + (Number(x.other_earnings) || 0)
        if (amount > 0) hr.push({ period: period.get(x.payroll_list_id) ?? '', amount })
      }
    }
  }
  const { data: invs } = r.invoice_ids?.length
    ? await sb
        .from('ksef_imported_invoices')
        .select('id, invoice_number, issue_date, gross_amount, currency, payment_status, paid_amount, seller_name')
        .in('id', r.invoice_ids.slice(0, 500))
    : { data: [] }
  type Inv = {
    id: string
    invoice_number: string | null
    issue_date: string | null
    gross_amount: number | null
    currency: string | null
    payment_status: string | null
    paid_amount: number | null
    seller_name: string | null
  }
  const invoices = ((invs ?? []) as Inv[]).sort((a, b) => (b.issue_date ?? '').localeCompare(a.issue_date ?? ''))
  const invoiceMonths = invoices.map(i => ({
    period: (i.issue_date ?? '').slice(0, 7),
    amount: Number(i.gross_amount) || 0,
  }))
  const paid = invoices.reduce(
    (s, i) => s + (i.payment_status === 'paid' ? Number(i.gross_amount) || 0 : Number(i.paid_amount) || 0),
    0,
  )

  // Przelewy na rachunek tej osoby (z kartoteki albo z wyciągu po nazwie odbiorcy)
  const bankMonths = new Map<string, number>()
  let bankCount = 0
  let bankTotal = 0
  if (person) {
    const outgoing = await fetchAll<OutgoingTx & { amount: number; booking_date: string }>((f, t) =>
      sb
        .from('bank_transactions')
        .select('id, counterparty_name, counterparty_account, amount, booking_date')
        .eq('company_id', companyId)
        .lt('amount', 0)
        .not('counterparty_account', 'is', null)
        .order('id')
        .range(f, t),
    ).catch(() => [])
    const accs = personAccounts(person, outgoing)
    for (const t of outgoing) {
      if (!accs.has(cleanAccount(t.counterparty_account))) continue
      const a = Math.abs(Number(t.amount) || 0)
      bankCount++
      bankTotal += a
      const p = (t.booking_date ?? '').slice(0, 7)
      bankMonths.set(p, Math.round(((bankMonths.get(p) ?? 0) + a) * 100) / 100)
    }
  }
  const months = mergeMonths(hr, invoiceMonths).map(m => ({ ...m, bank: bankMonths.get(m.period) ?? 0 }))
  for (const [p, a] of bankMonths)
    if (!months.some(m => m.period === p)) months.push({ period: p, hr: 0, invoices: 0, bank: a })
  months.sort((a, b) => b.period.localeCompare(a.period))
  const round = (v: number) => Math.round(v * 100) / 100
  return {
    person: person
      ? { kind: person.kind, id: person.id, name: fullName(person), contract_type: person.contract_type }
      : null,
    seller: r.other_label,
    months,
    totals: {
      hr: round(hr.reduce((s, x) => s + x.amount, 0)),
      invoices: round(invoiceMonths.reduce((s, x) => s + x.amount, 0)),
      invoicesPaid: round(paid),
      bank: round(bankTotal),
      bankCount,
    },
    invoices: invoices.map(i => ({
      id: i.id,
      number: i.invoice_number,
      date: i.issue_date,
      gross: Number(i.gross_amount) || 0,
      currency: i.currency,
      paid: i.payment_status === 'paid',
    })),
  }
}
