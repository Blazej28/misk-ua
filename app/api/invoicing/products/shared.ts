import { DEFAULT_VAT } from '@/lib/invoicing/home-currency'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { isVatRateCode } from '@/lib/invoicing/vat'
import { num } from '@/lib/invoicing/calc'

/** Walidacja pól produktu z body żądania. `full` = wymagaj nazwy (tworzenie). */
export function productFromBody(
  body: Record<string, unknown>,
  full: boolean,
): { row: Record<string, unknown> } | { error: string } {
  const row: Record<string, unknown> = {}
  const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null)
  if (full || 'name' in body) {
    const name = str(body.name)
    if (!name) return { error: 'Podaj nazwę' }
    if (name.length > 512) return { error: 'Nazwa jest za długa (max 512 znaków)' }
    row.name = name
  }
  if (full || 'kind' in body) row.kind = body.kind === 'product' ? 'product' : 'service'
  if (full || 'unit' in body) row.unit = str(body.unit) ?? 'szt.'
  if (full || 'net_price' in body) {
    const p = num(body.net_price as string)
    if (p < 0) return { error: 'Cena nie może być ujemna' }
    row.net_price = p
  }
  if (full || 'vat_rate' in body) {
    const r = String(body.vat_rate ?? DEFAULT_VAT)
    if (!isVatRateCode(r)) return { error: 'Nieznana stawka VAT' }
    row.vat_rate = r
  }
  if (full || 'currency' in body) row.currency = (str(body.currency) ?? 'UAH').toUpperCase().slice(0, 3)
  if (full || 'pkwiu' in body) row.pkwiu = str(body.pkwiu)
  if (full || 'gtu' in body) {
    const gtu = str(body.gtu)
    if (gtu && !/^GTU_(0[1-9]|1[0-3])$/.test(gtu)) return { error: 'Kod GTU ma postać GTU_01 … GTU_13' }
    row.gtu = gtu
  }
  if ('category' in body) row.category = str(body.category)?.slice(0, 100) ?? null
  if ('description' in body) row.description = str(body.description)?.slice(0, 2000) ?? null
  if ('active' in body) row.active = !!body.active
  // Składniki kalkulacji (cennik robocizny); pusty = brak
  for (const k of ['cost_base_material', 'cost_aux_material', 'cost_labor'] as const) {
    if (!(k in body)) continue
    const v = body[k]
    if (v === null || v === undefined || (typeof v === 'string' && !v.trim())) {
      row[k] = null
      continue
    }
    const x = num(v as string)
    if (x < 0) return { error: 'Koszt nie może być ujemny' }
    row[k] = Math.round(x * 10000) / 10000
  }
  // Zestaw materiałów (zakładka „Zużycie materiałów”) i propozycja robocizny od AI
  if ('kit_id' in body) {
    const k = body.kit_id
    if (k !== null && k !== '' && (typeof k !== 'string' || !/^[0-9a-f-]{36}$/i.test(k)))
      return { error: 'Nieznany zestaw materiałów' }
    row.kit_id = k || null
  }
  // Dział cennika (093): ręczny wybór zdejmuje znacznik „dobrane przez AI”; pusty = AI dobierze sam
  if ('department_id' in body) {
    const d = body.department_id
    if (d !== null && d !== '' && (typeof d !== 'string' || !/^[0-9a-f-]{36}$/i.test(d)))
      return { error: 'Nieznany dział' }
    row.department_id = d || null
    row.department_ai = false
  }
  if ('cost_labor_proposal' in body) row.cost_labor_proposal = !!body.cost_labor_proposal
  if ('cost_labor_note' in body) row.cost_labor_note = str(body.cost_labor_note)?.slice(0, 1000) ?? null
  return { row }
}

/**
 * Kategoria i opis cennika doszły w SQL 061. Gdy baza ich jeszcze nie ma, zapis idzie bez nich
 * (zamiast błędu), więc katalog działa także przed uruchomieniem skryptu.
 */
export async function withoutNewColumns<T extends { error: { message: string } | null }>(
  row: Record<string, unknown>,
  run: (row: Record<string, unknown>) => PromiseLike<T>,
): Promise<T> {
  const r = await run(row)
  if (r.error && /department_/.test(r.error.message) && /column|schema cache/i.test(r.error.message)) {
    // Baza przed migracją 093 (działy): zapis bez działu
    const { department_id: _di, department_ai: _da, ...without093 } = row
    return withoutNewColumns(without093, run)
  }
  if (
    r.error &&
    /(category|description|cost_|kit_id)/.test(r.error.message) &&
    /column|schema cache/i.test(r.error.message)
  ) {
    const { kit_id: _k, cost_labor_proposal: _p, cost_labor_note: _n, ...without077 } = row
    // Najpierw bez kolumn z 077 (zestawy, propozycje robocizny); gdy dalej błąd, bez kolumn z 061/076
    const r2 = await run(without077)
    if (!r2.error || !/column|schema cache/i.test(r2.error.message)) return r2
    const {
      category: _c,
      description: _d,
      cost_base_material: _b,
      cost_aux_material: _a,
      cost_labor: _l,
      ...rest
    } = without077
    return run(rest)
  }
  return r
}

/** Dział musi należeć do tej samej firmy co pozycja. */
export async function departmentBelongs(
  supabase: ReturnType<typeof createServiceRoleClient>,
  companyId: string,
  departmentId: unknown,
): Promise<boolean> {
  if (!departmentId) return true
  const { data } = await supabase
    .from('product_departments')
    .select('id')
    .eq('id', departmentId)
    .eq('company_id', companyId)
    .maybeSingle()
  return !!data
}
