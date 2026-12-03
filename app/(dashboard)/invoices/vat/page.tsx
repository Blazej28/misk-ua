'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { AlertTriangle, ArrowLeft, Download, FileCode, Loader2, Save, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { api } from '@/components/invoicing/api'
import { TAX_OFFICES } from '@/lib/jpk/tax-offices'
import type { VatRegister, VatRow } from '@/lib/jpk/vat-register'
import { InfoTip } from '@/components/personal/info-tip'
import { JpkReconcileCard } from '@/components/invoicing/jpk-reconcile-card'
import type { PurchaseReconciliation } from '@/lib/jpk/reconcile'
import { SendToMfDialog } from '@/components/mf/send-to-mf-dialog'

interface Settings {
  jpk_period: 'M' | 'K'
  jpk_tax_office: string
  jpk_taxpayer_kind: 'company' | 'person'
  jpk_first_name: string
  jpk_last_name: string
  jpk_birth_date: string
  jpk_email: string
  jpk_phone: string
  jpk_tax_basis: 'sale' | 'issue'
  nip: string
  fullName: string
}

interface JpkFile {
  id: string
  variant: 'M' | 'K'
  year: number
  month: number
  purpose: number
  has_declaration: boolean
  tax_due: number
  tax_deductible: number
  to_pay: number
  excess: number
  carry_over: number
  refund: boolean
  sales_count: number
  purchase_count: number
  created_at: string
}

const MONTHS = ['styczeń', 'luty', 'marzec', 'kwiecień', 'maj', 'czerwiec', 'lipiec', 'sierpień', 'wrzesień', 'październik', 'listopad', 'grudzień']
const pln = (v: number) => (v ?? 0).toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const selectCls = 'h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm shadow-xs'

const SALE_COLS: [string, string][] = [
  ['K_19', 'Netto 23%'], ['K_20', 'VAT 23%'], ['K_17', 'Netto 8%'], ['K_18', 'VAT 8%'], ['K_15', 'Netto 5%'], ['K_16', 'VAT 5%'],
  ['K_13', '0% kraj'], ['K_21', 'WDT'], ['K_22', 'Eksport'], ['K_10', 'Zwolnione'], ['K_11', 'Poza krajem'],
]
const PURCHASE_COLS: [string, string][] = [['K_40', 'Netto ŚT'], ['K_41', 'VAT ŚT'], ['K_42', 'Netto pozostałe'], ['K_43', 'VAT pozostałe']]

function defaultPeriod() {
  const d = new Date()
  d.setDate(1)
  d.setMonth(d.getMonth() - 1)
  return { year: d.getFullYear(), month: d.getMonth() + 1 }
}

export default function VatJpkPage() {
  const { activeCompany } = useApp()
  const [period, setPeriod] = useState(defaultPeriod)
  const [reg, setReg] = useState<VatRegister | null>(null)
  const [reconcile, setReconcile] = useState<PurchaseReconciliation | null>(null)
  const [loading, setLoading] = useState(false)
  const [settings, setSettings] = useState<Settings | null>(null)
  const [files, setFiles] = useState<JpkFile[]>([])
  const [carry, setCarry] = useState('')
  const [refund, setRefund] = useState(false)
  const [purpose, setPurpose] = useState<1 | 2>(1)
  const [busy, setBusy] = useState(false)
  const cid = activeCompany?.id

  const loadRegister = useCallback(async () => {
    if (!cid) return
    setLoading(true)
    try {
      const r = await api<{ register: VatRegister; reconcile: PurchaseReconciliation | null }>(`/api/invoicing/jpk/register?company_id=${cid}&year=${period.year}&month=${period.month}`)
      setReg(r.register)
      setReconcile(r.reconcile ?? null)
    } catch (e) {
      toast.error((e as Error).message)
      setReg(null)
      setReconcile(null)
    } finally {
      setLoading(false)
    }
  }, [cid, period])

  const loadFiles = useCallback(async () => {
    if (!cid) return
    try {
      const r = await api<{ files: JpkFile[]; suggestedCarryOver: number }>(
        `/api/invoicing/jpk/files?company_id=${cid}&year=${period.year}&month=${period.month}`,
      )
      setFiles(r.files)
      setCarry(r.suggestedCarryOver ? String(r.suggestedCarryOver) : '')
      setPurpose(r.files.some(f => f.year === period.year && f.month === period.month) ? 2 : 1)
    } catch {
      setFiles([])
    }
  }, [cid, period])

  useEffect(() => {
    loadRegister()
    loadFiles()
  }, [loadRegister, loadFiles])

  useEffect(() => {
    if (!cid) return
    api<{ settings: Settings }>(`/api/invoicing/jpk/settings?company_id=${cid}`)
      .then(r => setSettings(r.settings))
      .catch(e => toast.error((e as Error).message))
  }, [cid])

  const saveSettings = async () => {
    if (!settings || !cid) return
    setBusy(true)
    try {
      await api('/api/invoicing/jpk/settings', { method: 'PUT', body: JSON.stringify({ ...settings, company_id: cid }) })
      toast.success('Zapisano dane do JPK')
      loadRegister()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const generate = async () => {
    if (!cid) return
    setBusy(true)
    try {
      const r = await api<{ id: string; declaration: { toPay: number; excess: number } | null }>('/api/invoicing/jpk/files', {
        method: 'POST',
        body: JSON.stringify({ company_id: cid, year: period.year, month: period.month, purpose, carry_over: carry, refund }),
      })
      toast.success(
        r.declaration
          ? r.declaration.toPay
            ? `Plik gotowy. VAT do zapłaty: ${r.declaration.toPay} zł`
            : `Plik gotowy. Nadwyżka VAT: ${r.declaration.excess} zł`
          : 'Plik gotowy (sama ewidencja, deklaracja w ostatnim miesiącu kwartału)',
      )
      window.location.href = `/api/invoicing/jpk/files/${r.id}?company_id=${cid}`
      loadFiles()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const removeFile = async (f: JpkFile) => {
    if (!cid) return
    try {
      await api(`/api/invoicing/jpk/files/${f.id}?company_id=${cid}`, { method: 'DELETE' })
      loadFiles()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const years = useMemo(() => {
    const y = new Date().getFullYear()
    return [y + 1, y, y - 1, y - 2]
  }, [])
  const isQuarterEnd = period.month % 3 === 0
  const csv = (kind: string) => `/api/invoicing/jpk/register?company_id=${cid}&year=${period.year}&month=${period.month}&format=csv&kind=${kind}`

  if (!activeCompany) return <div className="p-6 text-muted-foreground">Wybierz firmę.</div>

  return (
    <div className="space-y-6 p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon" asChild>
            <Link href="/invoices?tab=sales">
              <ArrowLeft className="h-4 w-4" />
            </Link>
          </Button>
          <div>
            <h1 className="text-2xl font-semibold">Rejestry VAT i JPK <InfoTip icon="help" label="Co tu widać?">Ewidencja sprzedaży i zakupów oraz plik JPK_V7M / JPK_V7K</InfoTip></h1>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <select className={selectCls} value={period.month} onChange={e => setPeriod(p => ({ ...p, month: Number(e.target.value) }))}>
            {MONTHS.map((m, i) => (
              <option key={m} value={i + 1}>
                {m}
              </option>
            ))}
          </select>
          <select className={selectCls} value={period.year} onChange={e => setPeriod(p => ({ ...p, year: Number(e.target.value) }))}>
            {years.map(y => (
              <option key={y}>{y}</option>
            ))}
          </select>
        </div>
      </div>

      {reg && (
        <div className="grid gap-3 sm:grid-cols-3">
          <Summary label="VAT należny" value={reg.taxDue} />
          <Summary label="VAT naliczony" value={reg.taxDeductible} />
          <Summary label={reg.taxDue >= reg.taxDeductible ? 'Różnica do zapłaty' : 'Nadwyżka naliczonego'} value={Math.abs(reg.taxDue - reg.taxDeductible)} />
        </div>
      )}
      {reg?.warnings.map(w => (
        <div key={w} className="flex items-center gap-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
          <AlertTriangle className="h-4 w-4 shrink-0" /> {w}
        </div>
      ))}

      {reg && cid && (
        <JpkReconcileCard
          companyId={cid}
          register={reg}
          reconcile={reconcile}
          monthLabel={`${MONTHS[period.month - 1]} ${period.year}`}
          onBooked={loadRegister}
        />
      )}

      <Tabs defaultValue="sales">
        <TabsList>
          <TabsTrigger value="sales">Sprzedaż {reg ? `(${reg.sales.length})` : ''}</TabsTrigger>
          <TabsTrigger value="purchases">Zakupy {reg ? `(${reg.purchases.length})` : ''}</TabsTrigger>
          <TabsTrigger value="jpk">Plik JPK</TabsTrigger>
        </TabsList>

        <TabsContent value="sales" className="space-y-3">
          <div className="flex justify-end">
            <Button variant="outline" size="sm" asChild>
              <a href={csv('sales')}>
                <Download className="mr-2 h-4 w-4" /> CSV
              </a>
            </Button>
          </div>
          <RegisterTable rows={reg?.sales ?? []} cols={SALE_COLS} totals={reg?.salesTotals ?? {}} loading={loading} dateLabel="Data sprzedaży" />
        </TabsContent>

        <TabsContent value="purchases" className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm text-muted-foreground">
              Zakupy to faktury z KSeF i ze zdjęć zaksięgowane jako koszt z datą księgowania w tym miesiącu. Niezaksięgowane są w karcie „Porównanie z JPK” wyżej.
            </p>
            <Button variant="outline" size="sm" asChild>
              <a href={csv('purchases')}>
                <Download className="mr-2 h-4 w-4" /> CSV
              </a>
            </Button>
          </div>
          <RegisterTable rows={reg?.purchases ?? []} cols={PURCHASE_COLS} totals={reg?.purchaseTotals ?? {}} loading={loading} dateLabel="Data wpływu" />
        </TabsContent>

        <TabsContent value="jpk" className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Wygeneruj JPK za {MONTHS[period.month - 1]} {period.year}</CardTitle>
              <CardDescription>
                {settings?.jpk_period === 'K'
                  ? isQuarterEnd
                    ? `JPK_V7K z deklaracją za ${period.month / 3}. kwartał`
                    : 'JPK_V7K: w tym miesiącu sama ewidencja, deklaracja w ostatnim miesiącu kwartału'
                  : 'JPK_V7M: ewidencja i deklaracja za miesiąc'}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label>Cel złożenia</Label>
                  <select className={selectCls} value={purpose} onChange={e => setPurpose(Number(e.target.value) as 1 | 2)}>
                    <option value={1}>Złożenie</option>
                    <option value={2}>Korekta</option>
                  </select>
                </div>
                {(settings?.jpk_period !== 'K' || isQuarterEnd) && (
                  <div className="space-y-1">
                    <Label>Nadwyżka z poprzedniego okresu (P_39, zł)</Label>
                    <Input inputMode="numeric" value={carry} onChange={e => setCarry(e.target.value.replace(/\D/g, ''))} placeholder="0" />
                  </div>
                )}
              </div>
              {(settings?.jpk_period !== 'K' || isQuarterEnd) && (
                <label className="flex items-center gap-2 text-sm">
                  <Switch checked={refund} onCheckedChange={setRefund} /> Nadwyżkę zwrócić na rachunek (60 dni) zamiast przenieść
                </label>
              )}
              <Button onClick={generate} disabled={busy}>
                {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <FileCode className="mr-2 h-4 w-4" />} Generuj i pobierz XML
              </Button>
              <p className="text-xs text-muted-foreground">
                Plik podpisz i wyślij przez e-Deklaracje / Klienta JPK WEB albo przekaż księgowej. Sprawdź kwoty przed wysyłką: aplikacja nie
                obsługuje jeszcze korekt in minus z art. 89a, procedur szczególnych (marża w deklaracji) ani oznaczeń TP/MPP.
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Dane podatnika</CardTitle>
              <CardDescription>NIP i nazwa z karty firmy: {settings ? `${settings.nip || 'brak NIP'} · ${settings.fullName}` : '…'}</CardDescription>
            </CardHeader>
            {settings && (
              <CardContent className="space-y-3">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <Label>Rozliczenie VAT</Label>
                    <select className={selectCls} value={settings.jpk_period} onChange={e => setSettings({ ...settings, jpk_period: e.target.value as 'M' | 'K' })}>
                      <option value="M">Miesięczne (JPK_V7M)</option>
                      <option value="K">Kwartalne (JPK_V7K)</option>
                    </select>
                  </div>
                  <div className="space-y-1">
                    <Label>Moment podatkowy sprzedaży</Label>
                    <select className={selectCls} value={settings.jpk_tax_basis} onChange={e => setSettings({ ...settings, jpk_tax_basis: e.target.value as 'sale' | 'issue' })}>
                      <option value="sale">Data sprzedaży</option>
                      <option value="issue">Data wystawienia</option>
                    </select>
                  </div>
                </div>
                <div className="space-y-1">
                  <Label>Urząd skarbowy</Label>
                  <select className={selectCls} value={settings.jpk_tax_office} onChange={e => setSettings({ ...settings, jpk_tax_office: e.target.value })}>
                    <option value="">Wybierz…</option>
                    {TAX_OFFICES.map(([code, name]) => (
                      <option key={code} value={code}>
                        {code} {name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <Label>Podatnik</Label>
                  <select className={selectCls} value={settings.jpk_taxpayer_kind} onChange={e => setSettings({ ...settings, jpk_taxpayer_kind: e.target.value as 'company' | 'person' })}>
                    <option value="company">Spółka / osoba prawna</option>
                    <option value="person">Osoba fizyczna (JDG)</option>
                  </select>
                </div>
                {settings.jpk_taxpayer_kind === 'person' && (
                  <div className="grid gap-3 sm:grid-cols-3">
                    <div className="space-y-1">
                      <Label>Imię</Label>
                      <Input value={settings.jpk_first_name} onChange={e => setSettings({ ...settings, jpk_first_name: e.target.value })} />
                    </div>
                    <div className="space-y-1">
                      <Label>Nazwisko</Label>
                      <Input value={settings.jpk_last_name} onChange={e => setSettings({ ...settings, jpk_last_name: e.target.value })} />
                    </div>
                    <div className="space-y-1">
                      <Label>Data urodzenia</Label>
                      <Input type="date" value={settings.jpk_birth_date} onChange={e => setSettings({ ...settings, jpk_birth_date: e.target.value })} />
                    </div>
                  </div>
                )}
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <Label>E-mail kontaktowy</Label>
                    <Input value={settings.jpk_email} onChange={e => setSettings({ ...settings, jpk_email: e.target.value })} />
                  </div>
                  <div className="space-y-1">
                    <Label>Telefon</Label>
                    <Input value={settings.jpk_phone} onChange={e => setSettings({ ...settings, jpk_phone: e.target.value })} />
                  </div>
                </div>
                <Button variant="outline" onClick={saveSettings} disabled={busy}>
                  <Save className="mr-2 h-4 w-4" /> Zapisz
                </Button>
              </CardContent>
            )}
          </Card>

          <Card className="lg:col-span-2">
            <CardHeader>
              <CardTitle>Wygenerowane pliki</CardTitle>
            </CardHeader>
            <CardContent>
              {files.length === 0 ? (
                <p className="text-sm text-muted-foreground">Brak plików.</p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Okres</TableHead>
                      <TableHead>Rodzaj</TableHead>
                      <TableHead className="text-right">Należny</TableHead>
                      <TableHead className="text-right">Naliczony</TableHead>
                      <TableHead className="text-right">Wynik</TableHead>
                      <TableHead>Utworzono</TableHead>
                      <TableHead />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {files.map(f => (
                      <TableRow key={f.id}>
                        <TableCell>
                          {MONTHS[f.month - 1]} {f.year}
                        </TableCell>
                        <TableCell>
                          JPK_V7{f.variant} {f.purpose === 2 && <Badge variant="secondary">korekta</Badge>}
                          {!f.has_declaration && <span className="ml-1 text-xs text-muted-foreground">bez deklaracji</span>}
                        </TableCell>
                        <TableCell className="text-right">{pln(f.tax_due)}</TableCell>
                        <TableCell className="text-right">{pln(f.tax_deductible)}</TableCell>
                        <TableCell className="text-right">
                          {f.has_declaration ? (f.to_pay ? `do zapłaty ${f.to_pay} zł` : `nadwyżka ${f.excess} zł${f.refund ? ' (zwrot)' : ''}`) : '—'}
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">{new Date(f.created_at).toLocaleString('pl-PL')}</TableCell>
                        <TableCell className="text-right">
                          <Button variant="ghost" size="icon" asChild>
                            <a href={`/api/invoicing/jpk/files/${f.id}?company_id=${cid}`} title="Pobierz XML">
                              <Download className="h-4 w-4" />
                            </a>
                          </Button>
                          {cid && <SendToMfDialog companyId={cid} source="jpk_v7" sourceId={f.id} title={`JPK_V7${f.variant} ${MONTHS[f.month - 1]} ${f.year}`} owner={{ nip: activeCompany?.nip }} />}
                          <Button variant="ghost" size="icon" onClick={() => removeFile(f)} title="Usuń z historii">
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  )
}

function Summary({ label, value }: { label: string; value: number }) {
  return (
    <Card>
      <CardContent className="p-4">
        <div className="text-sm text-muted-foreground">{label}</div>
        <div className="text-xl font-semibold tabular-nums">{pln(value)} zł</div>
      </CardContent>
    </Card>
  )
}

function RegisterTable({
  rows,
  cols,
  totals,
  loading,
  dateLabel,
}: {
  rows: VatRow[]
  cols: [string, string][]
  totals: Record<string, number>
  loading: boolean
  dateLabel: string
}) {
  const used = cols.filter(([k]) => totals[k])
  const shown = used.length ? used : cols.slice(0, 2)
  if (loading) return <div className="flex justify-center p-8"><Loader2 className="h-5 w-5 animate-spin" /></div>
  if (!rows.length) return <p className="p-6 text-center text-sm text-muted-foreground">Brak pozycji w tym miesiącu.</p>
  return (
    <div className="overflow-x-auto rounded-md border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Lp</TableHead>
            <TableHead>Dokument</TableHead>
            <TableHead>Data wyst.</TableHead>
            <TableHead>{dateLabel}</TableHead>
            <TableHead>Kontrahent</TableHead>
            {shown.map(([k, l]) => (
              <TableHead key={k} className="text-right" title={k}>
                {l}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map(r => (
            <TableRow key={r.source + r.id}>
              <TableCell>{r.lp}</TableCell>
              <TableCell>
                <div className="font-medium">
                  {r.source === 'app' ? <Link href={`/invoices/sales/${r.id}`} className="hover:underline">{r.doc_number}</Link> : r.source === 'kasa' ? <Link href="/invoices?tab=sales#sprzedaz-z-kasy" className="hover:underline">{r.doc_number}</Link> : r.doc_number}
                </div>
                <div className="flex flex-wrap gap-1 text-xs text-muted-foreground">
                  {r.mark === 'KSEF' ? 'KSeF' : r.mark}
                  {r.doc_type && <span>· {r.doc_type}</span>}
                  {r.gtu.map(g => (
                    <Badge key={g} variant="outline" className="px-1 py-0 text-[10px]">
                      {g}
                    </Badge>
                  ))}
                </div>
                {r.warnings.map(w => (
                  <div key={w} className="text-xs text-amber-700 dark:text-amber-300">
                    {w}
                  </div>
                ))}
              </TableCell>
              <TableCell className="whitespace-nowrap">{r.issue_date}</TableCell>
              <TableCell className="whitespace-nowrap">{r.other_date ?? '—'}</TableCell>
              <TableCell>
                <div>{r.counterparty_name}</div>
                <div className="text-xs text-muted-foreground">
                  {r.country ?? ''}
                  {r.counterparty_id}
                </div>
              </TableCell>
              {shown.map(([k]) => (
                <TableCell key={k} className="text-right tabular-nums">
                  {r.k[k] ? pln(r.k[k]) : ''}
                </TableCell>
              ))}
            </TableRow>
          ))}
          <TableRow className="font-semibold">
            <TableCell colSpan={5}>Razem</TableCell>
            {shown.map(([k]) => (
              <TableCell key={k} className="text-right tabular-nums">
                {pln(totals[k] ?? 0)}
              </TableCell>
            ))}
          </TableRow>
        </TableBody>
      </Table>
    </div>
  )
}
