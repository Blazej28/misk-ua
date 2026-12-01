'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { AlertTriangle, ArrowLeft, Download, FileSpreadsheet, Loader2, Plus, Printer, RefreshCw, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { VAT_UE_PARTS, type BadDebtRow, type Vat27Row, type VatUeRow } from '@/lib/vat/informacje'
import { InfoTip } from '@/components/personal/info-tip'
import { ViuDoPanel } from '@/components/invoicing/viu-do-panel'

interface Data {
  month: string
  quarterly: boolean
  vatPayerPeriod: string
  vatUe: { rows: VatUeRow[]; warnings: string[] }
  vat27: { rows: Vat27Row[]; periodEnd: boolean }
  badDebtsSales: BadDebtRow[]
  badDebtsPurchases: BadDebtRow[]
}
const pln = (v: number) => v.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const zl = (v: number) => v.toLocaleString('pl-PL', { maximumFractionDigits: 0 })
const dpl = (iso: string | null) => (iso ? iso.split('-').reverse().join('.') : '')
const r2 = (n: number) => Math.round(n * 100) / 100
const prevMonth = () => {
  const d = new Date()
  d.setUTCDate(1)
  d.setUTCMonth(d.getUTCMonth() - 1)
  return d.toISOString().slice(0, 7)
}
const csvDownload = (name: string, rows: (string | number)[][]) => {
  const csv = '﻿' + rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(';')).join('\r\n')
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  a.download = name
  a.click()
  URL.revokeObjectURL(a.href)
}

export default function VatInfoPage() {
  const { activeCompany } = useApp()
  const cid = activeCompany?.id
  const [month, setMonth] = useState(prevMonth())
  const [earlier, setEarlier] = useState(false)
  const [data, setData] = useState<Data | null>(null)
  const [loading, setLoading] = useState(false)
  const [manual, setManual] = useState<VatUeRow[]>([])
  const [draft, setDraft] = useState<VatUeRow>({ part: 'D', country: '', vatId: '', name: '', amount: 0 })

  const load = useCallback(async () => {
    if (!cid) return
    setLoading(true)
    try {
      const res = await fetch(`/api/vat-informacje?company_id=${cid}&month=${month}&earlier=${earlier ? 1 : 0}`, { cache: 'no-store' })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Nie udało się wczytać')
      setData(json)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [cid, month, earlier])
  useEffect(() => {
    load()
  }, [load])
  useEffect(() => setManual([]), [cid, month])

  if (!cid) return <p className="p-6 text-sm text-muted-foreground">Wybierz firmę.</p>
  const ueRows = [...(data?.vatUe.rows ?? []), ...manual]
  const badTable = (rows: BadDebtRow[], kind: 'sale' | 'purchase') => {
    const tn = r2(rows.reduce((s, r) => s + r.netCorr, 0))
    const tv = r2(rows.reduce((s, r) => s + r.vatCorr, 0))
    return (
      <Table>
        <TableHeader><TableRow><TableHead>Faktura</TableHead><TableHead>{kind === 'sale' ? 'Nabywca (dłużnik)' : 'Dostawca (wierzyciel)'}</TableHead><TableHead>Wystawiona</TableHead><TableHead>Termin</TableHead><TableHead>90 dni minęło</TableHead><TableHead className="text-right">Niezapłacone</TableHead><TableHead className="text-right">Korekta netto</TableHead><TableHead className="text-right">Korekta VAT</TableHead></TableRow></TableHeader>
        <TableBody>
          {rows.map(r => (
            <TableRow key={r.id}><TableCell>{r.number}</TableCell><TableCell><div>{r.buyer_name}</div><div className="text-xs text-muted-foreground">{r.buyer_nip}</div></TableCell><TableCell>{dpl(r.issue_date)}</TableCell><TableCell>{dpl(r.due_date)}</TableCell><TableCell>{dpl(r.day90)}</TableCell><TableCell className="text-right tabular-nums">{pln(r2(r.gross - r.paid))}</TableCell><TableCell className="text-right tabular-nums">−{pln(r.netCorr)}</TableCell><TableCell className="text-right tabular-nums">−{pln(r.vatCorr)}</TableCell></TableRow>
          ))}
          {!rows.length && <TableRow><TableCell colSpan={8} className="py-6 text-center text-sm text-muted-foreground">Brak faktur, dla których w tym miesiącu minęło 90 dni od terminu płatności.</TableCell></TableRow>}
        </TableBody>
        {rows.length > 0 && <TableFooter><TableRow><TableCell colSpan={6}>Razem</TableCell><TableCell className="text-right tabular-nums">−{pln(tn)}</TableCell><TableCell className="text-right tabular-nums">−{pln(tv)}</TableCell></TableRow></TableFooter>}
      </Table>
    )
  }

  return (
    <div className="space-y-4 p-4 md:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between print:hidden">
        <div>
          <Link href="/invoices/vat" className="mb-1 inline-flex items-center text-xs text-muted-foreground hover:underline"><ArrowLeft className="mr-1 h-3 w-3" /> Rejestry VAT i JPK</Link>
          <h1 className="flex items-center gap-2 text-2xl font-semibold"><FileSpreadsheet className="h-6 w-6" /> VAT-UE, VAT-27, złe długi i OSS <InfoTip icon="help" label="Co tu widać?">Dane do informacji podsumowujących i korekt z art. 89a/89b — z ewidencji VAT i nierozliczonych faktur.</InfoTip></h1>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <div><Label className="text-xs">Miesiąc</Label><Input type="month" className="w-48" value={month} onChange={e => e.target.value && setMonth(e.target.value)} /></div>
          <Button variant="outline" size="icon" onClick={load} disabled={loading}>{loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}</Button>
          <Button variant="outline" onClick={() => window.print()}><Printer className="mr-2 h-4 w-4" /> Drukuj</Button>
        </div>
      </div>

      {data && (
        <Tabs defaultValue="ue">
          <TabsList className="print:hidden">
            <TabsTrigger value="ue">VAT-UE</TabsTrigger>
            <TabsTrigger value="27">VAT-27</TabsTrigger>
            <TabsTrigger value="zd">Ulga na złe długi (VAT-ZD)</TabsTrigger>
            <TabsTrigger value="oss">VIU-DO (OSS)</TabsTrigger>
          </TabsList>

          <TabsContent value="ue" className="space-y-3">
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-base">VAT-UE za {month.split('-').reverse().join('.')}</CardTitle><CardDescription>Składasz do 25. dnia następnego miesiąca (e-Deklaracje / e-Urząd Skarbowy). WDT i usługi pochodzą z ewidencji sprzedaży (K_21, K_12); WNT i transakcje spoza aplikacji dopisz poniżej. Kwoty w pełnych złotych.</CardDescription></CardHeader>
              <CardContent className="overflow-x-auto p-0">
                <Table>
                  <TableHeader><TableRow><TableHead>Część</TableHead><TableHead>Kraj</TableHead><TableHead>Numer VAT</TableHead><TableHead>Kontrahent</TableHead><TableHead className="text-right">Kwota (zł)</TableHead><TableHead /></TableRow></TableHeader>
                  <TableBody>
                    {ueRows.map((r, i) => (
                      <TableRow key={`${r.part}${r.country}${r.vatId}${i}`}><TableCell>{r.part}</TableCell><TableCell>{r.country}</TableCell><TableCell className="font-mono">{r.vatId}</TableCell><TableCell>{r.name}</TableCell><TableCell className="text-right tabular-nums">{zl(r.amount)}</TableCell>
                        <TableCell>{i >= (data.vatUe.rows.length) && <Button size="icon" variant="ghost" onClick={() => setManual(m => m.filter((_, j) => j !== i - data.vatUe.rows.length))}><Trash2 className="h-4 w-4" /></Button>}</TableCell></TableRow>
                    ))}
                    {!ueRows.length && <TableRow><TableCell colSpan={6} className="py-6 text-center text-sm text-muted-foreground">Brak transakcji wewnątrzwspólnotowych — VAT-UE nie składasz.</TableCell></TableRow>}
                  </TableBody>
                  {ueRows.length > 0 && <TableFooter>{(['C', 'D', 'E'] as const).map(p => <TableRow key={p}><TableCell colSpan={4}>{VAT_UE_PARTS[p]}</TableCell><TableCell className="text-right tabular-nums">{zl(ueRows.filter(r => r.part === p).reduce((s, r) => s + r.amount, 0))}</TableCell><TableCell /></TableRow>)}</TableFooter>}
                </Table>
              </CardContent>
            </Card>
            <div className="flex flex-wrap items-end gap-2 print:hidden">
              <div className="w-28"><Label className="text-xs">Część</Label><select className="h-9 w-full rounded-md border border-input bg-transparent px-2 text-sm" value={draft.part} onChange={e => setDraft({ ...draft, part: e.target.value as VatUeRow['part'] })}><option value="C">C (WDT)</option><option value="D">D (WNT)</option><option value="E">E (usługi)</option></select></div>
              <div className="w-20"><Label className="text-xs">Kraj</Label><Input value={draft.country} maxLength={2} onChange={e => setDraft({ ...draft, country: e.target.value.toUpperCase() })} /></div>
              <div className="w-40"><Label className="text-xs">Numer VAT</Label><Input value={draft.vatId} onChange={e => setDraft({ ...draft, vatId: e.target.value })} /></div>
              <div className="w-56"><Label className="text-xs">Kontrahent</Label><Input value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })} /></div>
              <div className="w-32"><Label className="text-xs">Kwota</Label><Input value={draft.amount || ''} onChange={e => setDraft({ ...draft, amount: Math.round(Number(e.target.value.replace(',', '.')) || 0) })} /></div>
              <Button variant="outline" onClick={() => { if (!draft.country || !draft.vatId || !draft.amount) return toast.error('Podaj kraj, numer VAT i kwotę'); setManual(m => [...m, draft]); setDraft({ ...draft, vatId: '', name: '', amount: 0 }) }}><Plus className="mr-2 h-4 w-4" /> Dodaj</Button>
              <Button variant="outline" disabled={!ueRows.length} onClick={() => csvDownload(`VAT-UE-${month}.csv`, [['Część', 'Kraj', 'Numer VAT', 'Kontrahent', 'Kwota'], ...ueRows.map(r => [r.part, r.country, r.vatId, r.name, r.amount])])}><Download className="mr-2 h-4 w-4" /> CSV</Button>
            </div>
            {data.vatUe.warnings.length > 0 && <p className="flex items-start gap-2 text-sm text-amber-700"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> {data.vatUe.warnings.join('; ')}</p>}
            <p className="text-xs text-muted-foreground">Przed złożeniem sprawdź numery w VIES — WDT ze stawką 0% wymaga ważnego numeru VAT UE nabywcy. Dopisane ręcznie wiersze nie są zapisywane (do wydruku i CSV).</p>
          </TabsContent>

          <TabsContent value="27">
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-base">VAT-27 za {data.vatPayerPeriod}</CardTitle><CardDescription>Krajowe odwrotne obciążenie (faktury z adnotacją „odwrotne obciążenie”). Składasz za okres rozliczeniowy VAT, w terminie JPK_V7.{!data.vat27.periodEnd && ' Przy rozliczeniu kwartalnym składasz po zakończeniu kwartału.'}</CardDescription></CardHeader>
              <CardContent className="overflow-x-auto p-0">
                <Table>
                  <TableHeader><TableRow><TableHead>NIP nabywcy</TableHead><TableHead>Nabywca</TableHead><TableHead className="text-right">Towary (zł)</TableHead><TableHead className="text-right">Usługi (zł)</TableHead></TableRow></TableHeader>
                  <TableBody>
                    {data.vat27.rows.map(r => <TableRow key={r.nip}><TableCell className="font-mono">{r.nip}</TableCell><TableCell>{r.name}</TableCell><TableCell className="text-right tabular-nums">{zl(r.goods)}</TableCell><TableCell className="text-right tabular-nums">{zl(r.services)}</TableCell></TableRow>)}
                    {!data.vat27.rows.length && <TableRow><TableCell colSpan={4} className="py-6 text-center text-sm text-muted-foreground">Brak sprzedaży z odwrotnym obciążeniem — VAT-27 nie składasz.</TableCell></TableRow>}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
            <p className="mt-2 text-xs text-muted-foreground">Faktura KSeF nie rozróżnia towarów i usług przy odwrotnym obciążeniu — kwoty pokazujemy jako towary; przenieś usługi przy przepisywaniu do formularza.</p>
          </TabsContent>

          <TabsContent value="zd" className="space-y-4">
            <label className="flex items-center gap-2 text-sm print:hidden"><Switch checked={earlier} onCheckedChange={setEarlier} /> pokaż też faktury, dla których 90 dni minęło wcześniej (nieskorygowane)</label>
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-base">Sprzedaż — ulga na złe długi (art. 89a, załącznik VAT-ZD)</CardTitle><CardDescription>Zmniejszasz podstawę i VAT należny w JPK_V7 za okres, w którym minęło 90 dni od terminu płatności, jeśli faktura nadal nie jest zapłacona i nie minęły 3 lata od końca roku wystawienia. Do JPK dołączasz zawiadomienie VAT-ZD. Sprawdź, czy dłużnik jest czynnym podatnikiem VAT i nie jest w upadłości ani likwidacji.</CardDescription></CardHeader>
              <CardContent className="overflow-x-auto p-0">{badTable(data.badDebtsSales, 'sale')}</CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-base">Zakupy — obowiązek korekty odliczenia (art. 89b)</CardTitle><CardDescription>Jeśli nie zapłacisz faktury w ciągu 90 dni od terminu, zmniejszasz VAT naliczony w okresie, w którym minął 90. dzień. Po zapłacie zwiększasz odliczenie w okresie zapłaty.</CardDescription></CardHeader>
              <CardContent className="overflow-x-auto p-0">{badTable(data.badDebtsPurchases, 'purchase')}</CardContent>
            </Card>
            <p className="text-xs text-muted-foreground">Korekty wpisujesz w JPK_V7 jako wiersze ewidencji z ujemnymi kwotami i oznaczeniem korekty z art. 89a/89b. Ten ekran nie zmienia automatycznie pliku JPK — wygeneruj go w Rejestry VAT i JPK po wprowadzeniu korekt.</p>
          </TabsContent>

          <TabsContent value="oss">
            <ViuDoPanel companyId={cid} month={month} />
          </TabsContent>
        </Tabs>
      )}
    </div>
  )
}
