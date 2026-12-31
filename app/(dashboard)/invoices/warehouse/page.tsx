'use client'

import { APP_LOCALE } from '@/lib/country'
import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  ClipboardCheck,
  ClipboardList,
  Link2,
  Loader2,
  PackagePlus,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  Undo2,
} from 'lucide-react'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { api } from '@/lib/http/client'
import { ListHeader } from '@/components/invoicing/list-layout'
import { LegacyWarehouse } from '@/components/warehouse/legacy-warehouse'
import { ProductCardView } from '@/components/warehouse/product-card-view'
import { WarehouseLossesPanel } from '@/components/warehouse/losses-panel'
import { WL_T } from '@/lib/warehouse/losses-texts'
import { nameSimilarity } from '@/lib/warehouse/product-card'
import { matchesSearch } from '@/lib/search-text'
import type { WarehouseCoverage, WarehouseItem, WarehouseMove } from '@/lib/warehouse/store'
import { cn } from '@/lib/utils'
import {
  AddWarehouseCategoryDialog,
  useWarehouseCategories,
} from '@/components/warehouse/warehouse-categories-settings'
import { categoryOrder, mergeCategoryLists } from '@/lib/warehouse/categories-core'
import { todayInCountry } from '@/lib/today'

const money = (v: number) => v.toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const qty = (v: number) => v.toLocaleString(APP_LOCALE, { maximumFractionDigits: 3 })
const red = 'text-red-600 dark:text-red-400'
const today = () => todayInCountry()

interface Data {
  enabled: boolean
  setup?: string
  items: WarehouseItem[]
  coverage?: WarehouseCoverage
  costing?: boolean
  /** Baza ma wydania z przypisań do budów i remanent (083) */
  projects?: boolean
  setup083?: string | null
}

export default function WarehousePage() {
  const { activeCompany } = useApp()
  const companyId = activeCompany?.id
  const [data, setData] = useState<Data | null>(null)
  const [failed, setFailed] = useState(false)
  const [q, setQ] = useState('')
  const [cat, setCat] = useState('all')
  const [onlyStock, setOnlyStock] = useState(false)
  const [scanning, setScanning] = useState(false)
  const [autoScanned, setAutoScanned] = useState<string | null>(null)
  const [issue, setIssue] = useState<WarehouseItem | null>(null)
  const [issueForm, setIssueForm] = useState({
    qty: '',
    target: '',
    date: today(),
    note: '',
    project_id: '',
    loss_reason: '',
  })
  const [projects, setProjects] = useState<{ id: string; name: string; status?: string }[]>([])
  const [count, setCount] = useState<WarehouseItem | null>(null)
  const [counted, setCounted] = useState('')
  const [history, setHistory] = useState<WarehouseItem | null>(null)
  const [merge, setMerge] = useState<WarehouseItem | null>(null)
  const [mergeQ, setMergeQ] = useState('')
  const [moves, setMoves] = useState<WarehouseMove[] | null>(null)
  const [saving, setSaving] = useState(false)
  const [sort, setSort] = useState<'name' | 'stock' | 'value' | 'last'>('name')
  const [adding, setAdding] = useState(false)
  const [edit, setEdit] = useState<WarehouseItem | null>(null)
  const [editForm, setEditForm] = useState({ name: '', category: '', min_qty: '' })
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [bulkCat, setBulkCat] = useState('')
  const cats = useWarehouseCategories(companyId)

  const load = useCallback(async () => {
    if (!companyId) return
    try {
      setData(await api<Data>(`/api/invoicing/warehouse?company_id=${companyId}`))
      setFailed(false)
    } catch (e) {
      // firma bez bazy (np. demo) albo moduł wyłączony: dotychczasowy magazyn
      setFailed(true)
      if (!/Moduł/.test((e as Error).message)) console.warn((e as Error).message)
    }
  }, [companyId])
  useEffect(() => {
    setData(null)
    load()
  }, [load])
  useEffect(() => {
    if (!companyId) return
    api<{ projects: { id: string; name: string; status?: string }[] }>(`/api/projects?company_id=${companyId}`)
      .then(r => setProjects(r.projects ?? []))
      .catch(() => setProjects([]))
  }, [companyId])

  const post = useCallback(
    <T,>(body: Record<string, unknown>) =>
      api<T>('/api/invoicing/warehouse', { method: 'POST', body: JSON.stringify({ company_id: companyId, ...body }) }),
    [companyId],
  )

  const scan = useCallback(
    async (silent = false) => {
      setScanning(true)
      let lines = 0
      try {
        for (let i = 0; i < 40; i++) {
          const r = await post<{ lines: number; remaining: number }>({ action: 'scan' })
          lines += r.lines
          if (r.remaining <= 0) break
        }
        if (lines) toast.success(`Przyjęto z faktur ${lines} pozycji`)
        else if (!silent) toast.success('Brak nowych faktur zakupu')
        await load()
      } catch (e) {
        if (!silent) toast.error((e as Error).message)
      } finally {
        setScanning(false)
      }
    },
    [post, load],
  )
  useEffect(() => {
    const c = data?.coverage
    if (!companyId || !c || scanning || autoScanned === companyId) return
    // przy każdym otwarciu: nowe faktury + wydania z przypisań faktur do budów
    setAutoScanned(companyId)
    scan(true)
  }, [companyId, data, scanning, autoScanned, scan])

  const items = data?.items ?? []
  const categories = useMemo(
    () =>
      mergeCategoryLists(
        cats.data?.categories ?? [],
        items.map(i => i.category ?? 'Inne'),
      ),
    [items, cats.data],
  )
  const shown = items.filter(
    i =>
      (!onlyStock || i.stock > 0) &&
      (cat === 'all' || (i.category ?? 'Inne') === cat) &&
      matchesSearch([i.name, i.category, i.material?.name], q),
  )
  const grouped = useMemo(() => {
    const value = (i: WarehouseItem) => Math.max(0, i.stock) * (i.last_price ?? 0)
    const by: Record<typeof sort, (a: WarehouseItem, b: WarehouseItem) => number> = {
      name: (a, b) => a.name.localeCompare(b.name, 'pl'),
      stock: (a, b) => b.stock - a.stock || a.name.localeCompare(b.name, 'pl'),
      value: (a, b) => value(b) - value(a) || a.name.localeCompare(b.name, 'pl'),
      last: (a, b) =>
        (b.last_purchase_at ?? '').localeCompare(a.last_purchase_at ?? '') || a.name.localeCompare(b.name, 'pl'),
    }
    const m = new Map<string, WarehouseItem[]>()
    // wybrana (np. dopiero dodana) kategoria pokazuje się także pusta
    if (cat !== 'all') m.set(cat, [])
    for (const i of shown) m.set(i.category ?? 'Inne', [...(m.get(i.category ?? 'Inne') ?? []), i])
    const order = categoryOrder(categories)
    return [...m.entries()].map(([c, list]) => [c, list.sort(by[sort])] as const).sort((a, b) => order(a[0], b[0]))
  }, [shown, sort, cat, categories])
  const toggle = (ids: string[], on: boolean) =>
    setSelected(prev => {
      const next = new Set(prev)
      for (const id of ids) {
        if (on) next.add(id)
        else next.delete(id)
      }
      return next
    })
  const addCategory = async (name: string) => {
    await cats.post({ action: 'add', name })
    toast.success(`Dodano kategorię „${name}”`)
    if (edit) setEditForm(f => ({ ...f, category: name }))
    else setCat(name)
  }
  const openEdit = (i: WarehouseItem) => {
    setEdit(i)
    setEditForm({
      name: i.name,
      category: i.category ?? 'Inne',
      min_qty: i.min_qty == null ? '' : String(i.min_qty).replace('.', ','),
    })
  }
  const visible = items
  const totalValue = visible.reduce((s, i) => s + Math.max(0, i.stock) * (i.last_price ?? 0), 0)
  const belowMin = visible.filter(i => i.min_qty != null && i.stock < i.min_qty).length

  // „nowa” = pojawiła się w dostawie po pierwszym wczytaniu magazynu (nie w pierwszym imporcie), w ostatnich 30 dniach
  const firstImport = useMemo(
    () => items.reduce((m, i) => (i.created_at && (!m || i.created_at < m) ? i.created_at : m), ''),
    [items],
  )
  const isNew = (i: WarehouseItem) =>
    !!i.created_at &&
    !!firstImport &&
    Date.parse(i.created_at) - Date.parse(firstImport) > 86400000 &&
    Date.now() - Date.parse(i.created_at) < 30 * 86400000 &&
    !i.aliases?.length
  const openMerge = (it: WarehouseItem) => {
    setMerge(it)
    setMergeQ('')
  }
  const mergeCandidates = merge
    ? items
        .filter(
          i =>
            i.id !== merge.id &&
            i.unit === merge.unit &&
            matchesSearch([i.name, i.category, ...(i.aliases ?? [])], mergeQ),
        )
        .map(i => ({ ...i, score: nameSimilarity(merge.name, i.name) }))
        .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name, 'pl'))
        .slice(0, 60)
    : []

  const openHistory = async (it: WarehouseItem) => {
    setHistory(it)
    setMoves(null)
    try {
      setMoves(
        (await api<{ moves: WarehouseMove[] }>(`/api/invoicing/warehouse/${it.id}?company_id=${companyId}`)).moves,
      )
    } catch (e) {
      toast.error((e as Error).message)
      setMoves([])
    }
  }
  const run = async (body: Record<string, unknown>, ok: string, after?: () => void) => {
    setSaving(true)
    try {
      await post(body)
      toast.success(ok)
      after?.()
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  if (failed) return <LegacyWarehouse />
  if (data && !data.enabled)
    return (
      <div className="space-y-4">
        {data.setup && (
          <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
            Magazyn z faktur zakupu: {data.setup}
          </div>
        )}
        <LegacyWarehouse />
      </div>
    )
  if (!activeCompany) return <div>Wybierz firmę</div>

  return (
    <div className="space-y-5">
      <ListHeader
        title="Magazyn"
        subtitle="Stany i ceny z faktur zakupu (KSeF). Przyjęcia wchodzą z faktur. Faktura (albo pozycja) przypisana do budowy schodzi na nią sama, a z kategorią „Na magazyn” zostaje na stanie, dopóki nie wydasz jej tu na budowę."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" asChild>
              <Link href="/invoices/warehouse/remanent">
                <ClipboardList className="mr-1.5 h-4 w-4" /> Remanent
              </Link>
            </Button>
            <Button variant="outline" disabled={scanning || !data?.enabled} onClick={() => scan(false)}>
              {scanning ? (
                <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
              ) : (
                <RefreshCw className="mr-1.5 h-4 w-4" />
              )}
              {scanning ? 'Sprawdzam faktury…' : 'Sprawdź nowe faktury'}
            </Button>
          </div>
        }
      />

      {data?.enabled && data.setup083 && (
        <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
          Wydania z przypisania faktur do budów i remanent: {data.setup083}
        </div>
      )}
      {data?.enabled && companyId && <WarehouseLossesPanel companyId={companyId} onChanged={() => void load()} />}
      {data?.enabled && (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <Card>
              <CardContent className="p-4">
                <div className="text-xs text-muted-foreground">Pozycji na stanie</div>
                <div className="text-2xl font-semibold tabular-nums">{visible.filter(i => i.stock > 0).length}</div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <div className="text-xs text-muted-foreground">Wartość magazynu (netto, ostatnie ceny)</div>
                <div className="text-2xl font-semibold tabular-nums">{money(totalValue)} грн</div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <div className="text-xs text-muted-foreground">Poniżej stanu minimalnego</div>
                <div className={cn('text-2xl font-semibold tabular-nums', belowMin > 0 && red)}>{belowMin}</div>
              </CardContent>
            </Card>
          </div>

          {data.coverage && (
            <p className="text-sm text-muted-foreground">
              Przejrzano {data.coverage.scanned} z {data.coverage.withXml} faktur zakupu z pobraną treścią (wszystkich
              faktur zakupu w KSeF: {data.coverage.invoices}).
              {data.coverage.withXml < data.coverage.invoices &&
                ' Kolejne dojdą same, gdy KSeF pobierze ich treść.'}{' '}
              Stany liczone są od pierwszej faktury, więc na start ustaw rzeczywiste ilości przyciskiem
              „Inwentaryzacja”.
            </p>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <div className="relative min-w-[14rem] flex-1">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                className="pl-9"
                placeholder="Szukaj, np. „GKBI”, „klej”, „ostrza”…"
                value={q}
                onChange={e => setQ(e.target.value)}
              />
            </div>
            <Select value={cat} onValueChange={setCat}>
              <SelectTrigger className="w-[13rem]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Wszystkie kategorie</SelectItem>
                {categories.map(c => (
                  <SelectItem key={c} value={c}>
                    {c}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              size="icon"
              variant="outline"
              title="Nowa kategoria"
              aria-label="Nowa kategoria"
              onClick={() => setAdding(true)}
            >
              <Plus className="h-4 w-4" />
            </Button>
            {cats.data?.can_manage && (
              <Button
                size="icon"
                variant="ghost"
                title="Kategorie magazynu: nazwy, kolejność, usuwanie"
                aria-label="Ustawienia kategorii"
                asChild
              >
                <Link aria-label="Ustawienia" href="/settings/program#kategorie-magazynu">
                  <Settings2 className="h-4 w-4" />
                </Link>
              </Button>
            )}
            <Select value={sort} onValueChange={v => setSort(v as typeof sort)}>
              <SelectTrigger className="w-[11rem]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="name">Nazwa A–Z</SelectItem>
                <SelectItem value="stock">Największy stan</SelectItem>
                <SelectItem value="value">Największa wartość</SelectItem>
                <SelectItem value="last">Ostatni zakup</SelectItem>
              </SelectContent>
            </Select>
            <label className="flex items-center gap-2 text-sm text-muted-foreground">
              <Checkbox checked={onlyStock} onCheckedChange={v => setOnlyStock(!!v)} /> Tylko na stanie
            </label>
          </div>

          {selected.size > 0 && (
            <div className="sticky top-2 z-10 flex flex-wrap items-center gap-2 rounded-md border bg-background p-2 text-sm shadow-sm">
              <span className="font-medium">Zaznaczone: {selected.size}</span>
              <Select value={bulkCat} onValueChange={setBulkCat}>
                <SelectTrigger className="h-9 w-[13rem]">
                  <SelectValue placeholder="Przenieś do kategorii…" />
                </SelectTrigger>
                <SelectContent>
                  {categories.map(c => (
                    <SelectItem key={c} value={c}>
                      {c}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button
                size="sm"
                disabled={saving || !bulkCat}
                onClick={() =>
                  run(
                    { action: 'set_category', item_ids: [...selected], category: bulkCat },
                    `Przeniesiono do „${bulkCat}”`,
                    () => {
                      setSelected(new Set())
                      cats.load()
                    },
                  )
                }
              >
                Przenieś
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>
                Odznacz
              </Button>
            </div>
          )}

          {grouped.length === 0 && (
            <p className="text-sm text-muted-foreground">
              {scanning ? 'Przyjmuję pozycje z faktur…' : 'Brak pozycji.'}
            </p>
          )}
          {grouped.map(([c, list]) => (
            <Card key={c}>
              <CardContent className="p-0">
                <div className="flex items-center justify-between border-b px-4 py-2">
                  <label className="flex items-center gap-2">
                    {list.length > 0 && (
                      <Checkbox
                        aria-label={`Zaznacz wszystkie w kategorii ${c}`}
                        checked={list.every(i => selected.has(i.id))}
                        onCheckedChange={v =>
                          toggle(
                            list.map(i => i.id),
                            !!v,
                          )
                        }
                      />
                    )}
                    <h3 className="font-semibold">{c}</h3>
                  </label>
                  <span className="text-xs text-muted-foreground">{list.length} poz.</span>
                </div>
                <div className="hidden grid-cols-[minmax(0,1fr)_7rem_7rem_7rem_7rem_12rem] gap-2 px-4 py-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground lg:grid">
                  <span>Pozycja</span>
                  <span className="text-right">Stan</span>
                  <span className="text-right">Ostatnia cena</span>
                  <span className="text-right">Średnia cena</span>
                  <span className="text-right">Wartość</span>
                  <span />
                </div>
                <div className="divide-y">
                  {list.length === 0 && (
                    <p className="px-4 py-3 text-sm text-muted-foreground">
                      Brak pozycji. Zaznacz pozycje w innych kategoriach i przenieś je tutaj.
                    </p>
                  )}
                  {list.map(i => {
                    const low = i.stock < 0 || (i.min_qty != null && i.stock < i.min_qty)
                    return (
                      <div
                        key={i.id}
                        className={cn(
                          'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 px-4 py-2 text-sm lg:grid-cols-[minmax(0,1fr)_7rem_7rem_7rem_7rem_12rem]',
                        )}
                      >
                        <div className="flex min-w-0 items-start gap-2">
                          <Checkbox
                            className="mt-0.5"
                            aria-label={`Zaznacz ${i.name}`}
                            checked={selected.has(i.id)}
                            onCheckedChange={v => toggle([i.id], !!v)}
                          />
                          <div className="min-w-0">
                            <div className="break-words font-medium leading-snug">
                              <button
                                type="button"
                                className="text-left text-primary hover:underline underline-offset-2"
                                title="Karta produktu: ceny, dostawcy, zużycie, historia"
                                onClick={() => openHistory(i)}
                              >
                                {i.name}
                              </button>
                              {isNew(i) && (
                                <button
                                  type="button"
                                  className="ml-2 rounded-full bg-sky-100 px-2 py-0.5 align-middle text-[11px] font-medium text-sky-800 hover:bg-sky-200 dark:bg-sky-950 dark:text-sky-200"
                                  title="Nowa pozycja z dostawy: jeśli to produkt, który już masz, tylko inaczej opisany, dołącz go"
                                  onClick={() => openMerge(i)}
                                >
                                  nowa · to ten sam co…?
                                </button>
                              )}
                            </div>
                            {!!i.aliases?.length && (
                              <div className="text-[11px] text-muted-foreground" title={i.aliases.join('\n')}>
                                też jako: {i.aliases.slice(0, 2).join('; ')}
                                {i.aliases.length > 2 && ` i ${i.aliases.length - 2} inne`}
                              </div>
                            )}
                            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                              <span>
                                przyjęto {qty(i.received)} {i.unit}
                                {i.issued > 0 && `, wydano ${qty(i.issued)}`}
                                {i.last_purchase_at && ` · ostatni zakup ${i.last_purchase_at}`}
                              </span>
                              {i.material ? (
                                <Link
                                  href="/invoices/price-list/materialy"
                                  className="underline underline-offset-2 hover:text-foreground"
                                >
                                  · w ofertach: {i.material.name}
                                </Link>
                              ) : (
                                data.costing && (
                                  <button
                                    type="button"
                                    className="underline underline-offset-2 hover:text-foreground"
                                    onClick={() =>
                                      run(
                                        { action: 'to_costing', item_id: i.id },
                                        'Dodane do materiałów kalkulacji ofert (na czerwono do sprawdzenia)',
                                      )
                                    }
                                  >
                                    · dodaj do materiałów ofert
                                  </button>
                                )
                              )}
                            </div>
                            <div className="mt-1 text-xs tabular-nums text-muted-foreground lg:hidden">
                              <span className={cn('font-medium text-foreground', low && red)}>
                                stan {qty(i.stock)} {i.unit}
                              </span>
                              {i.last_price != null && ` · ${money(i.last_price)} грн/${i.unit}`}
                            </div>
                          </div>
                        </div>
                        <span className={cn('hidden text-right font-medium tabular-nums lg:block', low && red)}>
                          {qty(i.stock)} {i.unit}
                        </span>
                        <span className="hidden text-right tabular-nums lg:block">
                          {i.last_price != null ? `${money(i.last_price)} грн` : '—'}
                        </span>
                        <span className="hidden text-right tabular-nums text-muted-foreground lg:block">
                          {i.avg_price != null ? `${money(i.avg_price)} грн` : '—'}
                        </span>
                        <span className="hidden text-right tabular-nums text-muted-foreground lg:block">
                          {money(Math.max(0, i.stock) * (i.last_price ?? 0))} грн
                        </span>
                        <div className="flex justify-end">
                          <Button
                            size="sm"
                            variant="ghost"
                            title="Wydanie na budowę / zlecenie"
                            onClick={() => {
                              setIssue(i)
                              setIssueForm({
                                qty: '',
                                target: '',
                                date: today(),
                                note: '',
                                project_id: '',
                                loss_reason: '',
                              })
                            }}
                          >
                            <ArrowUpFromLine className="h-4 w-4" />
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            title="Inwentaryzacja: ustaw policzony stan"
                            onClick={() => {
                              setCount(i)
                              setCounted(String(Math.max(0, i.stock)).replace('.', ','))
                            }}
                          >
                            <ClipboardCheck className="h-4 w-4" />
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            title="Ten sam produkt inaczej opisany: dołącz do innej pozycji"
                            onClick={() => openMerge(i)}
                          >
                            <Link2 className="h-4 w-4" />
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            title="Zmień nazwę, kategorię, stan minimalny"
                            onClick={() => openEdit(i)}
                          >
                            <Pencil className="h-4 w-4" />
                          </Button>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </CardContent>
            </Card>
          ))}
        </>
      )}

      {!data && (
        <div className="flex justify-center p-10">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      )}

      <AddWarehouseCategoryDialog open={adding} onOpenChange={setAdding} onAdd={addCategory} />

      <Dialog open={!!edit} onOpenChange={o => !o && setEdit(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Edycja pozycji</DialogTitle>
            <DialogDescription>Stan i ceny liczą się z faktur, tu zmieniasz tylko opis.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="space-y-1.5">
              <Label>Nazwa</Label>
              <Input
                aria-label="Nazwa"
                value={editForm.name}
                onChange={e => setEditForm({ ...editForm, name: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Kategoria</Label>
              <div className="flex gap-2">
                <Select value={editForm.category} onValueChange={v => setEditForm({ ...editForm, category: v })}>
                  <SelectTrigger aria-label="Kategoria">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {categories.map(c => (
                      <SelectItem key={c} value={c}>
                        {c}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button
                  size="icon"
                  variant="outline"
                  title="Nowa kategoria"
                  aria-label="Nowa kategoria"
                  onClick={() => setAdding(true)}
                >
                  <Plus className="h-4 w-4" />
                </Button>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>Stan minimalny ({edit?.unit})</Label>
              <Input
                aria-label={`Stan minimalny (${edit?.unit})`}
                inputMode="decimal"
                placeholder="brak"
                value={editForm.min_qty}
                onChange={e => setEditForm({ ...editForm, min_qty: e.target.value })}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEdit(null)}>
              Anuluj
            </Button>
            <Button
              disabled={saving || !editForm.name.trim()}
              onClick={() =>
                edit &&
                run(
                  {
                    action: 'update',
                    item_id: edit.id,
                    name: editForm.name,
                    category: editForm.category,
                    min_qty: editForm.min_qty.trim() === '' ? null : editForm.min_qty.replace(',', '.'),
                  },
                  'Zapisano',
                  () => {
                    setEdit(null)
                    cats.load()
                  },
                )
              }
            >
              Zapisz
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!issue} onOpenChange={o => !o && setIssue(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Wydanie z magazynu</DialogTitle>
            <DialogDescription>
              {issue?.name}. Na stanie: {qty(issue?.stock ?? 0)} {issue?.unit}.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="space-y-1.5">
              <Label>{WL_T.kindLabel}</Label>
              <Select
                value={issueForm.loss_reason || 'issue'}
                onValueChange={v =>
                  setIssueForm({
                    ...issueForm,
                    loss_reason: v === 'issue' ? '' : v,
                    project_id: v === 'issue' ? issueForm.project_id : '',
                  })
                }
              >
                <SelectTrigger aria-label={WL_T.kindLabel}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(WL_T.kinds).map(([k, label]) => (
                    <SelectItem key={k} value={k}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {issueForm.loss_reason && <p className="text-xs text-muted-foreground">{WL_T.hintLoss}</p>}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Ilość ({issue?.unit})</Label>
                <Input
                  aria-label={`Ilość (${issue?.unit})`}
                  inputMode="decimal"
                  autoFocus
                  value={issueForm.qty}
                  onChange={e => setIssueForm({ ...issueForm, qty: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Data</Label>
                <Input
                  aria-label="Data"
                  type="date"
                  value={issueForm.date}
                  onChange={e => setIssueForm({ ...issueForm, date: e.target.value })}
                />
              </div>
            </div>
            {data?.projects && projects.length > 0 && !issueForm.loss_reason && (
              <div className="space-y-1.5">
                <Label>Budowa (projekt)</Label>
                <Select
                  value={issueForm.project_id || 'none'}
                  onValueChange={v => setIssueForm({ ...issueForm, project_id: v === 'none' ? '' : v })}
                >
                  <SelectTrigger aria-label="Budowa (projekt)">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Bez projektu (wpiszę niżej)</SelectItem>
                    {projects
                      .filter(p => !p.status || !/closed|archiv|zako/i.test(p.status))
                      .map(p => (
                        <SelectItem key={p.id} value={p.id}>
                          {p.name}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            <div className="space-y-1.5">
              <Label>
                {issueForm.loss_reason === 'return_supplier'
                  ? WL_T.targetLabel.return_supplier
                  : issueForm.loss_reason
                    ? WL_T.targetLabel.loss
                    : issueForm.project_id
                      ? 'Opis (opcjonalnie)'
                      : 'Budowa / zlecenie'}
              </Label>
              <Input
                aria-label={
                  issueForm.loss_reason === 'return_supplier'
                    ? WL_T.targetLabel.return_supplier
                    : issueForm.loss_reason
                      ? WL_T.targetLabel.loss
                      : issueForm.project_id
                        ? 'Opis (opcjonalnie)'
                        : 'Budowa / zlecenie'
                }
                placeholder={
                  issueForm.loss_reason === 'return_supplier'
                    ? WL_T.targetPh.return_supplier
                    : issueForm.loss_reason
                      ? WL_T.targetPh.loss
                      : 'np. SOR Gdynia, WITA 77'
                }
                value={issueForm.target}
                onChange={e => setIssueForm({ ...issueForm, target: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Uwagi</Label>
              <Input
                aria-label="Uwagi"
                value={issueForm.note}
                onChange={e => setIssueForm({ ...issueForm, note: e.target.value })}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIssue(null)}>
              Anuluj
            </Button>
            <Button
              disabled={saving || !issueForm.qty}
              onClick={() =>
                issue &&
                run(
                  { action: 'issue', item_id: issue.id, ...issueForm },
                  issueForm.loss_reason ? WL_T.savedLoss : 'Wydanie zapisane',
                  () => setIssue(null),
                )
              }
            >
              {saving && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}{' '}
              {issueForm.loss_reason ? WL_T.saveLoss : 'Wydaj'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!count} onOpenChange={o => !o && setCount(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Inwentaryzacja</DialogTitle>
            <DialogDescription>
              {count?.name}. Stan w systemie: {qty(count?.stock ?? 0)} {count?.unit}. Wpisz, ile jest faktycznie, a
              system zapisze korektę o różnicę.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label>Policzona ilość ({count?.unit})</Label>
            <Input
              aria-label={`Policzona ilość (${count?.unit})`}
              inputMode="decimal"
              autoFocus
              value={counted}
              onChange={e => setCounted(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCount(null)}>
              Anuluj
            </Button>
            <Button
              disabled={saving || counted === ''}
              onClick={() =>
                count && run({ action: 'count', item_id: count.id, counted }, 'Stan ustawiony', () => setCount(null))
              }
            >
              {saving && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />} Zapisz stan
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!history} onOpenChange={o => !o && setHistory(null)}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Karta produktu</DialogTitle>
            <DialogDescription>
              {history?.name}. Stan: {qty(history?.stock ?? 0)} {history?.unit}.
            </DialogDescription>
          </DialogHeader>
          {moves === null ? (
            <div className="flex justify-center p-6">
              <Loader2 className="h-5 w-5 animate-spin" />
            </div>
          ) : moves.length === 0 ? (
            <p className="text-sm text-muted-foreground">Brak ruchów.</p>
          ) : (
            <>
              <ProductCardView moves={moves} unit={history?.unit ?? ''} aliases={history?.aliases} />
              <h4 className="pt-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Historia ruchów
              </h4>
              <div className="divide-y text-sm">
                {moves.map(m => (
                  <div key={m.id} className="flex items-start gap-3 py-2">
                    {m.kind === 'in' ? (
                      <ArrowDownToLine className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-400" />
                    ) : m.kind === 'out' ? (
                      <ArrowUpFromLine className="mt-0.5 h-4 w-4 shrink-0 text-amber-700 dark:text-amber-400" />
                    ) : (
                      <PackagePlus className="mt-0.5 h-4 w-4 shrink-0 text-sky-700 dark:text-sky-400" />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="font-medium tabular-nums">
                        {m.kind === 'in' ? '+' : m.kind === 'out' ? '−' : m.qty >= 0 ? '+' : '−'}
                        {qty(Math.abs(m.qty))} {history?.unit}
                        <span className="ml-2 font-normal text-muted-foreground">
                          {m.kind === 'in'
                            ? 'przyjęcie z faktury'
                            : m.kind === 'out'
                              ? m.loss_reason
                                ? (WL_T.short[m.loss_reason] ?? m.loss_reason)
                                : m.auto
                                  ? 'wydanie na budowę (przypisanie faktury)'
                                  : 'wydanie ręczne'
                              : m.stocktake_id
                                ? 'remanent'
                                : 'inwentaryzacja'}{' '}
                          · {m.move_date}
                        </span>
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {(m.kind === 'in' || m.auto) && m.ksef_invoice_id ? (
                          <Link href={`/ksef/${m.ksef_invoice_id}`} className="underline underline-offset-2">
                            faktura {m.invoice_number ?? ''}
                          </Link>
                        ) : null}
                        {m.seller_name ? ` · ${m.seller_name}` : ''}
                        {m.unit_price != null ? ` · ${money(m.unit_price)} грн/${history?.unit}` : ''}
                        {m.target ? ` · ${m.target}` : ''}
                        {m.note ? ` · ${m.note}` : ''}
                      </div>
                      {m.kind === 'in' && (
                        <label className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
                          {WL_T.expiry}:
                          <Input
                            type="date"
                            className="h-7 w-40 text-xs"
                            defaultValue={m.expiry_date ?? ''}
                            onBlur={e => {
                              const v = e.target.value || null
                              if (v === (m.expiry_date ?? null)) return
                              void run({ action: 'expiry', move_id: m.id, expiry_date: v }, WL_T.expirySaved, () => {
                                if (history) openHistory(history)
                              })
                            }}
                          />
                        </label>
                      )}
                    </div>
                    {m.kind !== 'in' && !m.auto && !m.stocktake_id && (
                      <Button
                        size="sm"
                        variant="ghost"
                        title="Cofnij ten ruch"
                        onClick={() =>
                          run({ action: 'undo', move_id: m.id }, 'Ruch cofnięty', () => {
                            if (history) openHistory(history)
                          })
                        }
                      >
                        <Undo2 className="h-4 w-4" />
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={!!merge} onOpenChange={o => !o && setMerge(null)}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Ten sam produkt, inaczej opisany</DialogTitle>
            <DialogDescription>
              „{merge?.name}” ({merge?.unit}) dołączę do wybranej pozycji: przejdą do niej przyjęcia, wydania i ceny, a
              kolejne dostawy z tym opisem będą trafiać już tam. Pokazuję pozycje w tej samej jednostce, najbardziej
              podobne na górze.
            </DialogDescription>
          </DialogHeader>
          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              className="pl-9"
              autoFocus
              placeholder="Szukaj pozycji…"
              value={mergeQ}
              onChange={e => setMergeQ(e.target.value)}
            />
          </div>
          <div className="max-h-[50vh] divide-y overflow-y-auto rounded-md border text-sm">
            {mergeCandidates.length === 0 && (
              <p className="p-3 text-muted-foreground">Brak pozycji w tej samej jednostce.</p>
            )}
            {mergeCandidates.map(c => (
              <button
                key={c.id}
                type="button"
                disabled={saving}
                className="flex w-full items-start gap-2 px-3 py-2 text-left hover:bg-muted/60"
                onClick={() =>
                  merge &&
                  run(
                    { action: 'merge', from_id: merge.id, to_id: c.id },
                    `Połączono z „${c.name}”. Nowe dostawy z tym opisem trafią tutaj.`,
                    () => setMerge(null),
                  )
                }
              >
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">{c.name}</span>
                  <span className="block text-xs text-muted-foreground">
                    {c.category ?? 'Inne'} · stan {qty(c.stock)} {c.unit}
                    {c.last_price != null && ` · ${money(c.last_price)} грн`}
                  </span>
                </span>
              </button>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
