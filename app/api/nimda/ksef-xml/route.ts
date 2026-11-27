import { NextResponse, after } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireSuperAdmin } from '@/lib/company-lifecycle'
import { runXmlBackfill } from '@/lib/ksef/xml-backfill'
import { startCronJob } from '@/lib/cron/self-call'

/**
 * Panel superadmina: treść (XML z pozycjami) faktur zakupowych z KSeF.
 * GET  → ile faktur ma pobraną treść, wg firm, i kiedy ostatnio coś pobrano.
 * POST → uruchamia pobieranie brakującej treści teraz (to samo co nocny cron /api/cron/ksef-xml).
 *        Pierwszy przebieg (~4,5 min) idzie w tle po odpowiedzi, dalsze wywołują się same.
 */
export const dynamic = 'force-dynamic'
export const maxDuration = 300

async function status() {
  const supabase = createServiceRoleClient()
  const { data: companies } = await supabase.from('companies').select('id, name').limit(2000)
  const names = new Map((companies ?? []).map(c => [String(c.id), String(c.name ?? '')]))
  const { data: integrations } = await supabase
    .from('ksef_integrations')
    .select('company_id')
    .in('connection_status', ['connected', 'permissions_granted'])
  const rows = []
  for (const i of integrations ?? []) {
    const id = String(i.company_id)
    const base = () =>
      supabase.from('ksef_imported_invoices').select('id', { count: 'exact', head: true }).eq('company_id', id).eq('subject_type', 'Subject2')
    const [all, withXml] = await Promise.all([base(), base().not('xml_content', 'is', null)])
    rows.push({ company_id: id, name: names.get(id) ?? id, total: all.count ?? 0, with_xml: withXml.count ?? 0 })
  }
  const { data: last } = await supabase
    .from('ksef_imported_invoices')
    .select('xml_downloaded_at')
    .not('xml_downloaded_at', 'is', null)
    .order('xml_downloaded_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  return { companies: rows.sort((a, b) => b.total - a.total), last_download: last?.xml_downloaded_at ?? null }
}

export async function GET() {
  const guard = await requireSuperAdmin()
  if (guard.error) return guard.error
  return NextResponse.json({ success: true, ...(await status()) })
}

export async function POST() {
  const guard = await requireSuperAdmin()
  if (guard.error) return guard.error
  const s = await status()
  const running = s.last_download && Date.now() - Date.parse(String(s.last_download)) < 90_000
  if (running) return NextResponse.json({ success: true, started: false, message: 'Pobieranie już trwa', ...s })
  after(async () => {
    const result = await runXmlBackfill(Date.now() + 270_000).catch(e => ({ error: (e as Error).message }))
    console.log('[nimda/ksef-xml]', JSON.stringify(result))
    const secret = process.env.CRON_SECRET
    if (secret && 'remaining' in result && result.remaining > 0 && result.downloaded > 0) {
      await startCronJob('/api/cron/ksef-xml?hop=1', secret)
    }
  })
  return NextResponse.json({ success: true, started: true, ...s })
}
