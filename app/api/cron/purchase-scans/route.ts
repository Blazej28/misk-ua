import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { scanWarehouseInvoices } from '@/lib/warehouse/store'
import { syncProjectIssues } from '@/lib/warehouse/project-issues'
import { scanPurchaseInvoices } from '@/lib/invoicing/purchase-prices-store'
import { startCronJob } from '@/lib/cron/self-call'
import { cronAuthorized } from '@/lib/security/cron-auth'

/**
 * GET /api/cron/purchase-scans?hop=N — po pobraniu treści faktur z KSeF dopisuje nowe faktury do magazynu
 * (przyjęcia + wydania na budowy z przypisań) i do cen materiałów z faktur. To samo, co przycisk „Przejrzyj faktury”
 * w Magazynie i w Cenach materiałów, ale tylko dla firm, które już z nich korzystają (mają wpisy w warehouse_scans /
 * costing_purchase_scans). Skany pamiętają przejrzane faktury, więc nic się nie dubluje. Gdy zostaje praca,
 * wywołuje się ponownie (najwyżej 10 razy). Autoryzacja: Authorization: Bearer <CRON_SECRET>.
 */
export const maxDuration = 300
export const dynamic = 'force-dynamic'

async function companiesUsing(table: 'warehouse_scans' | 'costing_purchase_scans') {
  const supabase = createServiceRoleClient()
  const { data, error } = await supabase.from(table).select('company_id').limit(50000)
  if (error) return []
  return [...new Set((data ?? []).map(r => String(r.company_id)))]
}

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET as string // sprawdzony w cronAuthorized
  if (!cronAuthorized(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const hop = Math.max(0, Math.floor(Number(request.nextUrl.searchParams.get('hop')) || 0))
  const deadline = Date.now() + 240_000
  const out: Record<string, unknown> = {}
  let more = false

  for (const companyId of await companiesUsing('warehouse_scans')) {
    let scanned = 0
    try {
      while (Date.now() < deadline) {
        const r = await scanWarehouseInvoices(companyId)
        scanned += r.scanned
        if (r.remaining === 0 || r.scanned === 0) break
      }
      if (Date.now() >= deadline) more = true
      const issues = scanned ? await syncProjectIssues(companyId) : null
      out[`warehouse:${companyId}`] = { scanned, issues }
    } catch (e) {
      out[`warehouse:${companyId}`] = { error: (e as Error).message }
    }
  }
  for (const companyId of await companiesUsing('costing_purchase_scans')) {
    let scanned = 0
    try {
      while (Date.now() < deadline) {
        const r = await scanPurchaseInvoices(companyId)
        scanned += r.scanned
        if (r.remaining === 0 || r.scanned === 0) break
      }
      if (Date.now() >= deadline) more = true
      out[`prices:${companyId}`] = { scanned }
    } catch (e) {
      out[`prices:${companyId}`] = { error: (e as Error).message }
    }
  }
  if (more && hop + 1 < 10) await startCronJob(`/api/cron/purchase-scans?hop=${hop + 1}`, secret)
  console.log('[purchase-scans]', JSON.stringify(out))
  return NextResponse.json({ ok: true, hop, more, result: out })
}
