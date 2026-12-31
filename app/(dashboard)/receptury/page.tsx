'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ChefHat, Loader2, Pencil, Plus, Trash2, Undo2 } from 'lucide-react'
import { toast } from 'sonner'
import { firmVat } from '@/lib/service-orders/core'
import { useApp } from '@/lib/context'
import { api } from '@/lib/http/client'
import { newRequestKey } from '@/lib/http/request-key'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'
import { fmtDate, fmtMoney, Page } from '@/components/historia-pojazdow/ui'
import { MonthPicker, monthRange } from '@/components/modules/month-picker'
import { VatSelect } from '@/components/najem/ui'
import { dec } from '@/components/wypozyczalnia/ui'
import { selectCls } from '@/components/zlecenia/ui'
import {
  book,
  convert,
  ingredientCost,
  margin,
  PROBLEM_LABEL,
  recipeCost,
  saleTotals,
  suggestedPrice,
  UNITS,
  type Ingredient,
  type Recipe,
  type RecipeSale,
  type StockItem,
} from '@/lib/recipes/core'
import { num, todayLocal } from '@/lib/vehicle-history/core'

interface Data {
  recipes: Recipe[]
  items: StockItem[]
  warehouse: boolean
}
interface IngForm {
  item_id: string | null
  recipe_id: string | null
  name: string
  qty: string
  unit: string
  waste: string
  price: string
  price_unit: string
  pack_qty: string
  pack_unit: string
}
interface Form {
  id: string
  name: string
  category: string
  yield_qty: string
  yield_unit: string
  sale_price: string
  vat_rate: string
  target: string
  ingredients: IngForm[]
  notes: string
  active: boolean
}
const EMPTY: Form = {
  id: '',
  name: '',
  category: '',
  yield_qty: '1',
  yield_unit: 'porcja',
  sale_price: '',
  vat_rate: '20',
  target: '30',
  ingredients: [],
  notes: '',
  active: true,
}
const ing = (p: Partial<IngForm>): IngForm => ({
  item_id: null,
  recipe_id: null,
  name: '',
  qty: '',
  unit: 'g',
  waste: '',
  price: '',
  price_unit: 'kg',
  pack_qty: '',
  pack_unit: 'g',
  ...p,
})
const toForm = (r: Recipe): Form => ({
  ...r,
  category: r.category ?? '',
  yield_qty: dec(r.yield_qty),
  sale_price: dec(r.sale_price),
  target: dec(r.target),
  notes: r.notes ?? '',
  ingredients: r.ingredients.map(i => ({
    ...i,
    qty: dec(i.qty),
    waste: i.waste ? dec(i.waste) : '',
    price: dec(i.price),
    price_unit: i.price_unit ?? 'kg',
    pack_qty: dec(i.pack_qty),
    pack_unit: i.pack_unit ?? 'g',
  })),
})
/** Formularz jako receptura, do liczenia kosztu na bieżąco. */
const parsed = (f: Form): Recipe => ({
  ...f,
  yield_qty: num(f.yield_qty) ?? 0,
  sale_price: num(f.sale_price),
  target: num(f.target) ?? 30,
  ingredients: f.ingredients.map((i): Ingredient => ({
    ...i,
    qty: num(i.qty) ?? 0,
    waste: num(i.waste) ?? 0,
    price: num(i.price),
    pack_qty: num(i.pack_qty),
  })),
})

/** Receptury: koszt składników i food cost dania oraz sprzedaż dnia, która zdejmuje składniki z magazynu. */
export default function RecipesPage() {
  const { activeCompany } = useApp()
  const companyId = activeCompany?.id
  const [d, setD] = useState<Data | null>(null)
  const [failed, setFailed] = useState('')
  const [tab, setTab] = useState<'recipes' | 'sales'>('recipes')
  const [form, setForm] = useState<Form | null>(null)
  const [busy, setBusy] = useState(false)
  const [month, setMonth] = useState(todayLocal().slice(0, 7))
  const [sales, setSales] = useState<RecipeSale[] | null>(null)
  // Klucz próby: zostaje przy ponowieniu po zerwanym połączeniu, nowy po zapisie i po zmianie firmy
  const saleKey = useRef(newRequestKey())
  const [day, setDay] = useState(todayLocal())
  const [portions, setPortions] = useState<Record<string, string>>({})

  const load = useCallback(
    async (current: () => boolean = () => true) => {
      if (!companyId) return
      try {
        const r = await api<Data>(`/api/receptury?company_id=${encodeURIComponent(companyId)}`)
        if (!current()) return
        setD(r)
        setFailed('')
      } catch (e) {
        if (current()) setFailed((e as Error).message)
      }
    },
    [companyId],
  )
  const loadSales = useCallback(
    async (current: () => boolean = () => true) => {
      if (!companyId) return
      const [od, to] = monthRange(month)
      try {
        const r = await api<{ sales: RecipeSale[] }>(
          `/api/receptury/sprzedaz?${new URLSearchParams({ company_id: companyId, od, do: to })}`,
        )
        if (current()) setSales(r.sales)
      } catch (e) {
        if (current()) setFailed((e as Error).message)
      }
    },
    [companyId, month],
  )
  useEffect(() => {
    let active = true
    setD(null)
    setForm(null)
    setPortions({})
    saleKey.current = newRequestKey()
    void load(() => active)
    return () => {
      active = false
    }
  }, [load])
  useEffect(() => {
    if (tab !== 'sales') return
    let active = true
    setSales(null)
    void loadSales(() => active)
    return () => {
      active = false
    }
  }, [loadSales, tab])

  const bk = useMemo(() => book(d?.items ?? [], d?.recipes ?? []), [d])

  async function act(fn: () => Promise<unknown>) {
    setBusy(true)
    try {
      await fn()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const save = () =>
    act(async () => {
      if (!form) return
      await api(form.id ? `/api/receptury/${form.id}` : '/api/receptury', {
        method: form.id ? 'PATCH' : 'POST',
        body: JSON.stringify({ company_id: companyId, ...form }),
      })
      setForm(null)
      await load()
      toast.success('Zapisano recepturę.')
    })
  const remove = (r: Recipe) => {
    if (!window.confirm(`Usunąć recepturę: ${r.name}?`)) return
    void act(async () => {
      await api(`/api/receptury/${r.id}`, { method: 'DELETE' })
      await load()
      toast.success('Usunięto recepturę.')
    })
  }
  const saveSale = () =>
    act(async () => {
      const lines = Object.entries(portions)
        .filter(([, v]) => (num(v) ?? 0) > 0)
        .map(([recipe_id, v]) => ({ recipe_id, portions: v }))
      const r = await api<{ moves: number; incomplete: string[]; other: boolean }>('/api/receptury/sprzedaz', {
        method: 'POST',
        body: JSON.stringify({ company_id: companyId, sale_date: day, lines, request_key: saleKey.current }),
      })
      saleKey.current = newRequestKey()
      if (r.other) {
        await Promise.all([load(), loadSales()])
        toast.warning('Poprzedni zapis już się udał, z innym dniem albo innymi porcjami', {
          description: 'Sprawdź go na liście niżej. Jeśli jest błędny, cofnij go, a potem zapisz sprzedaż jeszcze raz.',
        })
        return
      }
      setPortions({})
      if (day.slice(0, 7) !== month) setMonth(day.slice(0, 7))
      else await loadSales()
      await load()
      toast.success(r.moves ? `Zapisano sprzedaż. Z magazynu zeszło składników: ${r.moves}.` : 'Zapisano sprzedaż.')
      if (r.incomplete.length)
        toast.warning('Koszt jest zaniżony, a część składników nie zeszła z magazynu', {
          description: 'Popraw składniki w recepturze, cofnij ten zapis i zapisz sprzedaż jeszcze raz.',
        })
    })
  const undoSale = (s: RecipeSale) => {
    if (!window.confirm(`Cofnąć sprzedaż z ${fmtDate(s.sale_date)}? Składniki wrócą na stan.`)) return
    void act(async () => {
      await api(`/api/receptury/sprzedaz/${s.id}`, { method: 'DELETE' })
      await Promise.all([load(), loadSales()])
      toast.success('Cofnięto sprzedaż.')
    })
  }

  if (!companyId) return <p className="p-6 text-muted-foreground">Wybierz firmę.</p>
  const dishes = (d?.recipes ?? []).filter(r => r.active && r.sale_price)
  const draft = form && parsed(form)
  const cost = draft && recipeCost(draft, bk)
  const gain = draft && cost && margin(cost.perUnit, draft.sale_price, draft.vat_rate)
  const setIng = (i: number, p: Partial<IngForm>) =>
    setForm(f => f && { ...f, ingredients: f.ingredients.map((x, n) => (n === i ? { ...x, ...p } : x)) })
  const addIng = (p: Partial<IngForm>) => setForm(f => f && { ...f, ingredients: [...f.ingredients, ing(p)] })
  const text = (k: 'name' | 'category' | 'yield_qty' | 'sale_price' | 'target', label: string) => (
    <div className="space-y-1">
      <Label htmlFor={`re-${k}`}>{label}</Label>
      <Input id={`re-${k}`} value={form![k]} onChange={e => setForm({ ...form!, [k]: e.target.value })} />
    </div>
  )
  const units = (value: string, label: string, onChange: (u: string) => void) => (
    <select aria-label={label} className={selectCls} value={value} onChange={e => onChange(e.target.value)}>
      {UNITS.map(u => (
        <option key={u} value={u}>
          {u}
        </option>
      ))}
    </select>
  )
  const all = saleTotals((sales ?? []).flatMap(s => s.lines))

  return (
    <Page>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="flex items-center gap-2 text-2xl font-semibold">
          <ChefHat className="h-6 w-6 text-primary" /> Receptury i koszt dania
        </h1>
        {tab === 'recipes' ? (
          <Button onClick={() => setForm({ ...EMPTY, vat_rate: firmVat(activeCompany?.vat_payer, EMPTY.vat_rate) })}>
            <Plus className="mr-1.5 h-4 w-4" /> Nowa receptura
          </Button>
        ) : (
          <MonthPicker month={month} onChange={setMonth} />
        )}
      </div>
      <div className="flex gap-2">
        {(
          [
            ['recipes', 'Receptury'],
            ['sales', 'Sprzedaż i zużycie'],
          ] as const
        ).map(([k, label]) => (
          <Button key={k} size="sm" variant={tab === k ? 'default' : 'outline'} onClick={() => setTab(k)}>
            {label}
          </Button>
        ))}
      </div>
      {failed && <p className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">{failed}</p>}

      {!d ? (
        !failed && <Loader2 className="mx-auto h-6 w-6 animate-spin text-muted-foreground" />
      ) : tab === 'recipes' ? (
        <>
          {form && draft && cost && (
            <Card className="border-primary">
              <CardHeader>
                <CardTitle className="text-base">Receptura</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid gap-3 sm:grid-cols-4">
                  {text('name', 'Nazwa dania')}
                  {text('category', 'Grupa (np. zupy, desery)')}
                  {text('yield_qty', 'Ile wychodzi z receptury')}
                  <div className="space-y-1">
                    <Label>Jednostka</Label>
                    {units(form.yield_unit, 'Jednostka receptury', yield_unit => setForm({ ...form, yield_unit }))}
                  </div>
                  {text('sale_price', `Cena brutto za: ${form.yield_unit}`)}
                  <div className="space-y-1">
                    <Label htmlFor="re-vat">Stawka VAT</Label>
                    <VatSelect
                      id="re-vat"
                      value={form.vat_rate}
                      onChange={vat_rate => setForm({ ...form, vat_rate })}
                    />
                  </div>
                  {text('target', 'Docelowy food cost (%)')}
                </div>
                <p className="text-sm text-muted-foreground">
                  Półprodukt, np. sos albo ciasto, zapisz bez ceny i dodaj go potem do dań jako składnik.
                </p>

                <div className="space-y-2">
                  <p className="text-sm font-medium">Składniki</p>
                  {form.ingredients.map((i, n) => {
                    const it = i.item_id ? bk.items.get(i.item_id) : undefined
                    const own = !i.item_id && !i.recipe_id
                    const c = ingredientCost(draft.ingredients[n], bk, [draft.id])
                    const packed = !!it && convert(1, i.unit, it.unit) === null
                    return (
                      <div key={n} className="space-y-2 rounded-md border p-2">
                        <div className="grid items-end gap-2 sm:grid-cols-[1fr_6rem_6rem_6rem_8rem_auto]">
                          <div className="space-y-1">
                            <Label htmlFor={`re-i-name-${n}`}>Składnik</Label>
                            <Input
                              id={`re-i-name-${n}`}
                              value={i.name}
                              readOnly={!own}
                              onChange={e => setIng(n, { name: e.target.value })}
                            />
                          </div>
                          <div className="space-y-1">
                            <Label htmlFor={`re-i-qty-${n}`}>Ilość</Label>
                            <Input
                              id={`re-i-qty-${n}`}
                              inputMode="decimal"
                              value={i.qty}
                              onChange={e => setIng(n, { qty: e.target.value })}
                            />
                          </div>
                          {units(i.unit, `Jednostka: ${i.name}`, unit => setIng(n, { unit }))}
                          <div className="space-y-1">
                            <Label htmlFor={`re-i-waste-${n}`}>Ubytek %</Label>
                            <Input
                              id={`re-i-waste-${n}`}
                              inputMode="decimal"
                              placeholder="0"
                              value={i.waste}
                              onChange={e => setIng(n, { waste: e.target.value })}
                            />
                          </div>
                          <p className="pb-2 text-right text-sm tabular-nums">
                            {c.problem ? (
                              <span className="text-amber-700">{PROBLEM_LABEL[c.problem]}</span>
                            ) : (
                              fmtMoney(c.cost)
                            )}
                          </p>
                          <Button
                            type="button"
                            variant="ghost"
                            aria-label={`Usuń składnik ${i.name}`}
                            onClick={() =>
                              setForm({ ...form, ingredients: form.ingredients.filter((_, x) => x !== n) })
                            }
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                        {own && (
                          <div className="flex flex-wrap items-center gap-2 text-sm">
                            Cena netto
                            <Input
                              aria-label={`Cena netto: ${i.name}`}
                              inputMode="decimal"
                              className="w-28"
                              value={i.price}
                              onChange={e => setIng(n, { price: e.target.value })}
                            />
                            za
                            <div className="w-28">
                              {units(i.price_unit, `Cena za jednostkę: ${i.name}`, price_unit =>
                                setIng(n, { price_unit }),
                              )}
                            </div>
                          </div>
                        )}
                        {it && (
                          <p className="text-xs text-muted-foreground">
                            Magazyn: {dec(it.stock)} {it.unit}
                            {it.price !== null && `, ostatnia cena ${fmtMoney(it.price)} netto za ${it.unit}`}
                          </p>
                        )}
                        {packed && (
                          <div className="flex flex-wrap items-center gap-2 text-sm">
                            1 {it.unit} z magazynu to
                            <Input
                              aria-label={`Zawartość opakowania: ${i.name}`}
                              inputMode="decimal"
                              className="w-28"
                              value={i.pack_qty}
                              onChange={e => setIng(n, { pack_qty: e.target.value })}
                            />
                            <div className="w-28">
                              {units(i.pack_unit, `Jednostka opakowania: ${i.name}`, pack_unit =>
                                setIng(n, { pack_unit }),
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    )
                  })}
                  <div className="flex flex-wrap gap-2">
                    {d.items.length > 0 && (
                      <select
                        aria-label="Dodaj z magazynu"
                        className="h-9 max-w-72 rounded-md border border-input bg-transparent px-3 text-sm shadow-xs"
                        value=""
                        onChange={e => {
                          const it = bk.items.get(e.target.value)
                          if (!it) return
                          const unit =
                            convert(1, 'kg', it.unit) !== null ? 'g' : convert(1, 'l', it.unit) !== null ? 'ml' : 'szt.'
                          addIng({ item_id: it.id, name: it.name, unit })
                        }}
                      >
                        <option value="">Dodaj z magazynu</option>
                        {d.items
                          .filter(i => !i.hidden)
                          .map(i => (
                            <option key={i.id} value={i.id}>
                              {i.name}
                            </option>
                          ))}
                      </select>
                    )}
                    {d.recipes.some(r => r.id !== form.id) && (
                      <select
                        aria-label="Dodaj półprodukt"
                        className="h-9 max-w-72 rounded-md border border-input bg-transparent px-3 text-sm shadow-xs"
                        value=""
                        onChange={e => {
                          const r = bk.recipes.get(e.target.value)
                          if (r) addIng({ recipe_id: r.id, name: r.name, unit: r.yield_unit })
                        }}
                      >
                        <option value="">Dodaj półprodukt</option>
                        {d.recipes
                          .filter(r => r.id !== form.id)
                          .map(r => (
                            <option key={r.id} value={r.id}>
                              {r.name}
                            </option>
                          ))}
                      </select>
                    )}
                    <Button type="button" variant="outline" onClick={() => addIng({})}>
                      <Plus className="mr-1.5 h-4 w-4" /> Dodaj składnik z ceną
                    </Button>
                  </div>
                </div>

                <div className="rounded-md bg-muted/50 p-3 text-sm">
                  <p>
                    Koszt za 1 {form.yield_unit}: <strong>{fmtMoney(cost.perUnit)}</strong> netto
                    {gain && (
                      <>
                        . Food cost:{' '}
                        <strong className={gain.foodCost > draft.target ? 'text-destructive' : 'text-emerald-700'}>
                          {dec(gain.foodCost)}%
                        </strong>
                        , zostaje {fmtMoney(gain.profit)} netto
                      </>
                    )}
                    .
                  </p>
                  {cost.perUnit > 0 && (
                    <p className="text-muted-foreground">
                      Przy food cost {dec(draft.target)}% cena brutto to{' '}
                      {fmtMoney(suggestedPrice(cost.perUnit, draft.target, draft.vat_rate))}.
                    </p>
                  )}
                  {cost.problems.length > 0 && (
                    <p className="text-amber-700">
                      Koszt jest niepełny:{' '}
                      {cost.problems.map(p => `${p.name} (${PROBLEM_LABEL[p.problem]})`).join(', ')}.
                    </p>
                  )}
                </div>
                <div className="space-y-1">
                  <Label htmlFor="re-notes">Sposób przygotowania, alergeny</Label>
                  <Textarea
                    id="re-notes"
                    rows={3}
                    value={form.notes}
                    onChange={e => setForm({ ...form, notes: e.target.value })}
                  />
                </div>
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={form.active}
                    onChange={e => setForm({ ...form, active: e.target.checked })}
                  />
                  W sprzedaży
                </label>
                <div className="flex gap-2">
                  <Button disabled={busy || !form.name.trim()} onClick={save}>
                    Zapisz recepturę
                  </Button>
                  <Button variant="ghost" onClick={() => setForm(null)}>
                    Anuluj
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}
          {!d.recipes.length ? (
            <EmptyState
              title="Nie ma jeszcze receptur"
              hint={
                d.warehouse
                  ? 'Kliknij „Nowa receptura”. Ceny składników program weźmie z faktur w magazynie.'
                  : 'Kliknij „Nowa receptura”. Gdy włączysz magazyn, ceny składników będą brane z faktur.'
              }
            />
          ) : (
            <Card>
              <CardContent className="overflow-x-auto p-0">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Danie</TableHead>
                      <TableHead className="text-right">Koszt netto</TableHead>
                      <TableHead className="text-right">Cena brutto</TableHead>
                      <TableHead className="text-right">Food cost</TableHead>
                      <TableHead className="text-right">Zostaje netto</TableHead>
                      <TableHead />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {d.recipes.map(r => {
                      const c = recipeCost(r, bk)
                      const m = margin(c.perUnit, r.sale_price, r.vat_rate)
                      return (
                        <TableRow key={r.id} className={r.active ? '' : 'text-muted-foreground'}>
                          <TableCell>
                            {r.name}
                            <span className="block text-muted-foreground">
                              {[r.category, r.sale_price ? '' : 'półprodukt', r.active ? '' : 'poza sprzedażą']
                                .filter(Boolean)
                                .join(', ')}
                            </span>
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            {fmtMoney(c.perUnit)}
                            <span className="block text-xs text-muted-foreground">za 1 {r.yield_unit}</span>
                            {c.problems.length > 0 && <span className="block text-xs text-amber-700">niepełny</span>}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            {r.sale_price && fmtMoney(r.sale_price)}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            {m && (
                              <span className={m.foodCost > r.target ? 'text-destructive' : 'text-emerald-700'}>
                                {dec(m.foodCost)}%
                              </span>
                            )}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">{m && fmtMoney(m.profit)}</TableCell>
                          <TableCell className="whitespace-nowrap text-right">
                            <Button
                              variant="ghost"
                              size="sm"
                              aria-label={`Zmień recepturę ${r.name}`}
                              onClick={() => setForm(toForm(r))}
                            >
                              <Pencil className="h-4 w-4" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              disabled={busy}
                              aria-label={`Usuń recepturę ${r.name}`}
                              onClick={() => remove(r)}
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </TableCell>
                        </TableRow>
                      )
                    })}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          )}
        </>
      ) : (
        <>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Sprzedaż dnia</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {!dishes.length ? (
                <p className="text-sm text-muted-foreground">Najpierw dodaj recepturę z ceną sprzedaży.</p>
              ) : (
                <>
                  <p className="text-sm text-muted-foreground">
                    Przepisz z raportu kasy, ile porcji sprzedano. Składniki zejdą z magazynu według receptur.
                  </p>
                  <div className="w-48 space-y-1">
                    <Label htmlFor="re-day">Dzień</Label>
                    <Input id="re-day" type="date" value={day} onChange={e => setDay(e.target.value)} />
                  </div>
                  <div className="grid gap-3 sm:grid-cols-3">
                    {dishes.map(r => (
                      <div key={r.id} className="flex items-center justify-between gap-2">
                        <Label htmlFor={`re-p-${r.id}`}>{r.name}</Label>
                        <Input
                          id={`re-p-${r.id}`}
                          inputMode="decimal"
                          className="w-24"
                          placeholder="0"
                          value={portions[r.id] ?? ''}
                          onChange={e => setPortions({ ...portions, [r.id]: e.target.value })}
                        />
                      </div>
                    ))}
                  </div>
                  <Button disabled={busy || !Object.values(portions).some(v => (num(v) ?? 0) > 0)} onClick={saveSale}>
                    Zapisz sprzedaż
                  </Button>
                </>
              )}
            </CardContent>
          </Card>
          {!sales ? (
            !failed && <Loader2 className="mx-auto h-6 w-6 animate-spin text-muted-foreground" />
          ) : !sales.length ? (
            <EmptyState title="Nie ma zapisanej sprzedaży w tym miesiącu" />
          ) : (
            <Card>
              <CardContent className="overflow-x-auto p-0">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Dzień</TableHead>
                      <TableHead>Dania</TableHead>
                      <TableHead className="text-right">Sprzedaż netto</TableHead>
                      <TableHead className="text-right">Koszt składników</TableHead>
                      <TableHead className="text-right">Food cost</TableHead>
                      <TableHead />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {sales.map(s => {
                      const t = saleTotals(s.lines)
                      return (
                        <TableRow key={s.id}>
                          <TableCell>{fmtDate(s.sale_date)}</TableCell>
                          <TableCell className="whitespace-normal">
                            {s.lines.map(l => `${l.name} × ${dec(l.portions)}`).join(', ')}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">{fmtMoney(t.net)}</TableCell>
                          <TableCell className="text-right tabular-nums">{fmtMoney(t.cost)}</TableCell>
                          <TableCell className="text-right tabular-nums">
                            {t.foodCost !== null && `${dec(t.foodCost)}%`}
                          </TableCell>
                          <TableCell className="text-right">
                            <Button size="sm" variant="ghost" disabled={busy} onClick={() => undoSale(s)}>
                              <Undo2 className="mr-1.5 h-4 w-4" /> Cofnij
                            </Button>
                          </TableCell>
                        </TableRow>
                      )
                    })}
                    <TableRow className="font-semibold">
                      <TableCell>Razem</TableCell>
                      <TableCell>porcji: {dec(all.portions)}</TableCell>
                      <TableCell className="text-right tabular-nums">{fmtMoney(all.net)}</TableCell>
                      <TableCell className="text-right tabular-nums">{fmtMoney(all.cost)}</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {all.foodCost !== null && `${dec(all.foodCost)}%`}
                      </TableCell>
                      <TableCell />
                    </TableRow>
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          )}
        </>
      )}
    </Page>
  )
}
