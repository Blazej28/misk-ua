'use client'

import { APP_LOCALE } from '@/lib/country'
import { ModuleOnly } from '@/components/modules/module-only'
import { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import {
  BarChart3,
  Building,
  FolderKanban,
  Loader2,
  PieChart,
  Receipt,
  Settings2,
  TrendingDown,
  TrendingUp,
} from 'lucide-react'
import dynamic from 'next/dynamic'
import { useApp } from '@/lib/context'
import { useModuleEnabled } from '@/lib/use-company-access'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { InfoTip } from '@/components/personal/info-tip'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { CATEGORY_DOT_CLASS } from '@/components/invoicing/category-ui'
import { dictOptions } from '@/components/invoicing/dict-select'
import { SearchableSelect } from '@/components/ui/searchable-select'
import { spreadText } from '@/components/invoicing/cost-spread-ui'
import type { SpreadMode } from '@/lib/reports/cost-spread'
import { GroupInvoicesDialog, type DrillPart, type DrillTarget } from '@/components/reports/group-invoices-dialog'
import { SalesReportView } from '@/components/reports/sales-report'

interface Expenses {
  total: number
  invoiceCount: number
  rows: {
    id: string
    name: string
    color: string
    net: number
    count: number
    project: number
    overhead: number
    share: number
  }[]
}

interface ReportData {
  period: { from: string; to: string; year: number }
  categories: {
    id: string
    name: string
    color: string
    archived: boolean
    spread: { mode: SpreadMode; months: number; source: string }
  }[]
  scopes?: { id: string; name: string; color: string; archived: boolean }[]
  expenses: Expenses
  expensesByScope?: Expenses
  projects: {
    rows: {
      id: string
      name: string
      status: string
      buyer_name: string | null
      revenue: number
      revenueCount: number
      costs: number
      costCount: number
      margin: number
      marginPct: number | null
    }[]
    totals: { revenue: number; costs: number; margin: number; marginPct: number | null }
  }
  overhead: {
    year: number
    months: { month: string; fixed: number; oneTime: number; total: number }[]
    total: number
    fixed: number
    oneTime: number
    avgMonthly: number
    avgFixed: number
    avgOneTime: number
    elapsedMonths: number
    avgElapsed: number
    categories: {
      id: string
      name: string
      color: string
      year: number
      fixed: number
      oneTime: number
      avgMonthly: number
    }[]
  }
}

// Wykresy (biblioteka recharts, ~100 KB) ładują się dopiero na zakładkach z wykresami
const ExpenseBarChart = dynamic(
  () => import('@/components/client/report-charts').then(m => ({ default: m.ExpenseBarChart })),
  { ssr: false },
)
const OverheadBarChart = dynamic(
  () => import('@/components/client/report-charts').then(m => ({ default: m.OverheadBarChart })),
  { ssr: false },
)

const money = (n: number) => `${n.toLocaleString('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} грн`
const MONTHS = ['sty', 'lut', 'mar', 'kwi', 'maj', 'cze', 'lip', 'sie', 'wrz', 'paź', 'lis', 'gru']
const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const STATUS: Record<string, string> = { active: 'W toku', finished: 'Zakończony', settled: 'Rozliczony' }

type Preset = 'month' | 'prev_month' | 'year' | 'prev_year' | 'last12' | 'custom'
function presetRange(p: Preset): { from: string; to: string } | null {
  const now = new Date()
  const y = now.getFullYear()
  const m = now.getMonth()
  switch (p) {
    case 'month':
      return { from: iso(new Date(y, m, 1)), to: iso(new Date(y, m + 1, 0)) }
    case 'prev_month':
      return { from: iso(new Date(y, m - 1, 1)), to: iso(new Date(y, m, 0)) }
    case 'year':
      return { from: `${y}-01-01`, to: `${y}-12-31` }
    case 'prev_year':
      return { from: `${y - 1}-01-01`, to: `${y - 1}-12-31` }
    case 'last12':
      return { from: iso(new Date(y, m - 11, 1)), to: iso(new Date(y, m + 1, 0)) }
    default:
      return null
  }
}

function Dot({ color }: { color: string }) {
  return (
    <span
      className={`inline-block h-2.5 w-2.5 shrink-0 rounded-full ${CATEGORY_DOT_CLASS[color] ?? CATEGORY_DOT_CLASS.slate}`}
    />
  )
}

function Stat({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: 'good' | 'bad' }) {
  return (
    <div className="rounded-lg border bg-card px-3 py-2">
      <p className="truncate text-xs font-medium text-muted-foreground">{label}</p>
      <p
        className={`text-base font-semibold leading-tight tabular-nums sm:text-lg ${tone === 'good' ? 'text-emerald-700 dark:text-emerald-400' : tone === 'bad' ? 'text-red-600 dark:text-red-400' : ''}`}
      >
        {value}
      </p>
      {hint && <p className="truncate text-[11px] leading-tight text-muted-foreground">{hint}</p>}
    </div>
  )
}

/** Zestawienia w panelu klienta: wydatki według kategorii, opłacalność projektów, średni miesięczny koszt ogólny. */
export default function ClientReportsPage() {
  const { activeCompany } = useApp()
  const thisYear = new Date().getFullYear()
  const [preset, setPreset] = useState<Preset>('year')
  const [from, setFrom] = useState(presetRange('year')!.from)
  const [to, setTo] = useState(presetRange('year')!.to)
  const [year, setYear] = useState(thisYear)
  // Zakres prac: filtr wydatków i kosztów ogólnych oraz grupowanie wydatków
  const [scope, setScope] = useState('all')
  const [groupBy, setGroupBy] = useState<'category' | 'scope'>('category')
  const [drill, setDrill] = useState<DrillTarget | null>(null)
  const [tab, setTab] = useState('expenses')
  const [data, setData] = useState<ReportData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  // Stan strony (okres, zakres, zakładka, otwarta lista faktur) jest w adresie: powrót z faktury odtwarza widok
  const [ready, setReady] = useState(false)
  const [reload, setReload] = useState(0)
  const changed = useRef(false)

  useEffect(() => {
    const q = new URLSearchParams(window.location.search)
    const p = q.get('okres') as Preset | null
    const f = q.get('od')
    const t = q.get('do')
    const isD = (v: string | null): v is string => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v)
    if (p && (p === 'custom' ? isD(f) && isD(t) : presetRange(p))) {
      setPreset(p)
      const r = p === 'custom' ? { from: f!, to: t! } : presetRange(p)!
      setFrom(r.from)
      setTo(r.to)
    }
    const y = Number(q.get('rok'))
    if (y >= 2000 && y <= 2100) setYear(y)
    if (q.get('zakres')) setScope(q.get('zakres')!)
    if (q.get('wg') === 'scope') setGroupBy('scope')
    const tb = q.get('tab')
    if (tb === 'projects' || tb === 'overhead' || tb === 'sales') setTab(tb)
    const k = q.get('lista')
    if (k) {
      const part = q.get('czesc')
      setDrill({
        key: k,
        name: q.get('nazwa') || 'Faktury',
        color: q.get('kolor') || 'slate',
        part: part === 'project' || part === 'overhead' ? part : 'all',
      })
    }
    setReady(true)
  }, [])

  const pageQuery = useMemo(() => {
    const q = new URLSearchParams()
    if (preset !== 'year') q.set('okres', preset)
    if (preset === 'custom') {
      q.set('od', from)
      q.set('do', to)
    }
    if (year !== thisYear) q.set('rok', String(year))
    if (scope !== 'all') q.set('zakres', scope)
    if (groupBy === 'scope') q.set('wg', 'scope')
    if (tab !== 'expenses') q.set('tab', tab)
    if (drill) {
      q.set('lista', drill.key)
      q.set('nazwa', drill.name)
      q.set('kolor', drill.color)
      if (drill.part !== 'all') q.set('czesc', drill.part)
    }
    return q.toString()
  }, [preset, from, to, year, thisYear, scope, groupBy, tab, drill])

  useEffect(() => {
    if (!ready) return
    const url = `${window.location.pathname}${pageQuery ? `?${pageQuery}` : ''}`
    if (url !== `${window.location.pathname}${window.location.search}`) window.history.replaceState(null, '', url)
  }, [ready, pageQuery])

  useEffect(() => {
    if (!ready || !activeCompany?.id || !from || !to) return
    let off = false
    setLoading(true)
    setError(null)
    const q = new URLSearchParams({ company_id: activeCompany.id, from, to, year: String(year), scope })
    fetch(`/api/client/reports?${q}`, { cache: 'no-store' })
      .then(async r => {
        const d = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(d.error || 'Nie udało się wczytać zestawień')
        if (!off) setData(d)
      })
      .catch(e => !off && setError((e as Error).message))
      .finally(() => !off && setLoading(false))
    return () => {
      off = true
    }
  }, [ready, activeCompany?.id, from, to, year, scope, reload])

  const choosePreset = (p: Preset) => {
    setPreset(p)
    const r = presetRange(p)
    if (r) {
      setFrom(r.from)
      setTo(r.to)
    }
  }

  // Firma bez modułu „Projekty i zakresy” (np. po przełączeniu firmy na zakładce projektów): wracamy do wydatków
  const projectsOn = useModuleEnabled(activeCompany?.id, 'projects')
  useEffect(() => {
    if (!projectsOn && tab === 'projects') setTab('expenses')
  }, [projectsOn, tab])

  const catSpread = useMemo(() => new Map((data?.categories ?? []).map(c => [c.id, c.spread])), [data])
  const hasScopes = !!data?.scopes?.length
  const byScope = groupBy === 'scope' && hasScopes && !!data?.expensesByScope
  const exp: Expenses | undefined = data ? (byScope ? data.expensesByScope! : data.expenses) : undefined
  const expenseChart = useMemo(
    () => (exp?.rows ?? []).slice(0, 12).map(r => ({ id: r.id, color: r.color, name: r.name, net: r.net })),
    [exp],
  )
  const scopeName = data?.scopes?.find(s => s.id === scope)?.name

  const scopeFilter = hasScopes ? (
    <SearchableSelect
      options={[
        { value: 'all', label: 'Wszystkie zakresy' },
        { value: 'none', label: 'Bez zakresu', muted: true },
        ...dictOptions(
          data!.scopes!.map((s, i) => ({ ...s, sort_order: i })),
          null,
          true,
        ),
      ]}
      value={scope}
      onChange={v => setScope(v)}
      searchPlaceholder="Szukaj zakresu…"
      className="w-[12rem]"
      aria-label="Zakres"
    />
  ) : null
  const overheadChart = useMemo(
    () =>
      (data?.overhead.months ?? []).map(m => ({
        name: MONTHS[Number(m.month.slice(5, 7)) - 1],
        fixed: m.fixed,
        oneTime: m.oneTime,
      })),
    [data],
  )

  const periodControls = (
    <>
      <Select value={preset} onValueChange={v => choosePreset(v as Preset)}>
        <SelectTrigger className="h-9 w-[12rem]">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="month">Ten miesiąc</SelectItem>
          <SelectItem value="prev_month">Poprzedni miesiąc</SelectItem>
          <SelectItem value="year">Ten rok</SelectItem>
          <SelectItem value="prev_year">Poprzedni rok</SelectItem>
          <SelectItem value="last12">Ostatnie 12 miesięcy</SelectItem>
          <SelectItem value="custom">Własny okres</SelectItem>
        </SelectContent>
      </Select>
      <Input
        type="date"
        className="h-9 w-[10rem]"
        value={from}
        onChange={e => (setPreset('custom'), setFrom(e.target.value))}
        aria-label="Od"
      />
      <span className="text-muted-foreground">–</span>
      <Input
        type="date"
        className="h-9 w-[10rem]"
        value={to}
        onChange={e => (setPreset('custom'), setTo(e.target.value))}
        aria-label="Do"
      />
    </>
  )

  if (!activeCompany) return <div className="p-6 text-muted-foreground">Wybierz firmę.</div>

  return (
    <div className="min-w-0 flex-1 space-y-6 p-4 sm:p-6">
      <Tabs value={tab} onValueChange={setTab} className="space-y-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight sm:text-3xl">
              <BarChart3 className="h-6 w-6 text-primary" /> Zestawienia
              <InfoTip icon="help" label="Co tu widać?">
                Komu i co firma sprzedaje, na co wydaje, które projekty zarabiają i ile kosztuje utrzymanie firmy w
                miesiącu. Kwoty netto.
              </InfoTip>
            </h1>
            <TabsList className="h-auto max-w-full flex-wrap justify-start">
              <TabsTrigger value="expenses" className="gap-1.5">
                <PieChart className="h-4 w-4" /> Wydatki
              </TabsTrigger>
              <TabsTrigger value="sales" className="gap-1.5">
                <Receipt className="h-4 w-4" /> Sprzedaż
              </TabsTrigger>
              <ModuleOnly module="projects">
                <TabsTrigger value="projects" className="gap-1.5">
                  <FolderKanban className="h-4 w-4" /> Opłacalność projektów
                </TabsTrigger>
              </ModuleOnly>
              <TabsTrigger value="overhead" className="gap-1.5">
                <Building className="h-4 w-4" /> Koszty ogólne na miesiąc
              </TabsTrigger>
            </TabsList>
            <Button variant="outline" size="sm" asChild className="sm:ml-auto">
              <Link href="/settings/program#kategorie">
                <Settings2 className="mr-2 h-4 w-4" /> Kategorie i rozłożenie kosztów
              </Link>
            </Button>
          </div>
        </div>

        {error && (
          <p className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
            {error}
          </p>
        )}

        {/* ---------------- Sprzedaż według kontrahentów i rodzaju ---------------- */}
        <TabsContent value="sales" className="min-w-0">
          {tab === 'sales' && (
            <SalesReportView companyId={activeCompany.id} from={from} to={to} controls={periodControls} />
          )}
        </TabsContent>

        {/* ---------------- Wydatki według kategorii ---------------- */}
        <TabsContent value="expenses" className="min-w-0 space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            {periodControls}
            {scopeFilter}
            {hasScopes && (
              <Select value={groupBy} onValueChange={v => setGroupBy(v as 'category' | 'scope')}>
                <SelectTrigger className="h-9 w-[13rem]" aria-label="Grupowanie">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="category">Grupuj wg kategorii</SelectItem>
                  <SelectItem value="scope">Grupuj wg zakresu</SelectItem>
                </SelectContent>
              </Select>
            )}
            {loading && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
          </div>

          {data && exp && (
            <>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                <Stat
                  label="Wydatki netto w okresie"
                  value={money(exp.total)}
                  hint={`${exp.invoiceCount} faktur zakupowych`}
                />
                <Stat label="Na projekty" value={money(exp.rows.reduce((s, r) => s + r.project, 0))} />
                <Stat
                  label="Koszty ogólne (bez projektu)"
                  value={money(exp.rows.reduce((s, r) => s + r.overhead, 0))}
                />
              </div>

              {exp.rows.length === 0 ? (
                <Card>
                  <CardContent className="p-8 text-center text-sm text-muted-foreground">
                    Brak faktur zakupowych w wybranym okresie.
                  </CardContent>
                </Card>
              ) : (
                <div className="grid gap-4 2xl:grid-cols-5">
                  <Card className="2xl:col-span-2">
                    <CardHeader className="pb-2">
                      <CardTitle className="flex items-center gap-1.5 text-base">
                        Na co idą pieniądze{' '}
                        <InfoTip icon="help" label="Co tu widać?">
                          {byScope ? 'Największe zakresy, netto.' : 'Największe kategorie, netto.'}
                        </InfoTip>
                      </CardTitle>
                      {scopeName && <CardDescription>Zakres: {scopeName}</CardDescription>}
                    </CardHeader>
                    <CardContent>
                      <div style={{ height: Math.max(160, expenseChart.length * 34 + 20) }}>
                        <ExpenseBarChart
                          data={expenseChart}
                          onPick={d => setDrill({ key: d.id, name: d.name, color: d.color, part: 'all' })}
                        />
                      </div>
                    </CardContent>
                  </Card>

                  <Card className="2xl:col-span-3">
                    <CardContent className="overflow-x-auto p-0 sm:px-6 sm:pb-6">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>
                              <span className="inline-flex items-center gap-1.5">
                                {byScope ? 'Zakres' : 'Kategoria'}{' '}
                                <InfoTip icon="help" label="Co tu widać?">
                                  Kliknij wiersz, żeby zobaczyć faktury. Kwota w kolumnie Projekty lub Ogólne pokazuje
                                  tylko tę część.
                                </InfoTip>
                              </span>
                            </TableHead>
                            <TableHead className="text-right">Netto</TableHead>
                            <TableHead className="text-right">Udział</TableHead>
                            <TableHead className="hidden text-right md:table-cell">Projekty</TableHead>
                            <TableHead className="hidden text-right md:table-cell">Ogólne</TableHead>
                            <TableHead className="hidden text-right sm:table-cell">Faktur</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {exp.rows.map(r => {
                            const open = (part: DrillPart) => (e: React.MouseEvent) => {
                              e.stopPropagation()
                              setDrill({ key: r.id, name: r.name, color: r.color, part })
                            }
                            return (
                              <TableRow
                                key={r.id}
                                className="cursor-pointer"
                                tabIndex={0}
                                title="Pokaż faktury"
                                onClick={open('all')}
                                onKeyDown={e =>
                                  e.key === 'Enter' &&
                                  setDrill({ key: r.id, name: r.name, color: r.color, part: 'all' })
                                }
                              >
                                <TableCell className="whitespace-normal">
                                  <span className="flex items-center gap-2">
                                    <Dot color={r.color} />
                                    <span
                                      className={`underline-offset-2 hover:underline ${r.id === 'none' ? 'text-muted-foreground' : ''}`}
                                    >
                                      {r.name}
                                    </span>
                                  </span>
                                </TableCell>
                                <TableCell className="text-right font-medium tabular-nums">{money(r.net)}</TableCell>
                                <TableCell className="text-right tabular-nums text-muted-foreground">
                                  {r.share.toLocaleString(APP_LOCALE)}%
                                </TableCell>
                                <TableCell className="hidden text-right tabular-nums md:table-cell">
                                  {r.project ? (
                                    <button
                                      type="button"
                                      className="tabular-nums underline-offset-2 hover:underline"
                                      onClick={open('project')}
                                      title="Faktury przypisane do projektów"
                                    >
                                      {money(r.project)}
                                    </button>
                                  ) : (
                                    '—'
                                  )}
                                </TableCell>
                                <TableCell className="hidden text-right tabular-nums md:table-cell">
                                  {r.overhead ? (
                                    <button
                                      type="button"
                                      className="tabular-nums underline-offset-2 hover:underline"
                                      onClick={open('overhead')}
                                      title="Koszty ogólne (bez projektu)"
                                    >
                                      {money(r.overhead)}
                                    </button>
                                  ) : (
                                    '—'
                                  )}
                                </TableCell>
                                <TableCell className="hidden text-right tabular-nums sm:table-cell">
                                  {r.count}
                                </TableCell>
                              </TableRow>
                            )
                          })}
                        </TableBody>
                        <TableFooter>
                          <TableRow>
                            <TableCell>Razem</TableCell>
                            <TableCell className="text-right tabular-nums">{money(exp.total)}</TableCell>
                            <TableCell className="text-right">100%</TableCell>
                            <TableCell className="hidden md:table-cell" />
                            <TableCell className="hidden md:table-cell" />
                            <TableCell className="hidden sm:table-cell" />
                          </TableRow>
                        </TableFooter>
                      </Table>
                    </CardContent>
                  </Card>
                </div>
              )}
              {!byScope && exp.rows.some(r => r.id === 'none') && (
                <p className="text-xs text-muted-foreground">
                  „Bez kategorii” to faktury, którym nie wybrano kategorii. Kategorię ustawisz na fakturze zakupowej
                  albo na liście Zakupy.
                </p>
              )}
            </>
          )}
        </TabsContent>

        {/* ---------------- Opłacalność projektów ---------------- */}
        <TabsContent value="projects" className="min-w-0 space-y-4">
          {data?.projects?.totals && (
            <>
              <Card>
                <CardContent className="overflow-x-auto p-0 sm:px-6 sm:pb-6">
                  {data.projects.rows.length === 0 ? (
                    <p className="p-8 text-center text-sm text-muted-foreground">
                      Brak projektów.{' '}
                      <Link href="/invoices/projects" className="text-primary hover:underline">
                        Dodaj projekt
                      </Link>{' '}
                      i przypisz do niego faktury.
                    </p>
                  ) : (
                    <Table className="hidden sm:table">
                      <TableHeader>
                        <TableRow>
                          <TableHead>
                            <span className="inline-flex items-center gap-1.5">
                              Projekt{' '}
                              <InfoTip icon="help" label="Co tu widać?">
                                Przychody: faktury sprzedaży przypisane do projektu. Koszty: faktury zakupowe i pozycje
                                faktur przypisane do projektu. Cały czas trwania projektu, netto.
                              </InfoTip>
                            </span>
                          </TableHead>
                          <TableHead className="hidden text-right sm:table-cell">Przychody</TableHead>
                          <TableHead className="hidden text-right sm:table-cell">Koszty</TableHead>
                          <TableHead className="text-right">Marża</TableHead>
                          <TableHead className="hidden text-right sm:table-cell">Marża %</TableHead>
                          <TableHead className="hidden w-[18%] lg:table-cell">Koszty / przychody</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {data.projects.rows.map(p => {
                          const ratio =
                            p.revenue > 0 ? Math.min(100, (p.costs / p.revenue) * 100) : p.costs > 0 ? 100 : 0
                          return (
                            <TableRow key={p.id}>
                              <TableCell className="whitespace-normal">
                                <Link href={`/invoices/projects/${p.id}`} className="font-medium hover:underline">
                                  {p.name}
                                </Link>
                                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                                  <Badge variant="outline" className="px-1.5 py-0 text-[10px] font-normal">
                                    {STATUS[p.status] ?? p.status}
                                  </Badge>
                                  {p.buyer_name && <span className="max-w-[14rem] truncate">{p.buyer_name}</span>}
                                </div>
                                <div className="mt-1 text-xs text-muted-foreground sm:hidden">
                                  Przychody {money(p.revenue)}
                                  <br />
                                  Koszty {money(p.costs)}
                                </div>
                              </TableCell>
                              <TableCell className="hidden text-right tabular-nums sm:table-cell">
                                {money(p.revenue)}
                                <div className="text-xs text-muted-foreground">{p.revenueCount} fakt.</div>
                              </TableCell>
                              <TableCell className="hidden text-right tabular-nums sm:table-cell">
                                {money(p.costs)}
                                <div className="text-xs text-muted-foreground">{p.costCount} fakt.</div>
                              </TableCell>
                              <TableCell
                                className={`text-right font-semibold tabular-nums ${p.margin >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}
                              >
                                <span className="inline-flex items-center gap-1">
                                  {p.margin >= 0 ? (
                                    <TrendingUp className="h-3.5 w-3.5" />
                                  ) : (
                                    <TrendingDown className="h-3.5 w-3.5" />
                                  )}
                                  {money(p.margin)}
                                </span>
                                {p.marginPct != null && (
                                  <div className="text-xs font-normal sm:hidden">
                                    {p.marginPct.toLocaleString(APP_LOCALE)}%
                                  </div>
                                )}
                              </TableCell>
                              <TableCell className="hidden text-right tabular-nums sm:table-cell">
                                {p.marginPct != null ? `${p.marginPct.toLocaleString(APP_LOCALE)}%` : '—'}
                              </TableCell>
                              <TableCell className="hidden lg:table-cell">
                                <div
                                  className="h-2 w-full overflow-hidden rounded-full bg-muted"
                                  title={`Koszty to ${ratio.toFixed(0)}% przychodów`}
                                >
                                  <div
                                    className={`h-full rounded-full ${ratio >= 100 ? 'bg-red-500' : 'bg-[var(--chart-1)]'}`}
                                    style={{ width: `${ratio}%` }}
                                  />
                                </div>
                              </TableCell>
                            </TableRow>
                          )
                        })}
                      </TableBody>
                      <TableFooter className="bg-muted/40 text-sm">
                        <TableRow className="hover:bg-transparent">
                          <TableCell className="font-medium text-muted-foreground">
                            Razem ({data.projects.rows.length})
                          </TableCell>
                          <TableCell className="text-right font-semibold tabular-nums">
                            {money(data.projects.totals.revenue)}
                          </TableCell>
                          <TableCell className="text-right font-semibold tabular-nums">
                            {money(data.projects.totals.costs)}
                          </TableCell>
                          <TableCell
                            className={`text-right font-semibold tabular-nums ${data.projects.totals.margin >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}
                          >
                            {money(data.projects.totals.margin)}
                          </TableCell>
                          <TableCell
                            className={`text-right tabular-nums ${data.projects.totals.margin >= 0 ? '' : 'text-red-600 dark:text-red-400'}`}
                          >
                            {data.projects.totals.marginPct != null
                              ? `${data.projects.totals.marginPct.toLocaleString(APP_LOCALE)}%`
                              : '—'}
                          </TableCell>
                          <TableCell className="hidden lg:table-cell" />
                        </TableRow>
                      </TableFooter>
                    </Table>
                  )}
                  {data.projects.rows.length > 0 && (
                    <ul className="divide-y sm:hidden">
                      {data.projects.rows.map(p => (
                        <li key={p.id} className="space-y-1 px-4 py-3 text-sm">
                          <div className="flex items-start justify-between gap-3">
                            <Link href={`/invoices/projects/${p.id}`} className="font-medium hover:underline">
                              {p.name}
                            </Link>
                            <span
                              className={`shrink-0 text-right font-semibold tabular-nums ${p.margin >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}
                            >
                              {money(p.margin)}
                              {p.marginPct != null && (
                                <span className="block text-xs font-normal">
                                  {p.marginPct.toLocaleString(APP_LOCALE)}%
                                </span>
                              )}
                            </span>
                          </div>
                          <p className="text-xs text-muted-foreground">
                            {STATUS[p.status] ?? p.status}
                            {p.buyer_name ? ` · ${p.buyer_name}` : ''}
                          </p>
                          <p className="text-xs text-muted-foreground tabular-nums">
                            Przychody {money(p.revenue)} · Koszty {money(p.costs)}
                          </p>
                        </li>
                      ))}
                      <li className="flex items-start justify-between gap-3 bg-muted/40 px-4 py-3 text-sm">
                        <div>
                          <p className="font-medium text-muted-foreground">Razem ({data.projects.rows.length})</p>
                          <p className="text-xs text-muted-foreground tabular-nums">
                            Przychody {money(data.projects.totals.revenue)} · Koszty {money(data.projects.totals.costs)}
                          </p>
                        </div>
                        <span
                          className={`shrink-0 text-right font-semibold tabular-nums ${data.projects.totals.margin >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}
                        >
                          {money(data.projects.totals.margin)}
                          {data.projects.totals.marginPct != null && (
                            <span className="block text-xs font-normal">
                              {data.projects.totals.marginPct.toLocaleString(APP_LOCALE)}%
                            </span>
                          )}
                        </span>
                      </li>
                    </ul>
                  )}
                </CardContent>
              </Card>
            </>
          )}
        </TabsContent>

        {/* ---------------- Koszty ogólne na miesiąc ---------------- */}
        <TabsContent value="overhead" className="min-w-0 space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <Select value={String(year)} onValueChange={v => setYear(Number(v))}>
              <SelectTrigger className="h-9 w-[8rem]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {[thisYear, thisYear - 1, thisYear - 2, thisYear - 3].map(y => (
                  <SelectItem key={y} value={String(y)}>
                    Rok {y}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {scopeFilter}
            {loading && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
          </div>
          {data && (
            <>
              <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
                <Stat
                  label="Średni koszt ogólny na miesiąc"
                  value={money(data.overhead.avgMonthly)}
                  hint={`Suma roku ${data.overhead.year} / 12`}
                />
                <Stat
                  label="w tym koszty stałe"
                  value={money(data.overhead.avgFixed)}
                  hint="miesięczne i rozłożone, np. biuro, polisy"
                />
                <Stat label="w tym jednorazowe" value={money(data.overhead.avgOneTime)} hint="średnio na miesiąc" />
                <Stat
                  label={
                    data.overhead.elapsedMonths < 12
                      ? `Średnia z ${data.overhead.elapsedMonths} mies., które minęły`
                      : 'Koszty ogólne w roku'
                  }
                  value={money(data.overhead.elapsedMonths < 12 ? data.overhead.avgElapsed : data.overhead.total)}
                  hint={data.overhead.elapsedMonths < 12 ? `Razem w roku: ${money(data.overhead.total)}` : undefined}
                />
              </div>

              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="flex items-center gap-1.5 text-base">
                    Koszty ogólne w miesiącach {data.overhead.year}{' '}
                    <InfoTip icon="help" label="Co tu widać?">
                      Koszty bez projektu, rozłożone według ustawienia: polisa roczna dzieli się na 12 miesięcy, czynsz
                      biura liczy się w swoim miesiącu.
                    </InfoTip>
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="mb-2 flex flex-wrap gap-4 text-xs text-muted-foreground">
                    <span className="flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-sm bg-[var(--chart-1)]" /> Koszty stałe
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-sm bg-[var(--chart-2)]" /> Jednorazowe
                    </span>
                  </div>
                  <div className="h-[260px]">
                    <OverheadBarChart data={overheadChart} />
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="flex items-center gap-1.5 text-base">
                    Koszty ogólne według kategorii{' '}
                    <InfoTip icon="help" label="Co tu widać?">
                      Sposób rozłożenia ustawisz przy kategorii (Ustawienia programu) albo przy pojedynczej fakturze,
                      np. ubezpieczenie auta według okresu ochrony.
                    </InfoTip>
                  </CardTitle>
                </CardHeader>
                <CardContent className="overflow-x-auto p-0 sm:px-6 sm:pb-6">
                  {data.overhead.categories.length === 0 ? (
                    <p className="p-8 text-center text-sm text-muted-foreground">
                      Brak kosztów ogólnych w {data.overhead.year} roku.
                    </p>
                  ) : (
                    <>
                      <Table className="hidden sm:table">
                        <TableHeader>
                          <TableRow>
                            <TableHead>Kategoria</TableHead>
                            <TableHead className="hidden sm:table-cell">Rozłożenie</TableHead>
                            <TableHead className="hidden text-right sm:table-cell">W roku</TableHead>
                            <TableHead className="text-right">
                              Średnio<span className="hidden sm:inline"> / mies.</span>
                            </TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {data.overhead.categories.map(c => {
                            const s = catSpread.get(c.id)
                            return (
                              <TableRow key={c.id}>
                                <TableCell className="whitespace-normal">
                                  <span className="flex items-center gap-2">
                                    <Dot color={c.color} />
                                    <span className={c.id === 'none' ? 'text-muted-foreground' : ''}>{c.name}</span>
                                  </span>
                                </TableCell>
                                <TableCell className="hidden text-xs text-muted-foreground sm:table-cell">
                                  {s ? spreadText(s.mode, s.months) : 'Jednorazowy'}
                                  {s?.source === 'default' && ' (domyślnie)'}
                                  {c.fixed > 0 && c.oneTime > 0 && ' · część faktur inaczej'}
                                </TableCell>
                                <TableCell className="hidden text-right tabular-nums sm:table-cell">
                                  {money(c.year)}
                                </TableCell>
                                <TableCell className="text-right font-medium tabular-nums">
                                  {money(c.avgMonthly)}
                                </TableCell>
                              </TableRow>
                            )
                          })}
                        </TableBody>
                        <TableFooter>
                          <TableRow>
                            <TableCell>Razem</TableCell>
                            <TableCell className="hidden sm:table-cell" />
                            <TableCell className="hidden text-right tabular-nums sm:table-cell">
                              {money(data.overhead.total)}
                            </TableCell>
                            <TableCell className="text-right tabular-nums">{money(data.overhead.avgMonthly)}</TableCell>
                          </TableRow>
                        </TableFooter>
                      </Table>
                      <ul className="divide-y sm:hidden">
                        {data.overhead.categories.map(c => (
                          <li key={c.id} className="flex items-center gap-2 px-4 py-3 text-sm">
                            <Dot color={c.color} />
                            <span className="min-w-0 flex-1">
                              <span className={c.id === 'none' ? 'text-muted-foreground' : ''}>{c.name}</span>
                              <span className="block text-xs text-muted-foreground">w roku {money(c.year)}</span>
                            </span>
                            <span className="text-right font-medium tabular-nums">
                              {money(c.avgMonthly)}
                              <span className="block text-xs font-normal text-muted-foreground">/ mies.</span>
                            </span>
                          </li>
                        ))}
                        <li className="flex justify-between px-4 py-3 text-sm font-medium">
                          <span>Razem</span>
                          <span className="tabular-nums">{money(data.overhead.avgMonthly)} / mies.</span>
                        </li>
                      </ul>
                    </>
                  )}
                </CardContent>
              </Card>
            </>
          )}
        </TabsContent>
      </Tabs>
      {activeCompany && (
        <GroupInvoicesDialog
          companyId={activeCompany.id}
          target={drill}
          group={groupBy === 'scope' && (!data || byScope) ? 'scope' : 'category'}
          from={from}
          to={to}
          scope={scope}
          backPath={`/client/reports${pageQuery ? `?${pageQuery}` : ''}`}
          onPart={part => setDrill(d => (d ? { ...d, part } : d))}
          onChanged={() => (changed.current = true)}
          onClose={() => {
            setDrill(null)
            if (changed.current) {
              changed.current = false
              setReload(n => n + 1)
            }
          }}
        />
      )}
    </div>
  )
}
