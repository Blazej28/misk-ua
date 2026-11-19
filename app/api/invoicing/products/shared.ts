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
  if ('active' in body) row.active = !!body.active
  return { row }
}
