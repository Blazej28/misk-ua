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
import { dueDates } from '@/lib/settlement/zus'
import { ESV_MIN_MONTHLY_UAH_2026 } from '@/lib/country/ua/stawki-2026'
import { TAX_TYPE_LABELS } from '@/lib/types'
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
}

const pln = (v: number | null | undefined) => `${(v ?? 0).toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} грн`
const signed = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${pln(Math.abs(v))}`
const dt = (s: string | null | undefined) => (s ? new Date(s).toLocaleString('pl-PL', { dateStyle: 'short', timeStyle: 'short' }) : '')
const num = (s: string) => {
  const n = Number(String(s).replace(/\s/g, '').replace(',', '.'))
  return Number.isFinite(n) ? n : 0
}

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

  const [amounts, setAmounts] = useState<{ VAT: string; ZUS: string; TAX: string }>({ VAT: '', ZUS: '', TAX: '' })

  // Link z powiadomienia: ?company=… przełącza aktywną firmę
  const wantedCompany = params.get('company')
  useEffect(() => {
    if (!wantedCompany || activeCompany?.id === wantedCompany) return
    const c = userCompanies.find(x => x.id === wantedCompany)
    if (c) setActiveCompany(c)
  }, [wantedCompany, activeCompany?.id, userCompanies, setActiveCompany])

  const cid = activeCompany?.id
  const load = useCallback(async () => {
    if (!cid) return
    setLoading(true)
    setError(null)
    try {
      const res = await fetch(`/api/closing?company_id=${cid}&month=${month}`, { cache: 'no-store' })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Nie udało się policzyć miesiąca')
      setData(json)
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

  const owner = !!data && data.rule.taxType === 'PIT'
  // ЄСВ за себе: сума за три місяці після закінчення кварталу
  const quarterEnd = Number(month.slice(5, 7)) % 3 === 0
  const esv = owner && quarterEnd ? Math.round(ESV_MIN_MONTHLY_UAH_2026 * 300) / 100 : 0
  const incomeTax = useMemo(() => {
    if (!data) return 0
    const r = data.rule
    if (r.base === 'none') return 0
    const base = r.base === 'revenue' ? data.totals.revenue : data.totals.income
    return Math.round(Math.max(0, base) * r.rate)
  }, [data])

  // Kwoty do zobowiązań: podpowiedź z wyliczeń, chyba że księgowa wpisała własne
  useEffect(() => {
    if (!data) return
    const saved = (t: string) => data.obligations.find(o => o.tax_type === t)?.amount
    setAmounts({
      VAT: String(saved('VAT') ?? Math.max(0, data.totals.vat_to_pay)),
      ZUS: String(saved('ZUS') ?? esv),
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
      { tax_type: 'ZUS', amount: num(amounts.ZUS), due_date: due.zus },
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
           <InfoTip icon="help" label="Co tu widać?">ПДВ, ЄСВ і податок на дохід. Після закриття місяця про кожну зміну в документах отримаєте сповіщення.</InfoTip></h1>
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
                <CardDescription>Рахунки та документи із сумами</CardDescription>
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
                  ПДВ
                  <Link href="/invoices/vat" className="text-xs font-normal text-primary hover:underline">Реєстр ПДВ →</Link>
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
                <Row
                  label={'Податок за місяць (оцінка)'}
                  value={pln(incomeTax)}
                  strong
                  hint={`Termin ${due.pit.split('-').reverse().join('.')}`}
                />
                {data.rule.note && <p className="pt-2 text-xs text-muted-foreground">{data.rule.note}</p>}
              </CardContent>
            </Card>
          </div>

          {owner && (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">ЄСВ підприємця за себе</CardTitle>
                <CardDescription>Сплата щокварталу до 20 числа місяця після кварталу</CardDescription>
              </CardHeader>
              <CardContent className="divide-y">
                <Row label="Мінімальний внесок за місяць (22% мінімальної зарплати 2026 р.)" value={pln(ESV_MIN_MONTHLY_UAH_2026)} />
                <Row label={quarterEnd ? 'До сплати за квартал' : 'Цього місяця до сплати'} value={pln(esv)} strong />
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">Kwoty do zapłaty dla klienta</CardTitle>
              <CardDescription>
                Podpowiadamy kwoty z wyliczeń, możesz je zmienić. Zapisane trafiają do „Zobowiązań podatkowych”, a po wysłaniu klient widzi je w „Podatki i składki”.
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
                      <Label className="text-xs">{TAX_TYPE_LABELS[type]} · termin {date.split('-').reverse().join('.')}</Label>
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
              <CardDescription>Faktury sprzedaży, zakupy zaksięgowane jako koszt i dokumenty z kwotami</CardDescription>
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
