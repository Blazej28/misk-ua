'use client'

import { Fragment, useCallback, useEffect, useMemo, useState } from 'react'
import { AlertTriangle, BookCopy, CheckCheck, ChevronDown, ChevronRight, Loader2, Lock, LockOpen, Plus, Printer, RefreshCw, Trash2, Wand2 } from 'lucide-react'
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
import type { GlAccountRow, LedgerLine, TurnoverRow } from '@/lib/gl/ledger'
import { InfoTip } from '@/components/personal/info-tip'
import { KsefDiffPanel } from '@/components/ksiegowosc/ksef-diff-panel'

interface Line { id?: string; account_number: string; side: 'Wn' | 'Ma'; amount: number | string; description?: string | null; counterparty_nip?: string | null; counterparty_name?: string | null; settlement_doc?: string | null }
interface Entry { id: string; entry_no: number | null; journal: string; doc_number: string; doc_date: string; booking_date: string; description: string; counterparty_name: string | null; status: 'buffer' | 'posted'; source_key: string | null; gl_lines: Line[] }

const MONTHS = ['Styczeń', 'Luty', 'Marzec', 'Kwiecień', 'Maj', 'Czerwiec', 'Lipiec', 'Sierpień', 'Wrzesień', 'Październik', 'Listopad', 'Grudzień']
const JOURNALS: Record<string, string> = { BO: 'Bilans otwarcia', SPR: 'Sprzedaż', ZAK: 'Zakupy', BANK: 'Bank', KAS: 'Kasa', PLA: 'Płace', AM: 'Amortyzacja', PK: 'Polecenie księgowania', ZAM: 'Zamknięcie roku' }
const pln = (v: number) => (v ? v.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '')
const selectCls = 'h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm shadow-xs'
const today = () => new Date().toISOString().slice(0, 10)

export default function GeneralLedgerPage() {
  const { activeCompany } = useApp()
  const [year, setYear] = useState(() => new Date().getFullYear())
  const [month, setMonth] = useState(() => new Date().getMonth() + 1)
  const [tab, setTab] = useState('journal')
  const [ready, setReady] = useState(true)
  const [canEdit, setCanEdit] = useState(false)
  const [accounts, setAccounts] = useState<GlAccountRow[]>([])
  const [entries, setEntries] = useState<Entry[]>([])
  const [fiscal, setFiscal] = useState<{ status: string } | null>(null)
  const [rows, setRows] = useState<TurnoverRow[]>([])
  const [ledger, setLedger] = useState<LedgerLine[]>([])
  const [account, setAccount] = useState('130')
  const [buffer, setBuffer] = useState(false)
  const [analytic, setAnalytic] = useState(false)
  const [statusFilter, setStatusFilter] = useState<'all' | 'buffer' | 'posted'>('all')
  const [open, setOpen] = useState<Record<string, boolean>>({})
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [pk, setPk] = useState<{ id?: string; journal: string; doc_number: string; doc_date: string; booking_date: string; description: string; lines: Line[] } | null>(null)
  const [newAcc, setNewAcc] = useState({ number: '', name: '' })
  const cid = activeCompany?.id

  const get = useCallback(async (view: string, extra = '') => {
    const res = await fetch(`/api/ksiegowosc?company_id=${cid}&year=${year}&view=${view}${extra}`, { cache: 'no-store' })
    const json = await res.json()
    if (!res.ok) throw new Error(json.error || 'Nie udało się wczytać')
    setReady(json.ready)
    setCanEdit(json.canEdit)
    if (json.accounts) setAccounts(json.accounts)
    return json
  }, [cid, year])

  const load = useCallback(async () => {
    if (!cid) return
    setLoading(true)
    try {
      if (tab === 'journal') {
        const j = await get('journal', `&month=${month}${statusFilter !== 'all' ? `&status=${statusFilter}` : ''}`)
        setEntries(j.entries ?? [])
        setFiscal(j.fiscalYear ?? null)
      } else if (tab === 'accounts') await get('accounts')
      else if (tab === 'turnover') setRows((await get('turnover', `&month=${month}&buffer=${buffer ? 1 : 0}&level=${analytic ? 'analytic' : 'synthetic'}`)).rows ?? [])
      else if (tab === 'ledger') setLedger((await get('ledger', `&account=${encodeURIComponent(account)}&buffer=${buffer ? 1 : 0}`)).lines ?? [])
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [cid, tab, month, statusFilter, buffer, analytic, account, get])
  useEffect(() => {
    load()
  }, [load])

  const post = async (action: string, payload: Record<string, unknown>, ok: (j: Record<string, unknown>) => string) => {
    if (!cid) return false
    setBusy(action)
    try {
      const res = await fetch('/api/ksiegowosc', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ company_id: cid, action, ...payload }) })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Nie udało się')
      toast.success(ok(json))
      await load()
      return true
    } catch (e) {
      toast.error((e as Error).message)
      return false
    } finally {
      setBusy(null)
    }
  }

  const ym = `${year}-${String(month).padStart(2, '0')}`
  const pkBalance = useMemo(() => {
    if (!pk) return 0
    const v = (l: Line) => Number(String(l.amount).replace(',', '.')) || 0
    return Math.round((pk.lines.filter(l => l.side === 'Wn').reduce((s, l) => s + v(l), 0) - pk.lines.filter(l => l.side === 'Ma').reduce((s, l) => s + v(l), 0)) * 100) / 100
  }, [pk])
  const bufferCount = entries.filter(e => e.status === 'buffer').length

  if (!activeCompany) return <div className="flex h-[50vh] items-center justify-center text-muted-foreground">Wybierz spółkę u góry.</div>

  let running = 0
  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between print:hidden">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight"><BookCopy className="h-6 w-6 text-primary" /> Pełna księgowość <InfoTip icon="help" label="Co tu widać?">Plan kont, dziennik z dekretacją automatyczną, obroty i salda, księga główna. <a href="/ksiegowosc/rozrachunki" className="text-primary underline">Rozrachunki →</a></InfoTip></h1>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <div className="space-y-1"><Label className="text-xs">Rok</Label><Input type="number" className="w-24" value={year} onChange={e => setYear(Number(e.target.value) || year)} /></div>
          <div className="space-y-1"><Label className="text-xs">Miesiąc</Label><select className={selectCls + ' w-36'} value={month} onChange={e => setMonth(Number(e.target.value))}>{MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</select></div>
          <Button variant="outline" size="icon" onClick={load} disabled={loading}><RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /></Button>
          <Button variant="outline" onClick={() => window.print()}><Printer className="mr-2 h-4 w-4" /> Drukuj</Button>
        </div>
      </div>

      {!ready && (
        <Card className="border-amber-500/40"><CardContent className="flex gap-2 p-4 text-sm"><AlertTriangle className="h-4 w-4 text-amber-600" /> Pełna księgowość zacznie działać po uruchomieniu skryptu SQL 044-pelna-ksiegowosc.sql.</CardContent></Card>
      )}
      {ready && accounts.length === 0 && !loading && (
        <Card>
          <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
            Firma nie ma jeszcze planu kont. Wczytaj wzorcowy plan kont dla spółek (układ rodzajowy, bilans i RZiS porównawczy), potem dodaj analityki.
            {canEdit && <Button onClick={() => post('init_chart', {}, () => 'Plan kont wczytany')} disabled={!!busy}>Wczytaj wzorcowy plan kont</Button>}
          </CardContent>
        </Card>
      )}

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="print:hidden">
          <TabsTrigger value="journal">Dziennik</TabsTrigger>
          <TabsTrigger value="turnover">Obroty i salda</TabsTrigger>
          <TabsTrigger value="ledger">Konto</TabsTrigger>
          <TabsTrigger value="accounts">Plan kont</TabsTrigger>
          <TabsTrigger value="ksef">Różnice z KSeF</TabsTrigger>
        </TabsList>

        <TabsContent value="journal" className="space-y-4">
          <div className="flex flex-wrap items-center gap-2 print:hidden">
            {canEdit && (
              <>
                <Button size="sm" onClick={() => post('generate', { month: ym }, j => `Dodano do bufora: ${j.added} dowodów${j.skipped ? `, pominięto już zadekretowane: ${j.skipped}` : ''}`)} disabled={!!busy || fiscal?.status === 'closed'}>
                  {busy === 'generate' ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Wand2 className="mr-2 h-4 w-4" />} Dekretuj dokumenty z {MONTHS[month - 1].toLowerCase()}
                </Button>
                <Button size="sm" variant="outline" onClick={() => setPk({ journal: 'PK', doc_number: `PK/${String(month).padStart(2, '0')}/${year}`, doc_date: today(), booking_date: `${ym}-${String(new Date(Date.UTC(year, month, 0)).getUTCDate()).padStart(2, '0')}`, description: '', lines: [{ account_number: '', side: 'Wn', amount: '' }, { account_number: '', side: 'Ma', amount: '' }] })}>
                  <Plus className="mr-2 h-4 w-4" /> Dowód PK
                </Button>
                <Button size="sm" variant="outline" onClick={() => confirm(`Zaksięgować wszystkie dowody z bufora za ${MONTHS[month - 1].toLowerCase()}? Po zaksięgowaniu dowodu nie można zmienić.`) && post('post', { month: ym }, j => `Zaksięgowano: ${j.posted}`)} disabled={!!busy || !bufferCount}>
                  <CheckCheck className="mr-2 h-4 w-4" /> Zaksięguj bufor ({bufferCount})
                </Button>
                {fiscal?.status === 'closed' ? (
                  <Button size="sm" variant="ghost" onClick={() => post('reopen_year', { year }, () => 'Rok otwarty')}><LockOpen className="mr-2 h-4 w-4" /> Otwórz rok {year}</Button>
                ) : (
                  <Button size="sm" variant="ghost" onClick={() => confirm(`Zamknąć rok obrotowy ${year}? Nie będzie można księgować w tym roku.`) && post('close_year', { year }, () => 'Rok zamknięty')}><Lock className="mr-2 h-4 w-4" /> Zamknij rok {year}</Button>
                )}
              </>
            )}
            <select className="ml-auto h-8 rounded border bg-transparent px-2 text-xs" value={statusFilter} onChange={e => setStatusFilter(e.target.value as typeof statusFilter)}>
              <option value="all">Bufor i zaksięgowane</option>
              <option value="buffer">Tylko bufor</option>
              <option value="posted">Tylko zaksięgowane</option>
            </select>
          </div>
          <Card>
            <CardContent className="overflow-x-auto p-0">
              <Table className="text-xs">
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-6" />
                    <TableHead>Poz.</TableHead>
                    <TableHead>Data</TableHead>
                    <TableHead>Dziennik</TableHead>
                    <TableHead>Dowód</TableHead>
                    <TableHead>Opis</TableHead>
                    <TableHead className="text-right">Kwota</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="print:hidden" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {entries.length === 0 && <TableRow><TableCell colSpan={9} className="py-8 text-center text-muted-foreground">Brak dowodów w tym miesiącu</TableCell></TableRow>}
                  {entries.map(e => {
                    const total = e.gl_lines.filter(l => l.side === 'Wn').reduce((s, l) => s + Number(l.amount), 0)
                    const isOpen = open[e.id]
                    return (
                      <Fragment key={e.id}>
                        <TableRow className="cursor-pointer" onClick={() => setOpen(o => ({ ...o, [e.id]: !o[e.id] }))}>
                          <TableCell>{isOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}</TableCell>
                          <TableCell>{e.entry_no ?? '—'}</TableCell>
                          <TableCell className="whitespace-nowrap">{e.booking_date}</TableCell>
                          <TableCell title={JOURNALS[e.journal]}>{e.journal}</TableCell>
                          <TableCell>{e.doc_number}</TableCell>
                          <TableCell>{e.description}{e.counterparty_name && <span className="text-muted-foreground"> · {e.counterparty_name}</span>}</TableCell>
                          <TableCell className="text-right tabular-nums">{pln(total)}</TableCell>
                          <TableCell><Badge variant={e.status === 'posted' ? 'default' : 'outline'}>{e.status === 'posted' ? 'Zaksięgowany' : 'Bufor'}</Badge></TableCell>
                          <TableCell className="whitespace-nowrap print:hidden" onClick={ev => ev.stopPropagation()}>
                            {canEdit && e.status === 'buffer' && (
                              <>
                                <Button size="icon" variant="ghost" className="h-7 w-7" title="Zaksięguj" onClick={() => post('post', { ids: [e.id] }, () => 'Zaksięgowano')}><CheckCheck className="h-3.5 w-3.5" /></Button>
                                {!e.source_key && <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => setPk({ id: e.id, journal: e.journal, doc_number: e.doc_number, doc_date: e.doc_date, booking_date: e.booking_date, description: e.description, lines: e.gl_lines.map(l => ({ ...l, amount: String(l.amount) })) })}>Edytuj</Button>}
                                <Button size="icon" variant="ghost" className="h-7 w-7" title="Usuń z bufora" onClick={() => post('delete_entry', { id: e.id }, () => 'Usunięto z bufora')}><Trash2 className="h-3.5 w-3.5" /></Button>
                              </>
                            )}
                          </TableCell>
                        </TableRow>
                        {isOpen && e.gl_lines.map((l, i) => (
                          <TableRow key={e.id + i} className="bg-muted/40">
                            <TableCell />
                            <TableCell colSpan={3} className="text-muted-foreground">{l.side === 'Wn' ? 'Wn' : 'Ma'} {l.account_number}</TableCell>
                            <TableCell>{l.settlement_doc}</TableCell>
                            <TableCell className="text-muted-foreground">{[accounts.find(a => a.number === l.account_number)?.name, l.counterparty_name, l.description].filter(Boolean).join(' · ')}</TableCell>
                            <TableCell className="text-right tabular-nums">{pln(Number(l.amount))}</TableCell>
                            <TableCell colSpan={2} />
                          </TableRow>
                        ))}
                      </Fragment>
                    )
                  })}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="turnover" className="space-y-4">
          <div className="flex flex-wrap gap-4 text-sm print:hidden">
            <label className="flex items-center gap-2"><Switch checked={buffer} onCheckedChange={setBuffer} /> Z buforem</label>
            <label className="flex items-center gap-2"><Switch checked={analytic} onCheckedChange={setAnalytic} /> Konta analityczne</label>
          </div>
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-base">Zestawienie obrotów i sald: {MONTHS[month - 1].toLowerCase()} {year}</CardTitle></CardHeader>
            <CardContent className="overflow-x-auto p-0">
              <Table className="text-xs">
                <TableHeader>
                  <TableRow>
                    <TableHead>Konto</TableHead>
                    <TableHead>Nazwa</TableHead>
                    <TableHead className="text-right">BO Wn</TableHead>
                    <TableHead className="text-right">BO Ma</TableHead>
                    <TableHead className="text-right">Obroty mies. Wn</TableHead>
                    <TableHead className="text-right">Obroty mies. Ma</TableHead>
                    <TableHead className="text-right">Narastająco Wn</TableHead>
                    <TableHead className="text-right">Narastająco Ma</TableHead>
                    <TableHead className="text-right">Saldo Wn</TableHead>
                    <TableHead className="text-right">Saldo Ma</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map(r => (
                    <TableRow key={r.number} className="cursor-pointer" onClick={() => { setAccount(r.number); setTab('ledger') }}>
                      <TableCell className="font-medium">{r.number}</TableCell>
                      <TableCell>{r.name}</TableCell>
                      {(['boWn', 'boMa', 'periodWn', 'periodMa', 'cumWn', 'cumMa', 'saldoWn', 'saldoMa'] as const).map(k => <TableCell key={k} className="text-right tabular-nums">{pln(r[k])}</TableCell>)}
                    </TableRow>
                  ))}
                </TableBody>
                <TableFooter>
                  <TableRow className="font-semibold">
                    <TableCell colSpan={2}>Razem</TableCell>
                    {(['boWn', 'boMa', 'periodWn', 'periodMa', 'cumWn', 'cumMa', 'saldoWn', 'saldoMa'] as const).map(k => <TableCell key={k} className="text-right tabular-nums">{pln(rows.reduce((s, r) => s + r[k], 0))}</TableCell>)}
                  </TableRow>
                </TableFooter>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="ledger" className="space-y-4">
          <div className="flex flex-wrap items-end gap-3 print:hidden">
            <div className="space-y-1">
              <Label className="text-xs">Konto</Label>
              <select className={selectCls + ' w-72'} value={account} onChange={e => setAccount(e.target.value)}>
                {accounts.map(a => <option key={a.number} value={a.number}>{a.number} {a.name}</option>)}
              </select>
            </div>
            <label className="flex items-center gap-2 text-sm"><Switch checked={buffer} onCheckedChange={setBuffer} /> Z buforem</label>
          </div>
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-base">Konto {account} {accounts.find(a => a.number === account)?.name}: {year}</CardTitle></CardHeader>
            <CardContent className="overflow-x-auto p-0">
              <Table className="text-xs">
                <TableHeader>
                  <TableRow>
                    <TableHead>Data</TableHead>
                    <TableHead>Poz.</TableHead>
                    <TableHead>Dowód</TableHead>
                    <TableHead>Opis</TableHead>
                    <TableHead>Kontrahent</TableHead>
                    <TableHead className="text-right">Wn</TableHead>
                    <TableHead className="text-right">Ma</TableHead>
                    <TableHead className="text-right">Saldo</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {ledger.length === 0 && <TableRow><TableCell colSpan={8} className="py-8 text-center text-muted-foreground">Brak zapisów</TableCell></TableRow>}
                  {ledger.map((l, i) => {
                    running += l.side === 'Wn' ? l.amount : -l.amount
                    return (
                      <TableRow key={i} className={l.status === 'buffer' ? 'italic text-muted-foreground' : ''}>
                        <TableCell className="whitespace-nowrap">{l.booking_date}</TableCell>
                        <TableCell>{l.entry_no ?? 'bufor'}</TableCell>
                        <TableCell>{l.doc_number}{l.account_number !== account && <span className="text-muted-foreground"> ({l.account_number})</span>}</TableCell>
                        <TableCell>{l.description}</TableCell>
                        <TableCell>{l.counterparty_name}</TableCell>
                        <TableCell className="text-right tabular-nums">{l.side === 'Wn' ? pln(l.amount) : ''}</TableCell>
                        <TableCell className="text-right tabular-nums">{l.side === 'Ma' ? pln(l.amount) : ''}</TableCell>
                        <TableCell className="text-right tabular-nums">{running >= 0 ? `${pln(running) || '0,00'} Wn` : `${pln(-running)} Ma`}</TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="accounts" className="space-y-4">
          {canEdit && ready && (
            <Card className="print:hidden">
              <CardHeader className="pb-2"><CardTitle className="text-base">Dodaj konto</CardTitle><CardDescription>Analityka (np. 402-1 Usługi IT) dziedziczy pozycję bilansu / RZiS z konta syntetycznego.</CardDescription></CardHeader>
              <CardContent className="flex flex-wrap items-end gap-2">
                <Input className="w-32" placeholder="Numer" value={newAcc.number} onChange={e => setNewAcc(s => ({ ...s, number: e.target.value }))} />
                <Input className="w-72" placeholder="Nazwa" value={newAcc.name} onChange={e => setNewAcc(s => ({ ...s, name: e.target.value }))} />
                <Button onClick={async () => { if (await post('add_account', newAcc, () => 'Konto dodane')) setNewAcc({ number: '', name: '' }) }} disabled={!!busy}>Dodaj</Button>
                {accounts.length > 0 && <Button variant="outline" onClick={() => post('init_chart', {}, () => 'Uzupełniono brakujące konta wzorcowe')}>Uzupełnij wzorcowe</Button>}
              </CardContent>
            </Card>
          )}
          <Card>
            <CardContent className="overflow-x-auto p-0">
              <Table className="text-xs">
                <TableHeader>
                  <TableRow><TableHead>Numer</TableHead><TableHead>Nazwa</TableHead><TableHead>Typ</TableHead><TableHead>Bilans</TableHead><TableHead>RZiS</TableHead><TableHead>Rozrachunkowe</TableHead><TableHead className="print:hidden" /></TableRow>
                </TableHeader>
                <TableBody>
                  {accounts.map(a => (
                    <TableRow key={a.number}>
                      <TableCell className="font-medium">{a.number}</TableCell>
                      <TableCell>{a.name}</TableCell>
                      <TableCell>{a.type}</TableCell>
                      <TableCell>{[a.bs_position, a.bs_position_credit].filter(Boolean).filter((v, i, arr) => arr.indexOf(v) === i).join(' / ')}</TableCell>
                      <TableCell>{a.pl_position}</TableCell>
                      <TableCell>{a.settlement ? 'tak' : ''}</TableCell>
                      <TableCell className="print:hidden">{canEdit && <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => confirm(`Usunąć konto ${a.number}?`) && post('delete_account', { number: a.number }, () => 'Konto usunięte')}><Trash2 className="h-3.5 w-3.5" /></Button>}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="ksef">
          {cid && <KsefDiffPanel companyId={cid} month={ym} monthLabel={`${MONTHS[month - 1].toLowerCase()} ${year}`} />}
        </TabsContent>
      </Tabs>

      <Dialog open={!!pk} onOpenChange={o => !o && setPk(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>{pk?.id ? 'Edytuj dowód' : 'Nowy dowód księgowy'}</DialogTitle>
            <DialogDescription>Dowód trafia do bufora. Suma Wn musi równać się sumie Ma.</DialogDescription>
          </DialogHeader>
          {pk && (
            <div className="space-y-3">
              <div className="grid gap-2 sm:grid-cols-4">
                <div className="space-y-1"><Label className="text-xs">Dziennik</Label><select className={selectCls} value={pk.journal} onChange={e => setPk({ ...pk, journal: e.target.value })}>{Object.entries(JOURNALS).map(([k, l]) => <option key={k} value={k}>{k}: {l}</option>)}</select></div>
                <div className="space-y-1"><Label className="text-xs">Nr dowodu</Label><Input value={pk.doc_number} onChange={e => setPk({ ...pk, doc_number: e.target.value })} /></div>
                <div className="space-y-1"><Label className="text-xs">Data dowodu</Label><Input type="date" value={pk.doc_date} onChange={e => setPk({ ...pk, doc_date: e.target.value })} /></div>
                <div className="space-y-1"><Label className="text-xs">Data księgowania</Label><Input type="date" value={pk.booking_date} onChange={e => setPk({ ...pk, booking_date: e.target.value })} /></div>
                <div className="space-y-1 sm:col-span-4"><Label className="text-xs">Opis</Label><Input value={pk.description} onChange={e => setPk({ ...pk, description: e.target.value })} /></div>
              </div>
              {pk.lines.map((l, i) => {
                const upd = (patch: Partial<Line>) => setPk({ ...pk, lines: pk.lines.map((x, j) => (j === i ? { ...x, ...patch } : x)) })
                return (
                  <div key={i} className="grid items-end gap-2 sm:grid-cols-[80px_1fr_120px_1fr_32px]">
                    <select className={selectCls} value={l.side} onChange={e => upd({ side: e.target.value as 'Wn' | 'Ma' })}><option>Wn</option><option>Ma</option></select>
                    <Input list="gl-accounts" placeholder="Konto" value={l.account_number} onChange={e => upd({ account_number: e.target.value })} />
                    <Input placeholder="Kwota" value={String(l.amount)} onChange={e => upd({ amount: e.target.value })} />
                    <Input placeholder="Kontrahent / opis" value={l.counterparty_name ?? ''} onChange={e => upd({ counterparty_name: e.target.value })} />
                    <Button size="icon" variant="ghost" onClick={() => setPk({ ...pk, lines: pk.lines.filter((_, j) => j !== i) })}><Trash2 className="h-3.5 w-3.5" /></Button>
                  </div>
                )
              })}
              <datalist id="gl-accounts">{accounts.map(a => <option key={a.number} value={a.number}>{a.name}</option>)}</datalist>
              <div className="flex items-center justify-between">
                <Button size="sm" variant="outline" onClick={() => setPk({ ...pk, lines: [...pk.lines, { account_number: '', side: pkBalance > 0 ? 'Ma' : 'Wn', amount: pkBalance ? String(Math.abs(pkBalance)) : '' }] })}><Plus className="mr-1 h-3.5 w-3.5" /> Zapis</Button>
                <span className={`text-sm ${pkBalance ? 'text-destructive' : 'text-muted-foreground'}`}>{pkBalance ? `Różnica Wn − Ma: ${pkBalance.toFixed(2)}` : 'Dowód się bilansuje'}</span>
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setPk(null)}>Anuluj</Button>
            <Button disabled={!!busy || !!pkBalance} onClick={async () => { if (pk && (await post('save_entry', { id: pk.id, entry: pk }, () => 'Dowód zapisany w buforze'))) setPk(null) }}>Zapisz do bufora</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
