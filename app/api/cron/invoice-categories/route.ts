import { readChecked } from '@/lib/supabase/checked'
import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { categorizeAllCompanies, categorizeCompanyPurchases } from '@/lib/invoicing/ai-categorize'
import { ensureInvoiceXml } from '@/lib/ksef/invoice-xml'
import { cronAuthorized } from '@/lib/security/cron-auth'
import { safeErrorText } from '@/lib/security/safe-error'
import { withCronRun } from '@/lib/cron/run'

/**
 * GET /api/cron/invoice-categories[?company_id=…] — AI przypisuje kategorie kosztów fakturom zakupowym z KSeF
 * (firmy z zestawem kategorii dopasowanym do branży, companies.ai_categorize), a w pozostałych firmach
 * kategorie z reguł dostawców (decyzje tej firmy, bez AI) – lib/invoicing/supplier-rules.ts.
 * - z company_id: zaraz po „Pobierz” w aplikacji; najpierw dociąga treść (XML z pozycjami) nowych faktur tej firmy,
 * - bez: po nocnym pobieraniu XML (/api/cron/ksef-xml), wszystkie takie firmy.
 * Autoryzacja: Authorization: Bearer <CRON_SECRET>.
 */
export const maxDuration = 300
export const dynamic = 'force-dynamic'

async function handler(request: NextRequest) {
  if (!cronAuthorized(request)) {
    return apiError(401, 'login')
  }
  const started = Date.now()
  const deadline = started + 270_000
  const companyId = request.nextUrl.searchParams.get('company_id')

  if (!companyId) {
    const result = await categorizeAllCompanies(deadline).catch(e => ({ error: safeErrorText(e) }))
    return NextResponse.json({ ok: true, result })
  }

  const supabase = createServiceRoleClient()
  const { data: company } = await readChecked(
    supabase.from('companies').select('ai_categorize').eq('id', companyId).maybeSingle(),
  )
  if (!company) return NextResponse.json({ ok: true, skipped: 'Brak firmy' })
  if (!company.ai_categorize) {
    // Bez AI: tylko reguły dostawców (nie trzeba dociągać XML)
    const result = await categorizeCompanyPurchases(companyId, { deadline }).catch(e => ({ error: safeErrorText(e) }))
    return NextResponse.json({ ok: true, xml: 0, result })
  }

  // Pozycje faktur dużo mówią o kategorii: dociągamy XML najnowszych faktur bez kategorii (najwyżej ~2 min)
  let xml = 0
  const { data: todo } = await readChecked(
    supabase
      .from('ksef_imported_invoices')
      .select('id, company_id, ksef_number, due_date')
      .eq('company_id', companyId)
      .eq('subject_type', 'Subject2')
      .is('category_id', null)
      .is('category_ai_checked_at', null)
      .is('xml_content', null)
      .not('ksef_number', 'is', null)
      .order('issue_date', { ascending: false })
      .limit(80),
  )
  for (const inv of todo ?? []) {
    if (Date.now() - started > 120_000) break
    try {
      await ensureInvoiceXml({
        id: inv.id,
        company_id: inv.company_id,
        ksef_number: inv.ksef_number,
        due_date: inv.due_date,
      })
      xml++
    } catch (e) {
      // Limit KSeF albo brak uprawnień: resztę dociągnie nocne pobieranie
      if (/429|limit/i.test((e as Error).message)) break
    }
  }

  const result = await categorizeCompanyPurchases(companyId, { deadline }).catch(e => ({ error: safeErrorText(e) }))
  return NextResponse.json({ ok: true, xml, result })
}

export const GET = withCronRun('invoice-categories', handler)
