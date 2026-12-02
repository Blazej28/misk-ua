'use client'

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import {
  AlertTriangle,
  BellRing,
  Calculator,
  CheckCircle2,
  FileSpreadsheet,
  Loader2,
  Lock,
  LockOpen,
  RefreshCw,
  Save,
  Send,
} from 'lucide-react'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { ZUS_VARIANT_LABELS, dueDates, healthContribution, socialZus, type ZusVariant } from '@/lib/settlement/zus'
import { InfoTip } from '@/components/personal/info-tip'

interface Totals {
  vat_due: number
  vat_deductible: number
  vat_to_pay: number
  revenue: number
  costs: number
  income: number
  income_tax: number
  income_tax_label: string
}
interface Item {
  key: string
  label: string
  source: string
  vat: number
  revenue: number
  cost: number
  unknown?: boolean
}
interface Change {
  id: string
  kind: 'added' | 'changed' | 'removed'
  label: string
  vat_delta: number
  income_delta: number
  tax_delta: number
  acknowledged_at: string | null
  created_at: string
}
interface Data {
  company: { id: string; name: string; nip: string; tax_form: string | null; legal_form: string | null } | null
  month: string
  totals: Totals
  rule: { label: string; taxType: 'PIT' | 'CIT'; rate: number; base: string; note: string | null }
  warnings: string[]
  items: Item[]
  closing: {
    status: 'closed' | 'reopened'
    closed_at: string
    closed_by_name: string | null
    reopened_at: string | null
    reopened_by_name: string | null
    snapshot: Partial<Totals>
    last_check_at: string | null
  } | null
  changes: Change[]
  obligations: { id: string; tax_type: string; amount: number; due_date: string | null; status: string; sent_at: string | null }[]
  canClose: boolean
  pitAdvance?: { advance: number; social: number; health: number; period: string; ready: boolean; revenueToDate?: number } | null
}

const pln = (v: number | null | undefined) => `${(v ?? 0).toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} zł`
const signed = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${pln(Math.abs(v))}`
const dt = (s: string | null | undefined) => (s ? new Date(s).toLocaleString('pl-PL', { dateStyle: 'short', timeStyle: 'short' }) : '')
const num = (s: string) => {
  const n = Number(String(s).replace(/\s/g, '').replace(',', '.'))
  return Number.isFinite(n) ? n : 0
}
const selectCls = 'h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm shadow-xs'
const isCit = (f: string | null | undefined) => f === 'cit_19' || f === 'cit_9' || f === 'estonski_cit'

function prevMonth() {
  const d = new Date()
  d.setDate(1)
  d.setMonth(d.getMonth() - 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

function Row({ label, value, strong, hint }: { label: string; value: string; strong?: boolean; hint?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1.5">
      <span className="text-sm text-muted-foreground">
        {label}
        {hint && <span className="block text-xs text-muted-foreground/70">{hint}</span>}
      </span>
      <span className={`tabular-nums ${strong ? 'text-base font-semibold text-foreground' : 'text-sm'}`}>{value}</span>
    </div>
  )
}

export default function SettlementPage() {
  return (
    <Suspense fallback={<div className="flex h-64 items-center justify-center"><Loader2 className="h-6 w-6 animate-spin" /></div>}>
      <SettlementView />
    </Suspense>
  )
}

function SettlementView() {
  const params = useSearchParams()
  const { activeCompany, userCompanies, setActiveCompany } = useApp()
  const [month, setMonth] = useState(() => params.get('month') || prevMonth())
  const [data, setData] = useState<Data | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [confirm, setConfirm] = useState<'close' | 'reopen' | null>(null)

  // ZUS właściciela (wybór zapamiętany dla firmy w przeglądarce)
  const [variant, setVariant] = useState<ZusVariant>('duzy')
  const [sickness, setSickness] = useState(false)
  const [baseOverride, setBaseOverride] = useState('')
  const [accident, setAccident] = useState('1,67')
  const [yearRevenue, setYearRevenue] = useState('')
  const [amounts, setAmounts] = useState<{ VAT: string; ZUS: string; TAX: string }>({ VAT: '', ZUS: '', TAX: '' })

  // Link z powiadomienia: ?company=… przełącza aktywną firmę
  const wantedCompany = params.get('company')
  // Panel 2.0 → ZUS → „Składki ZUS za miesiąc”: przewiń do karty ZUS
  const zusSection = params.get('sekcja') === 'zus'
  const zusReady = !!data
  useEffect(() => {
    if (zusSection && zusReady) document.getElementById('zus')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [zusSection, zusReady])
  useEffect(() => {
    if (!wantedCompany || activeCompany?.id === wantedCompany) return
    const c = userCompanies.find(x => x.id === wantedCompany)
    if (c) setActiveCompany(c)
  }, [wantedCompany, activeCompany?.id, userCompanies, setActiveCompany])

  const cid = activeCompany?.id
  const zusKey = cid ? `tsk-zus-${cid}` : null
  useEffect(() => {
    if (!zusKey) return
    try {
      const s = JSON.parse(localStorage.getItem(zusKey) || 'null')
      if (s) {
        setVariant(s.variant ?? 'duzy')
        setSickness(!!s.sickness)
        setBaseOverride(s.baseOverride ?? '')
        setAccident(s.accident ?? '1,67')
      }
    } catch {
      /* brak zapisanych ustawień */
    }
  }, [zusKey])
  useEffect(() => {
    if (!zusKey) return
    try {
      localStorage.setItem(zusKey, JSON.stringify({ variant, sickness, baseOverride, accident }))
    } catch {
      /* przeglądarka bez localStorage */
    }
  }, [zusKey, variant, sickness, baseOverride, accident])

  const load = useCallback(async () => {
    if (!cid) return
    setLoading(true)
    setError(null)
    try {
      const res = await fetch(`/api/closing?company_id=${cid}&month=${month}`, { cache: 'no-store' })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Nie udało się policzyć miesiąca')
      setData(json)
      // Przychód od początku roku z księgi; gdy jej nie ma – szacunek (miesiąc × liczba miesięcy)
      const m = Number(month.slice(5, 7))
      const ytd = json.pitAdvance?.revenueToDate
      setYearRevenue(String(Math.round(typeof ytd === 'number' && ytd > 0 ? ytd : json.totals.revenue * m)))
    } catch (e) {
      setError((e as Error).message)
      setData(null)
    } finally {
      setLoading(false)
    }
  }, [cid, month])
  useEffect(() => {
    load()
  }, [load])

  const taxForm = data?.company?.tax_form ?? null
  const zus = useMemo(
    () => socialZus({ variant, sickness, baseOverride: num(baseOverride) || null, accidentRate: num(accident) || null }),
    [variant, sickness, baseOverride, accident],
  )
  const health = useMemo(
    () => healthContribution(taxForm, data?.totals.income ?? 0, zus.social, num(yearRevenue)),
    [taxForm, data?.totals.income, zus.social, yearRevenue],
  )
  const owner = !isCit(taxForm)
  const incomeTax = useMemo(() => {
    if (!data) return 0
    // Zaliczka z KPiR (narastająco, z progami, kwotą zmniejszającą i składkami z ustawień PIT)
    if (data.pitAdvance && data.pitAdvance.ready) return data.pitAdvance.advance
    const r = data.rule
    if (r.base === 'none') return 0
    // Dla PIT dochód pomniejszamy o składki społeczne (szacunek)
    const base = r.base === 'revenue' ? data.totals.revenue : data.totals.income - (owner ? zus.social : 0)
    return Math.round(Math.max(0, base) * r.rate)
  }, [data, owner, zus.social])

  // Kwoty do zobowiązań: podpowiedź z wyliczeń, chyba że księgowa wpisała własne
  useEffect(() => {
    if (!data) return
    const saved = (t: string) => data.obligations.find(o => o.tax_type === t)?.amount
    setAmounts({
      VAT: String(saved('VAT') ?? Math.max(0, data.totals.vat_to_pay)),
      ZUS: String(saved('ZUS') ?? (owner ? Math.round((zus.social + health.amount) * 100) / 100 : 0)),
      TAX: String(saved(data.rule.taxType) ?? incomeTax),
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data])

  const closed = data?.closing?.status === 'closed'
  const openChanges = (data?.changes ?? []).filter(c => !c.acknowledged_at)
  const due = dueDates(month)

  const act = async (action: 'close' | 'reopen' | 'check' | 'ack') => {
    if (!cid) return
    setBusy(action)
    try {
      const res = await fetch('/api/closing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ company_id: cid, month, action }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Nie udało się')
      toast.success(
        action === 'close'
          ? 'Miesiąc zamknięty. Każdą zmianę w dokumentach tego miesiąca zgłosimy w powiadomieniach.'
          : action === 'reopen'
            ? 'Miesiąc otwarty ponownie'
            : action === 'check'
              ? json.changes ? `Wykryto zmiany: ${json.changes}` : 'Bez nowych zmian'
              : 'Zmiany przyjęte',
      )
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
      setConfirm(null)
    }
  }

  const saveObligations = async (send: boolean) => {
    if (!cid || !data) return
    const items = [
      { tax_type: 'VAT', amount: num(amounts.VAT), due_date: due.vat },
      { tax_type: 'ZUS', amount: num(amounts.ZUS), due_date: due.zus, notes: owner ? `ZUS właściciela: społeczne ${pln(zus.social)}, zdrowotna ${pln(health.amount)}` : undefined },
      { tax_type: data.rule.taxType, amount: num(amounts.TAX), due_date: due.pit },
    ].filter(i => i.amount > 0)
    if (!items.length) {
      toast.error('Wszystkie kwoty są zerowe')
      return
    }
    setBusy(send ? 'send' : 'save')
    try {
      const res = await fetch('/api/tax-obligations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ company_id: cid, month, items, send }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Nie udało się zapisać')
      toast.success(send ? 'Kwoty zapisane i wysłane klientowi' : 'Kwoty zapisane w zobowiązaniach')
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  if (!activeCompany) {
    return <div className="flex h-[50vh] items-center justify-center text-muted-foreground">Wybierz firmę u góry, aby policzyć miesiąc.</div>
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
            <Calculator className="h-6 w-6 text-primary" /> Rozliczenie miesiąca
           <InfoTip icon="help" label="Co tu widać?">VAT, ZUS, składka zdrowotna i podatek dochodowy. Po zamknięciu każda zmiana w dokumentach trafi do Ciebie w powiadomieniach.</InfoTip></h1>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <div className="space-y-1">
            <Label htmlFor="month" className="text-xs">Miesiąc</Label>
            <Input id="month" type="month" value={month} onChange={e => e.target.value && setMonth(e.target.value)} className="w-48" />
          </div>
          <Button variant="outline" size="icon" onClick={load} disabled={loading} title="Przelicz">
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </Button>
          {data?.canClose && (closed ? (
            <Button variant="outline" onClick={() => setConfirm('reopen')} disabled={!!busy}>
              <LockOpen className="mr-2 h-4 w-4" /> Otwórz ponownie
            </Button>
          ) : (
            <Button onClick={() => setConfirm('close')} disabled={!!busy || loading || !data}>
              <Lock className="mr-2 h-4 w-4" /> Zamknij miesiąc
            </Button>
          ))}
        </div>
      </div>

      {error && (
        <Card className="border-destructive/40">
          <CardContent className="flex items-center gap-2 p-4 text-sm text-destructive">
            <AlertTriangle className="h-4 w-4" /> {error}
          </CardContent>
        </Card>
      )}

      {data?.closing && (
        <Card className={closed ? 'border-emerald-500/40 bg-emerald-500/5' : 'border-amber-500/40 bg-amber-500/5'}>
          <CardContent className="flex flex-col gap-2 p-4 text-sm sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2">
              {closed ? <Lock className="h-4 w-4 text-emerald-600" /> : <LockOpen className="h-4 w-4 text-amber-600" />}
              {closed ? (
                <span>
                  Miesiąc zamknięty {dt(data.closing.closed_at)}{data.closing.closed_by_name ? ` przez ${data.closing.closed_by_name}` : ''}. Przy zamknięciu: VAT do zapłaty{' '}
                  <b>{pln(data.closing.snapshot.vat_to_pay)}</b>, dochód <b>{pln(data.closing.snapshot.income)}</b>.
                </span>
              ) : (
                <span>
                  Miesiąc otwarty ponownie {dt(data.closing.reopened_at)}{data.closing.reopened_by_name ? ` przez ${data.closing.reopened_by_name}` : ''}. Zmiany nie są teraz zgłaszane.
                </span>
              )}
            </div>
            {closed && (
              <Button variant="ghost" size="sm" onClick={() => act('check')} disabled={!!busy}>
                {busy === 'check' ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />} Sprawdź zmiany teraz
              </Button>
            )}
          </CardContent>
        </Card>
      )}

      {openChanges.length > 0 && (
        <Card className="border-orange-500/50">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <BellRing className="h-4 w-4 text-orange-600" /> Zmiany po zamknięciu ({openChanges.length})
            </CardTitle>
            <CardDescription>
              Razem: VAT {signed(openChanges.reduce((s, c) => s + Number(c.vat_delta), 0))}, {data?.rule.label}{' '}
              {signed(openChanges.reduce((s, c) => s + Number(c.tax_delta), 0))} (szacunek). Sprawdź, popraw deklarację, a potem przyjmij zmiany albo zamknij miesiąc jeszcze raz.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Zmiana</TableHead>
                  <TableHead className="text-right">VAT</TableHead>
                  <TableHead className="text-right">Dochód</TableHead>
                  <TableHead className="text-right">{data?.rule.label}</TableHead>
                  <TableHead>Wykryto</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {openChanges.map(c => (
                  <TableRow key={c.id}>
                    <TableCell className="max-w-[420px] truncate" title={c.label}>{c.label}</TableCell>
                    <TableCell className="text-right tabular-nums">{signed(Number(c.vat_delta))}</TableCell>
                    <TableCell className="text-right tabular-nums">{signed(Number(c.income_delta))}</TableCell>
                    <TableCell className="text-right tabular-nums">{signed(Number(c.tax_delta))}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">{dt(c.created_at)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            {data?.canClose && (
              <div className="flex justify-end">
                <Button variant="outline" size="sm" onClick={() => act('ack')} disabled={!!busy}>
                  <CheckCircle2 className="mr-2 h-4 w-4" /> Przyjmij wszystkie
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {loading && !data ? (
        <div className="flex h-48 items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
      ) : data ? (
        <>
          {data.warnings.length > 0 && (
            <div className="space-y-1 rounded-lg border border-amber-500/40 bg-amber-500/5 p-3 text-sm text-amber-800 dark:text-amber-300">
              {data.warnings.map(w => (
                <div key={w} className="flex gap-2"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> {w}</div>
              ))}
            </div>
          )}

          <div className="grid gap-4 lg:grid-cols-3">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">Wynik miesiąca</CardTitle>
                <CardDescription>Faktury, KSeF i dokumenty z kwotami</CardDescription>
              </CardHeader>
              <CardContent className="divide-y">
                <Row label="Przychód netto" value={pln(data.totals.revenue)} />
                <Row label="Koszty netto" value={pln(data.totals.costs)} />
                <Row label="Dochód" value={pln(data.totals.income)} strong />
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center justify-between text-base">
                  VAT
                  <Link href="/invoices/vat" className="text-xs font-normal text-primary hover:underline">Rejestry i JPK →</Link>
                </CardTitle>
                <CardDescription>Termin zapłaty {due.vat.split('-').reverse().join('.')}</CardDescription>
              </CardHeader>
              <CardContent className="divide-y">
                <Row label="VAT należny" value={pln(data.totals.vat_due)} />
                <Row label="VAT naliczony" value={pln(data.totals.vat_deductible)} />
                <Row
                  label={data.totals.vat_to_pay >= 0 ? 'Do zapłaty' : 'Nadwyżka do przeniesienia'}
                  value={pln(Math.abs(data.totals.vat_to_pay))}
                  strong
                />
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">Podatek dochodowy ({data.rule.label})</CardTitle>
                <CardDescription>
                  {data.rule.base === 'none' ? 'Nie liczymy co miesiąc' : `Stawka ${Math.round(data.rule.rate * 1000) / 10}% od ${data.rule.base === 'revenue' ? 'przychodu' : 'dochodu'}`}
                </CardDescription>
              </CardHeader>
              <CardContent className="divide-y">
                {owner && data.rule.base === 'income' && <Row label="Dochód po składkach społecznych" value={pln(Math.max(0, data.totals.income - zus.social))} />}
                <Row
                  label={data.pitAdvance?.ready ? `Zaliczka z KPiR (${data.pitAdvance.period})` : 'Zaliczka (szacunek)'}
                  value={pln(incomeTax)}
                  strong
                  hint={`Termin ${due.pit.split('-').reverse().join('.')}`}
                />
                {data.pitAdvance && (
                  <p className="pt-2 text-xs text-muted-foreground">
                    {data.pitAdvance.ready
                      ? 'Liczona narastająco w module Księgowość → KPiR i ewidencja ryczałtu (progi, kwota zmniejszająca, składki z ustawień PIT).'
                      : 'Dokładna zaliczka z KPiR będzie dostępna po uruchomieniu skryptu SQL 041.'}{' '}
                    <Link href="/ksiegi" className="underline">Otwórz księgę</Link>
                  </p>
                )}
              </CardContent>
            </Card>
          </div>

          <Card id="zus" className={params.get('sekcja') === 'zus' ? 'scroll-mt-24 ring-2 ring-primary/40' : 'scroll-mt-24'}>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">ZUS właściciela i składka zdrowotna</CardTitle>
              <CardDescription>
                {owner
                  ? 'Stawki na 2026 r. Wybór wariantu zapamiętujemy dla tej firmy. Termin zapłaty ' + due.zus.split('-').reverse().join('.')
                  : 'Spółka płaci CIT: ZUS wspólników i pracowników liczysz osobno (Kadry → Płace).'}
              </CardDescription>
            </CardHeader>
            {owner && (
              <CardContent className="grid gap-6 lg:grid-cols-2">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1 sm:col-span-2">
                    <Label className="text-xs">Wariant składek</Label>
                    <select className={selectCls} value={variant} onChange={e => setVariant(e.target.value as ZusVariant)}>
                      {(Object.keys(ZUS_VARIANT_LABELS) as ZusVariant[]).map(v => (
                        <option key={v} value={v}>{ZUS_VARIANT_LABELS[v]}</option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Własna podstawa (np. mały ZUS plus)</Label>
                    <Input inputMode="decimal" placeholder="puste = podstawa wariantu" value={baseOverride} onChange={e => setBaseOverride(e.target.value)} />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Stopa wypadkowa %</Label>
                    <Input inputMode="decimal" value={accident} onChange={e => setAccident(e.target.value)} />
                  </div>
                  <div className="flex items-center gap-2 sm:col-span-2">
                    <Switch id="sick" checked={sickness} onCheckedChange={setSickness} />
                    <Label htmlFor="sick" className="text-sm">Dobrowolne chorobowe</Label>
                  </div>
                  {taxForm === 'ryczalt' && (
                    <div className="space-y-1 sm:col-span-2">
                      <Label className="text-xs">Przychód od początku roku (do progu zdrowotnej)</Label>
                      <Input inputMode="decimal" value={yearRevenue} onChange={e => setYearRevenue(e.target.value)} />
                    </div>
                  )}
                </div>
                <div className="divide-y rounded-lg border px-4">
                  <Row label="Podstawa" value={pln(zus.base)} />
                  <Row label="Emerytalna 19,52%" value={pln(zus.emerytalna)} />
                  <Row label="Rentowa 8%" value={pln(zus.rentowa)} />
                  <Row label="Chorobowa 2,45%" value={pln(zus.chorobowa)} />
                  <Row label="Wypadkowa" value={pln(zus.wypadkowa)} />
                  <Row label="Fundusz Pracy 2,45%" value={pln(zus.fp)} />
                  <Row label="Społeczne razem" value={pln(zus.social)} />
                  <Row label="Zdrowotna" value={pln(health.amount)} hint={health.note} />
                  <Row label="Razem do ZUS" value={pln(zus.social + health.amount)} strong />
                </div>
              </CardContent>
            )}
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">Kwoty do zapłaty dla klienta</CardTitle>
              <CardDescription>
                Podpowiadamy kwoty z wyliczeń, możesz je zmienić. Zapisane trafiają do „Zobowiązań podatkowych”, a po wysłaniu klient widzi je w „Podatki i ZUS”.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-3">
                {([
                  ['VAT', 'VAT', due.vat],
                  ['ZUS', 'ZUS', due.zus],
                  ['TAX', data.rule.taxType, due.pit],
                ] as const).map(([k, type, date]) => {
                  const ob = data.obligations.find(o => o.tax_type === type)
                  return (
                    <div key={k} className="space-y-1">
                      <Label className="text-xs">{type} · termin {date.split('-').reverse().join('.')}</Label>
                      <Input inputMode="decimal" value={amounts[k]} onChange={e => setAmounts(a => ({ ...a, [k]: e.target.value }))} />
                      {ob && (
                        <p className="text-xs text-muted-foreground">
                          Zapisane: {pln(ob.amount)}{ob.sent_at ? ', wysłane klientowi' : ''}
                        </p>
                      )}
                    </div>
                  )
                })}
              </div>
              <div className="flex flex-wrap justify-end gap-2">
                <Button variant="outline" onClick={() => saveObligations(false)} disabled={!!busy}>
                  {busy === 'save' ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />} Zapisz
                </Button>
                <Button onClick={() => saveObligations(true)} disabled={!!busy}>
                  {busy === 'send' ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />} Zapisz i wyślij klientowi
                </Button>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center justify-between text-base">
                <span className="flex items-center gap-2"><FileSpreadsheet className="h-4 w-4" /> Dokumenty w rozliczeniu ({data.items.length})</span>
                <Link href="/client/documents" className="text-xs font-normal text-primary hover:underline">Dodaj dokument →</Link>
              </CardTitle>
              <CardDescription>Faktury sprzedaży, zakupy z KSeF zaksięgowane jako koszt i dokumenty z kwotami</CardDescription>
            </CardHeader>
            <CardContent>
              {data.items.length === 0 ? (
                <p className="py-6 text-center text-sm text-muted-foreground">Brak dokumentów w tym miesiącu.</p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Dokument</TableHead>
                      <TableHead>Źródło</TableHead>
                      <TableHead className="text-right">VAT</TableHead>
                      <TableHead className="text-right">Przychód</TableHead>
                      <TableHead className="text-right">Koszt</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.items.map(i => (
                      <TableRow key={i.key}>
                        <TableCell className="max-w-[420px] truncate" title={i.label}>
                          {i.label}
                          {i.unknown && <Badge variant="outline" className="ml-2 text-amber-600">bez kwot</Badge>}
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">{i.source}</TableCell>
                        <TableCell className="text-right tabular-nums">{pln(i.vat)}</TableCell>
                        <TableCell className="text-right tabular-nums">{i.revenue ? pln(i.revenue) : '—'}</TableCell>
                        <TableCell className="text-right tabular-nums">{i.cost ? pln(i.cost) : '—'}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </>
      ) : null}

      <AlertDialog open={!!confirm} onOpenChange={o => !o && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirm === 'close' ? `Zamknąć ${month}?` : `Otworzyć ${month} ponownie?`}</AlertDialogTitle>
            <AlertDialogDescription>
              {confirm === 'close'
                ? 'Zapiszemy obecny wynik (VAT i dochód). Każdy nowy, zmieniony albo usunięty dokument z tego miesiąca zgłosimy Ci w powiadomieniach z kwotą zmiany VAT i podatku.'
                : 'Zmiany w dokumentach przestaną być zgłaszane, dopóki nie zamkniesz miesiąca ponownie.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Anuluj</AlertDialogCancel>
            <AlertDialogAction onClick={() => confirm && act(confirm)}>
              {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              {confirm === 'close' ? 'Zamknij miesiąc' : 'Otwórz ponownie'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
