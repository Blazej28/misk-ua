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
    const r = String(body.vat_rate ?? '23')
    if (!isVatRateCode(r)) return { error: 'Nieznana stawka VAT' }
    row.vat_rate = r
  }
  if (full || 'currency' in body) row.currency = (str(body.currency) ?? 'PLN').toUpperCase().slice(0, 3)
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
  if (r.error && /(category|description|cost_)/.test(r.error.message) && /column|schema cache/i.test(r.error.message)) {
    const { category: _c, description: _d, cost_base_material: _b, cost_aux_material: _a, cost_labor: _l, ...rest } = row
    return run(rest)
  }
  return r
}
