'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { AlertTriangle, BookOpen, Download, EyeOff, Eye, FileCode2, Loader2, Plus, Printer, RefreshCw, Save, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { ZUS_VARIANT_LABELS } from '@/lib/settlement/zus'
import { RYCZALT_RATES } from '@/lib/pit/params'
import type { KpirRow, KpirMonthSum, PitSettingsRow, KpirSource } from '@/lib/kpir/book'
import type { PitYearView } from '@/lib/kpir/settlement'
import { InfoTip } from '@/components/personal/info-tip'
import { bookPrintName, periodLabel } from '@/lib/kpir/print-name'
import { contractorKey, groupRevenueByContractor, type ContractorRevenue } from '@/lib/kpir/by-contractor'

interface BookData {
  year: number
  company: { id: string; name: string; nip: string; tax_form: string | null; vat_payer: boolean | null; legal_form: string | null; accounting_records: string | null }
  settings: PitSettingsRow
  rows: KpirRow[]
  months: KpirMonthSum[]
  inventories: { id: string; inventory_date: string; amount: number; note: string | null }[]
  warnings: string[]
  ready: boolean
  pit: PitYearView
  canEdit: boolean
}

const MONTHS = ['Styczeń', 'Luty', 'Marzec', 'Kwiecień', 'Maj', 'Czerwiec', 'Lipiec', 'Sierpień', 'Wrzesień', 'Październik', 'Listopad', 'Grudzień']
const pln = (v: number | null | undefined) => (v ? v.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '')
const plnz = (v: number | null | undefined) => `${(v ?? 0).toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} грн`
const num = (s: string) => {
  const n = Number(String(s).replace(/\s/g, '').replace(',', '.'))
  return Number.isFinite(n) ? n : 0
}
const KPIR_SOURCE_LABELS: Record<KpirSource, string> = {
  sprzedaz: 'Faktura sprzedaży',
  kasa: 'Sprzedaż z kasy',
  ksef_sprzedaz: 'Sprzedaż z KSeF',
  ksef_zakup: 'Zakup z KSeF',
  dokument: 'Dokument',
  place: 'Lista płac',
  amortyzacja: 'Amortyzacja',
  reczny: 'Zapis ręczny',
}
const selectCls = 'h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm shadow-xs'
const FORM_LABEL: Record<string, string> = { skala: 'Skala podatkowa', liniowy: 'Podatek liniowy', ryczalt: 'Ryczałt' }

const EMPTY_ENTRY = {
  entry_date: '', doc_number: '', ksef_number: '', counterparty_nip: '', counterparty_name: '', counterparty_address: '',
  description: '', k7: '', k8: '', k10: '', k11: '', k12: '', k13: '', k15: '', k16: '', k16_desc: '', notes: '', ryczalt_rate: '',
}

export default function BooksPage() {
  const { activeCompany } = useApp()
  const [year, setYear] = useState(() => new Date().getFullYear())
  // Okres: od–do miesiąca (np. styczeń–październik); jeden miesiąc = od i do takie same
  const [fromM, setFromM] = useState(1)
  const [toM, setToM] = useState(12)
  // Widok: same sumy miesięcy albo wszystkie zapisy (null = domyślny: ryczałt – sumy, KPiR – zapisy)
  const [viewPick, setViewPick] = useState<'sums' | 'rows' | 'contractors' | null>(null)
  // Wybrany kontrahent (klucz z by-contractor); '' = wszyscy
  const [contractor, setContractor] = useState('')
  const [data, setData] = useState<BookData | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [settings, setSettings] = useState<Record<string, string | boolean>>({})
  const [entryOpen, setEntryOpen] = useState(false)
  const [entry, setEntry] = useState(EMPTY_ENTRY)
  const [showExcluded, setShowExcluded] = useState(false)
  const [inv, setInv] = useState({ inventory_date: '', amount: '', note: '' })

  const cid = activeCompany?.id
  const load = useCallback(async () => {
    if (!cid) return
    setLoading(true)
    setError(null)
    try {
      const res = await fetch(`/api/ksiegi?company_id=${cid}&year=${year}`, { cache: 'no-store' })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Nie udało się wczytać księgi')
      setData(json)
      const s = json.settings as PitSettingsRow
      setSettings(Object.fromEntries(Object.entries(s).map(([k, v]) => [k, typeof v === 'boolean' ? v : v == null ? '' : String(v)])))
    } catch (e) {
      setError((e as Error).message)
      setData(null)
    } finally {
      setLoading(false)
    }
  }, [cid, year])
  useEffect(() => {
    load()
  }, [load])

  const ryczalt = data?.company.tax_form === 'ryczalt' || data?.company.accounting_records === 'ewidencja_przychodow'
  const fullBooks = data?.company.accounting_records === 'pelna_ksiegowosc'

  const rows = useMemo(() => {
    let r = data?.rows ?? []
    if (!showExcluded) r = r.filter(x => !x.excluded)
    if (ryczalt) r = r.filter(x => x.k7 || x.k8)
    r = r.filter(x => {
      const m = Number(x.date.slice(5, 7))
      return m >= fromM && m <= toM
    })
    if (contractor) r = r.filter(x => contractorKey(x) === contractor)
    return r
  }, [data, showExcluded, ryczalt, fromM, toM, contractor])
  const byContractor = useMemo(() => groupRevenueByContractor(data?.rows ?? [], fromM, toM), [data, fromM, toM])
  const contractorName = byContractor.find(c => c.key === contractor)?.name
  const view = viewPick ?? (ryczalt ? 'sums' : 'rows')
  const periodMonths = useMemo(() => (data?.months ?? []).filter(m => m.month >= fromM && m.month <= toM), [data, fromM, toM])
  const printName = data
    ? bookPrintName(ryczalt ? 'ewidencja' : 'kpir', data.company.name, year, fromM, toM, contractorName ?? (view === 'contractors' ? 'all' : undefined))
    : ''
  // „Drukuj / PDF”: przeglądarka bierze tytuł strony jako nazwę pliku PDF
  const printBook = () => {
    const old = document.title
    document.title = printName
    const restore = () => {
      document.title = old
      window.removeEventListener('afterprint', restore)
    }
    window.addEventListener('afterprint', restore)
    window.print()
  }

  const sums = useMemo(() => {
    const t = { k7: 0, k8: 0, k10: 0, k11: 0, k12: 0, k13: 0, k15: 0, k16: 0 }
    for (const r of rows) if (!r.excluded) for (const k of Object.keys(t) as (keyof typeof t)[]) t[k] += r[k]
    return t
  }, [rows])

  const post = async (action: string, payload: Record<string, unknown>, ok: string) => {
    if (!cid) return false
    setBusy(action)
    try {
      const res = await fetch('/api/ksiegi', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ company_id: cid, year, action, ...payload }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Nie udało się')
      toast.success(ok)
      await load()
      return true
    } catch (e) {
      toast.error((e as Error).message)
      return false
    } finally {
      setBusy(null)
    }
  }

  const download = (format: 'csv' | 'jpk') => {
    if (!cid) return
    const url = `/api/ksiegi/export?company_id=${cid}&year=${year}&format=${format}`
    fetch(url).then(async res => {
      if (!res.ok) {
        const j = await res.json().catch(() => ({}))
        toast.error(j.error || 'Nie udało się przygotować pliku')
        return
      }
      const blob = await res.blob()
      const serverName = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') || '')?.[1]
      // CSV: nazwa wg tego, czym jest (firma i rok); JPK: nazwa z serwera
      const name = format === 'csv' && data ? `${bookPrintName(ryczalt ? 'ewidencja' : 'kpir', data.company.name, year, 1, 12)}.csv` : serverName || `ksiega-${year}.${format === 'csv' ? 'csv' : 'xml'}`
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob)
      a.download = name
      a.click()
      URL.revokeObjectURL(a.href)
    })
  }

  if (!activeCompany) {
    return <div className="flex h-[50vh] items-center justify-center text-muted-foreground">Wybierz firmę u góry, aby otworzyć księgę.</div>
  }

  const pit = data?.pit
  const setS = (k: string, v: string | boolean) => setSettings(s => ({ ...s, [k]: v }))
  const setE = (k: keyof typeof EMPTY_ENTRY, v: string) => setEntry(s => ({ ...s, [k]: v }))

  return (
    <div className="space-y-6 print:space-y-2">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between print:hidden">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
            <BookOpen className="h-6 w-6 text-primary" /> {ryczalt ? 'Ewidencja przychodów' : 'Księga przychodów i rozchodów'}
           <InfoTip icon="help" label="Co tu widać?">Zapisy z faktur, KSeF, dokumentów i płac, zaliczki PIT narastająco, plik JPK.</InfoTip></h1>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <div className="space-y-1">
            <Label className="text-xs">Rok</Label>
            <Input type="number" value={year} min={2020} max={2100} onChange={e => setYear(Number(e.target.value) || new Date().getFullYear())} className="w-24" />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Od miesiąca</Label>
            <select className={selectCls + ' w-36'} value={fromM} onChange={e => { const v = Number(e.target.value); setFromM(v); if (v > toM) setToM(v) }}>
              {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
            </select>
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Do miesiąca</Label>
            <select className={selectCls + ' w-36'} value={toM} onChange={e => { const v = Number(e.target.value); setToM(v); if (v < fromM) setFromM(v) }}>
              {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
            </select>
          </div>
          <Button variant="outline" size="sm" className="h-9" onClick={() => { setFromM(1); setToM(12) }} disabled={fromM === 1 && toM === 12}>Cały rok</Button>
          <Button variant="outline" size="icon" onClick={load} disabled={loading} title="Przelicz">
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </Button>
        </div>
      </div>

      {error && (
        <Card className="border-destructive/40"><CardContent className="p-4 text-sm text-destructive">{error}</CardContent></Card>
      )}
      {loading && !data && <div className="flex h-40 items-center justify-center"><Loader2 className="h-6 w-6 animate-spin" /></div>}

      {data && (
        <>
          {fullBooks && (
            <Card className="border-amber-500/40 print:hidden">
              <CardContent className="flex items-start gap-2 p-4 text-sm">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                Ta firma prowadzi pełną księgowość. KPiR służy tu tylko do podglądu; księgi rachunkowe znajdziesz w module Pełna księgowość.
              </CardContent>
            </Card>
          )}
          {data.warnings.length > 0 && (
            <Card className="border-amber-500/40 print:hidden">
              <CardContent className="space-y-1 p-4 text-sm">
                {data.warnings.map(w => (
                  <p key={w} className="flex items-start gap-2"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />{w}</p>
                ))}
              </CardContent>
            </Card>
          )}

          <Tabs defaultValue="book">
            <TabsList className="print:hidden">
              <TabsTrigger value="book">{ryczalt ? 'Ewidencja' : 'Księga'}</TabsTrigger>
              <TabsTrigger value="pit">Zaliczki PIT</TabsTrigger>
              <TabsTrigger value="settings">Ustawienia PIT</TabsTrigger>
            </TabsList>

            <TabsContent value="book" className="space-y-4">
              <div className="flex flex-wrap items-center gap-2 print:hidden">
                {data.canEdit && (
                  <Button size="sm" onClick={() => { setEntry({ ...EMPTY_ENTRY, entry_date: `${year}-${String(fromM === toM ? fromM : new Date().getMonth() + 1).padStart(2, '0')}-01` }); setEntryOpen(true) }}>
                    <Plus className="mr-2 h-4 w-4" /> Zapis ręczny
                  </Button>
                )}
                <Button size="sm" variant="outline" onClick={() => download('csv')}><Download className="mr-2 h-4 w-4" /> CSV (Excel)</Button>
                <Button size="sm" variant="outline" onClick={printBook} title={`Plik: ${printName}`}><Printer className="mr-2 h-4 w-4" /> Drukuj / PDF</Button>
                <div className="flex rounded-md border p-0.5 text-xs">
                  <button type="button" onClick={() => setViewPick('sums')} className={`rounded px-2.5 py-1 font-medium ${view === 'sums' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground'}`}>Sumy miesięcy</button>
                  <button type="button" onClick={() => setViewPick('rows')} className={`rounded px-2.5 py-1 font-medium ${view === 'rows' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground'}`}>Wszystkie zapisy</button>
                  <button type="button" onClick={() => setViewPick('contractors')} className={`rounded px-2.5 py-1 font-medium ${view === 'contractors' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground'}`}>Wg kontrahenta</button>
                </div>
                <select
                  aria-label="Kontrahent"
                  className={selectCls + ' h-8 w-56 text-xs'}
                  value={contractor}
                  onChange={e => { setContractor(e.target.value); if (e.target.value && view === 'sums') setViewPick('contractors') }}
                >
                  <option value="">Wszyscy kontrahenci</option>
                  {byContractor.map(c => <option key={c.key} value={c.key}>{c.name}{c.nip ? ` (${c.nip})` : ''}</option>)}
                </select>
                <Button size="sm" variant="outline" onClick={() => download('jpk')}><FileCode2 className="mr-2 h-4 w-4" /> {ryczalt ? 'JPK_EWP' : 'JPK_PKPIR'}</Button>
                <label className="ml-auto flex items-center gap-2 text-sm text-muted-foreground">
                  <Switch checked={showExcluded} onCheckedChange={setShowExcluded} /> Pokaż wyłączone
                </label>
              </div>
              <div className="hidden print:block">
                <h2 className="text-lg font-semibold">
                  {ryczalt ? 'Ewidencja przychodów' : 'Podatkowa księga przychodów i rozchodów'}
                  {contractorName ? ` – kontrahent ${contractorName}` : view === 'contractors' ? ' – przychody wg kontrahentów' : ''} – {periodLabel(year, fromM, toM)}
                </h2>
                <p className="text-sm">{data.company.name}, NIP {data.company.nip}</p>
              </div>
              {view === 'sums' && <MonthSums ryczalt={ryczalt} months={periodMonths} label={periodLabel(year, fromM, toM)} />}
              {view === 'contractors' && (
                <ContractorSums
                  groups={contractor ? byContractor.filter(c => c.key === contractor) : byContractor}
                  from={fromM}
                  to={toM}
                  label={periodLabel(year, fromM, toM)}
                  onPick={k => { setContractor(k); setViewPick('rows') }}
                />
              )}
              {view === 'rows' && (<Card>
                <CardContent className="p-0">
                  <div className="overflow-x-auto">
                    <Table className="text-xs">
                      <TableHeader>
                        <TableRow>
                          <TableHead className="w-10">Lp</TableHead>
                          <TableHead>Data</TableHead>
                          <TableHead>Nr dowodu</TableHead>
                          <TableHead>Kontrahent</TableHead>
                          {!ryczalt && <TableHead>Opis</TableHead>}
                          {ryczalt ? (
                            <>
                              <TableHead className="text-right">Przychód</TableHead>
                              <TableHead className="text-right">Stawka</TableHead>
                            </>
                          ) : (
                            <>
                              <TableHead className="text-right">7 Sprzedaż</TableHead>
                              <TableHead className="text-right">8 Pozost.</TableHead>
                              <TableHead className="text-right">10 Towary</TableHead>
                              <TableHead className="text-right">11 Uboczne</TableHead>
                              <TableHead className="text-right">12 Wynagr.</TableHead>
                              <TableHead className="text-right">13 Pozost.</TableHead>
                              <TableHead className="text-right">16 B+R</TableHead>
                            </>
                          )}
                          <TableHead className="print:hidden">Źródło</TableHead>
                          {data.canEdit && <TableHead className="print:hidden" />}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {rows.length === 0 && (
                          <TableRow><TableCell colSpan={14} className="py-8 text-center text-muted-foreground">Brak zapisów w tym okresie</TableCell></TableRow>
                        )}
                        {rows.map(r => (
                          <TableRow key={r.key} className={r.excluded ? 'opacity-50 line-through' : ''}>
                            <TableCell>{r.lp || '—'}</TableCell>
                            <TableCell className="whitespace-nowrap">{r.date}</TableCell>
                            <TableCell>
                              <div className="font-medium">{r.doc}</div>
                              {r.ksef && <div className="max-w-40 truncate text-[10px] text-muted-foreground" title={r.ksef}>KSeF {r.ksef}</div>}
                            </TableCell>
                            <TableCell>
                              <div>{r.name}</div>
                              <div className="text-[10px] text-muted-foreground">{[r.nip && `NIP ${r.nip}`, r.address].filter(Boolean).join(' · ')}</div>
                              {r.warnings.map(w => <div key={w} className="text-[10px] text-amber-600 print:hidden">{w}</div>)}
                            </TableCell>
                            {!ryczalt && <TableCell>{r.description}{r.notes && <div className="text-[10px] text-muted-foreground">{r.notes}</div>}</TableCell>}
                            {ryczalt ? (
                              <>
                                <TableCell className="text-right tabular-nums">{pln(r.k7 + r.k8)}</TableCell>
                                <TableCell className="text-right">
                                  {data.canEdit && r.source !== 'reczny' ? (
                                    <select
                                      className="h-7 rounded border bg-transparent px-1 text-xs print:hidden"
                                      value={String(r.rate ?? '')}
                                      onChange={e => post('override', { source_key: r.key, excluded: r.excluded, ryczalt_rate: e.target.value }, 'Stawka zmieniona')}
                                    >
                                      {RYCZALT_RATES.map(x => <option key={x} value={String(x)}>{String(x).replace('.', ',')}%</option>)}
                                    </select>
                                  ) : null}
                                  <span className={data.canEdit && r.source !== 'reczny' ? 'hidden print:inline' : ''}>{String(r.rate ?? '').replace('.', ',')}%</span>
                                </TableCell>
                              </>
                            ) : (
                              <>
                                <TableCell className="text-right tabular-nums">{pln(r.k7)}</TableCell>
                                <TableCell className="text-right tabular-nums">{pln(r.k8)}</TableCell>
                                <TableCell className="text-right tabular-nums">{pln(r.k10)}</TableCell>
                                <TableCell className="text-right tabular-nums">{pln(r.k11)}</TableCell>
                                <TableCell className="text-right tabular-nums">{pln(r.k12)}</TableCell>
                                <TableCell className="text-right tabular-nums">{pln(r.k13)}</TableCell>
                                <TableCell className="text-right tabular-nums">{pln(r.k16)}</TableCell>
                              </>
                            )}
                            <TableCell className="print:hidden"><Badge variant="outline" className="whitespace-nowrap text-[10px]">{KPIR_SOURCE_LABELS[r.source as KpirSource]}</Badge></TableCell>
                            {data.canEdit && (
                              <TableCell className="print:hidden">
                                {r.source === 'reczny' ? (
                                  <Button size="icon" variant="ghost" className="h-7 w-7" title="Usuń zapis" disabled={!!busy}
                                    onClick={() => confirm('Usunąć zapis ręczny?') && post('delete_entry', { id: r.key.slice(4) }, 'Zapis usunięty')}>
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </Button>
                                ) : (
                                  <Button size="icon" variant="ghost" className="h-7 w-7" title={r.excluded ? 'Przywróć do księgi' : 'Wyłącz z księgi'} disabled={!!busy}
                                    onClick={() => post('override', { source_key: r.key, excluded: !r.excluded, ryczalt_rate: r.rate }, r.excluded ? 'Zapis przywrócony' : 'Zapis wyłączony z księgi')}>
                                    {r.excluded ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                                  </Button>
                                )}
                              </TableCell>
                            )}
                          </TableRow>
                        ))}
                      </TableBody>
                      <TableFooter>
                        <TableRow className="font-semibold">
                          <TableCell colSpan={ryczalt ? 4 : 5}>Razem {periodLabel(year, fromM, toM)}</TableCell>
                          {ryczalt ? (
                            <>
                              <TableCell className="text-right tabular-nums">{pln(sums.k7 + sums.k8)}</TableCell>
                              <TableCell />
                            </>
                          ) : (
                            <>
                              <TableCell className="text-right tabular-nums">{pln(sums.k7)}</TableCell>
                              <TableCell className="text-right tabular-nums">{pln(sums.k8)}</TableCell>
                              <TableCell className="text-right tabular-nums">{pln(sums.k10)}</TableCell>
                              <TableCell className="text-right tabular-nums">{pln(sums.k11)}</TableCell>
                              <TableCell className="text-right tabular-nums">{pln(sums.k12)}</TableCell>
                              <TableCell className="text-right tabular-nums">{pln(sums.k13)}</TableCell>
                              <TableCell className="text-right tabular-nums">{pln(sums.k16)}</TableCell>
                            </>
                          )}
                          <TableCell colSpan={2} className="print:hidden" />
                        </TableRow>
                      </TableFooter>
                    </Table>
                  </div>
                </CardContent>
              </Card>)}

              {!ryczalt && view === 'rows' && (
                <Card className="print:hidden">
                  <CardHeader><CardTitle className="text-base">Podsumowanie miesięcy</CardTitle></CardHeader>
                  <CardContent className="overflow-x-auto p-0">
                    <Table className="text-xs">
                      <TableHeader>
                        <TableRow>
                          <TableHead>Miesiąc</TableHead>
                          <TableHead className="text-right">9 Przychód</TableHead>
                          <TableHead className="text-right">10+11 Towary</TableHead>
                          <TableHead className="text-right">14 Wydatki</TableHead>
                          <TableHead className="text-right">Dochód</TableHead>
                          <TableHead className="text-right">Przychód od pocz. roku</TableHead>
                          <TableHead className="text-right">Koszty od pocz. roku</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {(() => {
                          let rc = 0
                          let cc = 0
                          return data.months.map(m => {
                            rc += m.revenue
                            cc += m.costs
                            return (
                              <TableRow key={m.month}>
                                <TableCell>{MONTHS[m.month - 1]}</TableCell>
                                <TableCell className="text-right tabular-nums">{pln(m.k9)}</TableCell>
                                <TableCell className="text-right tabular-nums">{pln(m.k10 + m.k11)}</TableCell>
                                <TableCell className="text-right tabular-nums">{pln(m.k14)}</TableCell>
                                <TableCell className="text-right tabular-nums">{pln(m.revenue - m.costs)}</TableCell>
                                <TableCell className="text-right tabular-nums">{pln(rc)}</TableCell>
                                <TableCell className="text-right tabular-nums">{pln(cc)}</TableCell>
                              </TableRow>
                            )
                          })
                        })()}
                      </TableBody>
                    </Table>
                  </CardContent>
                </Card>
              )}
            </TabsContent>

            <TabsContent value="pit" className="space-y-4">
              {pit?.formNote ? (
                <Card><CardContent className="p-4 text-sm text-muted-foreground">{pit.formNote}</CardContent></Card>
              ) : pit && (
                <>
                  <div className="grid gap-3 sm:grid-cols-4">
                    {[
                      ['Forma', FORM_LABEL[pit.form ?? ''] ?? '—'],
                      ['Przychód w roku', plnz(pit.totals.revenue)],
                      ['Dochód w roku', plnz(pit.totals.income)],
                      ['Zaliczki należne', plnz(pit.totals.advances)],
                    ].map(([l, v]) => (
                      <Card key={l}><CardContent className="p-4"><div className="text-xs text-muted-foreground">{l}</div><div className="text-lg font-semibold tabular-nums">{v}</div></CardContent></Card>
                    ))}
                  </div>
                  <Card>
                    <CardHeader>
                      <CardTitle className="text-base">Zaliczki {data.settings.settlement_period === 'quarterly' ? 'kwartalne' : 'miesięczne'} narastająco</CardTitle>
                      <CardDescription>
                        {pit.form === 'skala' && 'Skala: 12% do 120 000 zł i 32% nadwyżki, minus kwota zmniejszająca 3600 zł. Od dochodu odliczone składki społeczne.'}
                        {pit.form === 'liniowy' && 'Liniowy 19%. Od dochodu odliczone składki społeczne i składka zdrowotna do rocznego limitu.'}
                        {pit.form === 'ryczalt' && 'Ryczałt wg stawek z ewidencji. Od przychodu odliczone składki społeczne i 50% składki zdrowotnej.'}
                        {' '}Zaliczka = podatek od początku roku minus zaliczki za poprzednie okresy. Termin: 20. dnia następnego miesiąca.
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="overflow-x-auto p-0">
                      <Table className="text-xs">
                        <TableHeader>
                          <TableRow>
                            <TableHead>Okres</TableHead>
                            <TableHead className="text-right">Przychód</TableHead>
                            {pit.form !== 'ryczalt' && <TableHead className="text-right">Dochód</TableHead>}
                            <TableHead className="text-right">Składki społ.</TableHead>
                            <TableHead className="text-right">Zdrowotna odlicz.</TableHead>
                            {pit.form !== 'ryczalt' && <TableHead className="text-right">Strata</TableHead>}
                            <TableHead className="text-right">Podstawa</TableHead>
                            <TableHead className="text-right">Podatek</TableHead>
                            <TableHead className="text-right">Wpłacono wcześniej</TableHead>
                            <TableHead className="text-right">Zaliczka</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {pit.periods.map(p => (
                            <TableRow key={p.month}>
                              <TableCell>{data.settings.settlement_period === 'quarterly' ? `${p.month / 3} kwartał` : MONTHS[p.month - 1]}</TableCell>
                              <TableCell className="text-right tabular-nums">{pln(p.revenueCum)}</TableCell>
                              {pit.form !== 'ryczalt' && <TableCell className="text-right tabular-nums">{pln(p.incomeCum)}</TableCell>}
                              <TableCell className="text-right tabular-nums">{pln(p.socialCum)}</TableCell>
                              <TableCell className="text-right tabular-nums">{pln(p.healthDeductCum)}</TableCell>
                              {pit.form !== 'ryczalt' && <TableCell className="text-right tabular-nums">{pln(p.lossUsed)}</TableCell>}
                              <TableCell className="text-right tabular-nums">{p.baseCum.toLocaleString('pl-PL')}</TableCell>
                              <TableCell className="text-right tabular-nums">{p.taxCum.toLocaleString('pl-PL')}</TableCell>
                              <TableCell className="text-right tabular-nums">{p.paidBefore.toLocaleString('pl-PL')}</TableCell>
                              <TableCell className="text-right font-semibold tabular-nums">{p.advance.toLocaleString('pl-PL')} грн</TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </CardContent>
                  </Card>
                  <Card>
                    <CardHeader>
                      <CardTitle className="text-base">Składki właściciela</CardTitle>
                      <CardDescription>Wariant ZUS: {ZUS_VARIANT_LABELS[data.settings.zus_variant as keyof typeof ZUS_VARIANT_LABELS] ?? data.settings.zus_variant}. Składka zdrowotna liczona od dochodu z poprzedniego miesiąca (ryczałt: wg przychodu od początku roku).</CardDescription>
                    </CardHeader>
                    <CardContent className="overflow-x-auto p-0">
                      <Table className="text-xs">
                        <TableHeader>
                          <TableRow>
                            <TableHead>Miesiąc</TableHead>
                            <TableHead className="text-right">Dochód</TableHead>
                            <TableHead className="text-right">Społeczne</TableHead>
                            <TableHead className="text-right">Zdrowotna</TableHead>
                            <TableHead>Uwagi</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {pit.months.map(m => (
                            <TableRow key={m.month}>
                              <TableCell>{MONTHS[m.month - 1]}</TableCell>
                              <TableCell className="text-right tabular-nums">{pln(m.income)}</TableCell>
                              <TableCell className="text-right tabular-nums">{pln(m.social)}</TableCell>
                              <TableCell className="text-right tabular-nums">{pln(m.health)}</TableCell>
                              <TableCell className="text-muted-foreground">{m.healthNote}</TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </CardContent>
                  </Card>
                </>
              )}
            </TabsContent>

            <TabsContent value="settings" className="space-y-4">
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Ustawienia PIT na {year} rok</CardTitle>
                  <CardDescription>Forma opodatkowania pochodzi z karty firmy. Tu ustawiasz składki właściciela, okres zaliczek i dane do plików JPK.</CardDescription>
                </CardHeader>
                <CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  <div className="space-y-1">
                    <Label>Wariant ZUS właściciela</Label>
                    <select className={selectCls} value={String(settings.zus_variant ?? 'duzy')} onChange={e => setS('zus_variant', e.target.value)}>
                      {Object.entries(ZUS_VARIANT_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <Label>Własna podstawa ZUS (np. mały ZUS plus)</Label>
                    <Input value={String(settings.zus_base_override ?? '')} onChange={e => setS('zus_base_override', e.target.value)} placeholder="wg wariantu" />
                  </div>
                  <div className="space-y-1">
                    <Label>Stopa wypadkowa %</Label>
                    <Input value={String(settings.zus_accident_rate ?? '')} onChange={e => setS('zus_accident_rate', e.target.value)} placeholder="1,67" />
                  </div>
                  <label className="flex items-center gap-2 text-sm"><Switch checked={!!settings.zus_sickness} onCheckedChange={v => setS('zus_sickness', v)} /> Dobrowolne chorobowe</label>
                  <label className="flex items-center gap-2 text-sm"><Switch checked={settings.zus_deduct !== false} onCheckedChange={v => setS('zus_deduct', v)} /> Odliczaj składki społeczne w PIT</label>
                  <label className="flex items-center gap-2 text-sm"><Switch checked={!!settings.kasowy_pit} onCheckedChange={v => setS('kasowy_pit', v)} /> Kasowy PIT (mały podatnik)</label>
                  <div className="space-y-1">
                    <Label>Zaliczki</Label>
                    <select className={selectCls} value={String(settings.settlement_period ?? 'monthly')} onChange={e => setS('settlement_period', e.target.value)}>
                      <option value="monthly">Miesięczne</option>
                      <option value="quarterly">Kwartalne</option>
                    </select>
                  </div>
                  <div className="space-y-1">
                    <Label>Udział w dochodzie % (spółka cywilna)</Label>
                    <Input value={String(settings.income_share ?? '100')} onChange={e => setS('income_share', e.target.value)} />
                  </div>
                  <div className="space-y-1">
                    <Label>Strata z lat ubiegłych do odliczenia w roku</Label>
                    <Input value={String(settings.loss_deduction ?? '')} onChange={e => setS('loss_deduction', e.target.value)} placeholder="0" />
                  </div>
                  {ryczalt && (
                    <div className="space-y-1">
                      <Label>Domyślna stawka ryczałtu %</Label>
                      <select className={selectCls} value={String(settings.ryczalt_default_rate ?? '')} onChange={e => setS('ryczalt_default_rate', e.target.value)}>
                        <option value="">z karty firmy</option>
                        {RYCZALT_RATES.map(x => <option key={x} value={String(x)}>{String(x).replace('.', ',')}%</option>)}
                      </select>
                    </div>
                  )}
                  {!ryczalt && (
                    <>
                      <div className="space-y-1">
                        <Label>Spis z natury na początek roku</Label>
                        <Input value={String(settings.inventory_start ?? '')} onChange={e => setS('inventory_start', e.target.value)} placeholder="0,00" />
                      </div>
                      <div className="space-y-1">
                        <Label>Spis z natury na koniec roku</Label>
                        <Input value={String(settings.inventory_end ?? '')} onChange={e => setS('inventory_end', e.target.value)} placeholder="0,00" />
                      </div>
                    </>
                  )}
                  <div className="space-y-1">
                    <Label>Imię właściciela (JPK)</Label>
                    <Input value={String(settings.owner_first_name ?? '')} onChange={e => setS('owner_first_name', e.target.value)} />
                  </div>
                  <div className="space-y-1">
                    <Label>Nazwisko właściciela (JPK)</Label>
                    <Input value={String(settings.owner_last_name ?? '')} onChange={e => setS('owner_last_name', e.target.value)} />
                  </div>
                  <div className="space-y-1">
                    <Label>Data urodzenia (JPK)</Label>
                    <Input type="date" value={String(settings.owner_birth_date ?? '')} onChange={e => setS('owner_birth_date', e.target.value)} />
                  </div>
                  <div className="space-y-1">
                    <Label>Kod urzędu skarbowego</Label>
                    <Input value={String(settings.tax_office_code ?? '')} onChange={e => setS('tax_office_code', e.target.value)} placeholder="np. 1471" maxLength={4} />
                  </div>
                </CardContent>
                {data.canEdit && (
                  <CardContent className="pt-0">
                    <Button onClick={() => post('settings', { settings }, 'Ustawienia zapisane')} disabled={!!busy}>
                      {busy === 'settings' ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />} Zapisz ustawienia
                    </Button>
                  </CardContent>
                )}
              </Card>

              {!ryczalt && (
                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">Spisy z natury w ciągu roku</CardTitle>
                    <CardDescription>Np. przy zmianie wspólnika albo zakończeniu działalności. Trafiają do JPK_PKPIR.</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    {data.inventories.map(i => (
                      <div key={i.id} className="flex items-center justify-between rounded border p-2 text-sm">
                        <span>{i.inventory_date}: {plnz(i.amount)} {i.note && <span className="text-muted-foreground">({i.note})</span>}</span>
                        {data.canEdit && <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => post('delete_inventory', { id: i.id }, 'Spis usunięty')}><Trash2 className="h-3.5 w-3.5" /></Button>}
                      </div>
                    ))}
                    {data.canEdit && (
                      <div className="flex flex-wrap items-end gap-2">
                        <Input type="date" className="w-40" value={inv.inventory_date} onChange={e => setInv(s => ({ ...s, inventory_date: e.target.value }))} />
                        <Input className="w-32" placeholder="Wartość" value={inv.amount} onChange={e => setInv(s => ({ ...s, amount: e.target.value }))} />
                        <Input className="w-56" placeholder="Uwagi" value={inv.note} onChange={e => setInv(s => ({ ...s, note: e.target.value }))} />
                        <Button variant="outline" onClick={async () => { if (await post('add_inventory', inv, 'Spis dodany')) setInv({ inventory_date: '', amount: '', note: '' }) }}>Dodaj spis</Button>
                      </div>
                    )}
                  </CardContent>
                </Card>
              )}
            </TabsContent>
          </Tabs>
        </>
      )}

      <Dialog open={entryOpen} onOpenChange={setEntryOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Zapis ręczny</DialogTitle>
            <DialogDescription>Np. wynagrodzenie spoza list płac, ZUS pracowników, różnice remanentowe, przychód bez faktury.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1"><Label>Data zdarzenia</Label><Input type="date" value={entry.entry_date} onChange={e => setE('entry_date', e.target.value)} /></div>
            <div className="space-y-1"><Label>Nr dowodu</Label><Input value={entry.doc_number} onChange={e => setE('doc_number', e.target.value)} /></div>
            <div className="space-y-1"><Label>Kontrahent</Label><Input value={entry.counterparty_name} onChange={e => setE('counterparty_name', e.target.value)} /></div>
            <div className="space-y-1"><Label>NIP kontrahenta</Label><Input value={entry.counterparty_nip} onChange={e => setE('counterparty_nip', e.target.value)} /></div>
            <div className="space-y-1 sm:col-span-2"><Label>Adres kontrahenta</Label><Input value={entry.counterparty_address} onChange={e => setE('counterparty_address', e.target.value)} /></div>
            <div className="space-y-1 sm:col-span-2"><Label>Opis zdarzenia</Label><Input value={entry.description} onChange={e => setE('description', e.target.value)} /></div>
            {ryczalt ? (
              <>
                <div className="space-y-1"><Label>Przychód</Label><Input value={entry.k7} onChange={e => setE('k7', e.target.value)} /></div>
                <div className="space-y-1">
                  <Label>Stawka ryczałtu</Label>
                  <select className={selectCls} value={entry.ryczalt_rate} onChange={e => setE('ryczalt_rate', e.target.value)}>
                    <option value="">domyślna</option>
                    {RYCZALT_RATES.map(x => <option key={x} value={String(x)}>{String(x).replace('.', ',')}%</option>)}
                  </select>
                </div>
              </>
            ) : (
              ([['k7', '7 Sprzedaż'], ['k8', '8 Pozostałe przychody'], ['k10', '10 Zakup towarów i materiałów'], ['k11', '11 Koszty uboczne zakupu'], ['k12', '12 Wynagrodzenia'], ['k13', '13 Pozostałe wydatki'], ['k15', '15 (pole wolne)'], ['k16', '16 Koszty B+R']] as const).map(([k, l]) => (
                <div key={k} className="space-y-1"><Label>{l}</Label><Input value={entry[k]} onChange={e => setE(k, e.target.value)} placeholder="0,00" /></div>
              ))
            )}
            <div className="space-y-1 sm:col-span-2"><Label>Uwagi</Label><Input value={entry.notes} onChange={e => setE('notes', e.target.value)} /></div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEntryOpen(false)}>Anuluj</Button>
            <Button disabled={!!busy} onClick={async () => {
              const payload = { ...entry, ...(entry.k16 && num(entry.k16) ? { k16_desc: entry.k16_desc || 'Koszty B+R' } : {}) }
              if (await post('add_entry', { entry: payload }, 'Zapis dodany')) setEntryOpen(false)
            }}>
              {busy === 'add_entry' ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Plus className="mr-2 h-4 w-4" />} Dodaj
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

/** Ewidencja / KPiR jako same sumy miesięcy w wybranym okresie (do druku i podglądu). */
function MonthSums({ ryczalt, months, label }: { ryczalt: boolean; months: KpirMonthSum[]; label: string }) {
  const rates = [...new Set(months.flatMap(m => Object.keys(m.byRate)))].sort((a, b) => Number(b) - Number(a))
  const total = (f: (m: KpirMonthSum) => number) => months.reduce((t, m) => t + f(m), 0)
  const rate = (r: string) => `${r.replace('.', ',')}%`
  return (
    <Card>
      <CardContent className="overflow-x-auto p-0">
        <Table className="text-xs">
          <TableHeader>
            <TableRow>
              <TableHead>Miesiąc</TableHead>
              {ryczalt ? (
                <>
                  {rates.map(r => <TableHead key={r} className="text-right">Przychód {rate(r)}</TableHead>)}
                  <TableHead className="text-right">Przychód razem</TableHead>
                </>
              ) : (
                <>
                  <TableHead className="text-right">7 Sprzedaż</TableHead>
                  <TableHead className="text-right">8 Pozost.</TableHead>
                  <TableHead className="text-right">9 Przychód</TableHead>
                  <TableHead className="text-right">10+11 Towary</TableHead>
                  <TableHead className="text-right">12 Wynagr.</TableHead>
                  <TableHead className="text-right">13 Pozost.</TableHead>
                  <TableHead className="text-right">14 Wydatki</TableHead>
                  <TableHead className="text-right">Dochód</TableHead>
                </>
              )}
            </TableRow>
          </TableHeader>
          <TableBody>
            {months.map(m => (
              <TableRow key={m.month}>
                <TableCell>{MONTHS[m.month - 1]}</TableCell>
                {ryczalt ? (
                  <>
                    {rates.map(r => <TableCell key={r} className="text-right tabular-nums">{pln(m.byRate[r])}</TableCell>)}
                    <TableCell className="text-right font-medium tabular-nums">{pln(m.k7 + m.k8)}</TableCell>
                  </>
                ) : (
                  <>
                    <TableCell className="text-right tabular-nums">{pln(m.k7)}</TableCell>
                    <TableCell className="text-right tabular-nums">{pln(m.k8)}</TableCell>
                    <TableCell className="text-right tabular-nums">{pln(m.k9)}</TableCell>
                    <TableCell className="text-right tabular-nums">{pln(m.k10 + m.k11)}</TableCell>
                    <TableCell className="text-right tabular-nums">{pln(m.k12)}</TableCell>
                    <TableCell className="text-right tabular-nums">{pln(m.k13)}</TableCell>
                    <TableCell className="text-right tabular-nums">{pln(m.k14)}</TableCell>
                    <TableCell className="text-right tabular-nums">{pln(m.revenue - m.costs)}</TableCell>
                  </>
                )}
              </TableRow>
            ))}
          </TableBody>
          <TableFooter>
            <TableRow className="font-semibold">
              <TableCell>Razem {label}</TableCell>
              {ryczalt ? (
                <>
                  {rates.map(r => <TableCell key={r} className="text-right tabular-nums">{pln(total(m => m.byRate[r] ?? 0))}</TableCell>)}
                  <TableCell className="text-right tabular-nums">{pln(total(m => m.k7 + m.k8))}</TableCell>
                </>
              ) : (
                <>
                  <TableCell className="text-right tabular-nums">{pln(total(m => m.k7))}</TableCell>
                  <TableCell className="text-right tabular-nums">{pln(total(m => m.k8))}</TableCell>
                  <TableCell className="text-right tabular-nums">{pln(total(m => m.k9))}</TableCell>
                  <TableCell className="text-right tabular-nums">{pln(total(m => m.k10 + m.k11))}</TableCell>
                  <TableCell className="text-right tabular-nums">{pln(total(m => m.k12))}</TableCell>
                  <TableCell className="text-right tabular-nums">{pln(total(m => m.k13))}</TableCell>
                  <TableCell className="text-right tabular-nums">{pln(total(m => m.k14))}</TableCell>
                  <TableCell className="text-right tabular-nums">{pln(total(m => m.revenue - m.costs))}</TableCell>
                </>
              )}
            </TableRow>
          </TableFooter>
        </Table>
      </CardContent>
    </Card>
  )
}

/** Przychód (kol. 7+8) wg kontrahenta, z rozbiciem na miesiące okresu. Klik w nazwę → zapisy tego kontrahenta. */
function ContractorSums({ groups, from, to, label, onPick }: { groups: ContractorRevenue[]; from: number; to: number; label: string; onPick: (key: string) => void }) {
  const months = Array.from({ length: to - from + 1 }, (_, i) => from + i)
  const showMonths = months.length > 1
  const total = groups.reduce((t, g) => t + g.total, 0)
  if (!groups.length) {
    return <Card><CardContent className="p-6 text-sm text-muted-foreground">Brak przychodów w okresie {label}.</CardContent></Card>
  }
  return (
    <Card>
      <CardContent className="overflow-x-auto p-0">
        <Table className="text-xs">
          <TableHeader>
            <TableRow>
              <TableHead>Kontrahent</TableHead>
              <TableHead className="text-right">Faktur</TableHead>
              {showMonths && months.map(m => <TableHead key={m} className="text-right">{MONTHS[m - 1].slice(0, 3)}</TableHead>)}
              <TableHead className="text-right">Razem</TableHead>
              <TableHead className="text-right">Udział</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {groups.map(g => (
              <TableRow key={g.key}>
                <TableCell>
                  <button type="button" className="text-left font-medium text-primary hover:underline print:text-foreground" onClick={() => onPick(g.key)} title="Pokaż zapisy tego kontrahenta">
                    {g.name}
                  </button>
                  {g.nip && <div className="text-[11px] text-muted-foreground">NIP {g.nip}</div>}
                </TableCell>
                <TableCell className="text-right tabular-nums">{g.count}</TableCell>
                {showMonths && months.map(m => <TableCell key={m} className="text-right tabular-nums">{pln(g.months[m])}</TableCell>)}
                <TableCell className="text-right font-medium tabular-nums">{pln(g.total)}</TableCell>
                <TableCell className="text-right tabular-nums text-muted-foreground">{total ? `${((g.total / total) * 100).toFixed(1).replace('.', ',')}%` : ''}</TableCell>
              </TableRow>
            ))}
          </TableBody>
          {groups.length > 1 && (
            <TableFooter>
              <TableRow className="font-semibold">
                <TableCell>Razem {label}</TableCell>
                <TableCell className="text-right tabular-nums">{groups.reduce((t, g) => t + g.count, 0)}</TableCell>
                {showMonths && months.map(m => <TableCell key={m} className="text-right tabular-nums">{pln(groups.reduce((t, g) => t + (g.months[m] ?? 0), 0))}</TableCell>)}
                <TableCell className="text-right tabular-nums">{pln(total)}</TableCell>
                <TableCell />
              </TableRow>
            </TableFooter>
          )}
        </Table>
      </CardContent>
    </Card>
  )
}
