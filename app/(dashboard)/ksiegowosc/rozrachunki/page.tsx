'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { AlertTriangle, ArrowLeft, Download, FileText, Gavel, Loader2, Percent, RefreshCw, Scale, ShieldCheck } from 'lucide-react'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Checkbox } from '@/components/ui/checkbox'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { interestRows, type PartySummary, type SettlementItem } from '@/lib/gl/settlements'
import { balanceConfirmationHtml, interestNoteHtml, paymentDemandHtml, type LetterParty } from '@/lib/gl/letters'
import { elixirFile, toCp1250, validateTransfer, type ElixirTransfer } from '@/lib/bank/elixir'
import { InfoTip } from '@/components/personal/info-tip'
import { WHITELIST_LIMIT, type WhitelistStatus } from '@/lib/bank/whitelist'
import { PL_TRANSFERS_ENABLED } from '@/lib/country/ua/pl-only'

const RATE_KEY = 'sk-late-interest-rate'
const pln = (v: number) => v.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const dpl = (iso: string | null | undefined) => (iso ? iso.split('-').reverse().join('.') : '')
const today = () => new Date().toISOString().slice(0, 10)
const selectCls = 'h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm shadow-xs'
const r2 = (n: number) => Math.round(n * 100) / 100

interface Aging { key: string; label: string; receivable: number; payable: number }
interface Data {
  ready: boolean
  canEdit: boolean
  items: SettlementItem[]
  aging: Aging[]
  parties: PartySummary[]
  company: { name: string; nip: string | null; address: string | null; city: string | null; postal_code: string | null } | null
  ownAccounts: { number: string; name: string | null; isDefault: boolean }[]
  supplierAccounts: Record<string, string>
  paidLate: SettlementItem[]
}
type LetterKind = 'confirm' | 'demand' | 'interest'

const openHtml = (html: string) => {
  const w = window.open('', '_blank')
  if (!w) return toast.error('Przeglądarka zablokowała nowe okno — zezwól na wyskakujące okna.')
  w.document.open()
  w.document.write(html)
  w.document.close()
}

export default function SettlementsPage() {
  const { activeCompany } = useApp()
  const cid = activeCompany?.id
  const [date, setDate] = useState(today())
  const [buffer, setBuffer] = useState(false)
  const [data, setData] = useState<Data | null>(null)
  const [loading, setLoading] = useState(false)
  const [tab, setTab] = useState('items')
  const [dir, setDir] = useState<'all' | 'rec' | 'pay'>('all')
  const [overdueOnly, setOverdueOnly] = useState(false)
  const [q, setQ] = useState('')
  const [letter, setLetter] = useState<{ kind: LetterKind; party: PartySummary } | null>(null)
  const [opts, setOpts] = useState({ place: '', number: '', rate: '', days: 7, address: '', final: false, withInterest: true, account: '' })
  const [sel, setSel] = useState<Record<string, boolean>>({})
  const [accEdit, setAccEdit] = useState<Record<string, string>>({})
  const [payDate, setPayDate] = useState(today())
  const [fromAcc, setFromAcc] = useState('')
  const [wl, setWl] = useState<Record<string, { status: WhitelistStatus; requestId: string | null; error?: string; account: string }>>({})
  const [wlChecking, setWlChecking] = useState(false)

  const load = useCallback(async () => {
    if (!cid) return
    setLoading(true)
    try {
      const res = await fetch(`/api/rozrachunki?company_id=${cid}&date=${date}&buffer=${buffer ? 1 : 0}`, { cache: 'no-store' })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Nie udało się wczytać')
      setData(json)
      const def = json.ownAccounts?.find((a: { isDefault: boolean }) => a.isDefault) ?? json.ownAccounts?.[0]
      if (def) setFromAcc(a => a || def.number)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [cid, date, buffer])
  useEffect(() => {
    load()
  }, [load])
  useEffect(() => {
    try {
      const r = localStorage.getItem(RATE_KEY)
      if (r) setOpts(o => ({ ...o, rate: r }))
    } catch {}
  }, [])

  const items = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return (data?.items ?? []).filter(
      i =>
        (dir === 'all' || (dir === 'rec' ? i.direction === 1 : i.direction === -1)) &&
        (!overdueOnly || i.daysOverdue > 0) &&
        (!needle || `${i.name} ${i.nip ?? ''} ${i.doc} ${i.account}`.toLowerCase().includes(needle)),
    )
  }, [data, dir, overdueOnly, q])
  const totals = useMemo(() => ({
    rec: r2(items.filter(i => i.direction === 1).reduce((s, i) => s + i.remaining, 0)),
    pay: r2(items.filter(i => i.direction === -1).reduce((s, i) => s + i.remaining, 0)),
  }), [items])

  const company: LetterParty = {
    name: data?.company?.name ?? activeCompany?.name ?? '',
    nip: data?.company?.nip ?? null,
    address: [data?.company?.address, [data?.company?.postal_code, data?.company?.city].filter(Boolean).join(' ')].filter(Boolean).join(', '),
  }
  const partyItems = (p: PartySummary) => (data?.items ?? []).filter(i => i.partyKey === p.partyKey)
  const lateItems = (p: PartySummary) => [...partyItems(p), ...(data?.paidLate ?? []).filter(i => i.partyKey === p.partyKey)]

  const openLetter = (kind: LetterKind, party: PartySummary) => {
    const def = data?.ownAccounts.find(a => a.isDefault) ?? data?.ownAccounts[0]
    setOpts(o => ({ ...o, place: o.place || data?.company?.city || '', number: kind === 'confirm' ? `PS/${date.slice(0, 4)}/` : kind === 'interest' ? `NO/${date.slice(0, 4)}/` : '', address: '', account: o.account || def?.number || '', final: false }))
    setLetter({ kind, party })
  }

  const interestPreview = useMemo(() => {
    if (!letter || !data) return null
    const rate = Number(String(opts.rate).replace(',', '.'))
    if (!(rate > 0)) return null
    const rows = interestRows(lateItems(letter.party), rate, date)
    return { rows, total: r2(rows.reduce((s, r) => s + r.interest, 0)), rate }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [letter, data, opts.rate, date])

  const printLetter = () => {
    if (!letter) return
    const to: LetterParty = { name: letter.party.name, nip: letter.party.nip, address: opts.address }
    const its = partyItems(letter.party)
    const rate = Number(String(opts.rate).replace(',', '.'))
    if (rate > 0) try { localStorage.setItem(RATE_KEY, String(opts.rate)) } catch {}
    if (letter.kind === 'confirm') {
      openHtml(balanceConfirmationHtml({ from: company, to, place: opts.place, date: today(), onDate: date, number: opts.number, items: its, account: opts.account }))
    } else if (letter.kind === 'demand') {
      const overdue = its.filter(i => i.direction === 1 && i.daysOverdue > 0)
      if (!overdue.length) return toast.error('Kontrahent nie ma przeterminowanych należności na wybrany dzień.')
      const interest = opts.withInterest && interestPreview ? { ratePct: rate, total: r2(interestRows(overdue, rate, date).reduce((s, r) => s + r.interest, 0)) } : null
      openHtml(paymentDemandHtml({ from: company, to, place: opts.place, date, items: overdue, deadlineDays: opts.days, account: opts.account, interest, final: opts.final }))
    } else {
      if (!interestPreview?.rows.length) return toast.error('Podaj stopę odsetek — brak opóźnień do naliczenia.')
      if (!opts.number.trim()) return toast.error('Podaj numer noty.')
      openHtml(interestNoteHtml({ from: company, to, place: opts.place, date, number: opts.number, rows: interestPreview.rows, ratePct: rate, deadlineDays: opts.days, account: opts.account }))
    }
  }

  // przelewy: otwarte zobowiązania
  const payables = useMemo(() => (data?.items ?? []).filter(i => i.direction === -1 && i.doc), [data])
  const keyOf = (i: SettlementItem) => `${i.account}|${i.partyKey}|${i.doc}`
  const accountFor = (i: SettlementItem) => accEdit[keyOf(i)] ?? data?.supplierAccounts[`${i.nip}|${i.doc}`] ?? ''
  const chosen = payables.filter(i => sel[keyOf(i)])
  const wlFor = (i: SettlementItem) => {
    const r = wl[keyOf(i)]
    return r && r.account === accountFor(i).replace(/\D/g, '') ? r : null
  }
  const checkWhitelist = async () => {
    const list = (chosen.length ? chosen : payables).filter(i => accountFor(i).replace(/\D/g, '').length === 26)
    if (!list.length) return toast.error('Brak rachunków do sprawdzenia — wpisz numery rachunków (26 cyfr).')
    setWlChecking(true)
    try {
      const res = await fetch('/api/whitelist/check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ company_id: cid, items: list.map(i => ({ key: keyOf(i), nip: i.nip, account: accountFor(i) })) }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Nie udało się sprawdzić')
      const byKey = new Map(list.map(i => [keyOf(i), accountFor(i).replace(/\D/g, '')]))
      setWl(s => ({ ...s, ...Object.fromEntries((json.results as { key: string; status: WhitelistStatus; requestId: string | null; error?: string }[]).map(r => [r.key, { ...r, account: byKey.get(r.key) ?? '' }])) }))
      const bad = (json.results as { status: string }[]).filter(r => r.status === 'not_listed').length
      if (bad) toast.warning(`${bad} rachunków nie ma na białej liście VAT dla NIP dostawcy.`)
      else toast.success('Sprawdzone rachunki są na białej liście VAT.')
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setWlChecking(false)
    }
  }
  const exportElixir = (force = false) => {
    if (!chosen.length) return toast.error('Zaznacz zobowiązania do zapłaty.')
    const risky = chosen.filter(i => i.remaining > WHITELIST_LIMIT && wlFor(i)?.status !== 'ok')
    if (!force && risky.length) {
      return toast.warning(`${risky.length} przelew(y) powyżej 15 000 zł bez potwierdzenia na białej liście VAT (${risky.map(i => i.name).slice(0, 3).join(', ')}). Taka płatność może wyłączyć koszt podatkowy.`, {
        duration: 15000,
        action: { label: 'Zapisz mimo to', onClick: () => exportElixir(true) },
      })
    }
    const transfers: ElixirTransfer[] = chosen.map(i => ({ date: payDate, amount: i.remaining, fromAccount: fromAcc, fromName: `${company.name} ${company.address ?? ''}`, toAccount: accountFor(i), toName: i.name, title: `${i.doc}${i.nip ? ` NIP ${i.nip}` : ''}` }))
    for (const t of transfers) {
      const err = validateTransfer(t)
      if (err) return toast.error(err)
    }
    const blob = new Blob([toCp1250(elixirFile(transfers)) as BlobPart], { type: 'text/plain;charset=windows-1250' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `przelewy-${payDate}.pli`
    a.click()
    URL.revokeObjectURL(a.href)
    toast.success(`Zapisano paczkę ${transfers.length} przelewów na ${pln(r2(transfers.reduce((s, t) => s + t.amount, 0)))} грн`)
  }

  if (!cid) return <p className="p-6 text-sm text-muted-foreground">Wybierz firmę.</p>

  return (
    <div className="space-y-4 p-4 md:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <Link href="/ksiegowosc" className="mb-1 inline-flex items-center text-xs text-muted-foreground hover:underline"><ArrowLeft className="mr-1 h-3 w-3" /> Pełna księgowość</Link>
          <h1 className="flex items-center gap-2 text-2xl font-semibold"><Scale className="h-6 w-6" /> Rozrachunki <InfoTip icon="help" label="Co tu widać?">Nierozliczone należności i zobowiązania z kont rozrachunkowych, wiekowanie, potwierdzenia sald, wezwania, noty odsetkowe i paczki przelewów.</InfoTip></h1>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <div><Label className="text-xs">Stan na dzień</Label><Input type="date" value={date} onChange={e => e.target.value && setDate(e.target.value)} className="w-40" /></div>
          <label className="flex items-center gap-2 pb-2 text-sm"><Switch checked={buffer} onCheckedChange={setBuffer} /> z buforem</label>
          <Button variant="outline" onClick={load} disabled={loading}>{loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />} Odśwież</Button>
        </div>
      </div>

      {data && !data.ready && (
        <Card className="border-amber-300 bg-amber-50 dark:bg-amber-950/20"><CardContent className="flex items-center gap-2 p-4 text-sm"><AlertTriangle className="h-4 w-4 text-amber-600" /> Rozrachunki korzystają z pełnej księgowości. Najpierw uruchom skrypt SQL 044-pelna-ksiegowosc.sql i wygeneruj dekrety w module Pełna księgowość.</CardContent></Card>
      )}

      {data?.ready && (
        <>
          <div className="grid gap-3 md:grid-cols-[1fr_2fr]">
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-base">Saldo rozrachunków</CardTitle></CardHeader>
              <CardContent className="space-y-1 text-sm">
                <div className="flex justify-between"><span>Należności</span><b>{pln(data.parties.reduce((s, p) => s + p.receivable, 0))} грн</b></div>
                <div className="flex justify-between text-red-600"><span>w tym przeterminowane</span><span>{pln(data.parties.reduce((s, p) => s + p.overdueReceivable, 0))} грн</span></div>
                <div className="flex justify-between pt-2"><span>Zobowiązania</span><b>{pln(data.parties.reduce((s, p) => s + p.payable, 0))} грн</b></div>
                <div className="flex justify-between text-red-600"><span>w tym przeterminowane</span><span>{pln(data.parties.reduce((s, p) => s + p.overduePayable, 0))} грн</span></div>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-base">Wiekowanie na {dpl(date)}</CardTitle></CardHeader>
              <CardContent className="overflow-x-auto">
                <Table>
                  <TableHeader><TableRow><TableHead /> {data.aging.map(a => <TableHead key={a.key} className="text-right">{a.label}</TableHead>)}</TableRow></TableHeader>
                  <TableBody>
                    <TableRow><TableCell>Należności</TableCell>{data.aging.map(a => <TableCell key={a.key} className="text-right tabular-nums">{a.receivable ? pln(a.receivable) : ''}</TableCell>)}</TableRow>
                    <TableRow><TableCell>Zobowiązania</TableCell>{data.aging.map(a => <TableCell key={a.key} className="text-right tabular-nums">{a.payable ? pln(a.payable) : ''}</TableCell>)}</TableRow>
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          </div>

          <Tabs value={tab} onValueChange={setTab}>
            <TabsList>
              <TabsTrigger value="items">Nierozliczone dokumenty</TabsTrigger>
              <TabsTrigger value="parties">Kontrahenci i pisma</TabsTrigger>
              {PL_TRANSFERS_ENABLED && <TabsTrigger value="transfers">Paczka przelewów</TabsTrigger>}
            </TabsList>

            <TabsContent value="items" className="space-y-3">
              <div className="flex flex-wrap items-center gap-3">
                <select className={`${selectCls} w-48`} value={dir} onChange={e => setDir(e.target.value as typeof dir)}>
                  <option value="all">Należności i zobowiązania</option><option value="rec">Tylko należności</option><option value="pay">Tylko zobowiązania</option>
                </select>
                <label className="flex items-center gap-2 text-sm"><Switch checked={overdueOnly} onCheckedChange={setOverdueOnly} /> tylko przeterminowane</label>
                <Input placeholder="Szukaj: kontrahent, NIP, dokument" value={q} onChange={e => setQ(e.target.value)} className="w-64" />
              </div>
              <Card><CardContent className="overflow-x-auto p-0">
                <Table>
                  <TableHeader><TableRow><TableHead>Kontrahent</TableHead><TableHead>Konto</TableHead><TableHead>Dokument</TableHead><TableHead>Data</TableHead><TableHead>Termin</TableHead><TableHead className="text-right">Po terminie</TableHead><TableHead className="text-right">Kwota</TableHead><TableHead className="text-right">Należność</TableHead><TableHead className="text-right">Zobowiązanie</TableHead></TableRow></TableHeader>
                  <TableBody>
                    {items.map(i => (
                      <TableRow key={`${i.account}|${i.partyKey}|${i.doc}|${i.direction}`}>
                        <TableCell><div className="font-medium">{i.name}</div>{i.nip && <div className="text-xs text-muted-foreground">NIP {i.nip}</div>}</TableCell>
                        <TableCell>{i.account}</TableCell>
                        <TableCell>{i.doc || <span className="text-muted-foreground">nadpłata / bez dokumentu</span>}</TableCell>
                        <TableCell className="whitespace-nowrap">{dpl(i.docDate)}</TableCell>
                        <TableCell className="whitespace-nowrap">{dpl(i.dueDate)}</TableCell>
                        <TableCell className="text-right">{i.daysOverdue > 0 && <Badge variant={i.daysOverdue > 60 ? 'destructive' : 'secondary'}>{i.daysOverdue} dni</Badge>}</TableCell>
                        <TableCell className="text-right tabular-nums">{pln(i.original)}</TableCell>
                        <TableCell className="text-right tabular-nums">{i.direction === 1 ? pln(i.remaining) : ''}</TableCell>
                        <TableCell className="text-right tabular-nums">{i.direction === -1 ? pln(i.remaining) : ''}</TableCell>
                      </TableRow>
                    ))}
                    {!items.length && <TableRow><TableCell colSpan={9} className="py-8 text-center text-sm text-muted-foreground">Brak nierozliczonych pozycji. Rozrachunki biorą się z zaksięgowanych dekretów na kontach rozrachunkowych (201, 202, 240…).</TableCell></TableRow>}
                  </TableBody>
                  <TableFooter><TableRow><TableCell colSpan={7}>Razem</TableCell><TableCell className="text-right tabular-nums">{pln(totals.rec)}</TableCell><TableCell className="text-right tabular-nums">{pln(totals.pay)}</TableCell></TableRow></TableFooter>
                </Table>
              </CardContent></Card>
            </TabsContent>

            <TabsContent value="parties">
              <Card><CardContent className="overflow-x-auto p-0">
                <Table>
                  <TableHeader><TableRow><TableHead>Kontrahent</TableHead><TableHead className="text-right">Należności</TableHead><TableHead className="text-right">przeterm.</TableHead><TableHead className="text-right">Zobowiązania</TableHead><TableHead className="text-right">przeterm.</TableHead><TableHead className="text-right">Saldo</TableHead><TableHead>Pisma</TableHead></TableRow></TableHeader>
                  <TableBody>
                    {data.parties.map(p => (
                      <TableRow key={p.partyKey}>
                        <TableCell><div className="font-medium">{p.name}</div>{p.nip && <div className="text-xs text-muted-foreground">NIP {p.nip}</div>}</TableCell>
                        <TableCell className="text-right tabular-nums">{p.receivable ? pln(p.receivable) : ''}</TableCell>
                        <TableCell className="text-right tabular-nums text-red-600">{p.overdueReceivable ? pln(p.overdueReceivable) : ''}</TableCell>
                        <TableCell className="text-right tabular-nums">{p.payable ? pln(p.payable) : ''}</TableCell>
                        <TableCell className="text-right tabular-nums text-red-600">{p.overduePayable ? pln(p.overduePayable) : ''}</TableCell>
                        <TableCell className="text-right font-medium tabular-nums">{pln(r2(p.receivable - p.payable))}</TableCell>
                        <TableCell className="whitespace-nowrap">
                          <Button size="sm" variant="ghost" onClick={() => openLetter('confirm', p)} title="Potwierdzenie salda"><FileText className="mr-1 h-4 w-4" /> Saldo</Button>
                          <Button size="sm" variant="ghost" disabled={!p.overdueReceivable} onClick={() => openLetter('demand', p)} title="Wezwanie do zapłaty"><Gavel className="mr-1 h-4 w-4" /> Wezwanie</Button>
                          <Button size="sm" variant="ghost" disabled={!lateItems(p).some(i => i.direction === 1)} onClick={() => openLetter('interest', p)} title="Nota odsetkowa"><Percent className="mr-1 h-4 w-4" /> Nota</Button>
                        </TableCell>
                      </TableRow>
                    ))}
                    {!data.parties.length && <TableRow><TableCell colSpan={7} className="py-8 text-center text-sm text-muted-foreground">Brak otwartych rozrachunków.</TableCell></TableRow>}
                  </TableBody>
                </Table>
              </CardContent></Card>
              <p className="mt-2 text-xs text-muted-foreground">Nota odsetkowa liczy odsetki od zapłat po terminie widocznych w tym roku obrotowym i od kwot nadal niezapłaconych. Stopę odsetek za opóźnienie w transakcjach handlowych wpisujesz w oknie pisma (zapamiętujemy ją).</p>
            </TabsContent>

            <TabsContent value="transfers" className="space-y-3">
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-base">Paczka przelewów (Elixir-O)</CardTitle>
                  <CardDescription>Zaznacz zobowiązania, sprawdź rachunki dostawców (podpowiadamy z faktur KSeF) i zapisz plik .pli do importu w bankowości firmowej. Plik jest w kodowaniu Windows-1250, akceptowanym przez większość banków; nic nie jest wysyłane do banku automatycznie.</CardDescription>
                </CardHeader>
                <CardContent className="flex flex-wrap items-end gap-3">
                  <div className="w-80"><Label className="text-xs">Rachunek obciążany</Label>
                    {data.ownAccounts.length ? (
                      <select className={selectCls} value={fromAcc} onChange={e => setFromAcc(e.target.value)}>
                        {data.ownAccounts.map(a => <option key={a.number} value={a.number}>{a.name ? `${a.name} · ` : ''}{a.number}</option>)}
                      </select>
                    ) : <Input value={fromAcc} onChange={e => setFromAcc(e.target.value)} placeholder="26 cyfr" />}
                  </div>
                  <div><Label className="text-xs">Data realizacji</Label><Input type="date" value={payDate} onChange={e => e.target.value && setPayDate(e.target.value)} className="w-40" /></div>
                  <Button variant="outline" onClick={checkWhitelist} disabled={wlChecking || !payables.length}>{wlChecking ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <ShieldCheck className="mr-2 h-4 w-4" />} Sprawdź na białej liście</Button>
                  <Button onClick={() => exportElixir()} disabled={!chosen.length}><Download className="mr-2 h-4 w-4" /> Zapisz paczkę ({chosen.length}) · {pln(r2(chosen.reduce((s, i) => s + i.remaining, 0)))} грн</Button>
                </CardContent>
              </Card>
              <Card><CardContent className="overflow-x-auto p-0">
                <Table>
                  <TableHeader><TableRow><TableHead className="w-8"><Checkbox checked={payables.length > 0 && chosen.length === payables.length} onCheckedChange={v => setSel(Object.fromEntries(payables.map(i => [keyOf(i), !!v])))} /></TableHead><TableHead>Dostawca</TableHead><TableHead>Dokument</TableHead><TableHead>Termin</TableHead><TableHead className="text-right">Do zapłaty</TableHead><TableHead>Rachunek odbiorcy</TableHead><TableHead>Biała lista</TableHead></TableRow></TableHeader>
                  <TableBody>
                    {payables.map(i => (
                      <TableRow key={keyOf(i)}>
                        <TableCell><Checkbox checked={!!sel[keyOf(i)]} onCheckedChange={v => setSel(s => ({ ...s, [keyOf(i)]: !!v }))} /></TableCell>
                        <TableCell><div className="font-medium">{i.name}</div>{i.nip && <div className="text-xs text-muted-foreground">NIP {i.nip}</div>}</TableCell>
                        <TableCell>{i.doc}</TableCell>
                        <TableCell className="whitespace-nowrap">{dpl(i.dueDate)} {i.daysOverdue > 0 && <Badge variant="destructive" className="ml-1">{i.daysOverdue} dni</Badge>}</TableCell>
                        <TableCell className="text-right tabular-nums">{pln(i.remaining)}</TableCell>
                        <TableCell><Input className="h-8 w-72 font-mono text-xs" value={accountFor(i)} placeholder="26 cyfr" onChange={e => setAccEdit(s => ({ ...s, [keyOf(i)]: e.target.value }))} /></TableCell>
                        <TableCell className="whitespace-nowrap text-xs">{(() => {
                          const r = wlFor(i)
                          if (!r) return i.remaining > WHITELIST_LIMIT ? <span className="text-amber-700">nie sprawdzono · powyżej 15 000 zł</span> : <span className="text-muted-foreground">nie sprawdzono</span>
                          if (r.status === 'ok') return <Badge variant="outline" className="border-emerald-300 text-emerald-700" title={r.requestId ? `Identyfikator zapytania MF: ${r.requestId}` : undefined}>na liście</Badge>
                          if (r.status === 'not_listed') return <Badge variant="destructive" title={r.requestId ? `Identyfikator zapytania MF: ${r.requestId}` : undefined}>brak na liście</Badge>
                          return <span className="text-muted-foreground" title={r.error}>{r.status === 'skipped' ? 'brak NIP lub rachunku' : 'błąd sprawdzenia'}</span>
                        })()}</TableCell>
                      </TableRow>
                    ))}
                    {!payables.length && <TableRow><TableCell colSpan={7} className="py-8 text-center text-sm text-muted-foreground">Brak otwartych zobowiązań z numerem dokumentu.</TableCell></TableRow>}
                  </TableBody>
                </Table>
              </CardContent></Card>
              <p className="text-xs text-muted-foreground">„Sprawdź na białej liście” sprawdza w wykazie MF zaznaczone rachunki (albo wszystkie, gdy nic nie zaznaczono); identyfikator zapytania MF widać po najechaniu na status. Płatność powyżej 15 000 zł na rachunek spoza wykazu wyłącza koszt podatkowy — przy zapisie paczki z takim przelewem program ostrzega. Dla faktur z obowiązkowym MPP użyj przelewu split payment w banku.</p>
            </TabsContent>
          </Tabs>
        </>
      )}

      <Dialog open={!!letter} onOpenChange={o => !o && setLetter(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{letter?.kind === 'confirm' ? 'Potwierdzenie salda' : letter?.kind === 'demand' ? 'Wezwanie do zapłaty' : 'Nota odsetkowa'}</DialogTitle>
            <DialogDescription>{letter?.party.name}{letter?.party.nip ? ` · NIP ${letter.party.nip}` : ''} · stan na {dpl(date)}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2"><Label className="text-xs">Adres kontrahenta</Label><Input value={opts.address} onChange={e => setOpts({ ...opts, address: e.target.value })} placeholder="ulica, kod, miasto" /></div>
            <div><Label className="text-xs">Miejscowość</Label><Input value={opts.place} onChange={e => setOpts({ ...opts, place: e.target.value })} /></div>
            {letter?.kind !== 'demand' && <div><Label className="text-xs">Numer</Label><Input value={opts.number} onChange={e => setOpts({ ...opts, number: e.target.value })} /></div>}
            {letter?.kind !== 'confirm' && <div><Label className="text-xs">Termin zapłaty (dni)</Label><Input type="number" min={1} value={opts.days} onChange={e => setOpts({ ...opts, days: Number(e.target.value) || 7 })} /></div>}
            {letter?.kind !== 'confirm' && <div><Label className="text-xs">Odsetki (% rocznie)</Label><Input value={opts.rate} onChange={e => setOpts({ ...opts, rate: e.target.value })} placeholder="np. stopa referencyjna NBP + 10 pp" /></div>}
            <div className="sm:col-span-2"><Label className="text-xs">Rachunek do wpłaty</Label>
              <select className={selectCls} value={opts.account} onChange={e => setOpts({ ...opts, account: e.target.value })}>
                <option value="">— bez rachunku —</option>
                {data?.ownAccounts.map(a => <option key={a.number} value={a.number}>{a.name ? `${a.name} · ` : ''}{a.number}</option>)}
              </select>
            </div>
            {letter?.kind === 'demand' && (
              <>
                <label className="flex items-center gap-2 text-sm"><Switch checked={opts.withInterest} onCheckedChange={v => setOpts({ ...opts, withInterest: v })} /> doliczyć odsetki</label>
                <label className="flex items-center gap-2 text-sm"><Switch checked={opts.final} onCheckedChange={v => setOpts({ ...opts, final: v })} /> ostateczne przedsądowe</label>
              </>
            )}
          </div>
          {letter?.kind !== 'confirm' && interestPreview && (
            <p className="text-sm">Odsetki na {dpl(date)}: <b>{pln(interestPreview.total)} грн</b> ({interestPreview.rows.length} poz.)</p>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setLetter(null)}>Anuluj</Button>
            <Button onClick={printLetter}><FileText className="mr-2 h-4 w-4" /> Utwórz pismo (druk / PDF)</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
