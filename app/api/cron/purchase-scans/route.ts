import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { scanWarehouseInvoices } from '@/lib/warehouse/store'
import { syncProjectIssues } from '@/lib/warehouse/project-issues'
import { scanPurchaseInvoices } from '@/lib/invoicing/purchase-prices-store'
import { startCronJob } from '@/lib/cron/self-call'
import { cronAuthorized } from '@/lib/security/cron-auth'
import { safeErrorText } from '@/lib/security/safe-error'
import { distinctValues, PAGE_SIZE } from '@/lib/supabase/fetch-all'
import { isMissingTable } from '@/lib/db-missing'
import { withCronRun } from '@/lib/cron/run'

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
  // Tabela ma wiersz na każdą przejrzaną fakturę (nie na firmę): różne company_id po indeksie, jedno zapytanie na firmę
  // (pobieranie całej tabeli przy > 200 000 wierszy kończyło się błędem połykanym jako „brak firm”)
  try {
    return await distinctValues(after => {
      const q = supabase.from(table).select('company_id').order('company_id').limit(PAGE_SIZE)
      return after === null ? q : q.gt('company_id', after)
    }, 'company_id')
  } catch (e) {
    // Przed migracją tabeli nie ma – wtedy nikt z niej nie korzysta; inny błąd ma być widoczny w przebiegu crona
    if (isMissingTable(e as { code?: string; message?: string })) return []
    throw e
  }
}

async function handler(request: NextRequest) {
  const secret = process.env.CRON_SECRET as string // sprawdzony w cronAuthorized
  if (!cronAuthorized(request)) {
    return apiError(401, 'login')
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
      out[`warehouse:${companyId}`] = { error: safeErrorText(e) }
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
      out[`prices:${companyId}`] = { error: safeErrorText(e) }
    }
  }
  if (more && hop + 1 < 10) await startCronJob(`/api/cron/purchase-scans?hop=${hop + 1}`, secret)
  console.info('[purchase-scans]', JSON.stringify(out))
  return NextResponse.json({ ok: true, hop, more, result: out })
}

export const GET = withCronRun('purchase-scans', handler)
