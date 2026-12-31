import { EXTRA_KINDS, FOREIGN_DRIVER_KINDS, expiryStatus } from './kinds'
import { needsLegalization } from '@/lib/hr/legalization/assess'
import { DT } from './docs-texts'

/**
 * Zbiorczy stan dokumentacji pracowników (Kadry → „Dokumentacja BHP i badania”): dla każdej osoby
 * dokumenty wymagane na jej stanowisku (hr_required_documents; '*' = wszyscy), ich ważność i stan
 * zatwierdzenia odczytu AI, a także inne dokumenty dodatkowe, które wygasają albo czekają na zatwierdzenie.
 * Logika wspólna dla PL, SK i UA (teksty w docs-texts.ts).
 */
export const ALL_POSITIONS = '*'

export interface RequirementRow {
  id: string
  position: string
  kind: string
  title: string | null
}
export interface ComplianceWorker {
  id: string
  first_name: string
  last_name: string
  position: string | null
  contract_type: string | null
  active: boolean
  archived_at?: string | null
  medical_exam_valid_until?: string | null
  /** Obywatelstwo (kod kraju) – świadectwo kierowcy wymagamy tylko od osób spoza UE/EOG. */
  citizenship?: string | null
}
export interface ComplianceDoc {
  id: string
  worker_id: string
  kind: string
  title: string | null
  doc_number?: string | null
  issued_on?: string | null
  valid_until: string | null
  replaced_by?: string | null
  review_status?: string | null
  created_at?: string
}

export type ItemStatus = 'missing' | 'expired' | 'expiring' | 'pending' | 'ok'
export interface ComplianceItem {
  kind: string
  title: string | null
  required: boolean
  status: ItemStatus
  days: number | null
  valid_until: string | null
  doc_id: string | null
}
export interface Counts {
  missing: number
  expired: number
  expiring: number
  pending: number
}
export interface WorkerCompliance {
  items: ComplianceItem[]
  counts: Counts
}

const norm = (s: string | null | undefined) => (s ?? '').trim().replace(/\s+/g, ' ').toLocaleLowerCase()

/**
 * Umowy, przy których badania lekarskie są wymagane zawsze, bez wpisu na liście stanowisk (zależy od kraju:
 * PL – umowa o pracę, art. 229 KP; SK i UA – tylko wg kategorii pracy, więc ustawia to firma na liście).
 */
export const IMPLICIT_MEDICAL_CONTRACTS: string[] = DT.implicitMedicalContracts

/** Rodzaje wymagane dla osoby: z listy stanowiska i „wszyscy”, plus badania przy umowie o pracę. */
export function requiredFor(
  worker: Pick<ComplianceWorker, 'position' | 'contract_type' | 'citizenship'>,
  reqs: RequirementRow[],
) {
  const pos = norm(worker.position)
  const out: { kind: string; title: string | null }[] = []
  const foreign = needsLegalization(worker)
  const add = (kind: string, title: string | null) => {
    if (FOREIGN_DRIVER_KINDS.includes(kind) && !foreign) return
    if (!out.some(x => x.kind === kind)) out.push({ kind, title })
  }
  // najpierw konkretne stanowisko (ma pierwszeństwo nazwy), potem „wszyscy”
  for (const r of reqs) if (r.position !== ALL_POSITIONS && pos && norm(r.position) === pos) add(r.kind, r.title)
  for (const r of reqs) if (r.position === ALL_POSITIONS) add(r.kind, r.title)
  if (worker.contract_type && IMPLICIT_MEDICAL_CONTRACTS.includes(worker.contract_type)) add('medical', null)
  return out
}

const isCurrent = (d: ComplianceDoc) => !d.replaced_by && d.review_status !== 'rejected'

/** Najlepszy dokument danego rodzaju: bezterminowy albo z najpóźniejszą datą ważności. */
function best(docs: ComplianceDoc[]) {
  return (
    [...docs].sort((a, b) => (b.valid_until ?? '9999-12-31').localeCompare(a.valid_until ?? '9999-12-31'))[0] ?? null
  )
}

function itemFor(
  kind: string,
  title: string | null,
  required: boolean,
  doc: ComplianceDoc | null,
  today: string,
): ComplianceItem {
  if (!doc) return { kind, title, required, status: 'missing', days: null, valid_until: null, doc_id: null }
  const st = expiryStatus(doc, today)
  const status: ItemStatus =
    st.status === 'expired'
      ? 'expired'
      : doc.review_status === 'pending'
        ? 'pending'
        : st.status === 'expiring'
          ? 'expiring'
          : 'ok'
  return {
    kind,
    title: title ?? doc.title ?? null,
    required,
    status,
    days: st.days,
    valid_until: doc.valid_until,
    doc_id: doc.id,
  }
}

export function workerCompliance(
  worker: ComplianceWorker,
  docs: ComplianceDoc[],
  reqs: RequirementRow[],
  today: string,
): WorkerCompliance {
  const mine = docs.filter(d => d.worker_id === worker.id && EXTRA_KINDS.includes(d.kind) && isCurrent(d))
  const required = requiredFor(worker, reqs)
  const items: ComplianceItem[] = []
  for (const r of required) {
    let doc = best(mine.filter(d => d.kind === r.kind))
    // badania wpisane tylko w kartotece („Orzeczenie ważne do”) bez skanu też się liczą
    if (
      r.kind === 'medical' &&
      worker.medical_exam_valid_until &&
      (!doc || (doc.valid_until && doc.valid_until < worker.medical_exam_valid_until))
    )
      doc = {
        id: doc?.id ?? '',
        worker_id: worker.id,
        kind: 'medical',
        title: doc?.title ?? null,
        valid_until: worker.medical_exam_valid_until,
        review_status: doc?.review_status ?? 'approved',
      }
    const item = itemFor(r.kind, r.title, true, doc, today)
    items.push({ ...item, doc_id: item.doc_id || null })
  }
  // pozostałe dokumenty dodatkowe: tylko te, które wymagają uwagi
  const requiredKinds = new Set(required.map(r => r.kind))
  for (const d of mine) {
    if (requiredKinds.has(d.kind)) continue
    const item = itemFor(d.kind, d.title ?? null, false, d, today)
    if (item.status !== 'ok') items.push(item)
  }
  const counts: Counts = { missing: 0, expired: 0, expiring: 0, pending: 0 }
  for (const i of items) if (i.status !== 'ok') counts[i.status]++
  return { items, counts }
}

export type ComplianceFilter = 'all' | 'problems' | 'missing' | 'expiring' | 'expired' | 'pending'
export const FILTERS: ComplianceFilter[] = ['all', 'problems', 'missing', 'expiring', 'expired', 'pending']

export function matchesFilter(c: Counts, f: ComplianceFilter) {
  if (f === 'all') return true
  if (f === 'problems') return c.missing + c.expired + c.expiring + c.pending > 0
  return c[f] > 0
}

/** Osoby objęte ewidencją: aktywne i nie w archiwum. */
export const inScope = (w: ComplianceWorker) => w.active && !w.archived_at

/** Klucz zestawu braków i przeterminowanych dokumentów firmy (zmiana = nowe powiadomienie). */
export function problemKey(rows: { worker: Pick<ComplianceWorker, 'id'>; items: ComplianceItem[] }[]) {
  return rows
    .flatMap(r =>
      r.items
        .filter(i => i.status === 'missing' || i.status === 'expired')
        .map(i => `${r.worker.id}:${i.kind}:${i.status}`),
    )
    .sort()
    .join('|')
}

/** Ile dni minęło od ostatniego zbiorczego powiadomienia, po którym przypominamy ponownie mimo braku zmian. */
export const DIGEST_REPEAT_DAYS = 7

/** Powiadamiamy, gdy pojawił się nowy brak albo przeterminowany dokument, a bez zmian – co 7 dni. */
export function digestDue(key: string, last: { key: string | null; created_at: string } | null, now = Date.now()) {
  if (!key) return false
  if (!last) return true
  const before = new Set((last.key ?? '').split('|'))
  if (key.split('|').some(k => !before.has(k))) return true
  return now - Date.parse(last.created_at) >= DIGEST_REPEAT_DAYS * 86_400_000
}
