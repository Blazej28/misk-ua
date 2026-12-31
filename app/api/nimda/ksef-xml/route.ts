import { NextRequest, NextResponse, after } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireSuperAdmin } from '@/lib/company-lifecycle'
import { KSEF_NUMBER_PATTERN, XML_MAX_ATTEMPTS, XML_SUBJECTS } from '@/lib/ksef/xml-backfill'
import { activeRun, closeStaleRuns, createRun, requestStop, runHop } from '@/lib/ksef/xml-runs'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

/**
 * Panel superadmina: treść (XML z pozycjami) faktur zakupowych z KSeF.
 * GET  → postęp wg firm, bieżący/ostatnie przebiegi, błędy z powodami. Panel odpytuje go co ~3 s w trakcie pobierania.
 * POST { action: 'start' }               → nowy przebieg teraz (to samo co nocny cron /api/cron/ksef-xml).
 * POST { action: 'retry', company_id? }  → zeruje licznik prób faktur z błędem i (jeśli nic nie trwa) startuje przebieg.
 * POST { action: 'stop' }                → zatrzymuje bieżący przebieg po aktualnej fakturze.
 * Pierwsza partia (~4,5 min) idzie w tle po odpowiedzi, dalsze wywołują się same.
 */
export const dynamic = 'force-dynamic'
export const maxDuration = 300

async function status() {
  await closeStaleRuns()
  const supabase = createServiceRoleClient()
  const { data: integrations } = await supabase
    .from('ksef_integrations')
    .select('company_id')
    .in('connection_status', ['connected', 'permissions_granted'])
  const ids = (integrations ?? []).map(i => String(i.company_id))
  const { data: companies } = ids.length
    ? await supabase.from('companies').select('id, name').in('id', ids)
    : { data: [] }
  const names = new Map((companies ?? []).map(c => [String(c.id), String(c.name ?? '')]))

  const rows = await Promise.all(
    ids.map(async id => {
      const base = () =>
        supabase
          .from('ksef_imported_invoices')
          .select('id', { count: 'exact', head: true })
          .eq('company_id', id)
          .in('subject_type', XML_SUBJECTS)
          .filter('ksef_number', 'match', KSEF_NUMBER_PATTERN)
      const [all, withXml, errors, gaveUp] = await Promise.all([
        base(),
        base().not('xml_content', 'is', null),
        base().is('xml_content', null).not('xml_error', 'is', null),
        base().is('xml_content', null).gte('xml_attempts', XML_MAX_ATTEMPTS),
      ])
      return {
        company_id: id,
        name: names.get(id) ?? id,
        total: all.count ?? 0,
        with_xml: withXml.count ?? 0,
        errors: errors.count ?? 0,
        gave_up: gaveUp.count ?? 0,
      }
    }),
  )

  const [{ data: runs }, { data: errRows }, { data: last }] = await Promise.all([
    supabase.from('ksef_xml_runs').select('*').order('started_at', { ascending: false }).limit(6),
    ids.length
      ? supabase
          .from('ksef_imported_invoices')
          .select('company_id, ksef_number, xml_error, xml_error_at, xml_attempts')
          .in('company_id', ids)
          .in('subject_type', XML_SUBJECTS)
          .is('xml_content', null)
          .filter('ksef_number', 'match', KSEF_NUMBER_PATTERN)
          .not('xml_error', 'is', null)
          .order('xml_error_at', { ascending: false })
          .limit(1000)
      : Promise.resolve({ data: [] as never[] }),
    supabase
      .from('ksef_imported_invoices')
      .select('xml_downloaded_at')
      .not('xml_downloaded_at', 'is', null)
      .order('xml_downloaded_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
  ])

  // Błędy pogrupowane wg powodu (numery z KSeF się różnią, więc wycinamy je z treści)
  const groups = new Map<
    string,
    { reason: string; count: number; company_ids: string[]; examples: string[]; last_at: string | null }
  >()
  for (const r of errRows ?? []) {
    const reason = String(r.xml_error).replace(/\d{10}-\d{8}-[0-9A-F]{6,}-[0-9A-F]{2}/gi, '…')
    const g = groups.get(reason) ?? {
      reason,
      count: 0,
      company_ids: [],
      examples: [],
      last_at: r.xml_error_at as string | null,
    }
    g.count++
    if (!g.company_ids.includes(String(r.company_id))) g.company_ids.push(String(r.company_id))
    if (g.examples.length < 3 && r.ksef_number) g.examples.push(String(r.ksef_number))
    groups.set(reason, g)
  }

  const run = (runs ?? [])[0] ?? null
  return {
    companies: rows.sort((a, b) => b.total - a.total),
    run,
    running: !!run && (run.status === 'running' || run.status === 'stopping'),
    runs: runs ?? [],
    errors: [...groups.values()].sort((a, b) => b.count - a.count),
    max_attempts: XML_MAX_ATTEMPTS,
    last_download: last?.xml_downloaded_at ?? null,
    now: new Date().toISOString(),
  }
}

export async function GET() {
  const guard = await requireSuperAdmin()
  if (guard.error) return guard.error
  return NextResponse.json({ success: true, ...(await status()) })
}

async function start(trigger: string) {
  const run = await createRun(trigger)
  after(async () => {
    const r = await runHop(run.id, 0).catch(e => ({ error: safeErrorText(e) }))
    console.info('[nimda/ksef-xml]', JSON.stringify(r))
  })
}

export async function POST(request: NextRequest) {
  const guard = await requireSuperAdmin()
  if (guard.error) return guard.error
  const body = await request.json().catch(() => ({}))
  const action = String(body?.action ?? 'start')

  if (action === 'stop') {
    const ok = await requestStop()
    return NextResponse.json({
      success: true,
      message: ok ? 'Zatrzymuję po bieżącej fakturze' : 'Nic nie jest pobierane',
      ...(await status()),
    })
  }

  if (action === 'retry') {
    const supabase = createServiceRoleClient()
    let q = supabase
      .from('ksef_imported_invoices')
      .update({ xml_attempts: 0, xml_error: null, xml_error_at: null })
      .in('subject_type', XML_SUBJECTS)
      .is('xml_content', null)
      .not('xml_error', 'is', null)
    if (body?.company_id) q = q.eq('company_id', String(body.company_id))
    const { error } = await q
    if (error)
      return NextResponse.json(
        { success: false, error: safeErrorText(error?.message) },
        { status: safeErrorStatus(error?.message) },
      )
    if (!(await activeRun())) await start('retry')
    return NextResponse.json({ success: true, message: 'Ponawiam pobieranie faktur z błędami', ...(await status()) })
  }

  if (await activeRun())
    return NextResponse.json({ success: true, started: false, message: 'Pobieranie już trwa', ...(await status()) })
  await start('manual')
  return NextResponse.json({ success: true, started: true, message: 'Pobieranie ruszyło', ...(await status()) })
}
