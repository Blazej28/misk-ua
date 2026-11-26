'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { ClipboardPaste, FileSignature, Loader2, Pencil, Plus, Search, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { api } from '@/components/invoicing/api'
import { ListHeader } from '@/components/invoicing/list-layout'
import { COMMON_VAT_RATES, getVatRate } from '@/lib/invoicing/vat'
import { matchesSearch } from '@/lib/search-text'
import { PRICE_UNITS, parsePriceLine, type CatalogProduct } from '@/lib/invoicing/offers'
import { useModuleEnabled } from '@/lib/use-company-access'
import { CostingPercentFields, useCostingSettings } from '@/components/invoicing/costing-panel'
import { calcCosting, catalogPrice, hasCatalogCosts, type OfferCosting } from '@/lib/invoicing/costing'

const NO_CATEGORY = 'Bez kategorii'

const EMPTY = {
  name: '',
  category: '',
  description: '',
  kind: 'service' as 'product' | 'service',
  unit: 'm²',
  net_price: '',
  vat_rate: '8',
  active: true,
  cost_base_material: '',
  cost_aux_material: '',
  cost_labor: '',
}
const s0 = (v: number | null | undefined) => (v === null || v === undefined ? '' : String(Number(v)))

const money = (v: number | string) => Number(v).toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

export default function PriceListPage() {
  const { activeCompany } = useApp()
  const companyId = activeCompany?.id
  const offersOn = useModuleEnabled(companyId, 'offers')
  const [products, setProducts] = useState<CatalogProduct[] | null>(null)
  const [q, setQ] = useState('')
  const [cat, setCat] = useState<string | null>(null)
  const [showInactive, setShowInactive] = useState(false)
  const [open, setOpen] = useState(false)
  const [editId, setEditId] = useState<string | null>(null)
  const [form, setForm] = useState(EMPTY)
  const [saving, setSaving] = useState(false)
  const [pasteOpen, setPasteOpen] = useState(false)
  const [pasteText, setPasteText] = useState('')
  const [pasteVat, setPasteVat] = useState('8')
  // Kalkulacja cen z kosztów (cennik robocizny, tylko firmy z włączoną kalkulacją)
  const costingSettings = useCostingSettings(companyId)
  const costing = costingSettings.settings
  const [costingDraft, setCostingDraft] = useState<OfferCosting | null>(null)
  const [costingSaving, setCostingSaving] = useState(false)
  useEffect(() => setCostingDraft(costing), [costing])
  const costingChanged =
    !!costing && !!costingDraft && (costing.waste_pct !== costingDraft.waste_pct || costing.overhead_pct !== costingDraft.overhead_pct || costing.profit_pct !== costingDraft.profit_pct)
  const saveCosting = async (reprice: boolean) => {
    if (!costingDraft) return
    setCostingSaving(true)
    try {
      const r = await api<{ settings: OfferCosting; repriced: number }>('/api/invoicing/costing', {
        method: 'PUT',
        body: JSON.stringify({ company_id: companyId, ...costingDraft, reprice }),
      })
      costingSettings.setSettings(r.settings)
      toast.success(reprice ? `Zapisano. Nowe ceny w cenniku: ${r.repriced}` : 'Zapisano procenty kalkulacji')
      if (reprice) await load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setCostingSaving(false)
    }
  }
  const formHasCosts = !!costing && [form.cost_base_material, form.cost_aux_material, form.cost_labor].some(v => v.trim() !== '')
  const formPrice = formHasCosts && costing ? catalogPrice(form, costing) : null

  const load = useCallback(async () => {
    if (!companyId) return
    try {
      const r = await api<{ products: CatalogProduct[] }>(`/api/invoicing/products?company_id=${companyId}&all=1`)
      setProducts(r.products)
    } catch (e) {
      toast.error((e as Error).message)
      setProducts([])
    }
  }, [companyId])

  useEffect(() => {
    setProducts(null)
    load()
  }, [load])

  const categories = useMemo(
    () => [...new Set((products ?? []).map(p => p.category?.trim()).filter(Boolean) as string[])].sort((a, b) => a.localeCompare(b, 'pl')),
    [products],
  )

  const groups = useMemo(() => {
    const shown = (products ?? []).filter(
      p =>
        (showInactive || p.active) &&
        (!cat || (p.category?.trim() || NO_CATEGORY) === cat) &&
        matchesSearch([p.name, p.category, p.description, p.unit], q),
    )
    const map = new Map<string, CatalogProduct[]>()
    for (const p of shown) {
      const k = p.category?.trim() || NO_CATEGORY
      map.set(k, [...(map.get(k) ?? []), p])
    }
    return [...map.entries()]
      .sort(([a], [b]) => (a === NO_CATEGORY ? 1 : b === NO_CATEGORY ? -1 : a.localeCompare(b, 'pl')))
      .map(([name, items]) => ({ name, items: items.sort((a, b) => a.name.localeCompare(b.name, 'pl')) }))
  }, [products, q, cat, showInactive])

  const startNew = () => {
    setEditId(null)
    setForm({ ...EMPTY, category: cat && cat !== NO_CATEGORY ? cat : '' })
    setOpen(true)
  }
  const startEdit = (p: CatalogProduct) => {
    setEditId(p.id)
    setForm({
      name: p.name,
      category: p.category ?? '',
      description: p.description ?? '',
      kind: p.kind,
      unit: p.unit,
      net_price: String(p.net_price),
      vat_rate: p.vat_rate,
      active: p.active,
      cost_base_material: s0(p.cost_base_material),
      cost_aux_material: s0(p.cost_aux_material),
      cost_labor: s0(p.cost_labor),
    })
    setOpen(true)
  }

  const save = async () => {
    if (!form.name.trim()) return toast.error('Podaj nazwę usługi')
    setSaving(true)
    try {
      // Bez kalkulacji w firmie nie wysyłamy pól kosztów; z kalkulacją cena netto = wynik wzoru
      const { cost_base_material, cost_aux_material, cost_labor, ...plain } = form
      const payload = costing ? { ...plain, cost_base_material, cost_aux_material, cost_labor, ...(formPrice !== null ? { net_price: String(formPrice) } : {}) } : plain
      if (editId) {
        await api(`/api/invoicing/products/${editId}`, { method: 'PATCH', body: JSON.stringify(payload) })
      } else {
        await api('/api/invoicing/products', { method: 'POST', body: JSON.stringify({ ...payload, company_id: companyId, currency: 'PLN' }) })
      }
      toast.success(editId ? 'Zapisano zmiany' : 'Dodano do cennika')
      setOpen(false)
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const remove = async (p: CatalogProduct) => {
    if (!window.confirm(`Usunąć „${p.name}” z cennika? Oferty i faktury, na których była, zostają bez zmian.`)) return
    try {
      await api(`/api/invoicing/products/${p.id}`, { method: 'DELETE' })
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const pasted = useMemo(() => pasteText.split(/\r?\n/).map(parsePriceLine), [pasteText])
  const pastedOk = pasted.filter(Boolean) as NonNullable<ReturnType<typeof parsePriceLine>>[]
  const pastedBad = pasteText.split(/\r?\n/).filter((l, i) => l.trim() && !pasted[i]).length

  const importPasted = async () => {
    setSaving(true)
    let done = 0
    try {
      for (const row of pastedOk) {
        await api('/api/invoicing/products', {
          method: 'POST',
          body: JSON.stringify({
            company_id: companyId,
            name: row.name,
            unit: row.unit,
            net_price: row.net_price,
            vat_rate: row.vat_rate || pasteVat,
            category: row.category,
            kind: 'service',
            currency: 'PLN',
          }),
        })
        done++
      }
      toast.success(`Dodano do cennika: ${done}`)
      setPasteOpen(false)
      setPasteText('')
    } catch (e) {
      toast.error(`Dodano ${done}, potem błąd: ${(e as Error).message}`)
    } finally {
      setSaving(false)
      await load()
    }
  }

  if (!companyId) return <p className="p-6 text-muted-foreground">Wybierz firmę.</p>

  const total = (products ?? []).filter(p => showInactive || p.active).length

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
      <ListHeader
        title="Cennik usług i produktów"
        subtitle="Twoje stawki za usługi i materiały. Wybierasz je w ofertach i na fakturach, szukając po fragmencie nazwy."
        actions={
          <>
            {offersOn && (
              <Button variant="outline" asChild>
                <Link href="/invoices/offers/new">
                  <FileSignature className="mr-1.5 h-4 w-4" /> Nowa oferta
                </Link>
              </Button>
            )}
            <Button variant="outline" onClick={() => setPasteOpen(true)}>
              <ClipboardPaste className="mr-1.5 h-4 w-4" /> Wklej listę
            </Button>
            <Button onClick={startNew}>
              <Plus className="mr-1.5 h-4 w-4" /> Dodaj usługę
            </Button>
          </>
        }
      />

      <div className="space-y-3">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input className="pl-9" placeholder="Szukaj usługi, np. „glazura”, „malow”, „łazien”…" value={q} onChange={e => setQ(e.target.value)} />
        </div>
        {categories.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            <Badge variant={cat === null ? 'default' : 'outline'} className="cursor-pointer" onClick={() => setCat(null)}>
              Wszystkie
            </Badge>
            {[...categories, NO_CATEGORY].map(c => (
              <Badge key={c} variant={cat === c ? 'default' : 'outline'} className="cursor-pointer" onClick={() => setCat(cat === c ? null : c)}>
                {c}
              </Badge>
            ))}
          </div>
        )}
        <label className="flex items-center gap-2 text-sm text-muted-foreground">
          <Checkbox checked={showInactive} onCheckedChange={v => setShowInactive(!!v)} /> Pokaż też nieaktywne
        </label>
      </div>

      {costing && costingDraft && (
        <Card className="border-primary/30">
          <CardContent className="space-y-3 p-4">
            <div>
              <h2 className="font-semibold">Kalkulacja cen z kosztów</h2>
              <p className="text-sm text-muted-foreground">
                Cena netto pozycji z rozpisanymi kosztami = (materiał podstawowy + pomocniczy) z narzutem na straty i transport + robocizna, do tego koszty stałe firmy i zysk. Te
                procenty są domyślne dla nowych ofert; w ofercie zmienisz je dla całej oferty albo pozycji.
              </p>
            </div>
            <CostingPercentFields companyId={companyId} value={costingDraft} onChange={setCostingDraft} />
            {costingChanged && (
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" disabled={costingSaving} onClick={() => saveCosting(false)}>
                  Zapisz procenty
                </Button>
                <Button size="sm" disabled={costingSaving} onClick={() => saveCosting(true)}>
                  {costingSaving && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />} Zapisz i przelicz ceny w cenniku
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {products === null ? (
        <div className="flex justify-center p-10">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      ) : total === 0 ? (
        <Card>
          <CardContent className="space-y-3 p-8 text-center">
            <p className="font-medium">Cennik jest pusty</p>
            <p className="text-sm text-muted-foreground">
              Dodaj usługi po kolei albo wklej całą listę z Excela (kolumny: nazwa, jednostka, cena netto, VAT, kategoria).
            </p>
            <div className="flex justify-center gap-2">
              <Button variant="outline" onClick={() => setPasteOpen(true)}>
                <ClipboardPaste className="mr-1.5 h-4 w-4" /> Wklej listę
              </Button>
              <Button onClick={startNew}>
                <Plus className="mr-1.5 h-4 w-4" /> Dodaj usługę
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : groups.length === 0 ? (
        <p className="py-8 text-center text-muted-foreground">Nic nie pasuje do wyszukiwania.</p>
      ) : (
        groups.map(g => (
          <Card key={g.name}>
            <CardContent className="p-0">
              <div className="flex items-center justify-between border-b px-4 py-2">
                <h2 className="font-semibold">{g.name}</h2>
                <span className="text-xs text-muted-foreground">{g.items.length} poz.</span>
              </div>
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Usługa</TableHead>
                      <TableHead>J.m.</TableHead>
                      {costing && <TableHead className="text-right">Mat. pomocn. / robocizna</TableHead>}
                      {costing && <TableHead className="text-right">Zysk</TableHead>}
                      <TableHead className="text-right">Cena netto</TableHead>
                      <TableHead>VAT</TableHead>
                      <TableHead className="text-right">Cena brutto</TableHead>
                      <TableHead />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {g.items.map(p => {
                      const rate = getVatRate(p.vat_rate)
                      const gross = Number(p.net_price) * (1 + (rate.taxed ? rate.percent : 0) / 100)
                      return (
                        <TableRow key={p.id} className={p.active ? '' : 'opacity-50'}>
                          <TableCell className="min-w-[14rem] max-w-[28rem]">
                            <div className="font-medium">{p.name}</div>
                            {(p.description || !p.active || p.kind === 'product') && (
                              <div className="text-xs text-muted-foreground">
                                {[p.kind === 'product' ? 'towar' : null, p.description, !p.active ? 'nieaktywna' : null].filter(Boolean).join(' · ')}
                              </div>
                            )}
                          </TableCell>
                          <TableCell>{p.unit}</TableCell>
                          {costing && (
                            <TableCell className="whitespace-nowrap text-right text-xs tabular-nums text-muted-foreground">
                              {hasCatalogCosts(p) ? (
                                <>
                                  {Number(p.cost_base_material) > 0 && <div>podst. {money(p.cost_base_material ?? 0)}</div>}
                                  <div>
                                    {money(p.cost_aux_material ?? 0)} / {money(p.cost_labor ?? 0)}
                                  </div>
                                </>
                              ) : (
                                '—'
                              )}
                            </TableCell>
                          )}
                          {costing && (
                            <TableCell className="whitespace-nowrap text-right text-xs tabular-nums">
                              {hasCatalogCosts(p)
                                ? money(
                                    Number(p.net_price) -
                                      calcCosting({ base: s0(p.cost_base_material), aux: s0(p.cost_aux_material), labor: s0(p.cost_labor) }, costing).cost,
                                  )
                                : '—'}
                            </TableCell>
                          )}
                          <TableCell className="whitespace-nowrap text-right font-medium tabular-nums">
                            {money(p.net_price)} {p.currency === 'PLN' ? 'zł' : p.currency}
                          </TableCell>
                          <TableCell>{rate.label}</TableCell>
                          <TableCell className="whitespace-nowrap text-right tabular-nums text-muted-foreground">{money(gross)}</TableCell>
                          <TableCell className="whitespace-nowrap text-right">
                            <Button size="sm" variant="ghost" aria-label="Edytuj" onClick={() => startEdit(p)}>
                              <Pencil className="h-4 w-4" />
                            </Button>
                            <Button size="sm" variant="ghost" aria-label="Usuń" onClick={() => remove(p)}>
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </TableCell>
                        </TableRow>
                      )
                    })}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        ))
      )}

      <datalist id="price-units">
        {PRICE_UNITS.map(u => (
          <option key={u} value={u} />
        ))}
      </datalist>
      <datalist id="price-categories">
        {categories.map(c => (
          <option key={c} value={c} />
        ))}
      </datalist>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{editId ? 'Edytuj usługę' : 'Nowa usługa w cenniku'}</DialogTitle>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="space-y-1.5">
              <Label>Nazwa</Label>
              <Input autoFocus value={form.name} placeholder="np. Układanie płytek ściennych" onChange={e => setForm({ ...form, name: e.target.value })} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Kategoria</Label>
                <Input list="price-categories" value={form.category} placeholder="np. Łazienka" onChange={e => setForm({ ...form, category: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label>Jednostka</Label>
                <Input list="price-units" value={form.unit} onChange={e => setForm({ ...form, unit: e.target.value })} />
              </div>
              {costing && (
                <div className="col-span-2 grid grid-cols-3 gap-2 rounded-md bg-muted/40 p-2">
                  <div className="space-y-1">
                    <Label className="text-xs">Mat. podstawowy</Label>
                    <Input inputMode="decimal" value={form.cost_base_material} placeholder="w ofercie" onChange={e => setForm({ ...form, cost_base_material: e.target.value })} />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Mat. pomocniczy</Label>
                    <Input inputMode="decimal" value={form.cost_aux_material} placeholder="0" onChange={e => setForm({ ...form, cost_aux_material: e.target.value })} />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Robocizna (wypłata)</Label>
                    <Input inputMode="decimal" value={form.cost_labor} placeholder="0" onChange={e => setForm({ ...form, cost_labor: e.target.value })} />
                  </div>
                  <p className="col-span-3 text-[11px] text-muted-foreground">
                    Za jednostkę, netto. Z kosztami cena liczy się sama ({costing.waste_pct}% straty i transport, {costing.overhead_pct}% koszty stałe, {costing.profit_pct}% zysk).
                  </p>
                </div>
              )}
              <div className="space-y-1.5">
                <Label>Cena netto (zł)</Label>
                {formPrice !== null ? (
                  <div className="flex h-10 items-center rounded-md border bg-muted/60 px-3 text-sm font-medium tabular-nums">{money(formPrice)}</div>
                ) : (
                  <Input inputMode="decimal" value={form.net_price} placeholder="0,00" onChange={e => setForm({ ...form, net_price: e.target.value })} />
                )}
              </div>
              <div className="space-y-1.5">
                <Label>Stawka VAT</Label>
                <Select value={form.vat_rate} onValueChange={v => setForm({ ...form, vat_rate: v })}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {COMMON_VAT_RATES.map(r => (
                      <SelectItem key={r.code} value={r.code}>
                        {r.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Rodzaj</Label>
                <Select value={form.kind} onValueChange={v => setForm({ ...form, kind: v as 'product' | 'service' })}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="service">usługa</SelectItem>
                    <SelectItem value="product">towar / materiał</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <label className="flex items-end gap-2 pb-2 text-sm">
                <Checkbox checked={form.active} onCheckedChange={v => setForm({ ...form, active: !!v })} /> Aktywna
              </label>
            </div>
            <div className="space-y-1.5">
              <Label>Opis (widoczny w ofercie)</Label>
              <Textarea rows={2} value={form.description} placeholder="np. z fugowaniem, bez materiału" onChange={e => setForm({ ...form, description: e.target.value })} />
            </div>
            <p className="text-xs text-muted-foreground">VAT 8% dotyczy m.in. remontów w budownictwie mieszkaniowym; dla firm i lokali użytkowych zwykle 23%.</p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Anuluj
            </Button>
            <Button onClick={save} disabled={saving}>
              {saving && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />} Zapisz
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={pasteOpen} onOpenChange={setPasteOpen}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Wklej listę usług</DialogTitle>
            <DialogDescription>
              Skopiuj wiersze z Excela albo wpisz po jednym w linii: nazwa; jednostka; cena netto; VAT (opcjonalnie); kategoria (opcjonalnie).
            </DialogDescription>
          </DialogHeader>
          <Textarea
            rows={10}
            className="font-mono text-xs"
            placeholder={'Układanie płytek ściennych; m²; 120; 8; Łazienka\nMalowanie dwukrotne; m²; 18; 8; Malowanie\nMontaż WC podwieszanego; szt.; 450'}
            value={pasteText}
            onChange={e => setPasteText(e.target.value)}
          />
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <span>
              Do dodania: <strong>{pastedOk.length}</strong>
              {pastedBad > 0 && <span className="text-destructive"> · pominięte (zły format): {pastedBad}</span>}
            </span>
            <span className="ml-auto flex items-center gap-2">
              VAT, gdy nie podano:
              <Select value={pasteVat} onValueChange={setPasteVat}>
                <SelectTrigger className="h-8 w-24">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {COMMON_VAT_RATES.map(r => (
                    <SelectItem key={r.code} value={r.code}>
                      {r.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </span>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPasteOpen(false)}>
              Anuluj
            </Button>
            <Button onClick={importPasted} disabled={saving || pastedOk.length === 0}>
              {saving && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />} Dodaj {pastedOk.length}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
