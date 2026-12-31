'use client'

import { createEditGuard, handleEditConflict, serverNowIso } from '@/lib/edit-conflict'
import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import dynamic from 'next/dynamic'
import { ChevronDown, ChevronRight, Copy, Download, FileText, Loader2, Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { api } from './api'
import { money } from './invoice-payments-panel'
import { BUDGET_SOURCES, type BudgetRow, type BudgetSource, type CostEntry } from '@/lib/invoicing/project-budget-core'
import { BUDGET_T } from '@/lib/invoicing/project-budget-texts'
import { BudgetCalendar, BudgetGantt, TimingBadge } from './project-budget-schedule'
import { ProjectAlerts, ProjectProfit } from '@/components/construction/project-profit'
import type { AlertItem, CashflowPoint, ProjectMoney } from '@/lib/construction/core'
import { ASSIGN_T, REPORT_T } from '@/lib/construction/texts'
import { todayInCountry } from '@/lib/today'

// Wykresy (biblioteka recharts, ~100 KB) ładują się dopiero po wybraniu widoku „Wykresy”
const BudgetCharts = dynamic(() => import('./project-budget-charts').then(m => ({ default: m.BudgetCharts })), {
  ssr: false,
  loading: () => <div className="h-64 animate-pulse rounded-lg border bg-muted/30" />,
})

interface Named {
  id: string
  name: string
  archived?: boolean
}
interface OfferOpt {
  id: string
  number: string
  title: string | null
  buyer_name: string | null
  net_total: number
  currency: string | null
  linked: boolean
}
interface BudgetData {
  needsMigration: boolean
  rows?: BudgetRow[]
  unassigned?: { total: number; entries: CostEntry[] }
  plannedCost?: number
  actualCost?: number
  revenuePlan?: number | null
  revenueActual?: number
  laborEstimate?: number
  hasJournal?: boolean
  categories?: Named[]
  scopes?: Named[]
  offers?: OfferOpt[]
  forecastCost?: number
  copySources?: { id: string; name: string; status: string; lines: number; planned: number }[]
  project?: { name: string; start_date: string | null; end_date: string | null; site_address: string | null }
  hasSchedule?: boolean
  hasAssignments?: boolean
  alerts?: AlertItem[]
  money?: ProjectMoney
  cash?: { now: number; costsToCome: number; revenueToCome: number; end: number }
  profit?: React.ComponentProps<typeof ProjectProfit>['profit']
  cashflow?: CashflowPoint[]
}
type View = 'table' | 'gantt' | 'calendar' | 'charts'

interface FormValues {
  name: string
  source: BudgetSource
  category_id: string
  scope_id: string
  planned_amount: string
  actual_manual: string
  quantity: string
  unit: string
  notes: string
  start_date: string
  end_date: string
  progress_pct: string
  responsible: string
}
const EMPTY: FormValues = {
  name: '',
  source: 'category',
  category_id: '',
  scope_id: '',
  planned_amount: '',
  actual_manual: '',
  quantity: '',
  unit: '',
  notes: '',
  start_date: '',
  end_date: '',
  progress_pct: '',
  responsible: '',
}
const str = (v: number | null | undefined) => (v === null || v === undefined ? '' : String(v).replace('.', ','))

/** Sekcja „Budżet projektu” w karcie projektu: plan kosztów w pozycjach i wykonanie liczone z kosztów projektu. */
export function ProjectBudget({
  projectId,
  refreshKey,
  onChanged,
}: {
  projectId: string
  refreshKey?: string
  onChanged?: () => void
}) {
  const [data, setData] = useState<BudgetData | null>(null)
  const [busy, setBusy] = useState(false)
  const [form, setForm] = useState<{ id: string | null; v: FormValues } | null>(null)
  const [offerOpen, setOfferOpen] = useState(false)
  const [offerId, setOfferId] = useState('')
  const [replace, setReplace] = useState(true)
  const [revenueEdit, setRevenueEdit] = useState<string | null>(null)
  const [open, setOpen] = useState<Set<string>>(new Set())
  const [view, setView] = useState<View>('table')
  const [copyOpen, setCopyOpen] = useState(false)
  const [copy, setCopy] = useState({ source: '', scale: '100', start: '', replace: true })
  const today = todayInCountry()

  // „Ktoś zmienił to w międzyczasie”: chwila wczytania budżetu
  const loadedAt = useRef(serverNowIso())
  const load = useCallback(async () => {
    try {
      const fresh = await api<BudgetData>(`/api/projects/${projectId}/budget`)
      loadedAt.current = serverNowIso()
      setData(fresh)
    } catch (e) {
      toast.error((e as Error).message)
    }
  }, [projectId])
  useEffect(() => {
    load()
  }, [load, refreshKey])

  const run = async (fn: () => Promise<unknown>, ok: string, onForce?: () => void) => {
    setBusy(true)
    try {
      await fn()
      if (ok) toast.success(ok)
      await load()
      onChanged?.()
      return true
    } catch (e) {
      if (!onForce || !handleEditConflict(e, { onForce, onReload: () => void load() }))
        toast.error((e as Error).message)
      return false
    } finally {
      setBusy(false)
    }
  }

  if (!data) {
    return (
      <div className="flex items-center gap-2 rounded-lg border p-4 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> {BUDGET_T.title}…
      </div>
    )
  }
  if (data.needsMigration) {
    return (
      <div className="space-y-1 rounded-lg border border-dashed p-4">
        <h2 className="font-semibold">{BUDGET_T.title}</h2>
        <p className="text-sm text-muted-foreground">{BUDGET_T.needsMigration}</p>
      </div>
    )
  }

  const rows = data.rows ?? []
  const un = data.unassigned ?? { total: 0, entries: [] }
  const plannedCost = data.plannedCost ?? 0
  const actualCost = data.actualCost ?? 0
  const revenuePlan = data.revenuePlan ?? null
  const revenueActual = data.revenueActual ?? 0
  const categories = data.categories ?? []
  const scopes = data.scopes ?? []
  const nameOf = (list: Named[], id: string | null) => list.find(x => x.id === id)?.name ?? '—'
  const sourceText = (r: BudgetRow) =>
    r.source === 'category'
      ? nameOf(categories, r.category_id)
      : r.source === 'scope'
        ? nameOf(scopes, r.scope_id)
        : BUDGET_T.sources[r.source]
  const toggle = (k: string) =>
    setOpen(prev => {
      const n = new Set(prev)
      if (n.has(k)) n.delete(k)
      else n.add(k)
      return n
    })

  // Przypinanie kosztu do konkretnej pozycji (kosztorys pozycja po pozycji); bez migracji – lista pusta
  const assignable = data.hasAssignments ? rows.map(r => ({ id: r.id, name: r.name })) : []
  const assign = (costKey: string, lineId: string | null) =>
    void run(
      () =>
        api(`/api/projects/${projectId}/budget/assign`, {
          method: 'PUT',
          body: JSON.stringify({ cost_key: costKey, line_id: lineId }),
        }),
      lineId ? ASSIGN_T.done : ASSIGN_T.undone,
    )

  const save = async (force = false) => {
    if (!form) return
    if (!form.v.name.trim()) return toast.error(BUDGET_T.nameRequired)
    const { start_date, end_date, progress_pct, responsible, ...rest } = form.v
    // Przed migracją 253 nie wysyłamy terminów (kolumn jeszcze nie ma)
    const body = JSON.stringify(
      data?.hasSchedule === false ? rest : { ...rest, start_date, end_date, progress_pct, responsible },
    )
    const ok = await run(
      () =>
        form.id
          ? api(`/api/projects/${projectId}/budget/${form.id}`, {
              method: 'PATCH',
              headers: force ? {} : createEditGuard('project_budget_lines', form.id, loadedAt.current).headers(),
              body,
            })
          : api(`/api/projects/${projectId}/budget`, { method: 'POST', body }),
      BUDGET_T.saved,
      () => void save(true),
    )
    if (ok) setForm(null)
  }

  const set =
    (k: keyof FormValues) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
      setForm(f => (f ? { ...f, v: { ...f.v, [k]: e.target.value } } : f))

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-semibold">{BUDGET_T.title}</h2>
          <p className="max-w-3xl text-xs text-muted-foreground">{BUDGET_T.intro}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" asChild>
            <Link href={`/zestawienie-projektu/${projectId}`} target="_blank">
              <FileText className="mr-2 h-4 w-4" /> {REPORT_T.short}
            </Link>
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => {
              setCopy({
                source: data.copySources?.[0]?.id ?? '',
                scale: '100',
                start: data.project?.start_date ?? '',
                replace: rows.length > 0,
              })
              setCopyOpen(true)
            }}
          >
            <Copy className="mr-2 h-4 w-4" /> {BUDGET_T.copyFrom}
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => {
              setOfferId(data.offers?.find(o => o.linked)?.id ?? data.offers?.[0]?.id ?? '')
              setReplace(rows.length > 0)
              setOfferOpen(true)
            }}
          >
            <FileText className="mr-2 h-4 w-4" /> {BUDGET_T.fromOffer}
          </Button>
          <Button
            size="sm"
            disabled={busy}
            onClick={() =>
              setForm({
                id: null,
                v: { ...EMPTY, source: categories.length ? 'category' : scopes.length ? 'scope' : 'manual' },
              })
            }
          >
            <Plus className="mr-2 h-4 w-4" /> {BUDGET_T.addLine}
          </Button>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-lg border p-3">
          <p className="text-xs text-muted-foreground">{BUDGET_T.revenuePlan}</p>
          {revenueEdit === null ? (
            <div className="flex items-baseline justify-between gap-2">
              <p className="text-lg font-semibold tabular-nums">{revenuePlan === null ? '—' : money(revenuePlan)}</p>
              <button
                type="button"
                className="text-xs text-primary hover:underline"
                onClick={() => setRevenueEdit(str(revenuePlan))}
              >
                {BUDGET_T.setRevenue}
              </button>
            </div>
          ) : (
            <div className="mt-1 flex gap-2">
              <Input
                autoFocus
                inputMode="decimal"
                className="h-8"
                placeholder={BUDGET_T.revenuePlanHint}
                value={revenueEdit}
                onChange={e => setRevenueEdit(e.target.value)}
              />
              <Button
                size="sm"
                className="h-8"
                disabled={busy}
                onClick={async () => {
                  const ok = await run(
                    () =>
                      api(`/api/projects/${projectId}/budget`, {
                        method: 'PUT',
                        body: JSON.stringify({ budget_revenue: revenueEdit }),
                      }),
                    BUDGET_T.saved,
                  )
                  if (ok) setRevenueEdit(null)
                }}
              >
                {BUDGET_T.save}
              </Button>
            </div>
          )}
          <p className="text-xs text-muted-foreground">
            {BUDGET_T.revenueActual}: {money(revenueActual)}
          </p>
        </div>
        <div className="rounded-lg border p-3">
          <p className="text-xs text-muted-foreground">{BUDGET_T.costPlan}</p>
          <p className="text-lg font-semibold tabular-nums">{money(plannedCost)}</p>
          <p
            className={`text-xs ${actualCost > plannedCost && plannedCost > 0 ? 'font-medium text-destructive' : 'text-muted-foreground'}`}
          >
            {BUDGET_T.costActual}: {money(actualCost)}
          </p>
          <p
            className={`text-xs ${(data.forecastCost ?? 0) > plannedCost && plannedCost > 0 ? 'font-medium text-destructive' : 'text-muted-foreground'}`}
            title={BUDGET_T.forecastHint}
          >
            {BUDGET_T.forecastCost}: {money(data.forecastCost ?? actualCost)}
          </p>
        </div>
        <div className="rounded-lg border p-3">
          <p className="text-xs text-muted-foreground">{BUDGET_T.profitPlan}</p>
          <p className="text-lg font-semibold tabular-nums">
            {revenuePlan === null ? '—' : money(revenuePlan - plannedCost)}
          </p>
          <p className="text-xs text-muted-foreground">
            {BUDGET_T.profitActual}: {money(revenueActual - actualCost)}
          </p>
        </div>
      </div>

      {(rows.length > 0 || revenuePlan !== null) && <ProjectAlerts alerts={data.alerts ?? []} />}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-md border p-0.5 text-sm">
          {(
            [
              ['table', BUDGET_T.viewTable],
              ['gantt', BUDGET_T.viewGantt],
              ['calendar', BUDGET_T.viewCalendar],
              ['charts', BUDGET_T.viewCharts],
            ] as [View, string][]
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setView(k)}
              className={`rounded px-3 py-1 ${view === k ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted'}`}
            >
              {label}
            </button>
          ))}
        </div>
        {(view === 'gantt' || view === 'calendar') && data.hasSchedule !== false && (
          <a
            href={`/api/projects/${projectId}/budget/ics`}
            className="flex items-center gap-1 text-sm text-primary hover:underline"
            title={BUDGET_T.icsHint}
          >
            <Download className="h-4 w-4" /> {BUDGET_T.icsDownload}
          </a>
        )}
      </div>

      {view !== 'table' && data.hasSchedule === false && (
        <p className="text-sm text-muted-foreground">{BUDGET_T.scheduleNeedsMigration}</p>
      )}
      {view === 'gantt' && <BudgetGantt rows={rows} project={data.project ?? {}} today={today} />}
      {view === 'calendar' && <BudgetCalendar rows={rows} today={today} />}
      {view === 'charts' && (
        <BudgetCharts
          rows={rows}
          entries={[...rows.flatMap(r => r.entries), ...un.entries]}
          project={data.project ?? {}}
          today={today}
        />
      )}

      {view !== 'table' ? null : rows.length === 0 && un.total === 0 ? (
        <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
          {BUDGET_T.empty}
        </p>
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full text-sm">
            <thead className="bg-muted/40 text-left text-xs text-muted-foreground">
              <tr>
                <th className="px-3 py-2 font-medium">{BUDGET_T.colName}</th>
                <th className="px-3 py-2 font-medium">{BUDGET_T.colSource}</th>
                <th className="px-3 py-2 font-medium">{BUDGET_T.colDates}</th>
                <th className="px-3 py-2 text-right font-medium">{BUDGET_T.colPlan}</th>
                <th className="px-3 py-2 text-right font-medium">{BUDGET_T.colActual}</th>
                <th className="px-3 py-2 text-right font-medium">{BUDGET_T.colLeft}</th>
                <th className="px-3 py-2 text-right font-medium">{BUDGET_T.colForecast}</th>
                <th className="w-32 px-3 py-2 font-medium">{BUDGET_T.colPct}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map(r => (
                <Fragment key={r.id}>
                  <tr className="border-t align-top">
                    <td className="px-3 py-2">
                      <div className="flex items-start gap-1">
                        {r.entries.length > 0 ? (
                          <button
                            type="button"
                            className="mt-0.5 text-muted-foreground"
                            onClick={() => toggle(r.id)}
                            aria-label={BUDGET_T.entries(r.entries.length)}
                          >
                            {open.has(r.id) ? (
                              <ChevronDown className="h-4 w-4" />
                            ) : (
                              <ChevronRight className="h-4 w-4" />
                            )}
                          </button>
                        ) : (
                          <span className="w-4" />
                        )}
                        <div>
                          <div className="font-medium">
                            {r.name}
                            {r.offer_id && (
                              <Badge variant="secondary" className="ml-2 text-[10px]">
                                {BUDGET_T.fromOfferBadge}
                              </Badge>
                            )}
                          </div>
                          <div className="text-xs text-muted-foreground">
                            {[
                              r.quantity !== null && r.quantity !== undefined
                                ? `${str(r.quantity)} ${r.unit ?? ''}`.trim()
                                : null,
                              r.sale_amount ? BUDGET_T.saleHint(money(r.sale_amount)) : null,
                              r.notes,
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-2 text-xs">
                      <div>{sourceText(r)}</div>
                      {r.source === 'labor' && <div className="text-muted-foreground">{BUDGET_T.laborHint}</div>}
                      {r.entries.length > 0 && (
                        <div className="text-muted-foreground">{BUDGET_T.entries(r.entries.length)}</div>
                      )}
                    </td>
                    <td className="px-3 py-2 text-xs">
                      {r.start_date || r.end_date ? (
                        <div className="whitespace-nowrap">
                          {r.start_date ?? '…'} – {r.end_date ?? '…'}
                        </div>
                      ) : (
                        <div className="text-muted-foreground">—</div>
                      )}
                      <div className="mt-0.5 flex flex-wrap items-center gap-1">
                        <TimingBadge timing={r.timing} />
                        {(r.progress_pct ?? 0) > 0 && <span className="text-muted-foreground">{r.progress_pct}%</span>}
                      </div>
                      {r.responsible && <div className="text-muted-foreground">{r.responsible}</div>}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{money(r.planned_amount)}</td>
                    <td
                      className={`whitespace-nowrap px-3 py-2 text-right tabular-nums ${r.over ? 'font-semibold text-destructive' : ''}`}
                    >
                      {money(r.actual)}
                    </td>
                    <td
                      className={`whitespace-nowrap px-3 py-2 text-right tabular-nums ${r.remaining < 0 ? 'text-destructive' : ''}`}
                    >
                      {money(r.remaining)}
                    </td>
                    <td
                      className={`whitespace-nowrap px-3 py-2 text-right tabular-nums ${r.forecast > r.planned_amount + 0.004 ? 'text-destructive' : 'text-muted-foreground'}`}
                    >
                      {money(r.forecast)}
                    </td>
                    <td className="px-3 py-2">
                      <Bar pct={r.pct} over={r.over} />
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-right">
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-7 w-7"
                        title={BUDGET_T.editLine}
                        disabled={busy}
                        onClick={() =>
                          setForm({
                            id: r.id,
                            v: {
                              name: r.name,
                              source: r.source,
                              category_id: r.category_id ?? '',
                              scope_id: r.scope_id ?? '',
                              planned_amount: str(r.planned_amount),
                              actual_manual: str(r.actual_manual),
                              quantity: str(r.quantity),
                              unit: r.unit ?? '',
                              notes: r.notes ?? '',
                              start_date: r.start_date ?? '',
                              end_date: r.end_date ?? '',
                              progress_pct: r.progress_pct ? str(r.progress_pct) : '',
                              responsible: r.responsible ?? '',
                            },
                          })
                        }
                      >
                        <Pencil className="h-4 w-4" />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-7 w-7"
                        title={BUDGET_T.deleteLine}
                        disabled={busy}
                        onClick={() => {
                          if (!window.confirm(BUDGET_T.deleteConfirm)) return
                          run(
                            () => api(`/api/projects/${projectId}/budget/${r.id}`, { method: 'DELETE' }),
                            BUDGET_T.deleted,
                          )
                        }}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </td>
                  </tr>
                  {open.has(r.id) && (
                    <EntryRows entries={r.entries} lines={assignable} current={r.id} onAssign={assign} />
                  )}
                </Fragment>
              ))}
              {un.total !== 0 && (
                <>
                  <tr className="border-t bg-amber-500/5 align-top">
                    <td className="px-3 py-2">
                      <div className="flex items-start gap-1">
                        <button
                          type="button"
                          className="mt-0.5 text-muted-foreground"
                          onClick={() => toggle('__un')}
                          aria-label={BUDGET_T.entries(un.entries.length)}
                        >
                          {open.has('__un') ? (
                            <ChevronDown className="h-4 w-4" />
                          ) : (
                            <ChevronRight className="h-4 w-4" />
                          )}
                        </button>
                        <div>
                          <div className="font-medium text-amber-700 dark:text-amber-400">{BUDGET_T.unassigned}</div>
                          <div className="max-w-md text-xs text-muted-foreground">
                            {BUDGET_T.unassignedHint}
                            {data.hasAssignments ? ` ${ASSIGN_T.hint}` : ''}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-2 text-xs text-muted-foreground">{BUDGET_T.entries(un.entries.length)}</td>
                    <td />
                    <td className="px-3 py-2 text-right tabular-nums">—</td>
                    <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{money(un.total)}</td>
                    <td />
                    <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-muted-foreground">
                      {money(un.total)}
                    </td>
                    <td colSpan={2} />
                  </tr>
                  {open.has('__un') && (
                    <EntryRows entries={un.entries} lines={assignable} current={null} onAssign={assign} />
                  )}
                </>
              )}
              <tr className="border-t bg-muted/30 font-semibold">
                <td className="px-3 py-2" colSpan={3}>
                  {BUDGET_T.total}
                </td>
                <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{money(plannedCost)}</td>
                <td
                  className={`whitespace-nowrap px-3 py-2 text-right tabular-nums ${actualCost > plannedCost && plannedCost > 0 ? 'text-destructive' : ''}`}
                >
                  {money(actualCost)}
                </td>
                <td
                  className={`whitespace-nowrap px-3 py-2 text-right tabular-nums ${plannedCost - actualCost < 0 ? 'text-destructive' : ''}`}
                >
                  {money(plannedCost - actualCost)}
                </td>
                <td
                  className={`whitespace-nowrap px-3 py-2 text-right tabular-nums ${(data.forecastCost ?? 0) > plannedCost + 0.004 ? 'text-destructive' : ''}`}
                >
                  {money(data.forecastCost ?? actualCost)}
                </td>
                <td className="px-3 py-2">
                  <Bar
                    pct={plannedCost > 0 ? Math.round((actualCost / plannedCost) * 1000) / 10 : null}
                    over={actualCost > plannedCost && plannedCost > 0}
                  />
                </td>
                <td />
              </tr>
            </tbody>
          </table>
        </div>
      )}

      {(rows.length > 0 || revenuePlan !== null) && data.profit && (
        <ProjectProfit profit={data.profit} cashflow={data.cashflow ?? []} cash={data.cash ?? null} />
      )}

      <Dialog open={!!form} onOpenChange={o => !o && setForm(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{form?.id ? BUDGET_T.dialogEdit : BUDGET_T.dialogNew}</DialogTitle>
          </DialogHeader>
          {form && (
            <div className="grid gap-3">
              <div className="grid gap-1">
                <Label>{BUDGET_T.fName}</Label>
                <Input
                  aria-label={BUDGET_T.fName}
                  value={form.v.name}
                  placeholder={BUDGET_T.fNamePh}
                  onChange={set('name')}
                />
              </div>
              <div className="grid gap-1">
                <Label>{BUDGET_T.fSource}</Label>
                <select
                  aria-label={BUDGET_T.fSource}
                  className="h-9 w-full rounded-md border bg-background px-2 text-sm"
                  value={form.v.source}
                  onChange={set('source')}
                >
                  {BUDGET_SOURCES.map(s => (
                    <option key={s} value={s}>
                      {BUDGET_T.sources[s]}
                    </option>
                  ))}
                </select>
              </div>
              {form.v.source === 'category' && (
                <div className="grid gap-1">
                  <Label>{BUDGET_T.fCategory}</Label>
                  {categories.length ? (
                    <select
                      className="h-9 w-full rounded-md border bg-background px-2 text-sm"
                      value={form.v.category_id}
                      onChange={set('category_id')}
                    >
                      <option value="">{BUDGET_T.pickCategory}</option>
                      {categories
                        .filter(c => !c.archived || c.id === form.v.category_id)
                        .map(c => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                    </select>
                  ) : (
                    <p className="text-xs text-muted-foreground">{BUDGET_T.noCategories}</p>
                  )}
                </div>
              )}
              {form.v.source === 'scope' && (
                <div className="grid gap-1">
                  <Label>{BUDGET_T.fScope}</Label>
                  {scopes.length ? (
                    <select
                      className="h-9 w-full rounded-md border bg-background px-2 text-sm"
                      value={form.v.scope_id}
                      onChange={set('scope_id')}
                    >
                      <option value="">{BUDGET_T.pickScope}</option>
                      {scopes
                        .filter(s => !s.archived || s.id === form.v.scope_id)
                        .map(s => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                    </select>
                  ) : (
                    <p className="text-xs text-muted-foreground">{BUDGET_T.noScopes}</p>
                  )}
                </div>
              )}
              <div className="grid grid-cols-2 gap-3">
                <div className="grid gap-1">
                  <Label>{BUDGET_T.fPlanned}</Label>
                  <Input
                    aria-label={BUDGET_T.fPlanned}
                    inputMode="decimal"
                    value={form.v.planned_amount}
                    onChange={set('planned_amount')}
                  />
                </div>
                {form.v.source === 'manual' && (
                  <div className="grid gap-1">
                    <Label>{BUDGET_T.fActualManual}</Label>
                    <Input
                      aria-label={BUDGET_T.fActualManual}
                      inputMode="decimal"
                      value={form.v.actual_manual}
                      onChange={set('actual_manual')}
                    />
                  </div>
                )}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="grid gap-1">
                  <Label>{BUDGET_T.fQuantity}</Label>
                  <Input
                    aria-label={BUDGET_T.fQuantity}
                    inputMode="decimal"
                    value={form.v.quantity}
                    onChange={set('quantity')}
                  />
                </div>
                <div className="grid gap-1">
                  <Label>{BUDGET_T.fUnit}</Label>
                  <Input aria-label={BUDGET_T.fUnit} value={form.v.unit} onChange={set('unit')} />
                </div>
              </div>
              {data.hasSchedule !== false && (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="grid gap-1">
                      <Label>{BUDGET_T.fStart}</Label>
                      <Input
                        aria-label={BUDGET_T.fStart}
                        type="date"
                        value={form.v.start_date}
                        onChange={set('start_date')}
                      />
                    </div>
                    <div className="grid gap-1">
                      <Label>{BUDGET_T.fEnd}</Label>
                      <Input
                        aria-label={BUDGET_T.fEnd}
                        type="date"
                        value={form.v.end_date}
                        onChange={set('end_date')}
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="grid gap-1">
                      <Label>{BUDGET_T.fProgress}</Label>
                      <Input
                        aria-label={BUDGET_T.fProgress}
                        inputMode="decimal"
                        placeholder="0–100"
                        value={form.v.progress_pct}
                        onChange={set('progress_pct')}
                      />
                    </div>
                    <div className="grid gap-1">
                      <Label>{BUDGET_T.fResponsible}</Label>
                      <Input
                        aria-label={BUDGET_T.fResponsible}
                        value={form.v.responsible}
                        onChange={set('responsible')}
                      />
                    </div>
                  </div>
                </>
              )}
              <div className="grid gap-1">
                <Label>{BUDGET_T.fNotes}</Label>
                <Input aria-label={BUDGET_T.fNotes} value={form.v.notes} onChange={set('notes')} />
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setForm(null)}>
              {BUDGET_T.cancel}
            </Button>
            <Button disabled={busy} onClick={() => void save()}>
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} {BUDGET_T.save}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={copyOpen} onOpenChange={setCopyOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>{BUDGET_T.copyDialog}</DialogTitle>
            <DialogDescription>{BUDGET_T.copyDialogDesc}</DialogDescription>
          </DialogHeader>
          {(data.copySources ?? []).length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">{BUDGET_T.copyNone}</p>
          ) : (
            <>
              <ul className="max-h-[40vh] divide-y overflow-y-auto rounded-md border text-sm">
                {(data.copySources ?? []).map(o => (
                  <li key={o.id}>
                    <label className="flex cursor-pointer items-center gap-3 px-3 py-2 hover:bg-muted/40">
                      <input
                        type="radio"
                        name="budget-copy"
                        checked={copy.source === o.id}
                        onChange={() => setCopy(c => ({ ...c, source: o.id }))}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="font-medium">{o.name}</span>
                        <span className="block text-xs text-muted-foreground">{BUDGET_T.linesShort(o.lines)}</span>
                      </span>
                      <span className="whitespace-nowrap tabular-nums">{money(o.planned)}</span>
                    </label>
                  </li>
                ))}
              </ul>
              <div className="grid grid-cols-2 gap-3">
                <div className="grid gap-1">
                  <Label>{BUDGET_T.copyScale}</Label>
                  <Input
                    aria-label={BUDGET_T.copyScale}
                    inputMode="decimal"
                    value={copy.scale}
                    onChange={e => setCopy(c => ({ ...c, scale: e.target.value }))}
                  />
                  <p className="text-xs text-muted-foreground">{BUDGET_T.copyScaleHint}</p>
                </div>
                {data.hasSchedule !== false && (
                  <div className="grid gap-1">
                    <Label>{BUDGET_T.copyStart}</Label>
                    <Input
                      aria-label={BUDGET_T.copyStart}
                      type="date"
                      value={copy.start}
                      onChange={e => setCopy(c => ({ ...c, start: e.target.value }))}
                    />
                    <p className="text-xs text-muted-foreground">{BUDGET_T.copyStartHint}</p>
                  </div>
                )}
              </div>
              {rows.length > 0 && (
                <label className="flex items-center gap-2 text-sm">
                  <Checkbox
                    checked={copy.replace}
                    onCheckedChange={v => setCopy(c => ({ ...c, replace: v === true }))}
                  />{' '}
                  {BUDGET_T.copyReplace}
                </label>
              )}
            </>
          )}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setCopyOpen(false)}>
              {BUDGET_T.cancel}
            </Button>
            <Button
              disabled={!copy.source || busy}
              onClick={async () => {
                let added = 0
                const ok = await run(async () => {
                  const r = await api<{ added: number }>(`/api/projects/${projectId}/budget/copy`, {
                    method: 'POST',
                    body: JSON.stringify({
                      source_project_id: copy.source,
                      scale_pct: copy.scale,
                      start_date: copy.start || null,
                      replace: rows.length > 0 && copy.replace,
                    }),
                  })
                  added = r.added
                }, '')
                if (ok) {
                  toast.success(BUDGET_T.copied(added))
                  setCopyOpen(false)
                }
              }}
            >
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} {BUDGET_T.copyDo}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={offerOpen} onOpenChange={setOfferOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>{BUDGET_T.offerDialog}</DialogTitle>
            <DialogDescription>{BUDGET_T.offerDialogDesc}</DialogDescription>
          </DialogHeader>
          {(data.offers ?? []).length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">{BUDGET_T.offerNone}</p>
          ) : (
            <ul className="max-h-[50vh] divide-y overflow-y-auto rounded-md border text-sm">
              {(data.offers ?? []).map(o => (
                <li key={o.id}>
                  <label className="flex cursor-pointer items-center gap-3 px-3 py-2 hover:bg-muted/40">
                    <input
                      type="radio"
                      name="budget-offer"
                      checked={offerId === o.id}
                      onChange={() => setOfferId(o.id)}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="font-medium">{o.number}</span>
                      {o.title && <span className="ml-1">{o.title}</span>}
                      <span className="block truncate text-xs text-muted-foreground">
                        {[o.buyer_name, o.linked ? BUDGET_T.offerLinked : null].filter(Boolean).join(' · ')}
                      </span>
                    </span>
                    <span className="whitespace-nowrap tabular-nums">
                      {money(o.net_total, o.currency ?? undefined)}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          )}
          {rows.length > 0 && (
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={replace} onCheckedChange={v => setReplace(v === true)} /> {BUDGET_T.offerReplace}
            </label>
          )}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setOfferOpen(false)}>
              {BUDGET_T.cancel}
            </Button>
            <Button
              disabled={!offerId || busy}
              onClick={async () => {
                let added = 0
                const ok = await run(async () => {
                  const r = await api<{ added: number }>(`/api/projects/${projectId}/budget/from-offer`, {
                    method: 'POST',
                    body: JSON.stringify({ offer_id: offerId, replace: rows.length > 0 && replace }),
                  })
                  added = r.added
                }, '')
                if (ok) {
                  toast.success(BUDGET_T.offerCreated(added))
                  setOfferOpen(false)
                }
              }}
            >
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} {BUDGET_T.offerCreate}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function Bar({ pct, over }: { pct: number | null; over: boolean }) {
  if (pct === null) return <span className="text-xs text-muted-foreground">—</span>
  return (
    <div className="flex items-center gap-2">
      <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
        <div
          className={`h-full ${over ? 'bg-destructive' : pct >= 90 ? 'bg-amber-500' : 'bg-emerald-500'}`}
          style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
        />
      </div>
      <span
        className={`w-12 text-right text-xs tabular-nums ${over ? 'font-medium text-destructive' : 'text-muted-foreground'}`}
      >
        {pct}%
      </span>
    </div>
  )
}

function EntryRows({
  entries,
  lines,
  current,
  onAssign,
}: {
  entries: CostEntry[]
  lines: { id: string; name: string }[]
  current: string | null
  onAssign: (costKey: string, lineId: string | null) => void
}) {
  return (
    <>
      {entries.map(e => (
        <tr key={e.key} className="bg-muted/10 text-xs">
          <td className="py-1 pl-10 pr-3" colSpan={4}>
            {e.href ? (
              <Link href={e.href} className="text-primary hover:underline">
                {e.label}
              </Link>
            ) : (
              e.label
            )}
            {e.date && <span className="ml-2 text-muted-foreground">{e.date}</span>}
            {e.assigned && (
              <Badge variant="outline" className="ml-2 px-1.5 py-0 text-[10px]">
                {ASSIGN_T.assigned}
              </Badge>
            )}
          </td>
          <td className="whitespace-nowrap px-3 py-1 text-right tabular-nums">{money(e.net)}</td>
          <td colSpan={4} className="px-3 py-1">
            {lines.length > 0 && e.key !== 'journal' && (
              <select
                className="h-7 max-w-[220px] rounded border bg-background px-1 text-xs"
                value={e.assigned ? (current ?? '') : ''}
                onChange={ev => onAssign(e.key, ev.target.value || null)}
                aria-label={ASSIGN_T.assignTo}
              >
                <option value="">{e.assigned ? ASSIGN_T.unassign : ASSIGN_T.assignTo}</option>
                {lines.map(l => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            )}
          </td>
        </tr>
      ))}
    </>
  )
}
