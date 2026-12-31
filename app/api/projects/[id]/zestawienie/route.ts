import { NextRequest, NextResponse } from 'next/server'
import { guardCompany } from '@/lib/invoicing/api-guard'
import { requireUser } from '@/lib/auth/company-access'
import { investorScope } from '@/lib/investor/server'
import { loadBudget, type LoadedBudget } from '@/lib/invoicing/project-budget'
import { listDiary, loadProject } from '@/lib/construction/server'
import { toCsv } from '@/lib/construction/core'
import { DIARY_T, REPORT_T, fmtDate } from '@/lib/construction/texts'

export const dynamic = 'force-dynamic'

/**
 * GET /api/projects/[id]/zestawienie[?format=csv] — zestawienie projektu dla banku, inwestorów i wspólników:
 * finanse (plan, wykonanie, prognoza, gotówka, ROI), budżet wg pozycji z terminami, ostrzeżenia, ostatnie wpisy z dziennika.
 * Dostęp: osoba z dostępem do projektów firmy albo udziałowiec z Panelem inwestora tej spółki (wtedy bez zdjęć z dziennika).
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const p = await loadProject(id)
  if (!p) return NextResponse.json({ error: REPORT_T.noAccess }, { status: 404 })
  const g = await guardCompany(p.company_id, undefined, undefined, 'projects')
  let member = !g.error
  if (!member) {
    const u = await requireUser()
    if (u.error) return u.error
    const { companies } = await investorScope(u.user)
    if (!companies.some(c => c.id === p.company_id))
      return NextResponse.json({ error: REPORT_T.noAccess }, { status: 403 })
    member = false
  }
  const withJournal = member && !(await guardCompany(p.company_id, undefined, 'site_workers', 'site_workers')).error
  const b = (await loadBudget(p, { withJournal, light: true })) as LoadedBudget | { needsMigration: true }
  const diary = await listDiary(id, { limit: 10 }).catch(() => ({ needsMigration: true as const, entries: [] }))
  const budget = b.needsMigration ? null : b
  const progress =
    budget && budget.plannedCost > 0
      ? Math.round(
          (budget.rows.reduce((s, r) => s + r.planned_amount * ((Number(r.progress_pct) || 0) / 100), 0) /
            budget.plannedCost) *
            1000,
        ) / 10
      : null
  const report = {
    generatedAt: new Date().toISOString(),
    project: {
      id: p.id,
      name: p.name,
      buyer_name: p.buyer_name,
      buyer_nip: p.buyer_nip,
      contract_number: p.contract_number,
      start_date: p.start_date,
      end_date: p.end_date,
      status: p.status,
      site_address: p.site_address ?? null,
    },
    member,
    progress,
    budget: budget
      ? {
          rows: budget.rows.map(r => ({
            name: r.name,
            start_date: r.start_date ?? null,
            end_date: r.end_date ?? null,
            progress_pct: Number(r.progress_pct) || 0,
            planned: r.planned_amount,
            actual: r.actual,
            remaining: r.remaining,
            forecast: r.forecast,
            over: r.over,
            timing: r.timing,
            responsible: r.responsible ?? null,
          })),
          unassigned: budget.unassigned.total,
          plannedCost: budget.plannedCost,
          actualCost: budget.actualCost,
          forecastCost: budget.forecastCost,
          money: budget.money,
          cash: budget.cash,
          profit: budget.profit,
          alerts: budget.alerts.map(a => ({ level: a.level, text: a.text })),
          cashflow: budget.cashflow,
        }
      : null,
    // Udziałowiec spoza firmy widzi wpisy bez zdjęć (pliki są tylko dla osób z firmy)
    diary: diary.entries.map(e => ({
      entry_date: e.entry_date,
      kind: e.kind,
      text: e.text,
      photos: e.files.length,
      files: member ? e.files : [],
      author_name: e.author_name,
    })),
  }
  if (request.nextUrl.searchParams.get('format') !== 'csv')
    return NextResponse.json(report, { headers: { 'Cache-Control': 'no-store' } })

  const rows: unknown[][] = [
    [REPORT_T.title, p.name],
    [REPORT_T.generated(fmtDate(report.generatedAt.slice(0, 10)))],
    [REPORT_T.buyer, [p.buyer_name, p.buyer_nip].filter(Boolean).join(' ')],
    [REPORT_T.period, `${fmtDate(p.start_date)} – ${fmtDate(p.end_date)}`],
    [],
  ]
  if (budget) {
    const m = budget.money
    rows.push(
      [REPORT_T.sSummary],
      [REPORT_T.revenuePlan, m.revenuePlan ?? ''],
      [REPORT_T.revenueActual, m.revenueActual],
      [REPORT_T.received, m.received],
      [REPORT_T.receivable, m.receivable],
      [REPORT_T.costPlan, m.plannedCost],
      [REPORT_T.costActual, m.actualCost],
      [REPORT_T.costForecast, m.forecastCost],
      [REPORT_T.unpaidCosts, m.costsUnpaid],
      [REPORT_T.profitForecast, budget.profit.forecast.profit ?? ''],
      [REPORT_T.margin, budget.profit.forecast.margin ?? ''],
      [REPORT_T.roi, budget.profit.forecast.roi ?? ''],
      [REPORT_T.progress, progress ?? ''],
      [],
      [REPORT_T.sBudget],
      [
        REPORT_T.colLine,
        REPORT_T.colDates,
        REPORT_T.colProgress,
        REPORT_T.colPlan,
        REPORT_T.colActual,
        REPORT_T.colLeft,
        REPORT_T.colForecast,
      ],
      ...report.budget!.rows.map(r => [
        r.name,
        r.start_date || r.end_date ? `${fmtDate(r.start_date)} – ${fmtDate(r.end_date)}` : '',
        r.progress_pct,
        r.planned,
        r.actual,
        r.remaining,
        r.forecast,
      ]),
      ...(budget.unassigned ? [[REPORT_T.unassigned, '', '', '', budget.unassigned, '', budget.unassigned]] : []),
      [
        REPORT_T.total,
        '',
        progress ?? '',
        budget.plannedCost,
        budget.actualCost,
        Math.round((budget.plannedCost - budget.actualCost) * 100) / 100,
        budget.forecastCost,
      ],
      [],
    )
    if (budget.alerts.length) rows.push([REPORT_T.sAlerts], ...budget.alerts.map(a => [a.text]), [])
  }
  if (report.diary.length)
    rows.push(
      [REPORT_T.sDiary],
      ...report.diary.map(d => [
        fmtDate(d.entry_date),
        DIARY_T.kinds[d.kind] ?? d.kind,
        d.text ?? '',
        d.photos ? DIARY_T.photos(d.photos) : '',
      ]),
    )
  const safeName =
    p.name
      .replace(/[^\p{L}\p{N}]+/gu, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 60) || 'projekt'
  return new NextResponse(toCsv(rows), {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(REPORT_T.csvName(safeName))}`,
      'Cache-Control': 'no-store',
    },
  })
}
