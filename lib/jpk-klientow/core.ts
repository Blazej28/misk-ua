/**
 * JPK i UPO klientów (Panel biura → „Terminy i płatności” → „JPK i UPO klientów”, /jpk-klientow):
 * stan pliku JPK_V7 za miesiąc u wszystkich klientów naraz, generowanie dla zaznaczonych i UPO w jednym ZIP.
 */

export type JpkState = 'na' | 'missing' | 'file' | 'sent' | 'upo' | 'rejected'

export const JPK_STATE_LABEL: Record<JpkState, string> = {
  na: 'nie dotyczy',
  missing: 'brak pliku',
  file: 'plik gotowy',
  sent: 'wysłany, czeka na UPO',
  upo: 'jest UPO',
  rejected: 'odrzucony',
}

export interface JpkFileRow {
  id: string
  company_id: string
  variant: string
  purpose: number
  has_declaration: boolean
  to_pay: number
  excess: number
  sales_count: number
  purchase_count: number
  created_at: string
}

export interface JpkSubmissionRow {
  id: string
  source_id: string
  env: string
  status: string
  created_at: string
}

export interface JpkClientRow {
  company_id: string
  name: string
  nip: string | null
  state: JpkState
  file: JpkFileRow | null
  /** Wysyłka produkcyjna, od której liczy się stan (najlepsza: UPO > wysłany > odrzucony) */
  submission_id: string | null
  /** Plik wysłano tylko na środowisko testowe MF */
  test_only: boolean
}

const RANK: Record<string, number> = { done: 3, sent: 2, rejected: 1 }

/** Stan klienta: najlepsza wysyłka produkcyjna spośród plików okresu; bez wysyłki – najnowszy plik. */
export function clientState(
  vatPayer: boolean,
  files: JpkFileRow[],
  subs: JpkSubmissionRow[],
): Pick<JpkClientRow, 'state' | 'file' | 'submission_id' | 'test_only'> {
  if (!vatPayer && !files.length) return { state: 'na', file: null, submission_id: null, test_only: false }
  const latest = [...files].sort((a, b) => b.created_at.localeCompare(a.created_at))[0] ?? null
  if (!latest) return { state: 'missing', file: null, submission_id: null, test_only: false }
  const ids = new Set(files.map(f => f.id))
  const mine = subs.filter(s => ids.has(s.source_id))
  const prod = mine
    .filter(s => s.env === 'prod' && RANK[s.status])
    .sort((a, b) => RANK[b.status] - RANK[a.status] || b.created_at.localeCompare(a.created_at))[0]
  const testOnly = !prod && mine.some(s => s.env !== 'prod' && RANK[s.status])
  if (!prod) return { state: 'file', file: latest, submission_id: null, test_only: testOnly }
  const file = files.find(f => f.id === prod.source_id) ?? latest
  const state: JpkState = prod.status === 'done' ? 'upo' : prod.status === 'sent' ? 'sent' : 'rejected'
  return { state, file, submission_id: prod.id, test_only: false }
}

/** Czy wolno wygenerować plik masowo: nie, gdy deklaracja już poszła do MF (wtedy tylko korekta, ręcznie). */
export function canBulkGenerate(state: JpkState) {
  return state === 'missing' || state === 'file' || state === 'rejected'
}

/** Nazwa pliku UPO w ZIP: NIP (albo nazwa) + okres. */
export function upoFileName(name: string, nip: string | null, variant: string, month: string) {
  const who = (nip || name)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ł/g, 'l')
    .replace(/Ł/g, 'L')
    .replace(/[^A-Za-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60)
  return `UPO_${who || 'firma'}_JPK_V7${variant}_${month}.xml`
}

export function stateCounts(rows: Pick<JpkClientRow, 'state'>[]) {
  const out: Record<JpkState, number> = { na: 0, missing: 0, file: 0, sent: 0, upo: 0, rejected: 0 }
  for (const r of rows) out[r.state]++
  return out
}
