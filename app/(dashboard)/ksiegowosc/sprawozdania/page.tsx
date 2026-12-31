'use client'

import { useLoadTicket } from '@/lib/use-current-load'
import { APP_LOCALE, IS_UA } from '@/lib/country'
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { AlertTriangle, ArrowLeft, FileBarChart, Loader2, Printer, RefreshCw, Trash2, Wand2 } from 'lucide-react'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import type { Statements } from '@/lib/gl/ledger'
import type { CashFlowRow } from '@/lib/gl/cashflow'
import { ADJ_LABELS, type CitAdjustment, type CitSettings, type CitYear } from '@/lib/gl/cit'
import { InfoTip } from '@/components/personal/info-tip'
import { JpkKrPdPanel } from '@/components/ksiegowosc/jpk-kr-pd-panel'
import { JpkStKrPanel } from '@/components/ksiegowosc/jpk-st-kr-panel'
import { ArchivePanel } from '@/components/ksiegowosc/archive-panel'
import { ESprawozdaniePanel } from '@/components/ksiegowosc/e-sprawozdanie-panel'
import { KrsPackagePanel } from '@/components/ksiegowosc/krs-package-panel'
import { EksportPanel } from '@/components/ksiegowosc/eksport-panel'
import { SendToMfDialog } from '@/components/mf/send-to-mf-dialog'
import { FxValuationPanel } from '@/components/ksiegowosc/fx-valuation-panel'

const MONTHS = [
  'Styczeń',
  'Luty',
  'Marzec',
  'Kwiecień',
  'Maj',
  'Czerwiec',
  'Lipiec',
  'Sierpień',
  'Wrzesień',
  'Październik',
  'Listopad',
  'Grudzień',
]
const pln = (v: number | null | undefined) =>
  v == null ? '' : v.toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const zl = (v: number) => v.toLocaleString(APP_LOCALE, { maximumFractionDigits: 0 })
const selectCls = 'h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm shadow-xs'

interface Data {
  ready: boolean
  canEdit: boolean
  year: number
  to: string
  statements: Statements
  previous: Statements | null
  opening: Statements
  cashFlow: { rows: CashFlowRow[]; cashOpen: number; cashClose: number }
  cit: {
    ready: boolean
    settings: CitSettings
    adjustments: (CitAdjustment & { id: string })[]
    taxFlags: Record<string, 'nkup' | 'npnp' | null>
    result: CitYear
  }
  plAccounts: { number: string; name: string; pl_position: string }[]
  closing: { zam: string | null; bo: string | null; status: string; nextStatus: string | null }
}

export default function StatementsPage() {
  const { activeCompany } = useApp()
  const cid = activeCompany?.id
  const [year, setYear] = useState(() => new Date().getFullYear())
  const [to, setTo] = useState('')
  const [buffer, setBuffer] = useState(false)
  const [tab, setTab] = useState('bs')
  const [data, setData] = useState<Data | null>(null)
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [cs, setCs] = useState<CitSettings | null>(null)
  const [adj, setAdj] = useState({
    month: new Date().getMonth() + 1,
    kind: 'nkup' as CitAdjustment['kind'],
    amount: '',
    description: '',
  })

  const loadKey = `${cid}|${year}|${to}|${buffer}`
  const ticket = useLoadTicket(loadKey)
  // Inna firma = pusty ekran do czasu wczytania: ustawienia CIT poprzedniej nie mogą zapisać się w tej
  useEffect(() => {
    setData(null)
    setCs(null)
  }, [cid])
  const load = useCallback(async () => {
    if (!cid) return
    const isCurrent = ticket(loadKey)
    setLoading(true)
    try {
      const res = await fetch(
        `/api/ksiegowosc/roczne?company_id=${cid}&year=${year}${to ? `&to=${to}` : ''}&buffer=${buffer ? 1 : 0}`,
        { cache: 'no-store' },
      )
      const json = await res.json()
      if (!isCurrent()) return
      if (!res.ok) throw new Error(json.error || 'Nie udało się wczytać')
      setData(json)
      if (json.cit) setCs(json.cit.settings)
    } catch (e) {
      if (isCurrent()) toast.error((e as Error).message)
    } finally {
      if (isCurrent()) setLoading(false)
    }
  }, [cid, year, to, buffer, loadKey, ticket])
  useEffect(() => {
    load()
  }, [load])

  const post = async (action: string, payload: Record<string, unknown>, ok: string) => {
    setBusy(action)
    try {
      const res = await fetch('/api/ksiegowosc/roczne', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ company_id: cid, year, action, ...payload }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Nie udało się')
      toast.success(ok)
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  if (!cid) return <p className="p-6 text-sm text-muted-foreground">Wybierz firmę.</p>
  const s = data?.statements
  const prevVal = (k: string, kind: 'bs' | 'pl') =>
    kind === 'bs'
      ? data?.previous?.balance.find(b => b.key === k)?.value
      : data?.previous?.pl.find(p => p.key === k)?.value
  const cit = data?.cit

  return (
    <div className="space-y-4 p-4 md:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between print:hidden">
        <div>
          <Link
            href="/ksiegowosc"
            className="mb-1 inline-flex items-center text-xs text-muted-foreground hover:underline"
          >
            <ArrowLeft className="mr-1 h-3 w-3" /> Pełna księgowość
          </Link>
          <h1 className="flex items-center gap-2 text-2xl font-semibold">
            <FileBarChart className="h-6 w-6" /> Sprawozdania, CIT i zamknięcie roku{' '}
            <InfoTip icon="help" label="Co tu widać?">
              Bilans, rachunek zysków i strat (wariant porównawczy), przepływy pieniężne, zaliczki CIT i CIT-8, dekrety
              zamknięcia i bilans otwarcia.
            </InfoTip>
          </h1>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <Label className="text-xs">Rok</Label>
            <Input
              aria-label="Rok"
              type="number"
              className="w-24"
              value={year}
              onChange={e => {
                setYear(Number(e.target.value) || year)
                setTo('')
              }}
            />
          </div>
          <div>
            <Label className="text-xs">Na dzień</Label>
            <Input
              aria-label="Na dzień"
              type="date"
              className="w-40"
              value={to || `${year}-12-31`}
              onChange={e => setTo(e.target.value)}
            />
          </div>
          <label className="flex items-center gap-2 pb-2 text-sm">
            <Switch checked={buffer} onCheckedChange={setBuffer} /> z buforem
          </label>
          <Button aria-label="Odśwież" variant="outline" size="icon" onClick={load} disabled={loading}>
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </Button>
          <Button variant="outline" onClick={() => window.print()}>
            <Printer className="mr-2 h-4 w-4" /> Drukuj
          </Button>
        </div>
      </div>

      {data && !data.ready && (
        <Card className="border-amber-300 bg-amber-50 dark:bg-amber-950/20">
          <CardContent className="flex items-center gap-2 p-4 text-sm">
            <AlertTriangle className="h-4 w-4 text-amber-700 dark:text-amber-400" /> Najpierw uruchom skrypt SQL
            044-pelna-ksiegowosc.sql i zaksięguj dekrety w module Pełna księgowość.
          </CardContent>
        </Card>
      )}

      {data?.ready && s && (
        <Tabs value={tab} onValueChange={setTab}>
          <TabsList className="flex h-auto flex-wrap justify-start print:hidden">
            <TabsTrigger value="bs">Bilans</TabsTrigger>
            <TabsTrigger value="pl">Rachunek zysków i strat</TabsTrigger>
            <TabsTrigger value="cf">Przepływy pieniężne</TabsTrigger>
            <TabsTrigger value="cit">CIT</TabsTrigger>
            <TabsTrigger value="close">Zamknięcie roku</TabsTrigger>
            {/* Pliki i wysyłka do polskich urzędów (MF, KRS) – nie w wersji ukraińskiej */}
            {!IS_UA && (
              <>
                <TabsTrigger value="jpk">JPK_KR_PD</TabsTrigger>
                <TabsTrigger value="jpkst">JPK_ST_KR i wysyłka</TabsTrigger>
                <TabsTrigger value="esf">e-Sprawozdanie</TabsTrigger>
                <TabsTrigger value="krs">Zatwierdzenie i KRS</TabsTrigger>
              </>
            )}
            <TabsTrigger value="export">Eksport do innych programów</TabsTrigger>
            <TabsTrigger value="archive">Dokumentacja i archiwum</TabsTrigger>
          </TabsList>

          {s.unmapped.length > 0 && (
            <p className="mt-3 flex items-center gap-2 text-sm text-amber-700">
              <AlertTriangle className="h-4 w-4" /> Konta bez przypisanej pozycji sprawozdania: {s.unmapped.join(', ')}.
              Uzupełnij je w planie kont.
            </p>
          )}

          <TabsContent value="bs">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Bilans na {data.to.split('-').reverse().join('.')}</CardTitle>
                <CardDescription>
                  Układ dla jednostek małych (pozycje główne). Porównanie: stan na koniec roku {year - 1}.
                </CardDescription>
              </CardHeader>
              <CardContent className="overflow-x-auto">
                <div className="grid gap-6 lg:grid-cols-2">
                  {(['A', 'P'] as const).map(side => (
                    <Table key={side}>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{side === 'A' ? 'Aktywa' : 'Pasywa'}</TableHead>
                          <TableHead className="text-right">{year}</TableHead>
                          <TableHead className="text-right">{year - 1}</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {s.balance
                          .filter(b => b.side === side && (!b.extra || b.value || prevVal(b.key, 'bs')))
                          .map(b => (
                            <TableRow key={b.key}>
                              <TableCell>{b.label}</TableCell>
                              <TableCell className="text-right tabular-nums">{pln(b.value)}</TableCell>
                              <TableCell className="text-right tabular-nums text-muted-foreground">
                                {pln(prevVal(b.key, 'bs'))}
                              </TableCell>
                            </TableRow>
                          ))}
                        <TableRow className="font-semibold">
                          <TableCell>{side === 'A' ? 'Aktywa razem' : 'Pasywa razem'}</TableCell>
                          <TableCell className="text-right tabular-nums">
                            {pln(side === 'A' ? s.assets : s.liabilities)}
                          </TableCell>
                          <TableCell className="text-right tabular-nums text-muted-foreground">
                            {pln(side === 'A' ? data.previous?.assets : data.previous?.liabilities)}
                          </TableCell>
                        </TableRow>
                      </TableBody>
                    </Table>
                  ))}
                </div>
                {Math.abs(s.assets - s.liabilities) >= 0.01 ? (
                  <p className="mt-3 flex items-center gap-2 text-sm text-red-600">
                    <AlertTriangle className="h-4 w-4" /> Bilans się nie zgadza: różnica {pln(s.assets - s.liabilities)}{' '}
                    грн. Sprawdź konta bez pozycji i dowody w buforze.
                  </p>
                ) : (
                  <p className="mt-3 text-sm text-emerald-700">Suma aktywów równa sumie pasywów.</p>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="pl">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Rachunek zysków i strat (wariant porównawczy) za {year}</CardTitle>
              </CardHeader>
              <CardContent className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Pozycja</TableHead>
                      <TableHead className="text-right">{year}</TableHead>
                      <TableHead className="text-right">{year - 1}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {s.pl
                      .filter(p => !p.extra || p.value || prevVal(p.key, 'pl'))
                      .map(p => (
                        <TableRow key={p.key}>
                          <TableCell>{p.label}</TableCell>
                          <TableCell className="text-right tabular-nums">{pln(p.value)}</TableCell>
                          <TableCell className="text-right tabular-nums text-muted-foreground">
                            {pln(prevVal(p.key, 'pl'))}
                          </TableCell>
                        </TableRow>
                      ))}
                    <TableRow className="font-semibold">
                      <TableCell>Przychody razem</TableCell>
                      <TableCell className="text-right tabular-nums">{pln(s.revenue)}</TableCell>
                      <TableCell className="text-right tabular-nums text-muted-foreground">
                        {pln(data.previous?.revenue)}
                      </TableCell>
                    </TableRow>
                    <TableRow className="font-semibold">
                      <TableCell>Koszty razem</TableCell>
                      <TableCell className="text-right tabular-nums">{pln(s.costs)}</TableCell>
                      <TableCell className="text-right tabular-nums text-muted-foreground">
                        {pln(data.previous?.costs)}
                      </TableCell>
                    </TableRow>
                    <TableRow className="font-semibold">
                      <TableCell>I. Zysk (strata) brutto</TableCell>
                      <TableCell className="text-right tabular-nums">{pln(s.grossResult)}</TableCell>
                      <TableCell className="text-right tabular-nums text-muted-foreground">
                        {pln(data.previous?.grossResult)}
                      </TableCell>
                    </TableRow>
                    <TableRow className="font-semibold">
                      <TableCell>N. Zysk (strata) netto</TableCell>
                      <TableCell className="text-right tabular-nums">{pln(s.netResult)}</TableCell>
                      <TableCell className="text-right tabular-nums text-muted-foreground">
                        {pln(data.previous?.netResult)}
                      </TableCell>
                    </TableRow>
                  </TableBody>
                </Table>
                <p className="mt-2 text-xs text-muted-foreground">
                  Dekret zamknięcia (ZAM) jest pomijany, więc RZiS pokazuje obroty roku także po zamknięciu.
                </p>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="cf">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Rachunek przepływów pieniężnych (metoda pośrednia)</CardTitle>
                <CardDescription>
                  Z porównania bilansu otwarcia {year} i bilansu na dzień oraz wyniku i amortyzacji. Jednostki małe mogą
                  go nie sporządzać.
                </CardDescription>
              </CardHeader>
              <CardContent className="overflow-x-auto">
                <Table>
                  <TableBody>
                    {data.cashFlow.rows.map(r => (
                      <TableRow key={r.key} className={r.total ? 'font-semibold' : ''}>
                        <TableCell className={r.total ? '' : 'pl-8'}>{r.label}</TableCell>
                        <TableCell className="text-right tabular-nums">
                          {r.total && !r.value && ['A', 'B', 'C'].includes(r.key) ? '' : pln(r.value)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                {Math.abs(
                  data.cashFlow.cashOpen +
                    (data.cashFlow.rows.find(r => r.key === 'D')?.value ?? 0) -
                    data.cashFlow.cashClose,
                ) >= 0.01 && (
                  <p className="mt-2 text-sm text-amber-700">
                    Przepływy nie uzgadniają się ze zmianą środków pieniężnych — sprawdź, czy bilans się bilansuje.
                  </p>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="cit" className="space-y-4">
            {cit && !cit.ready && (
              <Card className="border-amber-300 bg-amber-50 dark:bg-amber-950/20">
                <CardContent className="flex items-center gap-2 p-4 text-sm">
                  <AlertTriangle className="h-4 w-4 text-amber-700 dark:text-amber-400" /> Wyliczenie działa na
                  ustawieniach domyślnych (19%, zaliczki miesięczne). Żeby zapisać ustawienia, korekty i oznaczenia
                  NKUP, uruchom skrypt SQL 045-cit-zamkniecie-roku.sql.
                </CardContent>
              </Card>
            )}
            {cs && (
              <Card className="print:hidden">
                <CardHeader className="pb-2">
                  <CardTitle className="text-base">Ustawienia CIT {year}</CardTitle>
                </CardHeader>
                <CardContent className="flex flex-wrap items-end gap-3">
                  <div className="w-40">
                    <Label className="text-xs">Stawka</Label>
                    <select
                      aria-label="Stawka"
                      className={selectCls}
                      value={cs.rate}
                      onChange={e => setCs({ ...cs, rate: Number(e.target.value) === 9 ? 9 : 19 })}
                    >
                      <option value={19}>19%</option>
                      <option value={9}>9% (mały podatnik)</option>
                    </select>
                  </div>
                  <div className="w-48">
                    <Label className="text-xs">Zaliczki</Label>
                    <select
                      aria-label="Zaliczki"
                      className={selectCls}
                      value={cs.method}
                      onChange={e => setCs({ ...cs, method: e.target.value as CitSettings['method'] })}
                    >
                      <option value="monthly">miesięczne</option>
                      <option value="quarterly">kwartalne</option>
                      <option value="simplified">uproszczone (1/12)</option>
                    </select>
                  </div>
                  {cs.method === 'simplified' && (
                    <div className="w-44">
                      <Label className="text-xs">Podatek z CIT-8 (rok bazowy)</Label>
                      <Input
                        aria-label="Podatek z CIT-8 (rok bazowy)"
                        value={cs.simplified_tax ?? ''}
                        onChange={e =>
                          setCs({ ...cs, simplified_tax: e.target.value === '' ? null : Number(e.target.value) })
                        }
                      />
                    </div>
                  )}
                  <div className="w-44">
                    <Label className="text-xs">Strata do odliczenia</Label>
                    <Input
                      aria-label="Strata do odliczenia"
                      value={cs.loss_deduction || ''}
                      onChange={e => setCs({ ...cs, loss_deduction: Number(e.target.value) || 0 })}
                    />
                  </div>
                  <label className="flex items-center gap-2 pb-2 text-sm">
                    <Switch checked={cs.estonian} onCheckedChange={v => setCs({ ...cs, estonian: v })} /> estoński CIT
                    (bez zaliczek, CIT-8E)
                  </label>
                  {data.canEdit && (
                    <Button
                      onClick={() => post('cit_settings', { settings: cs }, 'Zapisano ustawienia CIT')}
                      disabled={busy === 'cit_settings'}
                    >
                      Zapisz
                    </Button>
                  )}
                </CardContent>
              </Card>
            )}
            {cit && (
              <>
                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-base">Zaliczki CIT {year} (narastająco)</CardTitle>
                    <CardDescription>
                      Termin wpłaty: do 20. dnia następnego miesiąca (kwartalne: po kwartale). Wartości w грн, podstawa
                      i podatek zaokrąglone do pełnych грнotych.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="overflow-x-auto p-0">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Miesiąc</TableHead>
                          <TableHead className="text-right">Przychody podatkowe</TableHead>
                          <TableHead className="text-right">KUP</TableHead>
                          <TableHead className="text-right">Dochód</TableHead>
                          <TableHead className="text-right">Podstawa</TableHead>
                          <TableHead className="text-right">Podatek narast.</TableHead>
                          <TableHead className="text-right">Zaliczka</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {cit.result.months.map(m => (
                          <TableRow key={m.month}>
                            <TableCell>{MONTHS[m.month - 1]}</TableCell>
                            <TableCell className="text-right tabular-nums">{pln(m.taxRevenue)}</TableCell>
                            <TableCell className="text-right tabular-nums">{pln(m.taxCosts)}</TableCell>
                            <TableCell className="text-right tabular-nums">{pln(m.income)}</TableCell>
                            <TableCell className="text-right tabular-nums">{zl(m.base)}</TableCell>
                            <TableCell className="text-right tabular-nums">{zl(m.taxCum)}</TableCell>
                            <TableCell className="text-right font-medium tabular-nums">
                              {m.advance ? zl(m.advance) : ''}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </CardContent>
                </Card>
                <div className="grid gap-4 lg:grid-cols-2">
                  <Card>
                    <CardHeader className="pb-2">
                      <CardTitle className="text-base">CIT-8 za {year} — wyliczenie</CardTitle>
                      <CardDescription>
                        Termin: koniec 3. miesiąca po roku podatkowym. „Wyślij CIT-8” tworzy zeznanie (z załącznikiem
                        CIT-8/O przy stracie lub darowiznach) do podpisu kwalifikowanego i wysyła je do e-Deklaracji.
                      </CardDescription>
                      {cid && !cit.settings.estonian && year >= 2026 && (
                        <div className="pt-2 print:hidden">
                          <SendToMfDialog
                            companyId={cid}
                            source="cit8"
                            sourceId={String(year)}
                            title={`CIT-8 za ${year}`}
                            triggerLabel="Wyślij CIT-8"
                            gateway="edek"
                            signatureOnly
                            note="Zeznanie obejmuje przychody i koszty z ksiąg (inne źródła), stawkę, zaliczki, stratę i darowizny. Zyski kapitałowe, ulgi (B+R, IP Box) i inne załączniki dopisz poza programem. Przed wysyłką sprawdź wyliczenie obok."
                            fields={
                              cit.result.annual.lossDeduction > 0
                                ? [
                                    {
                                      key: 'lossYear',
                                      label: 'Rok poniesienia odliczanej straty',
                                      inputMode: 'numeric',
                                      defaultValue: String(year - 1),
                                    },
                                    { key: 'lossAmount', label: 'Wysokość tej straty (грн)', inputMode: 'decimal' },
                                    {
                                      key: 'lossDeductedBefore',
                                      label: 'Odliczone z niej we wcześniejszych latach (грн)',
                                      inputMode: 'decimal',
                                      defaultValue: '0',
                                    },
                                  ]
                                : undefined
                            }
                          />
                        </div>
                      )}
                    </CardHeader>
                    <CardContent>
                      <Table>
                        <TableBody>
                          {[
                            ['Przychody wg ksiąg', cit.result.annual.revenue],
                            ['− przychody niepodatkowe (NPNP)', cit.result.annual.npnp],
                            ['+ dodatkowe przychody podatkowe', cit.result.annual.extraRevenue],
                            ['Przychody podatkowe', cit.result.annual.taxRevenue],
                            ['Koszty wg ksiąg', cit.result.annual.costs],
                            ['− koszty niestanowiące KUP (NKUP)', cit.result.annual.nkup],
                            ['+ dodatkowe KUP', cit.result.annual.extraCosts],
                            ['Koszty uzyskania przychodów', cit.result.annual.taxCosts],
                            ['Dochód', cit.result.annual.income],
                            ['Strata', cit.result.annual.loss],
                            ['− odliczenie straty z lat ubiegłych', cit.result.annual.lossDeduction],
                            ['− darowizny (do 10% dochodu)', cit.result.annual.donations],
                            ['Podstawa opodatkowania (грн)', cit.result.annual.base],
                            [
                              `Podatek ${cit.settings.estonian ? '(estoński CIT — rozliczany przy wypłacie zysku)' : `${cit.settings.rate}%`}`,
                              cit.result.annual.tax,
                            ],
                            ['− zaliczki należne za rok', cit.result.annual.advances],
                            [
                              cit.result.annual.toPay >= 0 ? 'Do zapłaty' : 'Nadpłata',
                              Math.abs(cit.result.annual.toPay),
                            ],
                          ].map(([l, v]) => (
                            <TableRow key={String(l)}>
                              <TableCell>{l}</TableCell>
                              <TableCell className="text-right tabular-nums">{pln(Number(v))}</TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </CardContent>
                  </Card>
                  <Card className="print:hidden">
                    <CardHeader className="pb-2">
                      <CardTitle className="text-base">Korekty podatkowe</CardTitle>
                      <CardDescription>
                        Kwoty, które nie wynikają z oznaczeń kont: np. NKUP z kont wspólnych, niezapłacone
                        wynagrodzenia, odsetki naliczone niezapłacone.
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-3">
                      {data.canEdit && (
                        <div className="grid gap-2 sm:grid-cols-[110px_1fr_110px]">
                          <select
                            className={selectCls}
                            value={adj.month}
                            onChange={e => setAdj({ ...adj, month: Number(e.target.value) })}
                          >
                            {MONTHS.map((m, i) => (
                              <option key={m} value={i + 1}>
                                {m}
                              </option>
                            ))}
                          </select>
                          <select
                            className={selectCls}
                            value={adj.kind}
                            onChange={e => setAdj({ ...adj, kind: e.target.value as CitAdjustment['kind'] })}
                          >
                            {Object.entries(ADJ_LABELS).map(([k, l]) => (
                              <option key={k} value={k}>
                                {l}
                              </option>
                            ))}
                          </select>
                          <Input
                            placeholder="Kwota"
                            value={adj.amount}
                            onChange={e => setAdj({ ...adj, amount: e.target.value })}
                          />
                          <Input
                            className="sm:col-span-2"
                            placeholder="Opis"
                            value={adj.description}
                            onChange={e => setAdj({ ...adj, description: e.target.value })}
                          />
                          <Button
                            onClick={() =>
                              post('add_adjustment', adj, 'Dodano korektę').then(() =>
                                setAdj(a => ({ ...a, amount: '', description: '' })),
                              )
                            }
                            disabled={busy === 'add_adjustment'}
                          >
                            Dodaj
                          </Button>
                        </div>
                      )}
                      <Table>
                        <TableBody>
                          {cit.adjustments.map(a => (
                            <TableRow key={a.id}>
                              <TableCell>{MONTHS[a.month - 1]}</TableCell>
                              <TableCell>
                                <Badge variant="secondary">{a.kind.toUpperCase()}</Badge> {a.description}
                              </TableCell>
                              <TableCell className="text-right tabular-nums">{pln(a.amount)}</TableCell>
                              <TableCell>
                                {String(a.id).startsWith('auto-') ? (
                                  <span
                                    className="text-[10px] text-muted-foreground"
                                    title="Liczone z ewidencji środków trwałych (plan podatkowy i bilansowy)"
                                  >
                                    auto
                                  </span>
                                ) : (
                                  data.canEdit && (
                                    <Button
                                      aria-label="Usuń"
                                      size="icon"
                                      variant="ghost"
                                      onClick={() => post('delete_adjustment', { id: a.id }, 'Usunięto')}
                                    >
                                      <Trash2 className="h-4 w-4" />
                                    </Button>
                                  )
                                )}
                              </TableCell>
                            </TableRow>
                          ))}
                          {!cit.adjustments.length && (
                            <TableRow>
                              <TableCell className="text-sm text-muted-foreground">Brak korekt.</TableCell>
                            </TableRow>
                          )}
                        </TableBody>
                      </Table>
                      <div>
                        <p className="mb-1 text-sm font-medium">Oznaczenia kont wynikowych</p>
                        <div className="max-h-64 space-y-1 overflow-y-auto pr-1">
                          {data.plAccounts.map(a => (
                            <div key={a.number} className="flex items-center gap-2 text-sm">
                              <span className="w-16 font-mono">{a.number}</span>
                              <span className="flex-1 truncate">{a.name}</span>
                              <select
                                className={`${selectCls} h-8 w-36`}
                                disabled={!data.canEdit || !cit.ready}
                                value={cit.taxFlags[a.number] ?? ''}
                                onChange={e =>
                                  post(
                                    'tax_flag',
                                    { number: a.number, flag: e.target.value || null },
                                    'Zapisano oznaczenie konta',
                                  )
                                }
                              >
                                <option value="">podatkowe</option>
                                <option value="nkup">NKUP</option>
                                <option value="npnp">NPNP</option>
                              </select>
                            </div>
                          ))}
                        </div>
                        <p className="mt-1 text-xs text-muted-foreground">
                          Załóż analityki dla kosztów niepodatkowych (np. 409-NKUP reprezentacja, 761-NKUP kary) i
                          oznacz je jako NKUP — wtedy zaliczki liczą się same.
                        </p>
                      </div>
                    </CardContent>
                  </Card>
                </div>
              </>
            )}
          </TabsContent>

          <TabsContent value="close" className="space-y-4">
            {cid && tab === 'close' && <FxValuationPanel companyId={cid} year={year} />}
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Zamknięcie roku {year}</CardTitle>
                <CardDescription>
                  Kolejność: zaksięguj wszystkie dowody roku → wycena walut (karta wyżej) → dekret podatku dochodowego
                  (PK: Wn 870 / Ma 226) → dekret zamknięcia ZAM → zaksięguj ZAM → bilans otwarcia {year + 1} → zaksięguj
                  BO → zamknij rok w Dzienniku.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="flex flex-wrap items-center gap-3">
                  <Button
                    onClick={() => post('closing_entry', {}, 'Dekret ZAM dodany do bufora')}
                    disabled={!data.canEdit || busy === 'closing_entry' || data.closing.status === 'closed'}
                  >
                    {busy === 'closing_entry' ? (
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    ) : (
                      <Wand2 className="mr-2 h-4 w-4" />
                    )}{' '}
                    Przeksięguj wynikowe na 860 (ZAM)
                  </Button>
                  <span className="text-sm">
                    {data.closing.zam ? (
                      <Badge variant={data.closing.zam === 'posted' ? 'default' : 'secondary'}>
                        {data.closing.zam === 'posted' ? 'zaksięgowany' : 'w buforze'}
                      </Badge>
                    ) : (
                      <span className="text-muted-foreground">nie wygenerowano</span>
                    )}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <Button
                    onClick={() => post('opening_balance', {}, `Bilans otwarcia ${year + 1} dodany do bufora`)}
                    disabled={!data.canEdit || busy === 'opening_balance' || data.closing.nextStatus === 'closed'}
                  >
                    {busy === 'opening_balance' ? (
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    ) : (
                      <Wand2 className="mr-2 h-4 w-4" />
                    )}{' '}
                    Utwórz bilans otwarcia {year + 1} (BO)
                  </Button>
                  <span className="text-sm">
                    {data.closing.bo ? (
                      <Badge variant={data.closing.bo === 'posted' ? 'default' : 'secondary'}>
                        {data.closing.bo === 'posted' ? 'zaksięgowany' : 'w buforze'}
                      </Badge>
                    ) : (
                      <span className="text-muted-foreground">nie wygenerowano</span>
                    )}
                  </span>
                </div>
                <p className="text-sm text-muted-foreground">
                  BO przenosi salda kont bilansowych; rozrachunki (201, 202, 240…) po dokumentach z kontrahentem i
                  terminem, a wynik roku na 820. Ponowne wygenerowanie zastępuje dekret z bufora. Rok zamykasz w module{' '}
                  <Link href="/ksiegowosc" className="underline">
                    Pełna księgowość
                  </Link>{' '}
                  → Dziennik.
                </p>
              </CardContent>
            </Card>
            {!IS_UA && (
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Sprawozdanie finansowe i JPK</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2 text-sm">
                  <p>
                    <b>e-Sprawozdanie finansowe</b> (XML jednostki mikro albo małej) pobierzesz w zakładce{' '}
                    <button type="button" className="underline" onClick={() => setTab('esf')}>
                      e-Sprawozdanie
                    </button>
                    . Uchwały, terminy i listę kroków do KRS znajdziesz w zakładce{' '}
                    <button type="button" className="underline" onClick={() => setTab('krs')}>
                      Zatwierdzenie i KRS
                    </button>
                    .
                  </p>
                  <p>
                    <b>JPK_KR_PD</b> (księgi rachunkowe do CIT-8) pobierzesz w zakładce{' '}
                    <button type="button" className="underline" onClick={() => setTab('jpk')}>
                      JPK_KR_PD
                    </button>
                    .
                  </p>
                </CardContent>
              </Card>
            )}
          </TabsContent>

          <TabsContent value="jpk">
            <JpkKrPdPanel companyId={cid} year={year} />
          </TabsContent>

          <TabsContent value="jpkst">
            {tab === 'jpkst' && (
              <JpkStKrPanel
                companyId={cid}
                year={year}
                nip={activeCompany?.nip ?? undefined}
                onGoToJpk={() => setTab('jpk')}
              />
            )}
          </TabsContent>

          <TabsContent value="esf">
            {tab === 'esf' && (
              <ESprawozdaniePanel
                key={`${cid}:${year}`}
                companyId={cid}
                year={year}
                onGoToJpk={() => setTab('jpk')}
                onGoToKrs={() => setTab('krs')}
                onPreviousSaved={load}
              />
            )}
          </TabsContent>

          <TabsContent value="krs">
            {tab === 'krs' && (
              <KrsPackagePanel key={`${cid}:${year}`} companyId={cid} year={year} onGoToEsf={() => setTab('esf')} />
            )}
          </TabsContent>

          <TabsContent value="export">
            <EksportPanel companyId={cid} year={year} />
          </TabsContent>

          <TabsContent value="archive">{tab === 'archive' && <ArchivePanel companyId={cid} year={year} />}</TabsContent>
        </Tabs>
      )}
    </div>
  )
}
