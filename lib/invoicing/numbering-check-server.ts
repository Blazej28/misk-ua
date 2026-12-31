/**
 * Kontrola ciągłości numeracji faktur sprzedaży: odczyt faktur ze wszystkich źródeł, zapis wyniku
 * (invoice_numbering_checks) i powiadomienie właściciela oraz księgowej o NOWYCH lukach i duplikatach.
 * Wołane po imporcie: pobranie z KSeF, przeniesienie z innego programu, wgrany plik faktury sprzedaży.
 * Bez migracji (brak tabel) kontrola działa dalej, tylko bez historii i wyjaśnień.
 */
import { createServiceRoleClient } from '@/lib/supabase/server'
import { analyzeNumbering, findingKeys, missingCount, type CheckResult, type CheckRow } from './numbering-check'
import { NC_LINK, NC_NOTIFY } from './numbering-check-texts'
import { allRows } from '@/lib/supabase/fetch-all'

export type CheckTrigger = 'ksef' | 'import' | 'file' | 'manual'

const OWNER_ROLES = ['company_owner', 'company_admin']
const ACCOUNTANT_ROLES = ['accountant', 'accountant_admin']

type Supa = ReturnType<typeof createServiceRoleClient>
type Row = Record<string, unknown>

/** Okno kontroli: bieżący i poprzedni rok (starsze okresy są zwykle zamknięte). */
export function checkWindowFrom(today = new Date()): string {
  return `${today.getUTCFullYear() - 1}-01-01`
}

const missingTable = (msg: string | undefined) =>
  !!msg && /invoice_numbering_(checks|dismissed)/.test(msg) && /does not exist|schema cache|not find/i.test(msg)
const str = (v: unknown) => (v == null ? null : String(v))
const num = (v: unknown) => (v == null || v === '' ? null : Number(v))

/** Faktury sprzedaży firmy ze wszystkich źródeł (od roku przed oknem: luki na początku okresu potrzebują poprzedniego roku). */
export async function loadSalesNumbers(supabase: Supa, companyId: string, windowFrom: string): Promise<CheckRow[]> {
  const from = `${Number(windowFrom.slice(0, 4)) - 1}-01-01`
  // Wszystkie strony (max-rows 1000): z uciętej listy kontrola zgłaszała faktury, które są w programie, jako brakujące
  const [app, ksef, arch, docs] = await Promise.all([
    allRows(
      supabase
        .from('sales_invoices')
        .select('id, number, issue_date, gross_total, currency, buyer_nip, buyer_name, ksef_number, kind, status')
        .eq('company_id', companyId)
        .not('number', 'is', null)
        .neq('status', 'draft')
        .gte('issue_date', from),
    ),
    allRows(
      supabase
        .from('ksef_imported_invoices')
        .select('id, invoice_number, issue_date, gross_amount, currency, buyer_nip, buyer_name, ksef_number')
        .eq('company_id', companyId)
        .eq('subject_type', 'Subject1')
        .is('ksef_role', null)
        .gte('issue_date', from),
    ),
    allRows(
      supabase
        .from('archived_invoices')
        .select('id, number, issue_date, gross_amount, currency, counterparty_nip, counterparty_name, ksef_number')
        .eq('company_id', companyId)
        .eq('kind', 'sale')
        .gte('issue_date', from),
    ),
    // Wgrane pliki faktur sprzedaży: niepowiązane albo ze szkicem faktury (wystawiona liczy się jako faktura z aplikacji)
    allRows(
      supabase
        .from('documents')
        .select(
          'id, ai_invoice_number, ai_issue_date, ai_gross_amount, amount, ai_currency, ai_contractor_nip, ai_contractor_name, status, sales_invoice_id',
        )
        .eq('company_id', companyId)
        .eq('document_type', 'sales_invoice')
        .not('ai_invoice_number', 'is', null)
        .is('ksef_invoice_id', null)
        .is('duplicate_of', null)
        .is('superseded_at', null)
        .gte('ai_issue_date', from),
    ),
  ])
  for (const r of [app, ksef, arch]) if (r.error) throw new Error(r.error.message)
  const rows: CheckRow[] = []
  for (const r of (app.data ?? []) as Row[]) {
    // Proformy mają własną numerację
    if (String(r.kind ?? '').toUpperCase() === 'PRO') continue
    rows.push({
      source: 'app',
      id: String(r.id),
      number: String(r.number),
      issue_date: String(r.issue_date),
      gross: num(r.gross_total),
      currency: str(r.currency),
      buyer_nip: str(r.buyer_nip),
      buyer_name: str(r.buyer_name),
      ksef_number: str(r.ksef_number),
    })
  }
  for (const r of (ksef.data ?? []) as Row[]) {
    if (!r.invoice_number || !r.issue_date) continue
    rows.push({
      source: 'ksef',
      id: String(r.id),
      number: String(r.invoice_number),
      issue_date: String(r.issue_date),
      gross: num(r.gross_amount),
      currency: str(r.currency),
      buyer_nip: str(r.buyer_nip),
      buyer_name: str(r.buyer_name),
      ksef_number: str(r.ksef_number),
    })
  }
  for (const r of (arch.data ?? []) as Row[]) {
    rows.push({
      source: 'import',
      id: String(r.id),
      number: String(r.number),
      issue_date: String(r.issue_date),
      gross: num(r.gross_amount),
      currency: str(r.currency),
      buyer_nip: str(r.counterparty_nip),
      buyer_name: str(r.counterparty_name),
      ksef_number: str(r.ksef_number),
    })
  }
  // Starsza baza bez kolumn dokumentów: pomijamy pliki, reszta działa
  if (!docs.error) {
    const issued = new Set(rows.filter(r => r.source === 'app').map(r => r.id))
    for (const r of (docs.data ?? []) as Row[]) {
      if (!r.ai_issue_date || r.status === 'rejected') continue
      if (r.sales_invoice_id && issued.has(String(r.sales_invoice_id))) continue
      rows.push({
        source: 'file',
        id: String(r.id),
        number: String(r.ai_invoice_number),
        issue_date: String(r.ai_issue_date),
        gross: num(r.ai_gross_amount ?? r.amount),
        currency: str(r.ai_currency),
        buyer_nip: str(r.ai_contractor_nip),
        buyer_name: str(r.ai_contractor_name),
        ksef_number: null,
      })
    }
  }
  return rows
}

export interface StoredCheck extends CheckResult {
  id: string | null
  checked_at: string
  trigger: CheckTrigger
}

async function dismissedKeys(supabase: Supa, companyId: string): Promise<string[]> {
  const { data, error } = await allRows(
    supabase.from('invoice_numbering_dismissed').select('item_key').eq('company_id', companyId),
    { key: ['company_id', 'item_key'] },
  )
  if (error) return []
  return (data ?? []).map(d => String(d.item_key))
}

/** Sama analiza (bez zapisu i powiadomień) – do podglądu na ekranie. */
export async function analyzeCompany(companyId: string): Promise<CheckResult> {
  const supabase = createServiceRoleClient()
  const windowFrom = checkWindowFrom()
  const [rows, dismissed] = await Promise.all([
    loadSalesNumbers(supabase, companyId, windowFrom),
    dismissedKeys(supabase, companyId),
  ])
  return analyzeNumbering(rows, { windowFrom, dismissed })
}

/**
 * Kontrola + zapis + powiadomienie. Powiadamia tylko o pozycjach, których nie było w poprzedniej
 * kontroli (żeby ten sam brak nie wracał po każdym pobraniu z KSeF).
 */
export async function runNumberingCheck(opts: {
  companyId: string
  trigger: CheckTrigger
  actorId?: string | null
  notify?: boolean
}): Promise<StoredCheck> {
  const supabase = createServiceRoleClient()
  const result = await analyzeCompany(opts.companyId)
  const keys = findingKeys(result)
  const { data: prev } = await supabase
    .from('invoice_numbering_checks')
    .select('finding_keys')
    .eq('company_id', opts.companyId)
    .order('checked_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  const before = new Set<string>(Array.isArray(prev?.finding_keys) ? (prev!.finding_keys as string[]) : [])
  const fresh = keys.filter(k => !before.has(k))
  const checkedAt = new Date().toISOString()
  let id: string | null = null
  const ins = await supabase
    .from('invoice_numbering_checks')
    .insert({
      company_id: opts.companyId,
      trigger: opts.trigger,
      checked_at: checkedAt,
      invoices: result.invoices,
      gap_count: missingCount(result),
      duplicate_count: result.duplicates.length,
      possible_count: result.possible.length,
      finding_keys: keys,
      new_keys: fresh,
      result,
      created_by: opts.actorId ?? null,
    })
    .select('id')
    .maybeSingle()
  if (ins.error && !missingTable(ins.error.message)) console.error('[numbering-check] zapis:', ins.error.message)
  id = (ins.data?.id as string | undefined) ?? null
  // Bez tabeli nie znamy poprzedniej kontroli: powiadamiamy tylko po imporcie (nie przy ręcznym sprawdzeniu)
  if (fresh.length && opts.notify !== false && opts.trigger !== 'manual') {
    await notifyFindings(opts.companyId, opts.trigger, result, new Set(fresh), opts.actorId ?? null)
    if (id)
      await supabase.from('invoice_numbering_checks').update({ notified_at: new Date().toISOString() }).eq('id', id)
  }
  return { ...result, id, checked_at: checkedAt, trigger: opts.trigger }
}

/** Bez wyjątków: import nie może się nie udać przez kontrolę numeracji. */
export async function runNumberingCheckQuietly(opts: {
  companyId: string
  trigger: CheckTrigger
  actorId?: string | null
}): Promise<StoredCheck | null> {
  try {
    return await runNumberingCheck(opts)
  } catch (e) {
    console.error('[numbering-check]', (e as Error).message)
    return null
  }
}

/** Ostatnia zapisana kontrola (null: jeszcze nie było albo brak tabeli). */
export async function lastCheck(companyId: string): Promise<{ checked_at: string; trigger: string } | null> {
  const { data, error } = await createServiceRoleClient()
    .from('invoice_numbering_checks')
    .select('checked_at, trigger')
    .eq('company_id', companyId)
    .order('checked_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (error || !data) return null
  return { checked_at: String(data.checked_at), trigger: String(data.trigger) }
}

async function companyUsers(supabase: Supa, companyId: string, roles: string[]): Promise<string[]> {
  const { data } = await supabase.from('company_users').select('user_id').eq('company_id', companyId).in('role', roles)
  return [...new Set((data ?? []).map(r => String(r.user_id)))]
}

async function notifyFindings(
  companyId: string,
  trigger: CheckTrigger,
  r: CheckResult,
  fresh: Set<string>,
  actorId: string | null,
) {
  try {
    const supabase = createServiceRoleClient()
    const [owners, accountants, company] = await Promise.all([
      companyUsers(supabase, companyId, OWNER_ROLES),
      companyUsers(supabase, companyId, ACCOUNTANT_ROLES),
      supabase.from('companies').select('name').eq('id', companyId).maybeSingle(),
    ])
    const users = [...new Set([...owners, ...accountants])]
    if (!users.length) return
    const gaps = r.gaps.filter(g => fresh.has(g.key))
    const dups = r.duplicates.filter(d => fresh.has(d.key))
    const pos = r.possible.filter(p => fresh.has(p.key))
    const sample = [
      ...gaps.slice(0, 3).map(g => NC_NOTIFY.gap(g.from, g.to, g.count)),
      ...dups.slice(0, 2).map(d => NC_NOTIFY.dup(d.number)),
      ...pos.slice(0, 1).map(p => NC_NOTIFY.possible(p.entries[0].number, p.entries[1].number)),
    ]
    const title = NC_NOTIFY.title(
      missingCount({ gaps }),
      dups.length,
      pos.length,
      String(company.data?.name ?? ''),
    ).slice(0, 200)
    const body = NC_NOTIFY.body(trigger, sample).slice(0, 2000)
    const metadata = {
      kind: 'numbering_check',
      link: NC_LINK,
      trigger,
      gaps: missingCount({ gaps }),
      duplicates: dups.length,
      possible: pos.length,
    }
    const { error } = await supabase.from('client_notifications').insert(
      users.map(u => ({
        company_id: companyId,
        title,
        body,
        type: 'system',
        status: 'unread',
        assigned_to: u,
        metadata,
      })),
    )
    if (error) throw new Error(error.message)
    const { sendPushToUser } = await import('@/lib/push/send')
    await Promise.all(
      users
        .filter(u => u !== actorId)
        .map(u =>
          sendPushToUser(u, {
            title: title.slice(0, 120),
            body: body.slice(0, 200),
            url: NC_LINK,
            companyId,
            tag: `numbering-${companyId}`,
          }).catch(() => 0),
        ),
    )
  } catch (e) {
    console.error('[numbering-check] powiadomienie:', (e as Error).message)
  }
}

/** Oznaczenie pozycji jako wyjaśnionej (np. numer anulowany) albo przywrócenie. */
export async function setDismissed(opts: {
  companyId: string
  key: string
  dismissed: boolean
  note?: string | null
  userId: string
}) {
  const supabase = createServiceRoleClient()
  if (opts.dismissed) {
    const { error } = await supabase.from('invoice_numbering_dismissed').upsert(
      {
        company_id: opts.companyId,
        item_key: opts.key,
        note: opts.note?.slice(0, 500) ?? null,
        created_by: opts.userId,
      },
      { onConflict: 'company_id,item_key' },
    )
    if (error)
      throw new Error(
        missingTable(error.message)
          ? 'Немає таблиці invoice_numbering_dismissed (міграція scripts/185)'
          : error.message,
      )
  } else {
    const { error } = await supabase
      .from('invoice_numbering_dismissed')
      .delete()
      .eq('company_id', opts.companyId)
      .eq('item_key', opts.key)
    if (error) throw new Error(error.message)
  }
}

export async function listDismissed(
  companyId: string,
): Promise<Array<{ item_key: string; note: string | null; created_at: string }>> {
  const { data, error } = await createServiceRoleClient()
    .from('invoice_numbering_dismissed')
    .select('item_key, note, created_at')
    .eq('company_id', companyId)
    .order('created_at', { ascending: false })
    .limit(500)
  if (error) return []
  return (data ?? []) as Array<{ item_key: string; note: string | null; created_at: string }>
}

/** Liczby z ostatniej zapisanej kontroli (null: brak kontroli albo tabeli). */
export async function lastSummary(
  companyId: string,
): Promise<{ checked_at: string; gaps: number; duplicates: number; possible: number } | null> {
  const { data, error } = await createServiceRoleClient()
    .from('invoice_numbering_checks')
    .select('checked_at, gap_count, duplicate_count, possible_count')
    .eq('company_id', companyId)
    .order('checked_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (error || !data) return null
  return {
    checked_at: String(data.checked_at),
    gaps: Number(data.gap_count),
    duplicates: Number(data.duplicate_count),
    possible: Number(data.possible_count),
  }
}
