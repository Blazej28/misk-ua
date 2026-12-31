import type { SupabaseClient } from '@supabase/supabase-js'
import {
  INSPECTION_STATUSES,
  RECORDS_ON_SCREEN,
  cleanExtraItems,
  inspectionItems,
  isIsoDate,
  itemStatus,
  monthsIn,
  summarize,
  type ExtraItem,
  type InspectionItemDef,
  type InspectionStatus,
  type ItemState,
  type ItemStatus,
  type LinkedRecord,
  type SourceKey,
  SOURCE_AREA,
} from './core'
import { canView } from '@/lib/team'
import type { CompanyAccess } from '@/lib/auth/company-access'
import { collectSources, loadManualDocs, type Collected } from './collect'
import { ITEMS, TEMPLATES } from './texts'

/**
 * Kontrola z urzędu – zapis i odczyt (tabela authority_inspections, migracja PL 308 / SK 116 / UA 272).
 * Plik identyczny w PL, SK i UA.
 */

export const TABLE = 'authority_inspections'
const COLS =
  'id, company_id, kind, title, authority, period_from, period_to, status, deadline, notice_document_id, notice_summary, extra_items, item_state, source, created_by, created_at, updated_at'

type Supa = SupabaseClient

export interface InspectionRow {
  id: string
  company_id: string
  kind: string
  title: string
  authority: string | null
  period_from: string
  period_to: string
  status: InspectionStatus
  deadline: string | null
  notice_document_id: string | null
  notice_summary: string | null
  extra_items: ExtraItem[]
  item_state: Record<string, ItemState>
  source: string
  created_by: string | null
  created_at: string
  updated_at: string
}

export interface ItemView extends InspectionItemDef {
  status: ItemStatus
  /** Ile rekordów zebrało się z programu */
  found: number
  records: LinkedRecord[]
  listHref: string | null
  /** Dokumenty dołączone ręcznie */
  manual: LinkedRecord[]
  state: ItemState
}

export interface InspectionView extends InspectionRow {
  templateLabel: string
  items: ItemView[]
  summary: ReturnType<typeof summarize>
}

export const isMissingTable = (m: string | undefined) =>
  !!m && /authority_inspections|42P01|schema cache|does not exist/i.test(m)

function toRow(r: Record<string, unknown>): InspectionRow {
  return {
    ...(r as unknown as InspectionRow),
    extra_items: Array.isArray(r.extra_items) ? (r.extra_items as ExtraItem[]) : [],
    item_state: r.item_state && typeof r.item_state === 'object' ? (r.item_state as Record<string, ItemState>) : {},
  }
}

export const templateOf = (kind: string) => TEMPLATES.find(t => t.key === kind)

/** Najwyżej 10 lat wstecz w jednej kontroli. */
export function validPeriod(from: unknown, to: unknown): { from: string; to: string } | null {
  if (!isIsoDate(from) || !isIsoDate(to) || to < from) return null
  if (monthsIn(from, to).length > 120) return null
  return { from, to }
}

export async function listInspections(db: Supa, companyId: string) {
  const { data, error } = await db
    .from(TABLE)
    .select(COLS)
    .eq('company_id', companyId)
    .order('created_at', { ascending: false })
    .limit(200)
  if (error) return { error: error.message, rows: [] as InspectionRow[] }
  return { rows: ((data ?? []) as Record<string, unknown>[]).map(toRow) }
}

export async function getInspection(db: Supa, id: string): Promise<InspectionRow | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null
  const { data } = await db.from(TABLE).select(COLS).eq('id', id).maybeSingle()
  return data ? toRow(data as Record<string, unknown>) : null
}

export interface NewInspection {
  companyId: string
  kind: string
  title?: string | null
  authority?: string | null
  from: string
  to: string
  deadline?: string | null
  noticeDocumentId?: string | null
  noticeSummary?: string | null
  extra?: unknown
  /** Pozycje szablonu, których urząd nie wymienił w piśmie → „nie dotyczy” (można przywrócić) */
  onlyItems?: string[] | null
  source: 'form' | 'notice' | 'miska'
  createdBy: string
}

/** Zakłada kontrolę. Ta sama (rodzaj + okres, niezakończona) już jest → zwraca ją (duplicate). */
export async function createInspection(
  db: Supa,
  n: NewInspection,
): Promise<{ row?: InspectionRow; duplicate?: boolean; error?: string }> {
  const tpl = templateOf(n.kind)
  if (!tpl) return { error: 'kind' }
  const { data: same } = await db
    .from(TABLE)
    .select(COLS)
    .eq('company_id', n.companyId)
    .eq('kind', n.kind)
    .eq('period_from', n.from)
    .eq('period_to', n.to)
    .neq('status', 'closed')
    .limit(1)
    .maybeSingle()
  if (same && !n.noticeDocumentId) return { row: toRow(same as Record<string, unknown>), duplicate: true }
  const labels = inspectionItems(tpl, ITEMS, []).map(i => i.label)
  const extra = cleanExtraItems(n.extra, labels)
  const state: Record<string, ItemState> = {}
  if (n.onlyItems?.length) {
    const keep = new Set(n.onlyItems)
    // oświadczenia zostają – urzędy rzadko je wymieniają, a i tak o nie proszą
    for (const k of tpl.items) if (!keep.has(k) && !ITEMS[k]?.statement) state[k] = { na: true }
  }
  const { data, error } = await db
    .from(TABLE)
    .insert({
      company_id: n.companyId,
      kind: n.kind,
      title: (n.title?.trim() || tpl.label).slice(0, 200),
      authority: (n.authority?.trim() || tpl.authority).slice(0, 200),
      period_from: n.from,
      period_to: n.to,
      deadline: isIsoDate(n.deadline) ? n.deadline : null,
      notice_document_id: n.noticeDocumentId ?? null,
      notice_summary: n.noticeSummary?.slice(0, 2000) ?? null,
      extra_items: extra,
      item_state: state,
      source: n.source,
      created_by: n.createdBy,
    })
    .select(COLS)
    .single()
  if (error) return { error: error.message }
  return { row: toRow(data as Record<string, unknown>) }
}

/**
 * Zmiana stanu pozycji kontroli z warunkiem wersji (updated_at): dwie równoczesne zmiany
 * (np. prośba do klienta i dołączenie dokumentu) nie nadpiszą się nawzajem (przegląd 15.12, B-13).
 */
export async function updateItemState(
  db: Supa,
  id: string,
  mutate: (state: InspectionRow['item_state']) => InspectionRow['item_state'],
): Promise<{ ok: true } | { error: string }> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const { data: cur, error: e1 } = await db.from(TABLE).select('item_state, updated_at').eq('id', id).maybeSingle()
    if (e1 || !cur) return { error: e1?.message ?? 'not found' }
    const next = JSON.parse(JSON.stringify(mutate({ ...((cur.item_state ?? {}) as InspectionRow['item_state']) })))
    const { data, error } = await db
      .from(TABLE)
      .update({ item_state: next, updated_at: new Date().toISOString() })
      .eq('id', id)
      .eq('updated_at', cur.updated_at as string)
      .select('id')
    if (error) return { error: error.message }
    if (data?.length) return { ok: true }
  }
  return { error: 'Ktoś właśnie zmienił tę kontrolę – spróbuj ponownie.' }
}

export async function updateInspection(
  db: Supa,
  id: string,
  patch: Partial<Pick<InspectionRow, 'status' | 'title' | 'deadline' | 'item_state' | 'extra_items' | 'authority'>>,
) {
  const clean: Record<string, unknown> = { updated_at: new Date().toISOString() }
  if (patch.status && (INSPECTION_STATUSES as readonly string[]).includes(patch.status)) clean.status = patch.status
  if (typeof patch.title === 'string' && patch.title.trim()) clean.title = patch.title.trim().slice(0, 200)
  if (typeof patch.authority === 'string') clean.authority = patch.authority.trim().slice(0, 200) || null
  if (patch.deadline === null || isIsoDate(patch.deadline)) clean.deadline = patch.deadline
  if (patch.item_state) clean.item_state = patch.item_state
  if (patch.extra_items) clean.extra_items = patch.extra_items
  const { data, error } = await db.from(TABLE).update(clean).eq('id', id).select(COLS).single()
  if (error) return { error: error.message }
  return { row: toRow(data as Record<string, unknown>) }
}

/** Które źródła kontroli ta osoba może zobaczyć (wg obszarów programu, jak w menu) – B-04, przegląd 15.12. */
export function inspectionSourcesFor(access: CompanyAccess): (k: SourceKey) => boolean {
  if (access.isSuperAdmin) return () => true
  return k => canView(access.role, access.permissions, SOURCE_AREA[k])
}

/** Kontrola z pozycjami: co jest (z programu i dołączone ręcznie), czego brakuje. */
export async function buildView(
  db: Supa,
  row: InspectionRow,
  opts: {
    all?: boolean
    allowed?: (k: SourceKey) => boolean
    /** Dokumenty płacowe ukryte przed osobą bez Kadr (lib/documents/hr-only.ts) */
    hidden?: ReadonlySet<string>
  } = {},
) {
  const tpl = templateOf(row.kind)
  const items = inspectionItems(tpl, ITEMS, row.extra_items)
  const active = items.filter(i => !row.item_state[i.key]?.na)
  const activeSources = [...new Set(active.flatMap(i => i.sources ?? []))] as SourceKey[]
  const manualIds = [...new Set(items.flatMap(i => row.item_state[i.key]?.docs ?? []))]
  const [collected, manual] = await Promise.all([
    collectSources(db, {
      companyId: row.company_id,
      from: row.period_from,
      to: row.period_to,
      sources: activeSources,
      all: opts.all,
      allowed: opts.allowed,
    }),
    loadManualDocs(db, row.company_id, manualIds),
  ])
  const view: ItemView[] = items.map(def => {
    const state = row.item_state[def.key] ?? {}
    const parts = (def.sources ?? []).map(s => collected[s]).filter(Boolean) as NonNullable<Collected[SourceKey]>[]
    const records = parts.flatMap(p => p.records)
    const found = parts.reduce((a, p) => a + p.count, 0)
    const attached = (state.docs ?? []).filter(id => manual.has(id))
    const man = attached.filter(id => !opts.hidden?.has(id)).map(id => manual.get(id) as LinkedRecord)
    return {
      ...def,
      state,
      found,
      records: opts.all ? records : records.slice(0, RECORDS_ON_SCREEN),
      listHref: parts[0]?.listHref ?? null,
      manual: man,
      // ukryty dokument nadal się liczy: pozycja jest skompletowana, tylko tej osobie go nie pokazujemy
      status: itemStatus(state, found + attached.length),
    }
  })
  return {
    ...row,
    templateLabel: tpl?.label ?? row.kind,
    items: view,
    summary: summarize(view.map(v => v.status)),
  } satisfies InspectionView
}
