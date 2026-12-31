import { AL_AREAS, AL_FIELD, AL_T, AL_TABLE } from './texts'
import { noFormula } from '@/lib/security/csv-safe'

/**
 * Historia działań i „Cofnij” – logika bez bazy (wspólna dla serwera, przeglądarki i testów).
 * Wiersze pochodzą z company_activity_log (migracja PL 289 / SK 100 / UA 257).
 */
export interface ActivityRow {
  id: number
  company_id: string
  actor: string
  op_id: string
  table_name: string
  row_key: string | null
  parent_key: string | null
  action: 'INSERT' | 'UPDATE' | 'DELETE'
  record_label: string | null
  page: string | null
  old_data: Record<string, unknown> | null
  new_data: Record<string, unknown> | null
  undoable: boolean
  undo_block: string | null
  undone_at: string | null
  /** Kto cofnął / przywrócił (290: undone_by) */
  undone_by?: string | null
  created_at: string
}

export interface ActivityEntry {
  /** Operacje (op_id) składające się na wpis: kilka autozapisów tego samego rekordu łączy się w jeden */
  ops: string[]
  actor: string
  at: string
  label: string
  undoable: boolean
  block: string | null
  undone: boolean
  /** Kto i kiedy cofnął albo przywrócił (gdy undone) */
  undoneBy: string | null
  undoneAt: string | null
  page: string | null
  rows: ActivityRow[]
}

/** Ile ostatnich własnych operacji pokazuje przycisk „Cofnij”. */
export const UNDO_LIMIT = 10
/** Autozapisy tego samego rekordu w tym oknie łączą się w jedną operację. */
export const MERGE_WINDOW_MS = 5 * 60_000

const recordKey = (r: ActivityRow) => `${r.table_name}:${r.row_key ?? ''}`

/** Główny rekord operacji: ten, do którego należą pozostałe (np. faktura dla swoich pozycji). */
function mainRows(rows: ActivityRow[]): ActivityRow[] {
  const keys = new Set(rows.map(r => r.row_key).filter(Boolean))
  const top = rows.filter(r => !r.parent_key || !keys.has(r.parent_key))
  // Same pozycje (np. autozapis zmienił tylko pozycje faktury): jeden wpis na rodzica
  const seen = new Set<string>()
  const out: ActivityRow[] = []
  for (const r of top) {
    const k = r.parent_key && r.table_name.endsWith('_items') ? `parent:${r.parent_key}` : recordKey(r)
    if (seen.has(k)) continue
    seen.add(k)
    out.push(r)
  }
  return out
}

function subjectKey(rows: ActivityRow[]): string {
  return mainRows(rows)
    .map(r => (r.parent_key && r.table_name.endsWith('_items') ? `parent:${r.parent_key}` : recordKey(r)))
    .sort()
    .join('|')
}

/** Krótki opis jednej zmiany rekordu, np. „Zmieniono: Faktura sprzedaży FV 3/12/2026”. */
export function rowLabel(r: ActivityRow): string {
  const what = AL_TABLE[r.table_name] ?? r.table_name
  const verb = AL_T.verb[r.action] ?? r.action
  return [verb + ':', what, r.record_label ? `„${r.record_label}”` : ''].filter(Boolean).join(' ')
}

export function entryLabel(rows: ActivityRow[]): string {
  const main = mainRows(rows)
  if (!main.length) return ''
  const first = main[0]
  let label = rowLabel(first)
  if (first.action === 'UPDATE') {
    const fields = Object.keys(first.new_data ?? {})
    const named = fields.map(f => AL_FIELD[f]).filter(Boolean)
    if (named.length) label += ` (${named.slice(0, 3).join(', ')}${named.length > 3 ? ', …' : ''})`
  }
  if (first.parent_key && first.table_name.endsWith('_items'))
    label = `${AL_T.verb.UPDATE}: ${AL_TABLE[first.table_name] ?? first.table_name}`
  if (main.length > 1) label += ` ${AL_T.andMore(main.length - 1)}`
  return label
}

/**
 * Wiersze (najnowsze pierwsze) → wpisy: jedna operacja = jeden wpis, a kolejne operacje tej samej osoby
 * na tym samym rekordzie w ciągu 5 minut (np. autozapis szkicu) łączą się w jeden wpis.
 */
export function groupEntries(rows: ActivityRow[], mergeAutosave = true): ActivityEntry[] {
  const byOp = new Map<string, ActivityRow[]>()
  const order: string[] = []
  for (const r of rows) {
    const list = byOp.get(r.op_id)
    if (list) list.push(r)
    else {
      byOp.set(r.op_id, [r])
      order.push(r.op_id)
    }
  }
  const entries: ActivityEntry[] = []
  let lastSubject = ''
  for (const op of order) {
    const list = byOp.get(op)!
    const at = list.reduce((m, r) => (r.created_at > m ? r.created_at : m), list[0].created_at)
    const subject = subjectKey(list)
    const undone = list.every(r => !!r.undone_at)
    const prev = entries[entries.length - 1]
    if (
      mergeAutosave &&
      prev &&
      prev.actor === list[0].actor &&
      prev.undone === undone &&
      subject &&
      subject === lastSubject &&
      Date.parse(prev.rows[prev.rows.length - 1].created_at) - Date.parse(at) <= MERGE_WINDOW_MS
    ) {
      prev.ops.push(op)
      prev.rows.push(...list)
      prev.undoable = prev.undoable && list.every(r => r.undoable)
      prev.block = prev.block ?? list.find(r => !r.undoable)?.undo_block ?? null
      continue
    }
    lastSubject = subject
    entries.push({
      ops: [op],
      actor: list[0].actor,
      at,
      label: entryLabel(list),
      undoable: list.every(r => r.undoable),
      block: list.find(r => !r.undoable)?.undo_block ?? null,
      undone,
      undoneBy: undone ? (list.find(r => r.undone_by)?.undone_by ?? null) : null,
      undoneAt: undone ? (list.find(r => r.undone_at)?.undone_at ?? null) : null,
      page: list.find(r => r.page)?.page ?? null,
      rows: list,
    })
  }
  return entries
}

/** Wartość pola do pokazania w szczegółach (krótko). */
export function showValue(v: unknown): string {
  if (v === null || v === undefined || v === '') return '—'
  if (typeof v === 'boolean') return v ? AL_T.yes : AL_T.no
  if (typeof v === 'object') return JSON.stringify(v).slice(0, 120)
  const s = String(v)
  return s.length > 120 ? `${s.slice(0, 117)}…` : s
}

/** Szczegóły zmiany: pole – było – jest (bez pól technicznych). */
export function rowChanges(r: ActivityRow): { field: string; before: string; after: string }[] {
  const skip = /^(id|company_id|created_at|updated_at|created_by|updated_by|invoice_id|position)$/
  const keys = new Set([...Object.keys(r.old_data ?? {}), ...Object.keys(r.new_data ?? {})])
  const out: { field: string; before: string; after: string }[] = []
  for (const k of keys) {
    if (skip.test(k)) continue
    const before = r.old_data?.[k]
    const after = r.new_data?.[k]
    if (r.action === 'INSERT' && (after === null || after === '' || after === undefined)) continue
    if (r.action === 'DELETE' && (before === null || before === '' || before === undefined)) continue
    out.push({
      field: AL_FIELD[k] ?? k,
      before: r.action === 'INSERT' ? '' : showValue(before),
      after: r.action === 'DELETE' ? '' : showValue(after),
    })
  }
  return out
}

/** Tekst konfliktu z błędu bazy „MISK_CONFLICT|kto|kiedy”, albo null. */
export function parseConflict(message: string | null | undefined): { who: string; at: string } | null {
  const m = /MISK_CONFLICT\|([^|]*)\|([0-9TZ:\-.]+)/.exec(message ?? '')
  return m ? { who: m[1] || AL_T.someone, at: m[2] } : null
}

/** Tabele obszaru z filtra „Gdzie” (pusta lista = nieznany obszar). */
export function areaTables(areaId: string | null | undefined): string[] {
  return AL_AREAS.find(a => a.id === areaId)?.tables ?? []
}

/** Uprawnienie potrzebne do oglądania zmian w obszarze historii (obszary spoza listy widzi każdy z dostępem do historii). */
const AREA_PERMISSION: Record<string, string> = {
  sprzedaz: 'invoices',
  zakupy: 'documents',
  dokumenty: 'documents',
  bank: 'bank',
  kadry: 'hr',
  powiazane: 'finance',
}

/** Zmiany, które widzi tylko właściciel: podpowiedź może zdradzać jego drugą firmę (jak maskCheck w lib/powiazane). */
const OWNER_ONLY_TABLES = ['related_party_checks']

/** Tabele obszarów, do których osoba nie ma uprawnienia (Administrator z odebranym np. „Rachunki bankowe”, H-10). */
export function hiddenHistoryTables(permissions: readonly string[]): string[] {
  const areas = AL_AREAS.filter(a => AREA_PERMISSION[a.id] && !permissions.includes(AREA_PERMISSION[a.id]))
  return [...new Set([...areas.flatMap(a => a.tables), ...OWNER_ONLY_TABLES])]
}

/** Ekran, z którego zrobiono zmianę, jako link wewnątrz aplikacji (tylko ścieżka zaczynająca się od „/”). */
export function pageHref(page: string | null | undefined): string | null {
  if (!page || !page.startsWith('/') || page.startsWith('//') || page.startsWith('/api/')) return null
  return page
}

// tekst zaczynający się od =, +, -, @ (formuła w Excelu) dostaje apostrof – jak w innych eksportach
const csvCell = (value: string) => {
  const v = noFormula(value)
  return /[;"\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v
}

/** Historia jako CSV do Excela (średnik, BOM): jeden wiersz = jedna zmiana rekordu. */
export function historyCsv(
  rows: ActivityRow[],
  names: Record<string, string>,
  fmtDate: (iso: string) => string,
): string {
  const lines = [AL_T.csvHeader.map(csvCell).join(';')]
  for (const r of rows) {
    const changes = rowChanges(r)
      .map(c =>
        r.action === 'INSERT'
          ? `${c.field}: ${c.after}`
          : r.action === 'DELETE'
            ? `${c.field}: ${c.before}`
            : `${c.field}: ${c.before} → ${c.after}`,
      )
      .join(' | ')
    const undone = r.undone_at ? `${names[r.undone_by ?? ''] ?? AL_T.someone}, ${fmtDate(r.undone_at)}` : ''
    lines.push(
      [
        fmtDate(r.created_at),
        names[r.actor] ?? AL_T.someone,
        AL_T.actionNames[r.action] ?? r.action,
        AL_TABLE[r.table_name] ?? r.table_name,
        r.record_label ?? '',
        r.page ?? '',
        changes,
        undone,
      ]
        .map(v => csvCell(String(v)))
        .join(';'),
    )
  }
  return '\uFEFF' + lines.join('\r\n') + '\r\n'
}
