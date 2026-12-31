import { createServiceRoleClient } from '@/lib/supabase/server'
import {
  loadTarget,
  recalcPayments,
  refColumn,
  targetDue,
  tableFor,
  type InvoiceRef,
  type PaymentTarget,
} from './payments'
import {
  compareShortfall,
  expectedDeductions,
  normalizeCosts,
  retentionDueDates,
  sumLines,
  type ContractTerms,
  type DeductionLine,
} from './contract-terms'
import type { Project } from './projects'
import { companiesWithModuleDisabled, retentionEnabled } from '@/lib/modules/server'
import { round2 } from '@/lib/utils'
import { todayInCountry } from '@/lib/today'

export const CONTRACTS_BUCKET = 'invoice-attachments'

export interface ProjectContract extends ContractTerms {
  id: string
  company_id: string
  project_id: string
  counterparty_name: string | null
  counterparty_nip: string | null
  contract_number: string | null
  contract_date: string | null
  subject: string | null
  contract_value: number | null
  file_name: string | null
  storage_path: string | null
  mime_type: string | null
  size_bytes: number | null
  ai_status: 'none' | 'ok' | 'to_verify' | 'failed'
  ai_note: string | null
  ai_read_at: string | null
  retention_short_text: string | null
  retention_short_due_date: string | null
  retention_long_text: string | null
  payment_days: number | null
  other_terms: string | null
  status: 'draft' | 'confirmed'
  confirmed_at: string | null
  created_at: string
}

export interface AppliedDeduction extends DeductionLine {
  id: string
  contract_id: string | null
  payment_id: string | null
  created_at: string
}

/** Liczby z bazy (numeric przychodzi jako tekst) i lista potrąceń w jednolitej postaci. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function toContract(r: any): ProjectContract {
  const n = (v: unknown) => (v === null || v === undefined ? null : Number(v))
  return {
    ...r,
    contract_value: n(r.contract_value),
    retention_short_percent: n(r.retention_short_percent),
    retention_long_percent: n(r.retention_long_percent),
    retention_short_days: n(r.retention_short_days),
    retention_long_months: n(r.retention_long_months),
    payment_days: n(r.payment_days),
    deductions: normalizeCosts(r.deductions),
    retention_base: r.retention_base === 'net' ? 'net' : 'gross',
  }
}

/** Obowiązująca umowa projektu: najnowsza zatwierdzona, a gdy brak — najnowszy szkic (oznaczony status). */
export async function contractsForProjects(projectIds: string[]): Promise<Map<string, ProjectContract>> {
  const out = new Map<string, ProjectContract>()
  if (!projectIds.length) return out
  const supabase = createServiceRoleClient()
  const { data } = await supabase
    .from('project_contracts')
    .select('*')
    .in('project_id', projectIds)
    .order('created_at', { ascending: false })
  for (const r of data ?? []) {
    const c = toContract(r)
    const cur = out.get(c.project_id)
    if (!cur || (cur.status !== 'confirmed' && c.status === 'confirmed')) out.set(c.project_id, c)
  }
  // Firma z wyłączonym modułem kaucji: umowa liczy się bez kaucji (tylko w pamięci, zapis w bazie zostaje
  // i wraca po ponownym włączeniu modułu).
  const off = await companiesWithModuleDisabled([...new Set([...out.values()].map(c => c.company_id))], 'retention')
  if (off.size) {
    for (const [k, c] of out) {
      if (off.has(c.company_id)) out.set(k, { ...c, retention_short_percent: null, retention_long_percent: null })
    }
  }
  return out
}

/** Netto faktury (potrącenia bywają liczone od netto). */
export async function invoiceNet(ref: InvoiceRef): Promise<number | null> {
  const supabase = createServiceRoleClient()
  const col = ref.source === 'app' ? 'net_total' : 'net_amount'
  const { data } = await supabase.from(tableFor(ref.source)).select(col).eq('id', ref.id).maybeSingle()
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const v = (data as any)?.[col]
  return v === null || v === undefined ? null : Number(v)
}

export async function appliedDeductions(ref: InvoiceRef): Promise<AppliedDeduction[]> {
  const supabase = createServiceRoleClient()
  const { data, error } = await supabase
    .from('invoice_deductions')
    .select('id, kind, label, amount, due_date, contract_id, payment_id, created_at')
    .eq(refColumn(ref.source), ref.id)
    .order('created_at')
    .order('id')
  // Awaria odczytu to nie „brak rozpisania” – inaczej potrącenia zapisałyby się drugi raz
  if (error) throw new Error(error.message)
  return (data ?? []).map(r => ({ ...r, amount: Number(r.amount) })) as AppliedDeduction[]
}

/** Stan rozpisania dla faktury: umowa, oczekiwane potrącenia, niedopłata i to, co już zastosowano. */
export async function deductionState(t: PaymentTarget) {
  const ref: InvoiceRef = { source: t.source, id: t.id }
  const supabase = createServiceRoleClient()
  const [applied, project] = await Promise.all([
    appliedDeductions(ref),
    t.project_id
      ? supabase.from('projects').select('id, name, end_date').eq('id', t.project_id).maybeSingle()
      : Promise.resolve({ data: null }),
  ])
  const contract = t.project_id ? ((await contractsForProjects([t.project_id])).get(t.project_id) ?? null) : null
  const net = contract ? await invoiceNet(ref) : null
  const expected = contract ? expectedDeductions(contract, { gross: t.gross, net }, project.data?.end_date ?? null) : []
  const shortfall = round2(Math.max(0, targetDue(t) - t.paid_amount))
  return {
    contract,
    project: project.data ?? null,
    expected,
    expectedTotal: sumLines(expected),
    expectedTransfer: round2(targetDue(t) - sumLines(expected)),
    comparison: compareShortfall(expected, shortfall),
    hasPayments: t.paid_amount > 0.005,
    applied,
    appliedTotal: sumLines(applied),
  }
}

/** Kaucja na fakturze z rozpisania: suma pozycji kaucyjnych. */
const retentionOf = (lines: Pick<DeductionLine, 'kind' | 'amount'>[]) =>
  sumLines(lines.filter(l => l.kind === 'retention_short' || l.kind === 'retention_long'))

/**
 * Zapisuje rozpisanie: kaucje trafiają do retention_amount faktury (moduł kaucji),
 * koszty i inne potrącenia są księgowane jako wpłata-kompensata, więc faktura się rozlicza.
 */
export async function applyDeductions(
  t: PaymentTarget,
  lines: DeductionLine[],
  contractId: string | null,
  userId: string | null,
) {
  if (!lines.length) throw new Error('Brak pozycji do rozpisania')
  const ref: InvoiceRef = { source: t.source, id: t.id }
  const existing = await appliedDeductions(ref)
  if (existing.length) throw new Error('Ta faktura ma już rozpisane potrącenia. Cofnij je, aby rozpisać od nowa.')
  const total = sumLines(lines)
  if (total > t.gross + 0.005) throw new Error('Potrącenia nie mogą przekraczać kwoty brutto faktury')
  const supabase = createServiceRoleClient()
  const today = todayInCountry()
  const col = refColumn(t.source)
  const rows: Record<string, unknown>[] = []
  const payments: string[] = []
  const rollback = async () => {
    if (payments.length) await supabase.from('sales_invoice_payments').delete().in('id', payments)
  }
  for (const l of lines) {
    let payment_id: string | null = null
    if (l.kind === 'cost' || l.kind === 'other') {
      const { data, error } = await supabase
        .from('sales_invoice_payments')
        .insert({
          company_id: t.company_id,
          [col]: t.id,
          amount: l.amount,
          payment_date: today,
          method: 'compensation',
          kind: 'payment',
          note: `Potrącenie wg umowy: ${l.label}`.slice(0, 500),
          source: 'manual',
          created_by: userId,
        })
        .select('id')
        .single()
      if (error) {
        await rollback()
        throw new Error(error.message)
      }
      payment_id = data.id
      payments.push(data.id)
    }
    rows.push({
      company_id: t.company_id,
      [col]: t.id,
      contract_id: contractId,
      kind: l.kind,
      label: l.label,
      amount: l.amount,
      due_date: l.due_date,
      payment_id,
      created_by: userId,
    })
  }
  const { data: saved, error } = await supabase.from('invoice_deductions').insert(rows).select('id')
  if (error) {
    await rollback()
    throw new Error(error.message)
  }
  // Rozpisanie z automatu (po przelewie) i ręczne w tej samej chwili: zostaje pierwsze, nasze wpłaty-kompensaty znikają (AR1-N11)
  const mine = new Set((saved ?? []).map(r => r.id as string))
  const first = (await appliedDeductions(ref))[0]
  if (first && !mine.has(first.id)) {
    await supabase
      .from('invoice_deductions')
      .delete()
      .in('id', [...mine])
    await rollback()
    await recalcPayments(ref)
    throw new Error('Ta faktura ma już rozpisane potrącenia. Cofnij je, aby rozpisać od nowa.')
  }
  const retention = retentionOf(lines)
  const update: Record<string, unknown> = { retention_amount: retention }
  const dues = lines
    .filter(l => l.kind.startsWith('retention') && l.due_date)
    .map(l => l.due_date as string)
    .sort()
  if (dues.length && !t.retention_due_date) update.retention_due_date = dues[dues.length - 1]
  const { error: upErr } = await supabase.from(tableFor(t.source)).update(update).eq('id', t.id)
  if (upErr) throw new Error(upErr.message)
  return recalcPayments(ref)
}

/** Cofa rozpisanie: usuwa wpłaty-kompensaty i pozycje; kaucja wraca do wyliczenia z procentu projektu (albo 0). */
export async function undoDeductions(t: PaymentTarget) {
  const ref: InvoiceRef = { source: t.source, id: t.id }
  const supabase = createServiceRoleClient()
  const rows = await appliedDeductions(ref)
  const paymentIds = rows.map(r => r.payment_id).filter(Boolean) as string[]
  if (paymentIds.length) {
    const { error } = await supabase.from('sales_invoice_payments').delete().in('id', paymentIds)
    if (error) throw new Error(error.message)
  }
  const { error: dedErr } = await supabase.from('invoice_deductions').delete().eq(refColumn(t.source), t.id)
  if (dedErr) throw new Error(dedErr.message)
  let retention = 0
  if (t.project_id && (await retentionEnabled(t.company_id))) {
    const { data: p } = await supabase.from('projects').select('retention_percent').eq('id', t.project_id).maybeSingle()
    if (p?.retention_percent) retention = round2((t.gross * Number(p.retention_percent)) / 100)
  }
  await supabase.from(tableFor(t.source)).update({ retention_amount: retention }).eq('id', t.id)
  return recalcPayments(ref)
}

/**
 * Po zaksięgowaniu przelewu z wyciągu: jeśli faktura ma zatwierdzoną umowę, nie ma jeszcze rozpisania,
 * a niedopłata zgadza się z potrąceniami z umowy, rozpisuje ją automatycznie.
 */
export async function autoApplyAfterPayment(ref: InvoiceRef, userId: string | null): Promise<boolean> {
  try {
    const t = await loadTarget(ref)
    if (!t || !t.project_id || t.paid_amount <= 0) return false
    const st = await deductionState(t)
    if (!st.contract || st.contract.status !== 'confirmed' || st.applied.length || !st.expected.length) return false
    if (!st.comparison.matches) return false
    await applyDeductions(t, st.expected, st.contract.id, userId)
    return true
  } catch (e) {
    console.error('[contracts] auto-apply', (e as Error).message)
    return false
  }
}

/**
 * Przy zatwierdzeniu umowy: procent kaucji projektu = krótka + długa, przypomnienie o kaucji długoterminowej
 * po N miesiącach od zakończenia, termin zwrotu kaucji krótkoterminowej w umowie.
 */
export function projectPatchFromContract(
  c: ContractTerms & { contract_number: string | null },
  p: Project,
  retentionOn = true,
) {
  const pct = round2((c.retention_short_percent ?? 0) + (c.retention_long_percent ?? 0))
  const patch: Record<string, unknown> = {}
  if (retentionOn && pct > 0) patch.retention_percent = pct
  if (retentionOn && c.retention_long_months !== null && c.retention_long_months > 0) {
    patch.reminder_years = Math.floor(c.retention_long_months / 12)
    patch.reminder_months = c.retention_long_months % 12
  }
  if (c.contract_number && !p.contract_number) patch.contract_number = c.contract_number
  return patch
}

/** Termin zwrotu kaucji krótkoterminowej liczony od daty zakończenia projektu. */
export async function syncContractDueDates(project: Pick<Project, 'id' | 'end_date'>) {
  const supabase = createServiceRoleClient()
  const { data } = await supabase
    .from('project_contracts')
    .select('id, retention_short_days, retention_long_months, retention_short_due_date')
    .eq('project_id', project.id)
  for (const r of data ?? []) {
    const due = retentionDueDates(
      { retention_short_days: r.retention_short_days ?? null, retention_long_months: r.retention_long_months ?? null },
      project.end_date,
    ).short
    if (due !== r.retention_short_due_date) {
      await supabase
        .from('project_contracts')
        .update({ retention_short_due_date: due, short_reminder_sent_at: null })
        .eq('id', r.id)
    }
  }
}
