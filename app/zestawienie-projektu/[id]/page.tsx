'use client'

import { use, useEffect, useState } from 'react'
import dynamic from 'next/dynamic'
import { ArrowLeft, Download, Printer } from 'lucide-react'
import type { CashflowPoint } from '@/lib/construction/core'
import { DIARY_T, PROFIT_T, REPORT_T, fmtDate, fmtMoney } from '@/lib/construction/texts'

const CashflowChart = dynamic(
  () => import('@/components/construction/project-cashflow-chart').then(m => ({ default: m.CashflowChart })),
  {
    ssr: false,
    loading: () => <div className="h-64" />,
  },
)

interface Pf {
  revenue: number | null
  cost: number
  profit: number | null
  margin: number | null
  roi: number | null
}
interface Report {
  generatedAt: string
  project: {
    id: string
    name: string
    buyer_name: string | null
    buyer_nip: string | null
    contract_number: string | null
    start_date: string | null
    end_date: string | null
    status: string
    site_address: string | null
  }
  progress: number | null
  budget: {
    rows: {
      name: string
      start_date: string | null
      end_date: string | null
      progress_pct: number
      planned: number
      actual: number
      remaining: number
      forecast: number
      over: boolean
      responsible: string | null
    }[]
    unassigned: number
    plannedCost: number
    actualCost: number
    forecastCost: number
    money: {
      revenuePlan: number | null
      revenueActual: number
      received: number
      receivable: number
      costsUnpaid: number
    }
    profit: { forecast: Pf }
    alerts: { level: string; text: string }[]
    cashflow: CashflowPoint[]
  } | null
  diary: {
    entry_date: string
    kind: string
    text: string | null
    photos: number
    files: { url: string; mime: string; name: string }[]
    author_name: string | null
  }[]
}

const pct = (v: number | null | undefined) =>
  v == null ? '—' : `${v.toLocaleString(undefined, { maximumFractionDigits: 1 })}%`

/** Zestawienie projektu dla banku, inwestorów i wspólników – do druku / zapisu PDF i pobrania CSV. */
export default function ProjectReportPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const [r, setR] = useState<Report | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    fetch(`/api/projects/${id}/zestawienie`)
      .then(async res => {
        const j = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(j.error || REPORT_T.noAccess)
        setR(j as Report)
        document.title = `${REPORT_T.title}: ${(j as Report).project.name}`
      })
      .catch(e => setError((e as Error).message))
  }, [id])

  if (error) return <div className="p-8 text-red-700">{error}</div>
  if (!r) return <div className="p-8 text-neutral-500">{REPORT_T.loading}</div>
  const b = r.budget
  const m = b?.money
  const pf = b?.profit.forecast
  const p = r.project
  const Cell = ({ label, value, bad }: { label: string; value: string; bad?: boolean }) => (
    <div className="rounded-md border border-neutral-200 p-2.5">
      <div className="text-[11px] uppercase tracking-wide text-neutral-500">{label}</div>
      <div className={`text-base font-semibold tabular-nums ${bad ? 'text-red-700' : ''}`}>{value}</div>
    </div>
  )

  return (
    <div className="mx-auto max-w-[900px] space-y-6 p-6 print:p-0 [&_*]:print:shadow-none">
      <style>{'@page { size: A4; margin: 14mm } @media print { a[href]:after { content: none } }'}</style>
      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        <button
          type="button"
          onClick={() => (window.history.length > 1 ? window.history.back() : window.close())}
          className="inline-flex items-center gap-1 text-sm text-neutral-600 hover:text-neutral-900"
        >
          <ArrowLeft className="h-4 w-4" /> {REPORT_T.back}
        </button>
        <div className="flex gap-2">
          <a
            href={`/api/projects/${id}/zestawienie?format=csv`}
            className="inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-sm hover:bg-neutral-50"
          >
            <Download className="h-4 w-4" /> {REPORT_T.csv}
          </a>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-md bg-neutral-900 px-3 py-1.5 text-sm text-white hover:bg-neutral-700"
          >
            <Printer className="h-4 w-4" /> {REPORT_T.print}
          </button>
        </div>
      </div>

      <header className="flex items-end justify-between gap-4 border-b-2 border-neutral-900 pb-3">
        <div>
          <div className="text-xs uppercase tracking-widest text-neutral-500">
            {REPORT_T.title} · {REPORT_T.subtitle}
          </div>
          <h1 className="text-2xl font-bold">{p.name}</h1>
        </div>
        <div className="text-right text-xs text-neutral-500">
          <div className="font-semibold text-neutral-800">{REPORT_T.slogan}</div>
          <div>{REPORT_T.generated(fmtDate(r.generatedAt.slice(0, 10)))}</div>
        </div>
      </header>

      <section className="grid grid-cols-2 gap-x-6 gap-y-1 text-sm">
        <div>
          <span className="text-neutral-500">{REPORT_T.buyer}: </span>
          {[p.buyer_name, p.buyer_nip].filter(Boolean).join(', ') || '—'}
        </div>
        <div>
          <span className="text-neutral-500">{REPORT_T.period}: </span>
          {fmtDate(p.start_date)} – {fmtDate(p.end_date)}
        </div>
        <div>
          <span className="text-neutral-500">{REPORT_T.address}: </span>
          {p.site_address || '—'}
        </div>
        <div>
          <span className="text-neutral-500">{REPORT_T.status}: </span>
          {REPORT_T.statuses[p.status] ?? p.status}
          {r.progress != null && ` · ${REPORT_T.progress}: ${pct(r.progress)}`}
        </div>
      </section>

      {b && m && pf && (
        <section className="space-y-2 break-inside-avoid">
          <h2 className="text-sm font-bold uppercase tracking-wide">{REPORT_T.sSummary}</h2>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 print:grid-cols-4">
            <Cell label={REPORT_T.revenuePlan} value={m.revenuePlan == null ? '—' : fmtMoney(m.revenuePlan)} />
            <Cell label={REPORT_T.revenueActual} value={fmtMoney(m.revenueActual)} />
            <Cell label={REPORT_T.received} value={fmtMoney(m.received)} />
            <Cell label={REPORT_T.receivable} value={fmtMoney(m.receivable)} />
            <Cell label={REPORT_T.costPlan} value={fmtMoney(b.plannedCost)} />
            <Cell label={REPORT_T.costActual} value={fmtMoney(b.actualCost)} />
            <Cell
              label={REPORT_T.costForecast}
              value={fmtMoney(b.forecastCost)}
              bad={b.forecastCost > b.plannedCost + 0.5 && b.plannedCost > 0}
            />
            <Cell label={REPORT_T.unpaidCosts} value={fmtMoney(m.costsUnpaid)} />
            <Cell
              label={REPORT_T.profitForecast}
              value={pf.profit == null ? '—' : fmtMoney(pf.profit)}
              bad={(pf.profit ?? 0) < 0}
            />
            <Cell label={REPORT_T.margin} value={pct(pf.margin)} bad={(pf.margin ?? 0) < 0} />
            <Cell label={REPORT_T.roi} value={pct(pf.roi)} bad={(pf.roi ?? 0) < 0} />
            <Cell label={REPORT_T.progress} value={pct(r.progress)} />
          </div>
        </section>
      )}

      {b && b.alerts.length > 0 && (
        <section className="space-y-1 break-inside-avoid rounded-md border border-amber-400 bg-amber-50 p-3">
          <h2 className="text-sm font-bold uppercase tracking-wide">{REPORT_T.sAlerts}</h2>
          {b.alerts.map(a => (
            <p key={a.text} className={`text-sm ${a.level === 'danger' ? 'text-red-700' : 'text-amber-800'}`}>
              • {a.text}
            </p>
          ))}
        </section>
      )}

      {b && b.rows.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-bold uppercase tracking-wide">{REPORT_T.sBudget}</h2>
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="border-b border-neutral-400 text-left text-neutral-600">
                <th className="py-1 pr-2">{REPORT_T.colLine}</th>
                <th className="px-2 py-1">{REPORT_T.colDates}</th>
                <th className="px-2 py-1 text-right">{REPORT_T.colProgress}</th>
                <th className="px-2 py-1 text-right">{REPORT_T.colPlan}</th>
                <th className="px-2 py-1 text-right">{REPORT_T.colActual}</th>
                <th className="px-2 py-1 text-right">{REPORT_T.colLeft}</th>
                <th className="py-1 pl-2 text-right">{REPORT_T.colForecast}</th>
              </tr>
            </thead>
            <tbody>
              {b.rows.map((x, i) => (
                <tr key={i} className="break-inside-avoid border-b border-neutral-200">
                  <td className="py-1 pr-2">
                    {x.name}
                    {x.responsible && <span className="text-neutral-500"> · {x.responsible}</span>}
                  </td>
                  <td className="whitespace-nowrap px-2 py-1">
                    {x.start_date || x.end_date ? `${fmtDate(x.start_date)} – ${fmtDate(x.end_date)}` : '—'}
                  </td>
                  <td className="px-2 py-1 text-right tabular-nums">{x.progress_pct}%</td>
                  <td className="whitespace-nowrap px-2 py-1 text-right tabular-nums">{fmtMoney(x.planned)}</td>
                  <td className={`whitespace-nowrap px-2 py-1 text-right tabular-nums ${x.over ? 'text-red-700' : ''}`}>
                    {fmtMoney(x.actual)}
                  </td>
                  <td
                    className={`whitespace-nowrap px-2 py-1 text-right tabular-nums ${x.remaining < 0 ? 'text-red-700' : ''}`}
                  >
                    {fmtMoney(x.remaining)}
                  </td>
                  <td className="whitespace-nowrap py-1 pl-2 text-right tabular-nums">{fmtMoney(x.forecast)}</td>
                </tr>
              ))}
              {b.unassigned !== 0 && (
                <tr className="border-b border-neutral-200 text-neutral-600">
                  <td className="py-1 pr-2" colSpan={4}>
                    {REPORT_T.unassigned}
                  </td>
                  <td className="whitespace-nowrap px-2 py-1 text-right tabular-nums">{fmtMoney(b.unassigned)}</td>
                  <td />
                  <td className="whitespace-nowrap py-1 pl-2 text-right tabular-nums">{fmtMoney(b.unassigned)}</td>
                </tr>
              )}
              <tr className="border-t-2 border-neutral-900 font-semibold">
                <td className="py-1 pr-2" colSpan={3}>
                  {REPORT_T.total}
                </td>
                <td className="whitespace-nowrap px-2 py-1 text-right tabular-nums">{fmtMoney(b.plannedCost)}</td>
                <td className="whitespace-nowrap px-2 py-1 text-right tabular-nums">{fmtMoney(b.actualCost)}</td>
                <td className="whitespace-nowrap px-2 py-1 text-right tabular-nums">
                  {fmtMoney(b.plannedCost - b.actualCost)}
                </td>
                <td className="whitespace-nowrap py-1 pl-2 text-right tabular-nums">{fmtMoney(b.forecastCost)}</td>
              </tr>
            </tbody>
          </table>
        </section>
      )}

      {b && b.cashflow.length > 1 && (
        <section className="space-y-1 break-inside-avoid">
          <h2 className="text-sm font-bold uppercase tracking-wide">{PROFIT_T.cashflowTitle}</h2>
          <p className="text-xs text-neutral-500">{PROFIT_T.cashflowHint}</p>
          <CashflowChart data={b.cashflow} />
        </section>
      )}

      <section className="space-y-2">
        <h2 className="text-sm font-bold uppercase tracking-wide">{REPORT_T.sDiary}</h2>
        {!r.diary.length ? (
          <p className="text-sm text-neutral-500">{REPORT_T.noDiary}</p>
        ) : (
          r.diary.map((d, i) => (
            <div key={i} className="break-inside-avoid border-b border-neutral-200 pb-2 text-sm">
              <div className="text-xs text-neutral-500">
                {fmtDate(d.entry_date)} · {DIARY_T.kinds[d.kind] ?? d.kind}
                {d.author_name ? ` · ${d.author_name}` : ''}
                {d.photos ? ` · ${DIARY_T.photos(d.photos)}` : ''}
              </div>
              {d.text && <p className="whitespace-pre-wrap">{d.text}</p>}
              {d.files.some(f => f.mime.startsWith('image/')) && (
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {d.files
                    .filter(f => f.mime.startsWith('image/'))
                    .slice(0, 4)
                    .map(f => (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img key={f.url} src={f.url} alt="" className="h-24 w-32 rounded object-cover" />
                    ))}
                </div>
              )}
            </div>
          ))
        )}
      </section>

      <footer className="border-t pt-2 text-[11px] text-neutral-500">{REPORT_T.footer}</footer>
    </div>
  )
}
