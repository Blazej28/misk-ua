'use client'

import { APP_LOCALE } from '@/lib/country'
import { useCallback, useEffect, useState } from 'react'
import {
  AlertTriangle,
  Building,
  EyeOff,
  Loader2,
  Package,
  Pencil,
  Plus,
  Printer,
  RefreshCw,
  Trash2,
  TrendingUp,
} from 'lucide-react'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  KST_PRESETS,
  METHOD_LABELS,
  type DepreciationEntry,
  type DepreciationMethod,
  type DualDepreciationEntry,
} from '@/lib/assets/depreciation'
import type { AssetYearRow, FixedAsset } from '@/lib/assets/server'
import { InfoTip } from '@/components/personal/info-tip'
import { ACQUISITION_TYPES, DISPOSAL_TYPES } from '@/lib/gl/jpk-st-kr'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import type { AssetCandidate } from '@/lib/assets/candidates'
import {
  assetFormWarnings,
  CAR_KIND_LABEL,
  carCostLimit,
  isPassengerCarKst,
  type CarKind,
} from '@/lib/assets/car-limit'

interface Data {
  ready: boolean
  year: number
  rows: AssetYearRow[]
  equipment?: FixedAsset[]
  candidates: AssetCandidate[]
  canEdit: boolean
}

const pln = (v: number | null | undefined) =>
  (v ?? 0).toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const selectCls = 'h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm shadow-xs'
const EMPTY = {
  id: '',
  kind: 'st',
  name: '',
  inventory_number: '',
  kst: '',
  acquisition_date: '',
  commissioning_date: '',
  document_number: '',
  ksef_invoice_id: '',
  ksef_line_no: '',
  initial_value: '',
  method: 'linear',
  rate: '20',
  degressive_factor: '2',
  opening_depreciation: '',
  opening_month: '',
  cost_limit: '',
  book_method: '',
  book_rate: '',
  book_degressive_factor: '2',
  book_opening_depreciation: '',
  acquisition_type: '',
  disposal_type: '',
  disposal_document: '',
  disposal_ksef: '',
  liquidation_date: '',
  liquidation_reason: '',
  location: '',
  person_responsible: '',
  notes: '',
}
type Form = typeof EMPTY

export default function FixedAssetsPage() {
  const { activeCompany } = useApp()
  const [year, setYear] = useState(() => new Date().getFullYear())
  const [tab, setTab] = useState<'st' | 'wyp'>('st')
  const [data, setData] = useState<Data | null>(null)
  const [loading, setLoading] = useState(false)
  const [form, setForm] = useState<Form | null>(null)
  const [busy, setBusy] = useState(false)
  const [plan, setPlan] = useState<{
    asset: FixedAsset
    plan: DepreciationEntry[]
    dual?: DualDepreciationEntry[] | null
  } | null>(null)
  const [improve, setImprove] = useState<{
    asset_id: string
    change_date: string
    amount: string
    document_number: string
  } | null>(null)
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
      const res = await fetch('/api/srodki-trwale', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ company_id: cid, ...payload }),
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
      setBusy(false)
    }
  }

  const openPlan = async (id: string) => {
    const res = await fetch(`/api/srodki-trwale?company_id=${cid}&asset_id=${id}`)
    const json = await res.json()
    if (!res.ok) return toast.error(json.error || 'Nie udało się')
    setPlan(json)
  }

  if (!activeCompany)
    return <div className="flex h-[50vh] items-center justify-center text-muted-foreground">Wybierz firmę u góry.</div>

  const set = (k: keyof Form, v: string) => setForm(f => (f ? { ...f, [k]: v } : f))
  const t = (data?.rows ?? []).reduce(
    (a, r) => ({
      value: a.value + r.valueEnd,
      start: a.start + r.accumulatedStart,
      year: a.year + r.yearAmount,
      tax: a.tax + r.yearTaxCost,
      net: a.net + r.netEnd,
      book: a.book + (r.bookYear ?? 0),
    }),
    { value: 0, start: 0, year: 0, tax: 0, net: 0, book: 0 },
  )
  const showBook = (data?.rows ?? []).some(r => r.asset.book_method)

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between print:hidden">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
            <Building className="h-6 w-6 text-primary" /> Środki trwałe i wyposażenie{' '}
            <InfoTip icon="help" label="Co tu widać?">
              Ewidencja środków trwałych i WNiP (powyżej 10 000 грн) z planem amortyzacji i odpisami do KPiR i ksiąg
              oraz ewidencja wyposażenia (powyżej 1 500 грн). Propozycje podpowiadamy z faktur zakupowych z KSeF.
            </InfoTip>
          </h1>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <div className="space-y-1">
            <Label className="text-xs">Rok</Label>
            <Input
              aria-label="Rok"
              type="number"
              className="w-24"
              value={year}
              onChange={e => setYear(Number(e.target.value) || new Date().getFullYear())}
            />
          </div>
          <Button aria-label="Odśwież" variant="outline" size="icon" onClick={load} disabled={loading}>
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </Button>
          <Button variant="outline" onClick={() => window.print()}>
            <Printer className="mr-2 h-4 w-4" /> Drukuj
          </Button>
          {data?.canEdit &&
            (tab === 'wyp' ? (
              <Button
                onClick={() =>
                  setForm({ ...EMPTY, kind: 'wyp', method: 'none', rate: '0', acquisition_date: `${year}-01-01` })
                }
              >
                <Plus className="mr-2 h-4 w-4" /> Dodaj wyposażenie
              </Button>
            ) : (
              <Button onClick={() => setForm({ ...EMPTY, commissioning_date: `${year}-01-01` })}>
                <Plus className="mr-2 h-4 w-4" /> Dodaj składnik
              </Button>
            ))}
        </div>
      </div>
      <div className="hidden print:block">
        <h2 className="text-lg font-semibold">
          {tab === 'wyp' ? 'Ewidencja wyposażenia' : 'Ewidencja środków trwałych i WNiP'} {year}: {activeCompany.name}
        </h2>
      </div>

      {data && !data.ready && (
        <Card className="border-amber-500/40">
          <CardContent className="flex gap-2 p-4 text-sm">
            <AlertTriangle className="h-4 w-4 text-amber-700 dark:text-amber-400" /> Ewidencja zacznie działać po
            uruchomieniu skryptów SQL 042-srodki-trwale.sql i 127-ewidencja-wyposazenia.sql.
          </CardContent>
        </Card>
      )}

      {data && data.candidates.length > 0 && data.canEdit && (
        <Card className="print:hidden">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Propozycje z faktur zakupowych ({data.candidates.length})</CardTitle>
            <CardDescription>
              Pozycje z faktur KSeF z {year} r. powyżej 1 500 грн za sztukę i faktury oznaczone jako „Środek trwały”,
              których nie ma jeszcze w ewidencji. Powyżej 10 000 грн to zwykle środek trwały, od 1 500 грн wyposażenie.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {data.candidates.map(c => {
              const take = (kind: 'st' | 'wyp') =>
                setForm({
                  ...EMPTY,
                  kind,
                  ...(kind === 'wyp' ? { method: 'none', rate: '0' } : {}),
                  name: c.name,
                  acquisition_date: c.issue_date,
                  commissioning_date: c.booking_date || c.issue_date,
                  document_number: c.invoice_number || '',
                  ksef_invoice_id: c.invoice_id,
                  ksef_line_no: c.line_no,
                  initial_value: c.value.toFixed(2),
                })
              return (
                <div
                  key={`${c.invoice_id}:${c.line_no}`}
                  className="flex flex-wrap items-center justify-between gap-2 rounded border p-2 text-sm"
                >
                  <span className="min-w-0">
                    <span className="font-medium">{c.name}</span> · <strong>{pln(c.value)} грн</strong>
                    <span className="block text-xs text-muted-foreground">
                      {c.issue_date} · {c.invoice_number} · {c.seller_name}
                    </span>
                  </span>
                  <span className="flex flex-wrap gap-1">
                    <Button size="sm" variant={c.kind === 'st' ? 'default' : 'outline'} onClick={() => take('st')}>
                      Przyjmij jako ŚT
                    </Button>
                    <Button size="sm" variant={c.kind === 'wyp' ? 'default' : 'outline'} onClick={() => take('wyp')}>
                      Przyjmij jako wyposażenie
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      title="To nie jest środek trwały ani wyposażenie"
                      onClick={() =>
                        post({ action: 'skip', ksef_invoice_id: c.invoice_id, line_no: c.line_no }, 'Pominięto')
                      }
                    >
                      <EyeOff className="mr-1 h-3.5 w-3.5" /> Pomiń
                    </Button>
                  </span>
                </div>
              )
            })}
          </CardContent>
        </Card>
      )}

      <Tabs value={tab} onValueChange={v => setTab(v as 'st' | 'wyp')}>
        <TabsList className="print:hidden">
          <TabsTrigger value="st">
            <Building className="mr-1 h-4 w-4" /> Środki trwałe i WNiP ({data?.rows.length ?? 0})
          </TabsTrigger>
          <TabsTrigger value="wyp">
            <Package className="mr-1 h-4 w-4" /> Wyposażenie ({data?.equipment?.length ?? 0})
          </TabsTrigger>
        </TabsList>
        <TabsContent value="st">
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
                    {showBook && (
                      <TableHead className="text-right" title="Odpisy wg planu bilansowego (ustawa o rachunkowości)">
                        Bilansowo {year}
                      </TableHead>
                    )}
                    <TableHead className="text-right">Wartość netto 31.12</TableHead>
                    <TableHead className="print:hidden" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(data?.rows ?? []).length === 0 && (
                    <TableRow>
                      <TableCell colSpan={showBook ? 12 : 11}>
                        <EmptyState
                          title="Brak środków trwałych"
                          hint="Środek trwały to rzecz używana w firmie dłużej niż rok i droższa niż 10 000 грн netto (np. auto, maszyna, komputer). Tańsze rzeczy dodaj jako wyposażenie."
                        />
                      </TableCell>
                    </TableRow>
                  )}
                  {(data?.rows ?? []).map(r => (
                    <TableRow key={r.asset.id} className={r.asset.liquidation_date ? 'opacity-60' : ''}>
                      <TableCell>{r.asset.inventory_number}</TableCell>
                      <TableCell>
                        <div className="font-medium">{r.asset.name}</div>
                        {r.asset.kind === 'wnip' && (
                          <Badge variant="outline" className="text-[10px]">
                            WNiP
                          </Badge>
                        )}
                        {r.asset.liquidation_date && (
                          <div className="text-[10px] text-muted-foreground">
                            Zlikwidowany {r.asset.liquidation_date}
                          </div>
                        )}
                      </TableCell>
                      <TableCell>{r.asset.kst}</TableCell>
                      <TableCell>{r.asset.commissioning_date}</TableCell>
                      <TableCell>
                        {METHOD_LABELS[r.asset.method]}
                        {r.asset.method !== 'none' && r.asset.method !== 'one_time'
                          ? ` ${String(r.asset.rate).replace('.', ',')}%`
                          : ''}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{pln(r.valueEnd)}</TableCell>
                      <TableCell className="text-right tabular-nums">{pln(r.accumulatedStart)}</TableCell>
                      <TableCell className="text-right tabular-nums">{pln(r.yearAmount)}</TableCell>
                      <TableCell className="text-right tabular-nums">{pln(r.yearTaxCost)}</TableCell>
                      {showBook && (
                        <TableCell className="text-right tabular-nums">
                          {r.asset.book_method ? (
                            pln(r.bookYear)
                          ) : (
                            <span className="text-muted-foreground">jak podatkowo</span>
                          )}
                        </TableCell>
                      )}
                      <TableCell className="text-right tabular-nums">{pln(r.netEnd)}</TableCell>
                      <TableCell className="whitespace-nowrap print:hidden">
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-7 w-7"
                          title="Plan amortyzacji"
                          onClick={() => openPlan(r.asset.id)}
                        >
                          <TrendingUp className="h-3.5 w-3.5" />
                        </Button>
                        {data?.canEdit && (
                          <>
                            <Button
                              size="icon"
                              variant="ghost"
                              className="h-7 w-7"
                              title="Edytuj"
                              onClick={() =>
                                setForm(
                                  Object.fromEntries(
                                    Object.keys(EMPTY).map(k => [
                                      k,
                                      String((r.asset as unknown as Record<string, unknown>)[k] ?? ''),
                                    ]),
                                  ) as Form,
                                )
                              }
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              size="icon"
                              variant="ghost"
                              className="h-7 w-7"
                              title="Ulepszenie"
                              onClick={() =>
                                setImprove({ asset_id: r.asset.id, change_date: '', amount: '', document_number: '' })
                              }
                            >
                              <Plus className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              size="icon"
                              variant="ghost"
                              className="h-7 w-7"
                              title="Usuń"
                              onClick={() =>
                                confirm('Usunąć składnik z ewidencji? Odpisy znikną z KPiR.') &&
                                post({ action: 'delete', id: r.asset.id }, 'Usunięto')
                              }
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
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
                    {showBook && <TableCell className="text-right tabular-nums">{pln(t.book)}</TableCell>}
                    <TableCell className="text-right tabular-nums">{pln(t.net)}</TableCell>
                    <TableCell className="print:hidden" />
                  </TableRow>
                </TableFooter>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>
        <TabsContent value="wyp">
          <Card>
            <CardContent className="overflow-x-auto p-0">
              <Table className="text-xs">
                <TableHeader>
                  <TableRow>
                    <TableHead>Lp.</TableHead>
                    <TableHead>Data nabycia</TableHead>
                    <TableHead>Nr dowodu zakupu</TableHead>
                    <TableHead>Nazwa wyposażenia</TableHead>
                    <TableHead className="text-right">Cena zakupu</TableHead>
                    <TableHead>Miejsce / osoba</TableHead>
                    <TableHead>Likwidacja (data, przyczyna)</TableHead>
                    <TableHead className="print:hidden" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(data?.equipment ?? []).length === 0 && (
                    <TableRow>
                      <TableCell colSpan={8} className="py-8 text-center text-muted-foreground">
                        Brak wyposażenia. Wpisz przedmioty o wartości powyżej 1 500 грн (do 10 000 грн), które nie są
                        środkami trwałymi.
                      </TableCell>
                    </TableRow>
                  )}
                  {(data?.equipment ?? []).map((a, i) => (
                    <TableRow key={a.id} className={a.liquidation_date ? 'opacity-60' : ''}>
                      <TableCell>{a.inventory_number || i + 1}</TableCell>
                      <TableCell>{a.acquisition_date || a.commissioning_date}</TableCell>
                      <TableCell>{a.document_number}</TableCell>
                      <TableCell className="font-medium">{a.name}</TableCell>
                      <TableCell className="text-right tabular-nums">{pln(a.initial_value)}</TableCell>
                      <TableCell>{[a.location, a.person_responsible].filter(Boolean).join(' · ')}</TableCell>
                      <TableCell>
                        {a.liquidation_date
                          ? `${a.liquidation_date}${a.liquidation_reason ? `, ${a.liquidation_reason}` : ''}`
                          : ''}
                      </TableCell>
                      <TableCell className="whitespace-nowrap print:hidden">
                        {data?.canEdit && (
                          <>
                            <Button
                              size="icon"
                              variant="ghost"
                              className="h-7 w-7"
                              title="Edytuj"
                              onClick={() =>
                                setForm(
                                  Object.fromEntries(
                                    Object.keys(EMPTY).map(k => [
                                      k,
                                      String((a as unknown as Record<string, unknown>)[k] ?? ''),
                                    ]),
                                  ) as Form,
                                )
                              }
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              size="icon"
                              variant="ghost"
                              className="h-7 w-7"
                              title="Usuń"
                              onClick={() =>
                                confirm('Usunąć pozycję z ewidencji wyposażenia?') &&
                                post({ action: 'delete', id: a.id }, 'Usunięto')
                              }
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
                <TableFooter>
                  <TableRow className="font-semibold">
                    <TableCell colSpan={4}>Razem w użytkowaniu</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {pln(
                        (data?.equipment ?? [])
                          .filter(a => !a.liquidation_date)
                          .reduce((s, a) => s + a.initial_value, 0),
                      )}
                    </TableCell>
                    <TableCell colSpan={3} />
                  </TableRow>
                </TableFooter>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      <Dialog open={!!form} onOpenChange={o => !o && setForm(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              {form?.kind === 'wyp'
                ? form.id
                  ? 'Edytuj wyposażenie'
                  : 'Nowe wyposażenie'
                : form?.id
                  ? 'Edytuj składnik'
                  : 'Nowy środek trwały / WNiP'}
            </DialogTitle>
            <DialogDescription>
              {form?.kind === 'wyp'
                ? 'Wyposażenie o wartości powyżej 1 500 грн. Nie amortyzujemy go: koszt idzie z faktury zakupu.'
                : 'Odpisy liczymy od miesiąca po przyjęciu do używania. Auto osobowe: wpisz limit 150 000 грн (100 000 грн dla aut spalinowych o wysokiej emisji).'}
            </DialogDescription>
          </DialogHeader>
          {form && (
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1 sm:col-span-2">
                <Label>Nazwa</Label>
                <Input aria-label="Nazwa" value={form.name} onChange={e => set('name', e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label>Rodzaj</Label>
                <select
                  aria-label="Rodzaj"
                  className={selectCls}
                  value={form.kind}
                  onChange={e =>
                    setForm(f =>
                      f
                        ? {
                            ...f,
                            kind: e.target.value,
                            ...(e.target.value === 'wyp'
                              ? { method: 'none', rate: '0' }
                              : f.kind === 'wyp'
                                ? { method: 'linear', rate: '20' }
                                : {}),
                          }
                        : f,
                    )
                  }
                >
                  <option value="st">Środek trwały</option>
                  <option value="wnip">Wartość niematerialna i prawna</option>
                  <option value="wyp">Wyposażenie</option>
                </select>
              </div>
              {form.kind !== 'wyp' && (
                <>
                  <div className="space-y-1">
                    <Label>Grupa KŚT i stawka (podpowiedź)</Label>
                    <select
                      aria-label="Grupa KŚT i stawka (podpowiedź)"
                      className={selectCls}
                      value=""
                      onChange={e => {
                        const p = KST_PRESETS[Number(e.target.value)]
                        if (p) {
                          set('kst', p.group)
                          set('rate', String(p.rate))
                          if (p.rate === 0) set('method', 'none')
                        }
                      }}
                    >
                      <option value="">wybierz…</option>
                      {KST_PRESETS.map((p, i) => (
                        <option key={i} value={i}>
                          {p.group}: {p.label} ({p.rate}%)
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <Label>Symbol KŚT</Label>
                    <Input aria-label="Symbol KŚT" value={form.kst} onChange={e => set('kst', e.target.value)} />
                  </div>
                </>
              )}
              <div className="space-y-1">
                <Label>Nr inwentarzowy</Label>
                <Input
                  aria-label="Nr inwentarzowy"
                  value={form.inventory_number}
                  onChange={e => set('inventory_number', e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label>Data nabycia</Label>
                <Input
                  aria-label="Data nabycia"
                  type="date"
                  value={form.acquisition_date}
                  onChange={e => set('acquisition_date', e.target.value)}
                />
              </div>
              {form.kind !== 'wyp' && (
                <div className="space-y-1">
                  <Label>Data przyjęcia do używania</Label>
                  <Input
                    aria-label="Data przyjęcia do używania"
                    type="date"
                    value={form.commissioning_date}
                    onChange={e => set('commissioning_date', e.target.value)}
                  />
                </div>
              )}
              <div className="space-y-1">
                <Label>Dowód nabycia</Label>
                <Input
                  aria-label="Dowód nabycia"
                  value={form.document_number}
                  onChange={e => set('document_number', e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label>{form.kind === 'wyp' ? 'Cena zakupu' : 'Wartość początkowa'}</Label>
                <Input
                  aria-label={form.kind === 'wyp' ? 'Cena zakupu' : 'Wartość początkowa'}
                  value={form.initial_value}
                  onChange={e => set('initial_value', e.target.value)}
                />
              </div>
              {form.kind !== 'wyp' && (
                <>
                  <div className="space-y-1">
                    <Label>Metoda</Label>
                    <select
                      aria-label="Metoda"
                      className={selectCls}
                      value={form.method}
                      onChange={e => set('method', e.target.value)}
                    >
                      {(Object.keys(METHOD_LABELS) as DepreciationMethod[]).map(m => (
                        <option key={m} value={m}>
                          {METHOD_LABELS[m]}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <Label>Stawka roczna %</Label>
                    <Input aria-label="Stawka roczna %" value={form.rate} onChange={e => set('rate', e.target.value)} />
                  </div>
                  {form.method === 'degressive' && (
                    <div className="space-y-1">
                      <Label>Współczynnik (do 2,0)</Label>
                      <Input
                        aria-label="Współczynnik (do 2,0)"
                        value={form.degressive_factor}
                        onChange={e => set('degressive_factor', e.target.value)}
                      />
                    </div>
                  )}
                  {isPassengerCarKst(form.kst) && (
                    <div className="space-y-1">
                      <Label>Rodzaj samochodu (limit)</Label>
                      <select
                        aria-label="Rodzaj samochodu (limit)"
                        className={selectCls}
                        value=""
                        onChange={e => {
                          const k = e.target.value as CarKind
                          if (!k) return
                          set(
                            'cost_limit',
                            String(carCostLimit(k, form.commissioning_date || form.acquisition_date || null)),
                          )
                        }}
                      >
                        <option value="">Wybierz, aby wpisać limit…</option>
                        {(Object.keys(CAR_KIND_LABEL) as CarKind[]).map(k => (
                          <option key={k} value={k}>
                            {CAR_KIND_LABEL[k]}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                  <div className="space-y-1">
                    <Label>Limit wartości (samochód osobowy)</Label>
                    <Input
                      aria-label="Limit wartości (samochód osobowy)"
                      value={form.cost_limit}
                      onChange={e => set('cost_limit', e.target.value)}
                      placeholder="100000 / 150000 / 225000"
                    />
                  </div>
                  {(() => {
                    const toNum = (v: string) => Number(String(v).replace(/\s/g, '').replace(',', '.')) || 0
                    const warnings = assetFormWarnings({
                      kind: form.kind,
                      kst: form.kst,
                      method: form.method,
                      initial_value: toNum(form.initial_value),
                      cost_limit: toNum(form.cost_limit) || null,
                    })
                    return warnings.length ? (
                      <div className="space-y-1 text-xs text-amber-700 sm:col-span-2">
                        {warnings.map(w => (
                          <p key={w} className="flex gap-1">
                            <AlertTriangle className="h-3.5 w-3.5 shrink-0" /> {w}
                          </p>
                        ))}
                      </div>
                    ) : null
                  })()}
                  <div className="space-y-1">
                    <Label>Umorzenie przeniesione z innego programu</Label>
                    <Input
                      aria-label="Umorzenie przeniesione z innego programu"
                      value={form.opening_depreciation}
                      onChange={e => set('opening_depreciation', e.target.value)}
                      placeholder="0,00"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label>Liczyć odpisy od miesiąca (RRRR-MM)</Label>
                    <Input
                      aria-label="Liczyć odpisy od miesiąca (RRRR-MM)"
                      value={form.opening_month}
                      onChange={e => set('opening_month', e.target.value)}
                      placeholder="np. 2026-01"
                    />
                  </div>
                  <div className="space-y-1 rounded-md border border-dashed p-3 sm:col-span-2">
                    <Label>Amortyzacja bilansowa (pełna księgowość)</Label>
                    <p className="text-xs text-muted-foreground">
                      Gdy spółka amortyzuje w księgach inaczej niż podatkowo (np. jednorazowo podatkowo, liniowo
                      bilansowo, inna stawka wg okresu użytkowania). Dekret AM idzie wg planu bilansowego; nadwyżka
                      ponad koszt podatkowy trafia na konto 400-NKUP, a nadwyżka podatkowa do CIT jako koszt spoza
                      ksiąg.
                    </p>
                    <div className="mt-2 grid gap-2 sm:grid-cols-3">
                      <div className="space-y-1">
                        <Label className="text-xs">Metoda bilansowa</Label>
                        <select
                          aria-label="Metoda bilansowa"
                          className={selectCls}
                          value={form.book_method}
                          onChange={e => set('book_method', e.target.value)}
                        >
                          <option value="">Taka sama jak podatkowa</option>
                          {(Object.keys(METHOD_LABELS) as DepreciationMethod[]).map(m => (
                            <option key={m} value={m}>
                              {METHOD_LABELS[m]}
                            </option>
                          ))}
                        </select>
                      </div>
                      {form.book_method && form.book_method !== 'none' && form.book_method !== 'one_time' && (
                        <div className="space-y-1">
                          <Label className="text-xs">Stawka bilansowa %</Label>
                          <Input
                            aria-label="Stawka bilansowa %"
                            value={form.book_rate}
                            onChange={e => set('book_rate', e.target.value)}
                            placeholder="np. 10"
                          />
                        </div>
                      )}
                      {form.book_method === 'degressive' && (
                        <div className="space-y-1">
                          <Label className="text-xs">Współczynnik bilansowy</Label>
                          <Input
                            aria-label="Współczynnik bilansowy"
                            value={form.book_degressive_factor}
                            onChange={e => set('book_degressive_factor', e.target.value)}
                          />
                        </div>
                      )}
                      {form.book_method && (
                        <div className="space-y-1">
                          <Label className="text-xs">Umorzenie bilansowe przeniesione</Label>
                          <Input
                            aria-label="Umorzenie bilansowe przeniesione"
                            value={form.book_opening_depreciation}
                            onChange={e => set('book_opening_depreciation', e.target.value)}
                            placeholder="jak podatkowe"
                          />
                        </div>
                      )}
                    </div>
                  </div>
                </>
              )}
              <div className="space-y-1">
                <Label>Miejsce użytkowania</Label>
                <Input
                  aria-label="Miejsce użytkowania"
                  value={form.location}
                  onChange={e => set('location', e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label>Osoba odpowiedzialna</Label>
                <Input
                  aria-label="Osoba odpowiedzialna"
                  value={form.person_responsible}
                  onChange={e => set('person_responsible', e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label>Data likwidacji / sprzedaży</Label>
                <Input
                  aria-label="Data likwidacji / sprzedaży"
                  type="date"
                  value={form.liquidation_date}
                  onChange={e => set('liquidation_date', e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label>Przyczyna likwidacji</Label>
                <Input
                  aria-label="Przyczyna likwidacji"
                  value={form.liquidation_reason}
                  onChange={e => set('liquidation_reason', e.target.value)}
                />
              </div>
              {form.kind !== 'wyp' && (
                <>
                  <div className="space-y-1">
                    <Label>Sposób nabycia</Label>
                    <select
                      aria-label="Sposób nabycia"
                      className={selectCls}
                      value={form.acquisition_type}
                      onChange={e => set('acquisition_type', e.target.value)}
                    >
                      <option value="">Automatycznie (faktura, gdy jest dowód)</option>
                      {Object.entries(ACQUISITION_TYPES).map(([k, l]) => (
                        <option key={k} value={k}>
                          {l}
                        </option>
                      ))}
                    </select>
                  </div>
                  {form.liquidation_date && (
                    <>
                      <div className="space-y-1">
                        <Label>Tytuł wykreślenia</Label>
                        <select
                          aria-label="Tytuł wykreślenia"
                          className={selectCls}
                          value={form.disposal_type}
                          onChange={e => set('disposal_type', e.target.value)}
                        >
                          <option value="">— wybierz —</option>
                          {Object.entries(DISPOSAL_TYPES).map(([k, l]) => (
                            <option key={k} value={k}>
                              {l}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="space-y-1">
                        <Label>Dokument wykreślenia (np. LT, faktura sprzedaży)</Label>
                        <Input
                          aria-label="Dokument wykreślenia (np. LT, faktura sprzedaży)"
                          value={form.disposal_document}
                          onChange={e => set('disposal_document', e.target.value)}
                        />
                      </div>
                      {form.disposal_type === 'S' && (
                        <div className="space-y-1">
                          <Label>Numer KSeF faktury sprzedaży</Label>
                          <Input
                            aria-label="Numer KSeF faktury sprzedaży"
                            value={form.disposal_ksef}
                            onChange={e => set('disposal_ksef', e.target.value)}
                            placeholder="np. 5265877635-20270115-…"
                          />
                        </div>
                      )}
                    </>
                  )}
                </>
              )}
              <div className="space-y-1 sm:col-span-2">
                <Label>Uwagi</Label>
                <Input aria-label="Uwagi" value={form.notes} onChange={e => set('notes', e.target.value)} />
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setForm(null)}>
              Anuluj
            </Button>
            <Button
              disabled={busy}
              onClick={async () => {
                if (form && (await post({ action: 'save', asset: form }, 'Zapisano'))) setForm(null)
              }}
            >
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Zapisz
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!improve} onOpenChange={o => !o && setImprove(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Ulepszenie (zwiększenie wartości)</DialogTitle>
            <DialogDescription>Zwiększa wartość początkową od następnego miesiąca.</DialogDescription>
          </DialogHeader>
          {improve && (
            <div className="grid gap-3">
              <div className="space-y-1">
                <Label>Data</Label>
                <Input
                  aria-label="Data"
                  type="date"
                  value={improve.change_date}
                  onChange={e => setImprove({ ...improve, change_date: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <Label>Kwota</Label>
                <Input
                  aria-label="Kwota"
                  value={improve.amount}
                  onChange={e => setImprove({ ...improve, amount: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <Label>Dowód</Label>
                <Input
                  aria-label="Dowód"
                  value={improve.document_number}
                  onChange={e => setImprove({ ...improve, document_number: e.target.value })}
                />
              </div>
            </div>
          )}
          <DialogFooter>
            <Button
              disabled={busy}
              onClick={async () => {
                if (improve && (await post({ action: 'improve', ...improve }, 'Ulepszenie dodane'))) setImprove(null)
              }}
            >
              Dodaj
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!plan} onOpenChange={o => !o && setPlan(null)}>
        <DialogContent className={`max-h-[90vh] overflow-y-auto ${plan?.dual ? 'sm:max-w-4xl' : 'sm:max-w-xl'}`}>
          <DialogHeader>
            <DialogTitle>Plan amortyzacji: {plan?.asset.name}</DialogTitle>
            {plan?.dual && (
              <DialogDescription>
                Plan bilansowy (księgi) i podatkowy (CIT). NKUP: odpis bilansowy ponad koszt podatkowy (konto 400-NKUP).
                Koszt spoza ksiąg: koszt podatkowy ponad odpis bilansowy (korekta CIT).
              </DialogDescription>
            )}
          </DialogHeader>
          {plan?.dual ? (
            <Table className="text-xs">
              <TableHeader>
                <TableRow>
                  <TableHead>Miesiąc</TableHead>
                  <TableHead className="text-right">Bilansowy</TableHead>
                  <TableHead className="text-right">Podatkowy</TableHead>
                  <TableHead className="text-right">Koszt podatk.</TableHead>
                  <TableHead className="text-right">NKUP</TableHead>
                  <TableHead className="text-right">Koszt spoza ksiąg</TableHead>
                  <TableHead className="text-right">Umorzenie bil.</TableHead>
                  <TableHead className="text-right">Umorzenie podat.</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {plan.dual.map(e => (
                  <TableRow key={e.month}>
                    <TableCell>{e.month}</TableCell>
                    {[e.book, e.tax, e.taxCost, e.nkup, e.extraTaxCost, e.bookAccumulated, e.taxAccumulated].map(
                      (v, i) => (
                        <TableCell key={i} className="text-right tabular-nums">
                          {v ? pln(v) : ''}
                        </TableCell>
                      ),
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <Table className="text-xs">
              <TableHeader>
                <TableRow>
                  <TableHead>Miesiąc</TableHead>
                  <TableHead className="text-right">Odpis</TableHead>
                  <TableHead className="text-right">Koszt</TableHead>
                  <TableHead className="text-right">Umorzenie</TableHead>
                  <TableHead className="text-right">Netto</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {plan?.plan.map(e => (
                  <TableRow key={e.month}>
                    <TableCell>{e.month}</TableCell>
                    <TableCell className="text-right tabular-nums">{pln(e.amount)}</TableCell>
                    <TableCell className="text-right tabular-nums">{pln(e.taxCost)}</TableCell>
                    <TableCell className="text-right tabular-nums">{pln(e.accumulated)}</TableCell>
                    <TableCell className="text-right tabular-nums">{pln(e.net)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
