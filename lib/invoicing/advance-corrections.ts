import { createServiceRoleClient } from '@/lib/supabase/server'
import { allRows } from '@/lib/supabase/fetch-all'
import { round2 } from '@/lib/utils'
import { addBreakdown, type VatBreakdownRow } from './calc'

/** Stan faktury zaliczkowej po wystawionych korektach (KOR_ZAL). */

export interface AdvanceState {
  /** Zapłata udokumentowana fakturą po korektach, brutto */
  gross: number
  breakdown: VatBreakdownRow[]
  /** Wartość zamówienia po ostatniej korekcie */
  orderTotal: number
}

export interface AdvanceRow {
  id: string
  gross_total: unknown
  order_total?: unknown
  vat_breakdown?: unknown
}

/** Zaliczki z uwzględnieniem korekt; `exceptId` pomija jedną korektę (samą edytowaną albo właśnie wystawianą). */
export async function advanceStates(
  advances: readonly AdvanceRow[],
  exceptId?: string | null,
): Promise<Map<string, AdvanceState>> {
  const out = new Map<string, AdvanceState>()
  for (const a of advances)
    out.set(a.id, {
      gross: Number(a.gross_total) || 0,
      breakdown: (a.vat_breakdown ?? []) as VatBreakdownRow[],
      orderTotal: Number(a.order_total) || 0,
    })
  if (!out.size) return out
  const { data, error } = await allRows(
    createServiceRoleClient()
      .from('sales_invoices')
      .select('id, corrected_invoice_id, gross_total, order_total, vat_breakdown, created_at')
      .eq('kind', 'KOR_ZAL')
      .eq('status', 'issued')
      .in('corrected_invoice_id', [...out.keys()]),
  )
  if (error) throw new Error(error.message)
  const rows = (data ?? [])
    .filter(k => k.id !== exceptId)
    .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))
  for (const k of rows) {
    const s = out.get(String(k.corrected_invoice_id))
    if (!s) continue
    s.gross = round2(s.gross + (Number(k.gross_total) || 0))
    s.breakdown = addBreakdown(s.breakdown, (k.vat_breakdown ?? []) as VatBreakdownRow[])
    s.orderTotal = Number(k.order_total) || 0
  }
  return out
}
