'use client'

import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, Building, Loader2, Pencil, Plus, Printer, RefreshCw, Trash2, TrendingUp } from 'lucide-react'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { KST_PRESETS, METHOD_LABELS, type DepreciationEntry, type DepreciationMethod } from '@/lib/assets/depreciation'
import type { AssetYearRow, FixedAsset } from '@/lib/assets/server'
import { InfoTip } from '@/components/personal/info-tip'

interface Candidate { id: string; invoice_number: string | null; ksef_number: string | null; issue_date: string; booking_date: string | null; seller_name: string | null; net_amount: number; vat_amount: number; vat_deduction: string | null }
interface Data { ready: boolean; year: number; rows: AssetYearRow[]; candidates: Candidate[]; canEdit: boolean }

const pln = (v: number | null | undefined) => (v ?? 0).toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const selectCls = 'h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm shadow-xs'
const EMPTY = {
  id: '', kind: 'st', name: '', inventory_number: '', kst: '', acquisition_date: '', commissioning_date: '', document_number: '',
  ksef_invoice_id: '', initial_value: '', method: 'linear', rate: '20', degressive_factor: '2', opening_depreciation: '', opening_month: '',
  cost_limit: '', liquidation_date: '', liquidation_reason: '', location: '', person_responsible: '', notes: '',
}
type Form = typeof EMPTY

export default function FixedAssetsPage() {
  const { activeCompany } = useApp()
  const [year, setYear] = useState(() => new Date().getFullYear())
  const [data, setData] = useState<Data | null>(null)
  const [loading, setLoading] = useState(false)
  const [form, setForm] = useState<Form | null>(null)
  const [busy, setBusy] = useState(false)
  const [plan, setPlan] = useState<{ asset: FixedAsset; plan: DepreciationEntry[] } | null>(null)
  const [improve, setImprove] = useState<{ asset_id: string; change_date: string; amount: string; document_number: string } | null>(null)
  const cid = activeCompany?.id

  const load = useCallback(async () => {
    if (!cid) return
    setLoading(true)
    try {
      const res = await fetch(`/api/srodki-trwale?company_id=${cid}&year=${year}`, { cache: 'no-store' })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Nie udało się wczytać ewidencji')
      setData(json)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [cid, year])
  useEffect(() => {
    load()
  }, [load])

  const post = async (payload: Record<string, unknown>, ok: string) => {
    if (!cid) return false
    setBusy(true)
    try {
      const res = await fetch('/api/srodki-trwale', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ company_id: cid, ...payload }) })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Nie udało się')
      toast.success(ok)
      await load()
      return true
    } catch (e) {
      toast.error((e as Error).message)
      return false
    } finally {
      setBusy(false)
    }
  }

  const openPlan = async (id: string) => {
    const res = await fetch(`/api/srodki-trwale?company_id=${cid}&asset_id=${id}`)
    const json = await res.json()
    if (!res.ok) return toast.error(json.error || 'Nie udało się')
    setPlan(json)
  }

  if (!activeCompany) return <div className="flex h-[50vh] items-center justify-center text-muted-foreground">Wybierz firmę u góry.</div>

  const set = (k: keyof Form, v: string) => setForm(f => (f ? { ...f, [k]: v } : f))
  const t = (data?.rows ?? []).reduce((a, r) => ({ value: a.value + r.valueEnd, start: a.start + r.accumulatedStart, year: a.year + r.yearAmount, tax: a.tax + r.yearTaxCost, net: a.net + r.netEnd }), { value: 0, start: 0, year: 0, tax: 0, net: 0 })

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between print:hidden">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight"><Building className="h-6 w-6 text-primary" /> Środki trwałe i WNiP <InfoTip icon="help" label="Co tu widać?">Ewidencja, plan amortyzacji i odpisy, które trafiają do KPiR i ksiąg.</InfoTip></h1>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <div className="space-y-1"><Label className="text-xs">Rok</Label><Input type="number" className="w-24" value={year} onChange={e => setYear(Number(e.target.value) || new Date().getFullYear())} /></div>
          <Button variant="outline" size="icon" onClick={load} disabled={loading}><RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /></Button>
          <Button variant="outline" onClick={() => window.print()}><Printer className="mr-2 h-4 w-4" /> Drukuj</Button>
          {data?.canEdit && <Button onClick={() => setForm({ ...EMPTY, commissioning_date: `${year}-01-01` })}><Plus className="mr-2 h-4 w-4" /> Dodaj składnik</Button>}
        </div>
      </div>
      <div className="hidden print:block"><h2 className="text-lg font-semibold">Ewidencja środków trwałych i WNiP {year}: {activeCompany.name}</h2></div>

      {data && !data.ready && (
        <Card className="border-amber-500/40"><CardContent className="flex gap-2 p-4 text-sm"><AlertTriangle className="h-4 w-4 text-amber-600" /> Ewidencja zacznie działać po uruchomieniu skryptu SQL 042-srodki-trwale.sql.</CardContent></Card>
      )}

      {data && data.candidates.length > 0 && data.canEdit && (
        <Card className="print:hidden">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Faktury oznaczone jako środek trwały</CardTitle>
            <CardDescription>Zakupy z KSeF w kategorii „Środek trwały”, których nie ma jeszcze w ewidencji. Przyjmij je, żeby liczyć amortyzację.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {data.candidates.map(c => {
              const value = Number(c.net_amount) + (c.vat_deduction === '0' ? Number(c.vat_amount) : c.vat_deduction === '50' ? Number(c.vat_amount) / 2 : 0)
              return (
                <div key={c.id} className="flex flex-wrap items-center justify-between gap-2 rounded border p-2 text-sm">
                  <span>{c.issue_date} · {c.invoice_number || c.ksef_number} · {c.seller_name} · <strong>{pln(value)} zł</strong></span>
                  <Button size="sm" variant="outline" onClick={() => setForm({ ...EMPTY, name: `Zakup od ${c.seller_name ?? ''}`.trim(), acquisition_date: c.issue_date, commissioning_date: c.booking_date || c.issue_date, document_number: c.invoice_number || c.ksef_number || '', ksef_invoice_id: c.id, initial_value: value.toFixed(2) })}>
                    Przyjmij jako ŚT
                  </Button>
                </div>
              )
            })}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardContent className="overflow-x-auto p-0">
          <Table className="text-xs">
            <TableHeader>
              <TableRow>
                <TableHead>Nr inw.</TableHead>
                <TableHead>Nazwa</TableHead>
                <TableHead>KŚT</TableHead>
                <TableHead>Przyjęcie</TableHead>
                <TableHead>Metoda</TableHead>
                <TableHead className="text-right">Wartość</TableHead>
                <TableHead className="text-right">Umorzenie na 1.01</TableHead>
                <TableHead className="text-right">Odpisy {year}</TableHead>
                <TableHead className="text-right">W tym koszt</TableHead>
                <TableHead className="text-right">Wartość netto 31.12</TableHead>
                <TableHead className="print:hidden" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {(data?.rows ?? []).length === 0 && <TableRow><TableCell colSpan={11} className="py-8 text-center text-muted-foreground">Brak środków trwałych</TableCell></TableRow>}
              {(data?.rows ?? []).map(r => (
                <TableRow key={r.asset.id} className={r.asset.liquidation_date ? 'opacity-60' : ''}>
                  <TableCell>{r.asset.inventory_number}</TableCell>
                  <TableCell>
                    <div className="font-medium">{r.asset.name}</div>
                    {r.asset.kind === 'wnip' && <Badge variant="outline" className="text-[10px]">WNiP</Badge>}
                    {r.asset.liquidation_date && <div className="text-[10px] text-muted-foreground">Zlikwidowany {r.asset.liquidation_date}</div>}
                  </TableCell>
                  <TableCell>{r.asset.kst}</TableCell>
                  <TableCell>{r.asset.commissioning_date}</TableCell>
                  <TableCell>{METHOD_LABELS[r.asset.method]}{r.asset.method !== 'none' && r.asset.method !== 'one_time' ? ` ${String(r.asset.rate).replace('.', ',')}%` : ''}</TableCell>
                  <TableCell className="text-right tabular-nums">{pln(r.valueEnd)}</TableCell>
                  <TableCell className="text-right tabular-nums">{pln(r.accumulatedStart)}</TableCell>
                  <TableCell className="text-right tabular-nums">{pln(r.yearAmount)}</TableCell>
                  <TableCell className="text-right tabular-nums">{pln(r.yearTaxCost)}</TableCell>
                  <TableCell className="text-right tabular-nums">{pln(r.netEnd)}</TableCell>
                  <TableCell className="whitespace-nowrap print:hidden">
                    <Button size="icon" variant="ghost" className="h-7 w-7" title="Plan amortyzacji" onClick={() => openPlan(r.asset.id)}><TrendingUp className="h-3.5 w-3.5" /></Button>
                    {data?.canEdit && (
                      <>
                        <Button size="icon" variant="ghost" className="h-7 w-7" title="Edytuj" onClick={() => setForm(Object.fromEntries(Object.keys(EMPTY).map(k => [k, String((r.asset as unknown as Record<string, unknown>)[k] ?? '')])) as Form)}><Pencil className="h-3.5 w-3.5" /></Button>
                        <Button size="icon" variant="ghost" className="h-7 w-7" title="Ulepszenie" onClick={() => setImprove({ asset_id: r.asset.id, change_date: '', amount: '', document_number: '' })}><Plus className="h-3.5 w-3.5" /></Button>
                        <Button size="icon" variant="ghost" className="h-7 w-7" title="Usuń" onClick={() => confirm('Usunąć składnik z ewidencji? Odpisy znikną z KPiR.') && post({ action: 'delete', id: r.asset.id }, 'Usunięto')}><Trash2 className="h-3.5 w-3.5" /></Button>
                      </>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
            <TableFooter>
              <TableRow className="font-semibold">
                <TableCell colSpan={5}>Razem</TableCell>
                <TableCell className="text-right tabular-nums">{pln(t.value)}</TableCell>
                <TableCell className="text-right tabular-nums">{pln(t.start)}</TableCell>
                <TableCell className="text-right tabular-nums">{pln(t.year)}</TableCell>
                <TableCell className="text-right tabular-nums">{pln(t.tax)}</TableCell>
                <TableCell className="text-right tabular-nums">{pln(t.net)}</TableCell>
                <TableCell className="print:hidden" />
              </TableRow>
            </TableFooter>
          </Table>
        </CardContent>
      </Card>

      <Dialog open={!!form} onOpenChange={o => !o && setForm(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{form?.id ? 'Edytuj składnik' : 'Nowy środek trwały / WNiP'}</DialogTitle>
            <DialogDescription>Odpisy liczymy od miesiąca po przyjęciu do używania. Auto osobowe: wpisz limit 150 000 zł (100 000 zł dla aut spalinowych o wysokiej emisji).</DialogDescription>
          </DialogHeader>
          {form && (
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1 sm:col-span-2"><Label>Nazwa</Label><Input value={form.name} onChange={e => set('name', e.target.value)} /></div>
              <div className="space-y-1"><Label>Rodzaj</Label><select className={selectCls} value={form.kind} onChange={e => set('kind', e.target.value)}><option value="st">Środek trwały</option><option value="wnip">Wartość niematerialna i prawna</option></select></div>
              <div className="space-y-1">
                <Label>Grupa KŚT i stawka (podpowiedź)</Label>
                <select className={selectCls} value="" onChange={e => { const p = KST_PRESETS[Number(e.target.value)]; if (p) { set('kst', p.group); set('rate', String(p.rate)); if (p.rate === 0) set('method', 'none') } }}>
                  <option value="">wybierz…</option>
                  {KST_PRESETS.map((p, i) => <option key={i} value={i}>{p.group}: {p.label} ({p.rate}%)</option>)}
                </select>
              </div>
              <div className="space-y-1"><Label>Symbol KŚT</Label><Input value={form.kst} onChange={e => set('kst', e.target.value)} /></div>
              <div className="space-y-1"><Label>Nr inwentarzowy</Label><Input value={form.inventory_number} onChange={e => set('inventory_number', e.target.value)} /></div>
              <div className="space-y-1"><Label>Data nabycia</Label><Input type="date" value={form.acquisition_date} onChange={e => set('acquisition_date', e.target.value)} /></div>
              <div className="space-y-1"><Label>Data przyjęcia do używania</Label><Input type="date" value={form.commissioning_date} onChange={e => set('commissioning_date', e.target.value)} /></div>
              <div className="space-y-1"><Label>Dowód nabycia</Label><Input value={form.document_number} onChange={e => set('document_number', e.target.value)} /></div>
              <div className="space-y-1"><Label>Wartość początkowa</Label><Input value={form.initial_value} onChange={e => set('initial_value', e.target.value)} /></div>
              <div className="space-y-1"><Label>Metoda</Label><select className={selectCls} value={form.method} onChange={e => set('method', e.target.value)}>{(Object.keys(METHOD_LABELS) as DepreciationMethod[]).map(m => <option key={m} value={m}>{METHOD_LABELS[m]}</option>)}</select></div>
              <div className="space-y-1"><Label>Stawka roczna %</Label><Input value={form.rate} onChange={e => set('rate', e.target.value)} /></div>
              {form.method === 'degressive' && <div className="space-y-1"><Label>Współczynnik (do 2,0)</Label><Input value={form.degressive_factor} onChange={e => set('degressive_factor', e.target.value)} /></div>}
              <div className="space-y-1"><Label>Limit wartości (samochód osobowy)</Label><Input value={form.cost_limit} onChange={e => set('cost_limit', e.target.value)} placeholder="np. 150000" /></div>
              <div className="space-y-1"><Label>Umorzenie przeniesione z innego programu</Label><Input value={form.opening_depreciation} onChange={e => set('opening_depreciation', e.target.value)} placeholder="0,00" /></div>
              <div className="space-y-1"><Label>Liczyć odpisy od miesiąca (RRRR-MM)</Label><Input value={form.opening_month} onChange={e => set('opening_month', e.target.value)} placeholder="np. 2026-01" /></div>
              <div className="space-y-1"><Label>Miejsce użytkowania</Label><Input value={form.location} onChange={e => set('location', e.target.value)} /></div>
              <div className="space-y-1"><Label>Osoba odpowiedzialna</Label><Input value={form.person_responsible} onChange={e => set('person_responsible', e.target.value)} /></div>
              <div className="space-y-1"><Label>Data likwidacji / sprzedaży</Label><Input type="date" value={form.liquidation_date} onChange={e => set('liquidation_date', e.target.value)} /></div>
              <div className="space-y-1"><Label>Przyczyna likwidacji</Label><Input value={form.liquidation_reason} onChange={e => set('liquidation_reason', e.target.value)} /></div>
              <div className="space-y-1 sm:col-span-2"><Label>Uwagi</Label><Input value={form.notes} onChange={e => set('notes', e.target.value)} /></div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setForm(null)}>Anuluj</Button>
            <Button disabled={busy} onClick={async () => { if (form && (await post({ action: 'save', asset: form }, 'Zapisano'))) setForm(null) }}>
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Zapisz
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!improve} onOpenChange={o => !o && setImprove(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Ulepszenie (zwiększenie wartości)</DialogTitle><DialogDescription>Zwiększa wartość początkową od następnego miesiąca.</DialogDescription></DialogHeader>
          {improve && (
            <div className="grid gap-3">
              <div className="space-y-1"><Label>Data</Label><Input type="date" value={improve.change_date} onChange={e => setImprove({ ...improve, change_date: e.target.value })} /></div>
              <div className="space-y-1"><Label>Kwota</Label><Input value={improve.amount} onChange={e => setImprove({ ...improve, amount: e.target.value })} /></div>
              <div className="space-y-1"><Label>Dowód</Label><Input value={improve.document_number} onChange={e => setImprove({ ...improve, document_number: e.target.value })} /></div>
            </div>
          )}
          <DialogFooter><Button disabled={busy} onClick={async () => { if (improve && (await post({ action: 'improve', ...improve }, 'Ulepszenie dodane'))) setImprove(null) }}>Dodaj</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!plan} onOpenChange={o => !o && setPlan(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader><DialogTitle>Plan amortyzacji: {plan?.asset.name}</DialogTitle></DialogHeader>
          <Table className="text-xs">
            <TableHeader><TableRow><TableHead>Miesiąc</TableHead><TableHead className="text-right">Odpis</TableHead><TableHead className="text-right">Koszt</TableHead><TableHead className="text-right">Umorzenie</TableHead><TableHead className="text-right">Netto</TableHead></TableRow></TableHeader>
            <TableBody>
              {plan?.plan.map(e => (
                <TableRow key={e.month}><TableCell>{e.month}</TableCell><TableCell className="text-right tabular-nums">{pln(e.amount)}</TableCell><TableCell className="text-right tabular-nums">{pln(e.taxCost)}</TableCell><TableCell className="text-right tabular-nums">{pln(e.accumulated)}</TableCell><TableCell className="text-right tabular-nums">{pln(e.net)}</TableCell></TableRow>
              ))}
            </TableBody>
          </Table>
        </DialogContent>
      </Dialog>
    </div>
  )
}
