import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany } from '@/lib/invoicing/api-guard'
import { fetchBzp } from '@/lib/tenders/sync'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * GET /api/tenders/[id]/notice?company_id=…[&result=1] — „Pobierz ogłoszenie”: pełna treść ogłoszenia jako plik.
 * BZP: ogłoszenie pobierane z API e-Zamówień (plik HTML do otwarcia i wydruku); TED: PDF z serwisu TED.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const sp = request.nextUrl.searchParams
  const g = await guardCompany(sp.get('company_id'), undefined, 'invoices', 'offers')
  if (g.error) return g.error
  const db = createServiceRoleClient()
  const { data: t } = await db
    .from('public_tenders')
    .select('source, source_id, kind, tender_id, published_at, notice_pdf_url, notice_url, result_published_at')
    .eq('id', id)
    .maybeSingle()
  if (!t) return NextResponse.json({ error: 'Nie znaleziono przetargu' }, { status: 404 })
  if (t.source === 'ted') {
    const url = (t.notice_pdf_url || t.notice_url) as string | null
    return url ? NextResponse.redirect(url) : NextResponse.json({ error: 'Brak ogłoszenia' }, { status: 404 })
  }
  const wantResult = sp.get('result') === '1' && t.result_published_at
  const at = Date.parse((wantResult ? t.result_published_at : t.published_at) as string)
  const from = Math.floor(at / 1000) * 1000
  try {
    const list = await fetchBzp(wantResult || t.kind === 'result' ? 'TenderResultNotice' : 'ContractNotice', from, from + 2000, 50)
    const hit = wantResult ? list.find(n => n.tenderId === t.tender_id) : list.find(n => n.bzpNumber === t.source_id || n.noticeNumber === t.source_id)
    if (!hit?.htmlBody) throw new Error('brak')
    const name = `ogloszenie-${String(hit.bzpNumber ?? t.source_id).replace(/[^0-9A-Za-z]+/g, '-')}${wantResult ? '-wynik' : ''}.html`
    return new NextResponse(hit.htmlBody, {
      headers: { 'content-type': 'text/html; charset=utf-8', 'content-disposition': `attachment; filename="${name}"`, 'cache-control': 'private, max-age=3600' },
    })
  } catch {
    // e-Zamówienia chwilowo niedostępne: przekierowanie do ogłoszenia na stronie BZP
    return t.notice_url ? NextResponse.redirect(t.notice_url as string) : NextResponse.json({ error: 'Nie udało się pobrać ogłoszenia' }, { status: 502 })
  }
}
