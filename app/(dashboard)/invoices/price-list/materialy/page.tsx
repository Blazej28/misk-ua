'use client'

import { APP_LOCALE } from '@/lib/country'
import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { Check, ExternalLink, FileText, Link2, Loader2, Pencil, Plus, RefreshCw, Search, Trash2, X } from 'lucide-react'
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
import { PriceListTabs, ProposalBadge } from '@/components/invoicing/price-list-tabs'
import { useCostingSettings } from '@/components/invoicing/costing-panel'
import { matchesSearch } from '@/lib/search-text'
import { PRICE_UNITS, type CatalogProduct } from '@/lib/invoicing/offers'
import {
  MATERIAL_UNITS,
  SOURCE_LABEL,
  kitCost,
  kitItemCost,
  materialUnitPrice,
  type CostingKit,
  type CostingMaterial,
  type MaterialSource,
} from '@/lib/invoicing/materials'
import type { PurchaseCoverage, PurchaseSummary } from '@/lib/invoicing/purchase-prices-store'
import { cn } from '@/lib/utils'

const money = (v: number) => v.toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const qty = (v: number) => v.toLocaleString(APP_LOCALE, { maximumFractionDigits: 4 })
const red = 'text-red-600 dark:text-red-400'
const proposalLabel = (s: MaterialSource) =>
  s === 'producent'
    ? 'wg producenta, do weryfikacji'
    : s === 'faktura'
      ? 'cena z faktury, sprawdź'
      : 'propozycja AI, sprawdź'

const EMPTY_MATERIAL = {
  name: '',
  brand: '',
  package_qty: '25',
  unit: 'kg',
  price_net: '',
  category: '',
  note: '',
  proposal: false,
  source: 'user' as MaterialSource,
}
type MaterialForm = typeof EMPTY_MATERIAL
interface KitRow {
  material_id: string
  consumption: string
  reserve_pct: string
  role: 'aux' | 'base'
  proposal: boolean
  source: MaterialSource
  note: string | null
}
const EMPTY_KIT = { name: '', unit: 'm²', category: '', note: '', source_url: '', items: [] as KitRow[] }
type KitForm = typeof EMPTY_KIT

export default function MaterialsPage() {
  const { activeCompany } = useApp()
  const companyId = activeCompany?.id
  const costing = useCostingSettings(companyId)
  const [materials, setMaterials] = useState<CostingMaterial[] | null>(null)
  const [kits, setKits] = useState<CostingKit[]>([])
  const [products, setProducts] = useState<CatalogProduct[]>([])
  const [setup, setSetup] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const [onlyProposals, setOnlyProposals] = useState(false)
  // Link z oferty „zestaw ma N wartości do sprawdzenia – sprawdź”: ?szukaj=<nazwa zestawu>&do-sprawdzenia=1
  useEffect(() => {
    const sp = new URLSearchParams(window.location.search)
    const s = sp.get('szukaj')
    if (s) setQ(s)
    if (sp.get('do-sprawdzenia') === '1') setOnlyProposals(true)
  }, [])
  const [matOpen, setMatOpen] = useState(false)
  const [matId, setMatId] = useState<string | null>(null)
  const [matForm, setMatForm] = useState<MaterialForm>(EMPTY_MATERIAL)
  const [kitOpen, setKitOpen] = useState(false)
  const [kitId, setKitId] = useState<string | null>(null)
  const [kitForm, setKitForm] = useState<KitForm>(EMPTY_KIT)
  const [saving, setSaving] = useState(false)
  const [coverage, setCoverage] = useState<PurchaseCoverage | null>(null)
  const [purchases, setPurchases] = useState<Record<string, PurchaseSummary>>({})
  const [purchaseSetup, setPurchaseSetup] = useState<string | null>(null)
  const [scanning, setScanning] = useState(false)
  const [autoScanned, setAutoScanned] = useState<string | null>(null)
  const [mergeFrom, setMergeFrom] = useState<CostingMaterial | null>(null)
  const [mergeTo, setMergeTo] = useState('')

  const load = useCallback(async () => {
    if (!companyId) return
    try {
      const [r, p] = await Promise.all([
        api<{ materials: CostingMaterial[]; kits: CostingKit[]; setup?: string }>(
          `/api/invoicing/costing/materials?company_id=${companyId}`,
        ),
        api<{ products: CatalogProduct[] }>(`/api/invoicing/products?company_id=${companyId}&all=1`).catch(() => ({
          products: [] as CatalogProduct[],
        })),
      ])
      setMaterials(r.materials)
      setKits(r.kits)
      setSetup(r.setup ?? null)
      setProducts(p.products)
      const f = await api<{ coverage?: PurchaseCoverage; purchases?: Record<string, PurchaseSummary>; setup?: string }>(
        `/api/invoicing/costing/materials/from-invoices?company_id=${companyId}`,
      ).catch(
        () => ({}) as { coverage?: PurchaseCoverage; purchases?: Record<string, PurchaseSummary>; setup?: string },
      )
      setCoverage(f.coverage ?? null)
      setPurchases(f.purchases ?? {})
      setPurchaseSetup(f.setup ?? null)
    } catch (e) {
      toast.error((e as Error).message)
      setMaterials([])
    }
  }, [companyId])
  useEffect(() => {
    setMaterials(null)
    load()
  }, [load])

  /** Przegląda nowe faktury zakupowe (po partii, aż do końca) i wczytuje materiały od nowa. */
  const scanInvoices = useCallback(
    async (silent = false) => {
      if (!companyId) return
      setScanning(true)
      let created = 0
      let pending = 0
      try {
        for (let i = 0; i < 40; i++) {
          const r = await api<{ created: number; pending: number; remaining: number; coverage: PurchaseCoverage }>(
            '/api/invoicing/costing/materials/from-invoices',
            {
              method: 'POST',
              body: JSON.stringify({ company_id: companyId }),
            },
          )
          created += r.created
          pending += r.pending
          setCoverage(r.coverage)
          if (r.remaining <= 0) break
        }
        if (created || pending)
          toast.success(`Ceny z faktur: ${created} nowych materiałów, ${pending} nowych cen do decyzji`)
        else if (!silent) toast.success('Brak nowych cen na fakturach zakupowych')
        await load()
      } catch (e) {
        if (!silent) toast.error((e as Error).message)
      } finally {
        setScanning(false)
      }
    },
    [companyId, load],
  )
  useEffect(() => {
    if (!companyId || !coverage || scanning || autoScanned === companyId) return
    if (coverage.withXml > coverage.scanned) {
      setAutoScanned(companyId)
      scanInvoices(true)
    }
  }, [companyId, coverage, scanning, autoScanned, scanInvoices])

  const matMap = useMemo(() => new Map((materials ?? []).map(m => [m.id, m])), [materials])
  const usedBy = useMemo(() => {
    const m = new Map<string, CatalogProduct[]>()
    for (const p of products) if (p.kit_id) m.set(p.kit_id, [...(m.get(p.kit_id) ?? []), p])
    return m
  }, [products])

  const kitProposals = (k: CostingKit) => k.items.filter(i => i.proposal || matMap.get(i.material_id)?.proposal).length
  const shownKits = kits.filter(
    k =>
      (!onlyProposals || kitProposals(k) > 0) &&
      matchesSearch([k.name, k.category, k.note, ...k.items.map(i => matMap.get(i.material_id)?.name ?? '')], q),
  )
  const shownMaterials = (materials ?? []).filter(
    m =>
      (!onlyProposals || m.proposal || m.pending_price != null) &&
      matchesSearch([m.name, m.brand, m.category, m.note], q),
  )
  const proposalsCount =
    (materials ?? []).filter(m => m.proposal).length +
    kits.reduce((s, k) => s + k.items.filter(i => i.proposal).length, 0)

  const group = <T extends { category: string | null }>(xs: T[]) => {
    const map = new Map<string, T[]>()
    for (const x of xs) {
      const c = x.category?.trim() || 'Inne'
      map.set(c, [...(map.get(c) ?? []), x])
    }
    return [...map.entries()]
  }

  // materiał
  const newMaterial = () => {
    setMatId(null)
    setMatForm(EMPTY_MATERIAL)
    setMatOpen(true)
  }
  const editMaterial = (m: CostingMaterial) => {
    setMatId(m.id)
    setMatForm({
      name: m.name,
      brand: m.brand ?? '',
      package_qty: String(m.package_qty),
      unit: m.unit,
      price_net: String(m.price_net),
      category: m.category ?? '',
      note: m.note ?? '',
      proposal: false, // zapis po sprawdzeniu = zatwierdzenie (można zaznaczyć z powrotem)
      source: m.source === 'ai' ? 'user' : m.source,
    })
    setMatOpen(true)
  }
  const saveMaterial = async () => {
    setSaving(true)
    try {
      const body = JSON.stringify({ ...matForm, company_id: companyId, type: 'material' })
      const r = await api<{ repriced?: number }>(
        matId ? `/api/invoicing/costing/materials/${matId}` : '/api/invoicing/costing/materials',
        { method: matId ? 'PATCH' : 'POST', body },
      )
      toast.success(r.repriced ? `Zapisano. Przeliczone pozycje cennika: ${r.repriced}` : 'Zapisano materiał')
      setMatOpen(false)
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  // zestaw
  const newKit = () => {
    setKitId(null)
    setKitForm({ ...EMPTY_KIT, items: [] })
    setKitOpen(true)
  }
  const editKit = (k: CostingKit) => {
    setKitId(k.id)
    setKitForm({
      name: k.name,
      unit: k.unit,
      category: k.category ?? '',
      note: k.note ?? '',
      source_url: k.source_url ?? '',
      items: k.items.map(i => ({
        material_id: i.material_id,
        consumption: String(i.consumption),
        reserve_pct: String(i.reserve_pct),
        role: i.role,
        proposal: i.proposal,
        source: i.source,
        note: i.note,
      })),
    })
    setKitOpen(true)
  }
  const saveKit = async () => {
    setSaving(true)
    try {
      const body = JSON.stringify({ ...kitForm, company_id: companyId, type: 'kit' })
      const r = await api<{ repriced?: number }>(
        kitId ? `/api/invoicing/costing/materials/${kitId}` : '/api/invoicing/costing/materials',
        { method: kitId ? 'PATCH' : 'POST', body },
      )
      toast.success(r.repriced ? `Zapisano. Przeliczone pozycje cennika: ${r.repriced}` : 'Zapisano zestaw')
      setKitOpen(false)
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }
  /** „Aktualizuj” / „Pomiń” nową cenę z faktury (jednego materiału albo wszystkich). */
  const resolvePending = async (action: 'accept' | 'skip', ids: string[] | 'all') => {
    try {
      const r = await api<{ count: number; coverage: PurchaseCoverage }>(
        '/api/invoicing/costing/materials/from-invoices',
        {
          method: 'POST',
          body: JSON.stringify({
            company_id: companyId,
            action,
            ...(ids === 'all' ? { all: true } : { material_ids: ids }),
          }),
        },
      )
      setCoverage(r.coverage)
      toast.success(
        action === 'accept'
          ? `Zaktualizowano ceny: ${r.count}. Zestawy i cennik przeliczone dla nowych ofert.`
          : 'Pominięto nową cenę',
      )
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }
  const doMerge = async () => {
    if (!mergeFrom || !mergeTo) return
    setSaving(true)
    try {
      await api('/api/invoicing/costing/materials/from-invoices', {
        method: 'POST',
        body: JSON.stringify({ company_id: companyId, action: 'merge', from: mergeFrom.id, to: mergeTo }),
      })
      toast.success('Połączone. Ceny z faktur trafiają teraz do wybranego materiału.')
      setMergeFrom(null)
      setMergeTo('')
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const approve = async (id: string, type: 'material' | 'kit') => {
    try {
      const r = await api<{ repriced?: number }>(`/api/invoicing/costing/materials/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ type, approve: true }),
      })
      toast.success(r.repriced ? `Zatwierdzone. Przeliczone pozycje cennika: ${r.repriced}` : 'Zatwierdzone')
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }
  const toPriceList = async (kitIds: string[]) => {
    try {
      const r = await api<{ created: number }>('/api/invoicing/costing/materials', {
        method: 'POST',
        body: JSON.stringify({ company_id: companyId, type: 'to_pricelist', kit_ids: kitIds }),
      })
      toast.success(
        r.created
          ? `Dodane do cennika usług: ${r.created}. Robocizna na czerwono do sprawdzenia.`
          : 'Te zestawy są już w cenniku',
      )
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }
  const remove = async (id: string, type: 'material' | 'kit', name: string) => {
    const msg =
      type === 'material'
        ? `Usunąć materiał „${name}”? Zniknie też ze wszystkich zestawów.`
        : `Usunąć zestaw „${name}”? Pozycje cennika z tym zestawem zachowają obecne koszty.`
    if (!window.confirm(msg)) return
    try {
      await api(`/api/invoicing/costing/materials/${id}?type=${type}`, { method: 'DELETE' })
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const formKit = {
    items: kitForm.items.map(i => ({
      ...i,
      consumption: Number(i.consumption.replace(',', '.')) || 0,
      reserve_pct: Number(i.reserve_pct.replace(',', '.')) || 0,
    })),
  }
  const formCost = kitCost(formKit as Pick<CostingKit, 'items'>, matMap)
  const setRow = (i: number, patch: Partial<KitRow>) =>
    setKitForm(f => ({ ...f, items: f.items.map((r, j) => (j === i ? { ...r, ...patch } : r)) }))

  if (!companyId) return <p className="p-6 text-muted-foreground">Wybierz firmę.</p>
  if (costing.loaded && !costing.settings)
    return (
      <div className="mx-auto max-w-3xl p-8 text-muted-foreground">
        Zużycie materiałów działa razem z kalkulacją cen z kosztów, która nie jest włączona w tej firmie.{' '}
        <Link className="text-primary hover:underline" href="/invoices/price-list">
          Wróć do cennika
        </Link>
      </div>
    )

  const matOptions = [...(materials ?? [])].sort(
    (a, b) => (a.category ?? '').localeCompare(b.category ?? '', 'pl') || a.name.localeCompare(b.name, 'pl'),
  )

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 pt-2 pb-8 sm:px-6 lg:px-8">
      <PriceListTabs active="materials" />
      <ListHeader
        title="Zużycie materiałów"
        subtitle="Materiały pomocnicze z cenami i zestawy dla rodzajów prac. Przypisany w cenniku zestaw liczy materiał pomocniczy pozycji; zmiana ceny albo zużycia przelicza cennik."
        actions={
          <>
            <Button variant="outline" onClick={newMaterial}>
              <Plus className="mr-1.5 h-4 w-4" /> Materiał
            </Button>
            <Button onClick={newKit}>
              <Plus className="mr-1.5 h-4 w-4" /> Zestaw
            </Button>
          </>
        }
      />

      {setup && (
        <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
          {setup}
        </div>
      )}

      {purchaseSetup && (
        <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
          Ceny z faktur zakupu: {purchaseSetup}
        </div>
      )}

      {coverage && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md border p-3 text-sm">
          <FileText className="h-4 w-4 shrink-0 text-muted-foreground" />
          <span className="min-w-0 flex-1 text-muted-foreground">
            <span className="font-medium text-foreground">Ceny z faktur zakupu:</span> przejrzano {coverage.scanned} z{' '}
            {coverage.withXml} faktur z pobraną treścią (faktur zakupowych w KSeF: {coverage.invoices}). Znaleziono{' '}
            {coverage.lines} pozycji z materiałami, {coverage.materials} materiałów ma cenę z faktury.
            {coverage.withXml < coverage.invoices && ' Kolejne faktury dojdą same, gdy KSeF pobierze ich treść.'}
          </span>
          <Button size="sm" variant="outline" disabled={scanning} onClick={() => scanInvoices(false)}>
            {scanning ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-1.5 h-4 w-4" />}
            {scanning ? 'Sprawdzam faktury…' : 'Sprawdź nowe faktury'}
          </Button>
        </div>
      )}

      {coverage && coverage.pending > 0 && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md border border-red-200 bg-red-50/60 p-3 text-sm dark:border-red-900 dark:bg-red-950/20">
          <span className="min-w-0 flex-1">
            <span className={cn('font-medium', red)}>Nowe ceny z faktur: {coverage.pending}</span>
            <span className="text-muted-foreground">
              {' '}
              — przy materiałach poniżej. „Aktualizuj” zmienia cenę w materiałach, zestawach i cenniku dla nowych ofert.
              Wysłane oferty i faktury zostają bez zmian.
            </span>
          </span>
          <Button size="sm" variant="outline" onClick={() => resolvePending('accept', 'all')}>
            <Check className="mr-1.5 h-4 w-4" /> Aktualizuj wszystkie
          </Button>
        </div>
      )}

      {proposalsCount > 0 && (
        <div className="rounded-md border border-red-200 bg-red-50/60 p-3 text-sm dark:border-red-900 dark:bg-red-950/20">
          <span className={cn('font-medium', red)}>Do sprawdzenia: {proposalsCount}</span>
          <span className="text-muted-foreground">
            {' '}
            — na czerwono są ceny i zużycia zaproponowane przez AI, ceny z faktur zakupu oraz normy z kart producenta
            (Rigips). Popraw je albo kliknij „Zatwierdź”. Wartości z Kalkulatora Agnieszki są oznaczone jako
            „Kalkulator”.
          </span>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-[14rem] flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="pl-9"
            placeholder="Szukaj, np. „klej”, „fuga”, „CW 75”…"
            value={q}
            onChange={e => setQ(e.target.value)}
          />
        </div>
        <label className="flex items-center gap-2 text-sm text-muted-foreground">
          <Checkbox checked={onlyProposals} onCheckedChange={v => setOnlyProposals(!!v)} /> Tylko do sprawdzenia
        </label>
      </div>

      {materials === null ? (
        <div className="flex justify-center p-10">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      ) : (
        <>
          <section className="space-y-3">
            <h2 className="text-xl font-semibold">Zestawy dla rodzajów prac</h2>
            {shownKits.length === 0 && <p className="text-sm text-muted-foreground">Brak zestawów.</p>}
            {group(shownKits).map(([cat, list]) => (
              <div key={cat} className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">{cat}</h3>
                  {list.some(k => !usedBy.get(k.id)?.length) && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => toPriceList(list.filter(k => !usedBy.get(k.id)?.length).map(k => k.id))}
                    >
                      <Plus className="mr-1.5 h-4 w-4" /> Dodaj do cennika usług (
                      {list.filter(k => !usedBy.get(k.id)?.length).length})
                    </Button>
                  )}
                </div>
                <div className="grid gap-3 lg:grid-cols-2">
                  {list.map(k => {
                    const c = kitCost(k, matMap)
                    const props = kitProposals(k)
                    const used = usedBy.get(k.id) ?? []
                    return (
                      <Card key={k.id} className={props ? 'border-red-200 dark:border-red-900' : ''}>
                        <CardContent className="space-y-2 p-4">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="font-semibold leading-snug">{k.name}</div>
                              {k.note && <div className="mt-0.5 text-xs text-muted-foreground">{k.note}</div>}
                              {k.source_url && (
                                <a
                                  href={k.source_url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="mt-0.5 inline-flex items-center gap-1 text-xs text-primary hover:underline"
                                >
                                  Karta systemu <ExternalLink className="h-3 w-3" />
                                </a>
                              )}
                            </div>
                            <div className="flex shrink-0">
                              {props > 0 && (
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className={red}
                                  title="Zatwierdź wszystkie składniki (zużycia i ceny materiałów)"
                                  onClick={() => approve(k.id, 'kit')}
                                >
                                  <Check className="h-4 w-4" />
                                </Button>
                              )}
                              <Button size="sm" variant="ghost" aria-label="Edytuj" onClick={() => editKit(k)}>
                                <Pencil className="h-4 w-4" />
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                aria-label="Usuń"
                                onClick={() => remove(k.id, 'kit', k.name)}
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            </div>
                          </div>
                          <div className="divide-y rounded-md border text-xs">
                            <div className="grid grid-cols-[minmax(0,1fr)_5.5rem_3rem_4.5rem] gap-2 bg-muted/40 px-2 py-1 font-semibold text-muted-foreground">
                              <span>Materiał</span>
                              <span className="text-right">Zużycie / {k.unit}</span>
                              <span className="text-right">Zapas</span>
                              <span className="text-right">Koszt</span>
                            </div>
                            {k.items.map((it, i) => {
                              const m = matMap.get(it.material_id)
                              const flag = it.proposal || m?.proposal
                              return (
                                <div
                                  key={it.id ?? i}
                                  className="grid grid-cols-[minmax(0,1fr)_5.5rem_3rem_4.5rem] items-baseline gap-2 px-2 py-1"
                                >
                                  <span className="min-w-0 break-words">
                                    {m?.name ?? '(usunięty materiał)'}
                                    {it.role === 'base' && (
                                      <span className="ml-1 text-[10px] text-muted-foreground">(mat. podst.)</span>
                                    )}
                                    {it.source === 'kalkulator' && (
                                      <span className="ml-1 text-[10px] text-muted-foreground">· Kalkulator</span>
                                    )}
                                  </span>
                                  <span
                                    className={cn('text-right tabular-nums', it.proposal && red)}
                                    title={it.proposal ? proposalLabel(it.source) : undefined}
                                  >
                                    {qty(it.consumption)} {m?.unit}
                                  </span>
                                  <span className="text-right tabular-nums text-muted-foreground">
                                    {qty(it.reserve_pct)}%
                                  </span>
                                  <span className={cn('text-right tabular-nums', flag && red)}>
                                    {money(kitItemCost(it, m))}
                                  </span>
                                </div>
                              )
                            })}
                          </div>
                          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                              <span>
                                Mat. pomocniczy: <strong className="tabular-nums">{money(c.aux)} грн</strong>/{k.unit}
                              </span>
                              {c.base > 0 && (
                                <span>
                                  Mat. podstawowy: <strong className="tabular-nums">{money(c.base)} грн</strong>/
                                  {k.unit}
                                </span>
                              )}
                              {props > 0 && <ProposalBadge label={`${props} do sprawdzenia`} />}
                            </div>
                            {used.length ? (
                              <span className="text-xs text-muted-foreground">w cenniku: {used.length} poz.</span>
                            ) : (
                              <button
                                type="button"
                                className="text-xs text-primary hover:underline"
                                onClick={() => toPriceList([k.id])}
                              >
                                + dodaj do cennika usług
                              </button>
                            )}
                          </div>
                        </CardContent>
                      </Card>
                    )
                  })}
                </div>
              </div>
            ))}
          </section>

          <section className="space-y-3">
            <h2 className="text-xl font-semibold">Materiały</h2>
            {shownMaterials.length === 0 && <p className="text-sm text-muted-foreground">Brak materiałów.</p>}
            {group(shownMaterials).map(([cat, list]) => (
              <Card key={cat}>
                <CardContent className="p-0">
                  <div className="flex items-center justify-between border-b px-4 py-2">
                    <h3 className="font-semibold">{cat}</h3>
                    <span className="text-xs text-muted-foreground">{list.length} poz.</span>
                  </div>
                  <div className="divide-y">
                    <div className="hidden grid-cols-[minmax(0,1fr)_7rem_6rem_6rem_7.5rem] gap-2 px-4 py-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground md:grid">
                      <span>Materiał</span>
                      <span className="text-right">Opakowanie</span>
                      <span className="text-right">Cena netto</span>
                      <span className="text-right">Za jedn.</span>
                      <span />
                    </div>
                    {list.map(m => (
                      <div
                        key={m.id}
                        className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 px-4 py-2 text-sm md:grid-cols-[minmax(0,1fr)_7rem_6rem_6rem_7.5rem]"
                      >
                        <div className="min-w-0">
                          <div className="break-words font-medium leading-snug">{m.name}</div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                            {m.brand && m.brand !== '—' && <span>{m.brand}</span>}
                            <span>· {SOURCE_LABEL[m.source]}</span>
                            {purchases[m.id] ? <PurchaseLink p={purchases[m.id]} /> : m.note && <span>· {m.note}</span>}
                            {m.proposal && <ProposalBadge label={proposalLabel(m.source)} />}
                          </div>
                          {m.pending_price != null && (
                            <div className="mt-1.5 flex flex-wrap items-center gap-2 rounded-md border border-red-200 bg-red-50/60 px-2 py-1 text-xs dark:border-red-900 dark:bg-red-950/20">
                              <span className={cn('font-medium', red)}>
                                Nowa cena z faktury: {money(Number(m.pending_price))} грн (było {money(m.price_net)}{' '}
                                грн)
                              </span>
                              {m.pending_invoice_id ? (
                                <Link
                                  href={`/ksef/${m.pending_invoice_id}`}
                                  className="text-muted-foreground underline underline-offset-2"
                                  title={m.pending_note ?? ''}
                                >
                                  faktura
                                </Link>
                              ) : null}
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-6 px-2 text-xs"
                                onClick={() => resolvePending('accept', [m.id])}
                              >
                                Aktualizuj
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                className="h-6 px-2 text-xs"
                                onClick={() => resolvePending('skip', [m.id])}
                              >
                                Pomiń
                              </Button>
                            </div>
                          )}
                          <div className="mt-1 text-xs tabular-nums text-muted-foreground md:hidden">
                            {qty(m.package_qty)} {m.unit} ·{' '}
                            <span className={cn(m.proposal && red)}>{money(m.price_net)} грн</span> ·{' '}
                            {money(materialUnitPrice(m))} грн/{m.unit}
                          </div>
                        </div>
                        <span className="hidden text-right tabular-nums text-muted-foreground md:block">
                          {qty(m.package_qty)} {m.unit}
                        </span>
                        <span className={cn('hidden text-right font-medium tabular-nums md:block', m.proposal && red)}>
                          {money(m.price_net)} грн
                        </span>
                        <span className="hidden text-right tabular-nums text-muted-foreground md:block">
                          {money(materialUnitPrice(m))}/{m.unit}
                        </span>
                        <div className="flex justify-end">
                          {m.proposal && (
                            <Button
                              size="sm"
                              variant="ghost"
                              className={red}
                              title="Zatwierdź cenę"
                              onClick={() => approve(m.id, 'material')}
                            >
                              <Check className="h-4 w-4" />
                            </Button>
                          )}
                          {m.source === 'faktura' && (
                            <Button
                              size="sm"
                              variant="ghost"
                              title="Połącz z innym materiałem (np. ogólnym „Grunt pod płytki”)"
                              onClick={() => setMergeFrom(m)}
                            >
                              <Link2 className="h-4 w-4" />
                            </Button>
                          )}
                          <Button size="sm" variant="ghost" aria-label="Edytuj" onClick={() => editMaterial(m)}>
                            <Pencil className="h-4 w-4" />
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label="Usuń"
                            onClick={() => remove(m.id, 'material', m.name)}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>
            ))}
          </section>
        </>
      )}

      <datalist id="material-units">
        {MATERIAL_UNITS.map(u => (
          <option key={u} value={u} />
        ))}
      </datalist>
      <datalist id="kit-units">
        {PRICE_UNITS.map(u => (
          <option key={u} value={u} />
        ))}
      </datalist>
      <datalist id="material-categories">
        {[...new Set((materials ?? []).map(m => m.category).filter(Boolean))].map(c => (
          <option key={c} value={c!} />
        ))}
      </datalist>
      <datalist id="kit-categories">
        {[...new Set(kits.map(k => k.category).filter(Boolean))].map(c => (
          <option key={c} value={c!} />
        ))}
      </datalist>

      <Dialog open={!!mergeFrom} onOpenChange={o => !o && setMergeFrom(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Połącz z materiałem</DialogTitle>
            <DialogDescription>
              „{mergeFrom?.name}” zniknie z listy, a jego zakupy z faktur będą od teraz ustalać cenę wybranego materiału
              (przeliczoną na jego opakowanie). Można łączyć tylko materiały w tej samej jednostce ({mergeFrom?.unit}).
            </DialogDescription>
          </DialogHeader>
          <Select value={mergeTo} onValueChange={setMergeTo}>
            <SelectTrigger>
              <SelectValue placeholder="Wybierz materiał" />
            </SelectTrigger>
            <SelectContent>
              {(materials ?? [])
                .filter(x => mergeFrom && x.id !== mergeFrom.id && x.unit === mergeFrom.unit)
                .sort((a, b) => a.name.localeCompare(b.name, 'pl'))
                .map(x => (
                  <SelectItem key={x.id} value={x.id}>
                    {x.name} ({qty(x.package_qty)} {x.unit})
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
          <DialogFooter>
            <Button variant="outline" onClick={() => setMergeFrom(null)}>
              Anuluj
            </Button>
            <Button onClick={doMerge} disabled={!mergeTo || saving}>
              {saving && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />} Połącz
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={matOpen} onOpenChange={setMatOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{matId ? 'Edytuj materiał' : 'Nowy materiał'}</DialogTitle>
            <DialogDescription>
              Cena netto za całe opakowanie; koszt w zestawach liczy się z ceny za jednostkę.
            </DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-3">
            <div className="col-span-2 space-y-1.5">
              <Label>Nazwa</Label>
              <Input
                aria-label="Nazwa"
                autoFocus
                value={matForm.name}
                placeholder="np. Klej elastyczny C2TE"
                onChange={e => setMatForm({ ...matForm, name: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Marka / produkt</Label>
              <Input
                aria-label="Marka / produkt"
                value={matForm.brand}
                placeholder="np. Mapei Keraflex"
                onChange={e => setMatForm({ ...matForm, brand: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Kategoria</Label>
              <Input
                aria-label="Kategoria"
                list="material-categories"
                value={matForm.category}
                placeholder="np. Kleje"
                onChange={e => setMatForm({ ...matForm, category: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Ilość w opakowaniu</Label>
              <div className="flex gap-2">
                <Input
                  aria-label="Ilość w opakowaniu"
                  inputMode="decimal"
                  value={matForm.package_qty}
                  onChange={e => setMatForm({ ...matForm, package_qty: e.target.value })}
                />
                <Input
                  className="w-20"
                  list="material-units"
                  value={matForm.unit}
                  onChange={e => setMatForm({ ...matForm, unit: e.target.value })}
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>Cena netto opakowania (грн)</Label>
              <Input
                aria-label="Cena netto opakowania (грн)"
                inputMode="decimal"
                value={matForm.price_net}
                placeholder="0,00"
                onChange={e => setMatForm({ ...matForm, price_net: e.target.value })}
              />
            </div>
            <div className="col-span-2 space-y-1.5">
              <Label>Uwagi</Label>
              <Input
                aria-label="Uwagi"
                value={matForm.note}
                placeholder="np. zużycie wg producenta 1,3 kg/m² na 1 mm"
                onChange={e => setMatForm({ ...matForm, note: e.target.value })}
              />
            </div>
            <label className="col-span-2 flex items-center gap-2 text-sm">
              <Checkbox checked={matForm.proposal} onCheckedChange={v => setMatForm({ ...matForm, proposal: !!v })} />{' '}
              Cena do sprawdzenia (pokazuj na czerwono)
            </label>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setMatOpen(false)}>
              Anuluj
            </Button>
            <Button onClick={saveMaterial} disabled={saving}>
              {saving && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />} Zapisz
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={kitOpen} onOpenChange={setKitOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>{kitId ? 'Edytuj zestaw' : 'Nowy zestaw'}</DialogTitle>
            <DialogDescription>
              Zużycie podajesz w jednostce materiału (kg, l, szt.…) na jednostkę pracy. Zapas doliczy się do kosztu.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_6rem_12rem]">
            <div className="space-y-1.5">
              <Label>Nazwa</Label>
              <Input
                aria-label="Nazwa"
                autoFocus
                value={kitForm.name}
                placeholder="np. Płytki 60x60"
                onChange={e => setKitForm({ ...kitForm, name: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label>J.m. pracy</Label>
              <Input
                aria-label="J.m. pracy"
                list="kit-units"
                value={kitForm.unit}
                onChange={e => setKitForm({ ...kitForm, unit: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Kategoria</Label>
              <Input
                aria-label="Kategoria"
                list="kit-categories"
                value={kitForm.category}
                onChange={e => setKitForm({ ...kitForm, category: e.target.value })}
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>Opis</Label>
            <Textarea
              aria-label="Opis"
              rows={2}
              value={kitForm.note}
              onChange={e => setKitForm({ ...kitForm, note: e.target.value })}
            />
          </div>
          <div className="space-y-2">
            <Label>Składniki</Label>
            {kitForm.items.map((row, i) => {
              const m = matMap.get(row.material_id)
              const c = kitItemCost(
                {
                  consumption: Number(row.consumption.replace(',', '.')) || 0,
                  reserve_pct: Number(row.reserve_pct.replace(',', '.')) || 0,
                },
                m,
              )
              return (
                <div
                  key={i}
                  className={cn(
                    'grid gap-2 rounded-md border p-2 sm:grid-cols-[minmax(0,1fr)_6.5rem_4.5rem_7.5rem_4.5rem_2rem]',
                    row.proposal && 'border-red-300 dark:border-red-800',
                  )}
                >
                  <Select value={row.material_id} onValueChange={v => setRow(i, { material_id: v })}>
                    <SelectTrigger className="h-8 text-xs">
                      <SelectValue placeholder="Wybierz materiał" />
                    </SelectTrigger>
                    <SelectContent>
                      {matOptions.map(o => (
                        <SelectItem key={o.id} value={o.id} className="text-xs">
                          {o.name} ({o.unit})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <div className="flex items-center gap-1">
                    <Input
                      inputMode="decimal"
                      className={cn('h-8 text-xs', row.proposal && red)}
                      value={row.consumption}
                      title="Zużycie na j.m. pracy"
                      onChange={e => setRow(i, { consumption: e.target.value, proposal: false, source: 'user' })}
                    />
                    <span className="text-[10px] text-muted-foreground">{m?.unit}</span>
                  </div>
                  <div className="flex items-center gap-1">
                    <Input
                      inputMode="decimal"
                      className="h-8 text-xs"
                      value={row.reserve_pct}
                      title="Zapas %"
                      onChange={e => setRow(i, { reserve_pct: e.target.value })}
                    />
                    <span className="text-[10px] text-muted-foreground">%</span>
                  </div>
                  <Select value={row.role} onValueChange={v => setRow(i, { role: v as 'aux' | 'base' })}>
                    <SelectTrigger className="h-8 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="aux" className="text-xs">
                        mat. pomocniczy
                      </SelectItem>
                      <SelectItem value="base" className="text-xs">
                        mat. podstawowy
                      </SelectItem>
                    </SelectContent>
                  </Select>
                  <span className="self-center text-right text-xs tabular-nums">{money(c)} грн</span>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-8 px-1"
                    aria-label="Usuń składnik"
                    onClick={() => setKitForm(f => ({ ...f, items: f.items.filter((_, j) => j !== i) }))}
                  >
                    <X className="h-4 w-4" />
                  </Button>
                  {row.proposal && (
                    <div className="flex items-center gap-2 sm:col-span-6">
                      <ProposalBadge label={proposalLabel(row.source)} />
                      {row.note && <span className="text-[11px] text-muted-foreground">{row.note}</span>}
                      <button
                        type="button"
                        className="text-[11px] text-primary hover:underline"
                        onClick={() => setRow(i, { proposal: false })}
                      >
                        zatwierdź
                      </button>
                    </div>
                  )}
                </div>
              )
            })}
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                setKitForm(f => ({
                  ...f,
                  items: [
                    ...f.items,
                    {
                      material_id: '',
                      consumption: '',
                      reserve_pct: '10',
                      role: 'aux',
                      proposal: false,
                      source: 'user',
                      note: null,
                    },
                  ],
                }))
              }
            >
              <Plus className="mr-1 h-4 w-4" /> Dodaj składnik
            </Button>
          </div>
          <div className="flex flex-wrap gap-x-4 rounded-md bg-muted/40 px-3 py-2 text-sm">
            <span>
              Mat. pomocniczy: <strong className="tabular-nums">{money(formCost.aux)} грн</strong>/{kitForm.unit}
            </span>
            {formCost.base > 0 && (
              <span>
                Mat. podstawowy: <strong className="tabular-nums">{money(formCost.base)} грн</strong>/{kitForm.unit}
              </span>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setKitOpen(false)}>
              Anuluj
            </Button>
            <Button onClick={saveKit} disabled={saving}>
              {saving && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />} Zapisz
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

/** Odnośnik do faktury zakupu, z której pochodzi cena materiału. */
function PurchaseLink({ p }: { p: PurchaseSummary }) {
  return (
    <span>
      ·{' '}
      <Link
        href={`/ksef/${p.invoice_id}`}
        className="underline underline-offset-2 hover:text-foreground"
        title={p.line_name}
      >
        faktura {p.invoice_number ?? ''}
      </Link>
      {p.seller_name ? `, ${p.seller_name}` : ''}
      {p.issue_date ? `, ${p.issue_date}` : ''}
      {p.count > 1 ? ` · zakupów: ${p.count}, ${money(p.min)}–${money(p.max)} грн` : ''}
    </span>
  )
}
