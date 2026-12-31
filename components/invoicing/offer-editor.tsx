'use client'

import { DEFAULT_VAT } from '@/lib/invoicing/home-currency'

import { AddressAutocomplete } from '@/components/ui/address-autocomplete'
import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { recordCompany, useFollowCompany } from '@/lib/use-follow-company'
import { useRouter } from 'next/navigation'
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Calculator,
  Car,
  ClipboardCheck,
  FileText,
  Loader2,
  Plus,
  Printer,
  Save,
  Trash2,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { ProjectSelect } from './project-select'
import { createCompanyProject } from './purchase-project-picker'
import { calcInvoice, formatMoney } from '@/lib/invoicing/calc'
import { COMMON_VAT_RATES, getVatRate } from '@/lib/invoicing/vat'
import {
  DOC_KINDS,
  DOC_KIND_LABEL,
  docBase,
  DOC_STATUS_LABEL,
  PRICE_UNITS,
  type DocKind,
  isStandardVin,
  type CatalogProduct,
  type Offer,
  type OfferItem,
  type OfferStatus,
} from '@/lib/invoicing/offers'
import { useModuleEnabled } from '@/lib/use-company-access'
import { useApp } from '@/lib/context'
import { api } from './api'
import { BuyerSearch, type BuyerSuggestion } from './buyer-search'
import { CatalogPicker, type CatalogPickerProduct } from './catalog-picker'
import { useProductDepartments } from './product-departments'
import {
  ItemCostingFields,
  OfferCostingCard,
  OfferCostingTable,
  kitOptionsFrom,
  useCostingSettings,
  type CostingTotals,
  type KitOption,
} from './costing-panel'
import type { CostingKit, CostingMaterial } from '@/lib/invoicing/materials'
import { OfferMatchPanel } from './offer-match-panel'
import { PriceItemBuilder, type BuilderResult } from './price-item-builder'
import {
  calcCosting,
  round2 as round2c,
  type ItemCosting,
  type ItemPriceHistory,
  type OfferCosting,
} from '@/lib/invoicing/costing'
import { addDaysIso } from '@/lib/utils'
import { todayInCountry } from '@/lib/today'

const today = () => todayInCountry()
const s = (v: unknown) => (v === null || v === undefined ? '' : String(v))
const emptyItem = (): OfferItem => ({
  name: '',
  unit: 'm²',
  quantity: '1',
  unit_price: '',
  discount_pct: '0',
  vat_rate: '20',
  description: '',
})

const emptyCosting = (): ItemCosting => ({ base: '', aux: '', labor: '' })
const s0 = (v: number | null | undefined) => (v === null || v === undefined ? '' : String(Number(v)))
/** Składniki z cennika (gdy pozycja ma rozpisane koszty). */
const productCosting = (p: Partial<CatalogProduct>): ItemCosting | null =>
  p.cost_labor != null || p.cost_aux_material != null || p.cost_base_material != null
    ? {
        base: s0(p.cost_base_material),
        aux: s0(p.cost_aux_material),
        labor: s0(p.cost_labor),
        kit_id: p.kit_id ?? null,
      }
    : null
/** Tryb „Dla Andrzeja” startuje od ceny robocizny dla klienta wyliczonej z kosztów. */
const withClientLabor = (c: ItemCosting, offer: OfferCosting): ItemCosting =>
  offer.mode === 'client' && (c.client_labor === null || c.client_labor === undefined || c.client_labor === '')
    ? {
        ...c,
        client_labor: String(
          round2c(calcCosting({ ...c, client_labor: null }, { ...offer, mode: 'cost' }).client_labor),
        ),
      }
    : c

const fromProduct = (p: CatalogPickerProduct & { vat_rate?: string }): OfferItem => ({
  product_id: p.id,
  name: p.name,
  description: p.description ?? '',
  unit: p.unit,
  quantity: '1',
  unit_price: String(p.net_price),
  discount_pct: '0',
  vat_rate: p.vat_rate ?? DEFAULT_VAT,
})

type VehicleForm = {
  registration: string
  vin: string
  make: string
  model: string
  year: string
  color: string
  mileage: string
}
const emptyVehicle = (): VehicleForm => ({
  registration: '',
  vin: '',
  make: '',
  model: '',
  year: '',
  color: '',
  mileage: '',
})

type Head = {
  title: string
  status: OfferStatus
  issue_date: string
  valid_until: string
  buyer_name: string
  buyer_nip: string
  buyer_address: string
  buyer_postal_code: string
  buyer_city: string
  buyer_email: string
  buyer_phone: string
  project_id: string
  notes: string
}

export function OfferEditor({
  companyId,
  offerId,
  kind: newKind = 'offer',
  sourceId,
}: {
  companyId: string
  offerId?: string
  kind?: DocKind
  sourceId?: string
}) {
  const router = useRouter()
  const projectsOn = useModuleEnabled(companyId, 'projects')
  const { departments } = useProductDepartments(companyId)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [offer, setOffer] = useState<Offer | null>(null)
  const [products, setProducts] = useState<CatalogProduct[]>([])
  const [projects, setProjects] = useState<{ id: string; name: string; status?: string }[]>([])
  const [items, setItems] = useState<OfferItem[]>([])
  const kind: DocKind = offer?.doc_kind ?? newKind
  const L = DOC_KIND_LABEL[kind]
  const base = docBase(kind)
  const listHref = kind === 'order' ? `${base}?kind=order` : base
  const wzOn = useModuleEnabled(companyId, 'wz')
  const { activeCompany } = useApp()
  const costingSettings = useCostingSettings(companyId)
  // Kalkulacja ceny z kosztów (cennik robocizny, tylko firmy z włączoną kalkulacją); null = zwykłe ceny
  const [costing, setCosting] = useState<OfferCosting | null>(null)
  const [costingTouched, setCostingTouched] = useState(false)
  // Auto klienta (myjnia, detailing, oklejanie): w demo myjni nowa oferta ma je od razu
  const [vehicle, setVehicle] = useState<VehicleForm | null>(() =>
    !offerId && activeCompany?.demo_kind === 'auto' ? emptyVehicle() : null,
  )
  const setV = (k: keyof VehicleForm, v: string) => setVehicle(p => ({ ...(p ?? emptyVehicle()), [k]: v }))
  const [h, setH] = useState<Head>({
    title: '',
    status: 'draft',
    issue_date: today(),
    valid_until: addDaysIso(today(), 30),
    buyer_name: '',
    buyer_nip: '',
    buyer_address: '',
    buyer_postal_code: '',
    buyer_city: '',
    buyer_email: '',
    buyer_phone: '',
    project_id: '',
    notes: '',
  })
  const set = <K extends keyof Head>(k: K, v: Head[K]) => setH(p => ({ ...p, [k]: v }))
  // Zmiana firmy w nagłówku zamyka kartę poprzedniej firmy
  const { mismatch } = useFollowCompany(recordCompany(offer), listHref)

  useEffect(() => {
    let off = false
    ;(async () => {
      try {
        const pr = await api<{ products: CatalogProduct[] }>(`/api/invoicing/products?company_id=${companyId}`)
        if (off) return
        setProducts(pr.products)
        api<{ projects: { id: string; name: string; status?: string }[] }>(`/api/projects?company_id=${companyId}`)
          .then(r => !off && setProjects(r.projects))
          .catch(() => {})
        if (offerId) {
          const r = await api<{ offer: Offer }>(`/api/invoicing/offers/${offerId}`)
          if (off) return
          const o = r.offer
          setOffer(o)
          setH({
            title: s(o.title),
            status: o.status,
            issue_date: o.issue_date,
            valid_until: s(o.valid_until),
            buyer_name: s(o.buyer_name),
            buyer_nip: s(o.buyer_nip),
            buyer_address: s(o.buyer_address),
            buyer_postal_code: s(o.buyer_postal_code),
            buyer_city: s(o.buyer_city),
            buyer_email: s(o.buyer_email),
            buyer_phone: s(o.buyer_phone),
            project_id: s(o.project_id),
            notes: s(o.notes),
          })
          setItems(o.items.length ? o.items.map(i => ({ ...i, description: i.description ?? '' })) : [])
          // Tryb „Dla Andrzeja” został usunięty: stare oferty w tym trybie liczymy z kosztów
          setCosting(o.costing ? { ...o.costing, mode: 'cost' } : null)
          if (o.costing?.mode === 'client')
            setItems(prev => prev.map(i => (i.costing ? { ...i, costing: { ...i.costing, client_labor: null } } : i)))
          setCostingTouched(true)
          setVehicle(
            o.vehicle
              ? {
                  registration: s(o.vehicle.registration),
                  vin: s(o.vehicle.vin),
                  make: s(o.vehicle.make),
                  model: s(o.vehicle.model),
                  year: s(o.vehicle.year),
                  color: s(o.vehicle.color),
                  mileage: s(o.vehicle.mileage),
                }
              : null,
          )
        }
      } catch (e) {
        toast.error((e as Error).message)
      } finally {
        if (!off) setLoading(false)
      }
    })()
    return () => {
      off = true
    }
  }, [companyId, offerId])

  // Nowa oferta w firmie z kalkulacją: od razu z procentami firmy
  useEffect(() => {
    if (!offerId && !costingTouched && costingSettings.settings) {
      setCosting({ ...costingSettings.settings, mode: 'cost' })
      setCostingTouched(true)
    }
  }, [offerId, costingTouched, costingSettings.settings])

  // Pozycje z kalkulacją mają cenę netto liczoną ze składników
  const priced = useMemo(
    () =>
      costing
        ? items.map(it =>
            it.costing ? { ...it, unit_price: String(round2c(calcCosting(it.costing, costing).price)) } : it,
          )
        : items,
    [items, costing],
  )
  const calc = useMemo(() => calcInvoice(priced, 'net'), [priced])
  const costingTotals = useMemo<CostingTotals>(() => {
    const t = { cost: 0, net: 0, profit: 0, labor: 0, material: 0 }
    if (!costing) return t
    priced.forEach((it, i) => {
      if (!it.costing) return
      const q = Number(String(it.quantity).replace(',', '.')) || 0
      const r = calcCosting(it.costing, costing)
      const net = calc.items[i]?.net ?? 0
      t.cost += r.cost * q
      t.net += net
      t.labor += r.labor * q
      t.material += r.material * q
      t.profit += net - r.cost * q
    })
    return t
  }, [priced, costing, calc])
  // Historia cen pozycji z wcześniejszych ofert (ostatnio użyte, ostatnio zaakceptowane, średnia z 3)
  const [history, setHistory] = useState<Record<string, ItemPriceHistory>>({})
  const [showTable, setShowTable] = useState(false)
  const costedIds = useMemo(
    () =>
      products
        .filter(p => productCosting(p))
        .map(p => p.id)
        .join(','),
    [products],
  )
  useEffect(() => {
    if (!costing || !costedIds) return
    let off = false
    api<{ history: Record<string, ItemPriceHistory> }>(
      `/api/invoicing/costing/history?company_id=${companyId}&product_ids=${costedIds}${offerId ? `&exclude=${offerId}` : ''}`,
    )
      .then(r => !off && setHistory(r.history))
      .catch(() => {})
    return () => {
      off = true
    }
    // costing jako flaga włączenia: nie pobieramy ponownie przy każdej zmianie procentów
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!costing, costedIds, companyId, offerId])
  // Zestawy materiałów i systemy (np. ściany Rigips) do wyboru w pozycji
  const [kitOptions, setKitOptions] = useState<KitOption[]>([])
  useEffect(() => {
    if (!costing || !companyId) return
    let off = false
    const load = () =>
      api<{ kits: CostingKit[]; materials: CostingMaterial[] }>(
        `/api/invoicing/costing/materials?company_id=${companyId}`,
      )
        .then(r => !off && setKitOptions(kitOptionsFrom(r.kits ?? [], r.materials ?? [])))
        .catch(() => {})
    void load()
    // Po zatwierdzeniu zestawu w innej karcie („Zużycie materiałów”) napis „N wartości do sprawdzenia” znika bez odświeżania
    const onFocus = () => document.visibilityState === 'visible' && void load()
    window.addEventListener('focus', onFocus)
    document.addEventListener('visibilitychange', onFocus)
    return () => {
      off = true
      window.removeEventListener('focus', onFocus)
      document.removeEventListener('visibilitychange', onFocus)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!costing, companyId])
  const costingFor = (p: CatalogProduct) => {
    if (!costing) return null
    const c = productCosting(p)
    if (!c) return null
    // Zaakceptowany wynik z ostatniej zaakceptowanej oferty wygrywa z cennikiem
    const a = history[p.id]?.accepted
    const s = (v: number | null) => (v === null ? null : String(v))
    const fromAccepted: ItemCosting | null = a
      ? {
          base: String(a.base),
          aux: String(a.aux),
          labor: String(a.labor),
          waste_pct: s(a.waste_pct),
          profit_pct: s(a.profit_pct),
          overhead_pct: s(a.overhead_pct),
          client_labor: costing.mode === 'client' ? s(a.client_labor) : null,
          kit_id: c.kit_id ?? null,
        }
      : null
    return withClientLabor(fromAccepted ?? c, costing)
  }
  const addProduct = (p: CatalogProduct) => {
    const c = costingFor(p)
    return { ...fromProduct(p), ...(c ? { costing: c } : {}) }
  }
  const updateItem = (i: number, patch: Partial<OfferItem>) =>
    setItems(prev => prev.map((it, k) => (k === i ? { ...it, ...patch } : it)))
  // Przesunięcie pozycji w górę/dół (np. żeby zachować kolejność z zapytania ofertowego)
  const moveItem = (i: number, dir: -1 | 1) =>
    setItems(prev => {
      const j = i + dir
      if (j < 0 || j >= prev.length) return prev
      const next = [...prev]
      ;[next[i], next[j]] = [next[j], next[i]]
      return next
    })

  // Oferta z zapytania: akceptacja dopasowania zapamiętuje sformułowanie klienta przy pozycji cennika
  const rememberPhrase = (productId: string, phrase: string) => {
    api('/api/invoicing/offers/synonyms', {
      method: 'POST',
      body: JSON.stringify({ company_id: companyId, product_id: productId, phrase }),
    }).catch(() => {})
  }
  const acceptMatch = (i: number) => {
    const it = items[i]
    if (!it.match) return
    if (it.match.product_id) rememberPhrase(it.match.product_id, it.match.source_text)
    updateItem(i, { match: { ...it.match, accepted: true } })
  }
  /** Parametry z innej pozycji cennika; treść punktu z zapytania zostaje. accept = wybór ręczny (od razu zapamiętany). */
  const switchMatch = (i: number, productId: string, pct: number, accept: boolean) => {
    const it = items[i]
    const p = products.find(x => x.id === productId)
    if (!p || !it.match) return
    const next = addProduct(p)
    const m = it.match
    const prevAlt =
      m.product_id && m.product_name ? [{ product_id: m.product_id, name: m.product_name, pct: m.pct }] : []
    const alternatives = [...prevAlt, ...m.alternatives.filter(a => a.product_id !== productId)].slice(0, 3)
    const base = it.costing?.base
    if (accept) rememberPhrase(productId, m.source_text)
    updateItem(i, {
      ...next,
      costing: next.costing ? (base ? { ...next.costing, base } : next.costing) : null,
      name: m.source_text,
      description: it.description,
      quantity: it.quantity,
      match: { ...m, product_id: p.id, product_name: p.name, pct, alternatives, accepted: accept, remembered: false },
    })
  }
  // Wycena pozycji spoza cennika (okno): wynik do pozycji, opcjonalnie nowa pozycja cennika
  const [builderFor, setBuilderFor] = useState<number | null>(null)
  const applyBuilder = (i: number, r: BuilderResult) => {
    const it = items[i]
    if (!it) return
    // Notatka „DO WYCENY” z oferty AI znika, gdy pozycja ma już wycenę
    const description = it.description?.startsWith('DO WYCENY') ? '' : it.description
    if (!r.product) return updateItem(i, { costing: r.costing, description })
    const p = r.product
    setProducts(prev => [...prev, p].sort((a, b) => a.name.localeCompare(b.name, 'pl')))
    updateItem(i, {
      product_id: p.id,
      costing: r.costing,
      description,
      unit: it.unit || p.unit,
      ...(it.match
        ? {
            match: {
              ...it.match,
              product_id: p.id,
              product_name: p.name,
              pct: 100,
              accepted: true,
              remembered: !!r.remembered,
            },
          }
        : {}),
    })
  }
  const toReview = items.filter(it => it.match && !it.match.accepted).length
  const highMatches = items.filter(
    it => it.match && !it.match.accepted && it.match.product_id && it.match.pct >= 90,
  ).length
  const acceptHigh = () => {
    items.forEach(it => {
      if (it.match && !it.match.accepted && it.match.product_id && it.match.pct >= 90)
        rememberPhrase(it.match.product_id, it.match.source_text)
    })
    setItems(prev =>
      prev.map(it =>
        it.match && !it.match.accepted && it.match.product_id && it.match.pct >= 90
          ? { ...it, match: { ...it.match, accepted: true } }
          : it,
      ),
    )
  }

  const pickBuyer = (b: BuyerSuggestion) =>
    setH(p => ({
      ...p,
      buyer_name: b.name,
      buyer_nip: b.nip ?? '',
      buyer_address: b.address ?? '',
      buyer_postal_code: b.postal_code ?? '',
      buyer_city: b.city ?? '',
      buyer_email: b.email ?? p.buyer_email,
    }))

  const save = async (): Promise<string | null> => {
    const filled = items.filter(i => i.name.trim())
    if (!filled.length) {
      toast.error('Dodaj co najmniej jedną pozycję')
      return null
    }
    setSaving(true)
    try {
      const body = {
        ...h,
        project_id: h.project_id || null,
        items: priced.filter(i => i.name.trim()),
        vehicle,
        ...(costingSettings.settings || costing ? { costing } : {}),
      }
      if (offerId) {
        const r = await api<{ offer: Offer }>(`/api/invoicing/offers/${offerId}`, {
          method: 'PATCH',
          body: JSON.stringify(body),
        })
        setOffer(r.offer)
        toast.success('Збережено')
        return offerId
      }
      const r = await api<{ id: string; number: string }>('/api/invoicing/offers', {
        method: 'POST',
        body: JSON.stringify({ ...body, company_id: companyId, kind, ...(sourceId ? { source_id: sourceId } : {}) }),
      })
      toast.success(`Створено: ${r.number}`)
      router.replace(`${base}/${r.id}`)
      return r.id
    } catch (e) {
      toast.error((e as Error).message)
      return null
    } finally {
      setSaving(false)
    }
  }

  const saveAnd = async (go: (id: string) => string) => {
    const id = await save()
    if (id) router.push(go(id))
  }

  // Kolejny dokument z tego: oferta → видаткова накладна (te same pozycje i odbiorca)
  const convert = async (to: DocKind) => {
    const id = await save()
    if (!id) return
    try {
      const body = {
        ...h,
        status: 'draft',
        project_id: h.project_id || null,
        items: priced.filter(i => i.name.trim()),
        vehicle,
        ...(costingSettings.settings || costing ? { costing } : {}),
      }
      const r = await api<{ id: string; number: string }>('/api/invoicing/offers', {
        method: 'POST',
        body: JSON.stringify({
          ...body,
          company_id: companyId,
          kind: to,
          source_id: id,
          issue_date: todayInCountry(),
        }),
      })
      toast.success(`Створено: ${r.number}`)
      router.push(`${docBase(to)}/${r.id}`)
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const remove = async () => {
    if (!offerId || !window.confirm('Видалити цей документ? Рахунки, виставлені з нього, залишаться.')) return
    try {
      await api(`/api/invoicing/offers/${offerId}`, { method: 'DELETE' })
      toast.success('Видалено')
      router.push(listHref)
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  if (mismatch) return <p className="p-6 text-sm text-muted-foreground">Przełączam firmę…</p>
  if (loading)
    return (
      <div className="flex items-center gap-2 p-6 text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Wczytywanie…
      </div>
    )

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="sm" asChild>
            <Link href={listHref} aria-label="Назад до списку">
              <ArrowLeft className="h-4 w-4" />
            </Link>
          </Button>
          <div>
            <h1 className="text-2xl font-bold">{offer ? `${L.one} ${offer.number}` : L.new}</h1>
            {offer?.invoice_id && (
              <Link href={`/invoices/sales/${offer.invoice_id}`} className="text-sm text-primary hover:underline">
                За цим документом виставлено рахунок
              </Link>
            )}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {offerId && (
            <Button variant="ghost" onClick={remove}>
              <Trash2 className="mr-1.5 h-4 w-4" /> Usuń
            </Button>
          )}
          {/* Zapis i od razu systemowe okno drukowania (wybór drukarki, też sieciowej) */}
          <Button
            variant="outline"
            disabled={saving}
            onClick={() => saveAnd(id => `${base}/${id}/druk?akcja=druk`)}
            title="Зберігає документ і одразу відкриває вікно друку"
          >
            <Printer className="mr-1.5 h-4 w-4" /> Зберегти і друкувати
          </Button>
          <Button variant="outline" disabled={saving} onClick={() => saveAnd(id => `${base}/${id}/druk`)}>
            <Printer className="mr-1.5 h-4 w-4" /> Drukuj / PDF
          </Button>
          {costing && priced.some(it => it.costing) && (
            <Button
              variant="outline"
              disabled={saving}
              onClick={() => saveAnd(id => `${base}/${id}/druk?kalkulacja=1`)}
              title="Wydruk wewnętrzny ze wszystkimi składnikami ceny – nie dla klienta"
            >
              <Calculator className="mr-1.5 h-4 w-4" /> Drukuj kalkulację
            </Button>
          )}
          {vehicle && (
            <Button
              variant="outline"
              disabled={saving}
              onClick={() => saveAnd(id => `/invoices/offers/protokoly/nowy?oferta=${id}`)}
            >
              <ClipboardCheck className="mr-1.5 h-4 w-4" /> Protokół odbioru
            </Button>
          )}
          {kind === 'offer' && DOC_KINDS.includes('order') && (
            <Button variant="outline" disabled={saving} onClick={() => convert('order')}>
              <ClipboardCheck className="mr-1.5 h-4 w-4" /> Utwórz zamówienie
            </Button>
          )}
          {kind !== 'delivery' && wzOn && (
            <Button variant="outline" disabled={saving} onClick={() => convert('delivery')}>
              <ClipboardCheck className="mr-1.5 h-4 w-4" /> Створити видаткову накладну
            </Button>
          )}
          <Button variant="outline" disabled={saving} onClick={() => saveAnd(id => `/invoices/new?oferta=${id}`)}>
            <FileText className="mr-1.5 h-4 w-4" /> Wystaw fakturę
          </Button>
          <Button disabled={saving} onClick={save}>
            {saving ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Save className="mr-1.5 h-4 w-4" />} Zapisz
          </Button>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{L.one}</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-1.5 sm:col-span-2">
            <Label>Tytuł (czego dotyczy)</Label>
            <Input
              aria-label="Tytuł (czego dotyczy)"
              value={h.title}
              placeholder="np. Remont łazienki, ul. Lipowa 5"
              onChange={e => set('title', e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label>
              {kind === 'offer' ? 'Data oferty' : kind === 'order' ? 'Data zamówienia' : 'Дата відвантаження'}
            </Label>
            <Input
              aria-label={
                kind === 'offer' ? 'Data oferty' : kind === 'order' ? 'Data zamówienia' : 'Дата відвантаження'
              }
              type="date"
              value={h.issue_date}
              onChange={e => set('issue_date', e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label>{kind === 'offer' ? 'Ważna do' : kind === 'order' ? 'Termin realizacji' : 'Термін поставки'}</Label>
            <Input
              aria-label={kind === 'offer' ? 'Ważna do' : kind === 'order' ? 'Termin realizacji' : 'Термін поставки'}
              type="date"
              value={h.valid_until}
              onChange={e => set('valid_until', e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label>Status</Label>
            <Select value={h.status} onValueChange={v => set('status', v as OfferStatus)}>
              <SelectTrigger aria-label="Status">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(DOC_STATUS_LABEL[kind]) as OfferStatus[]).map(k => (
                  <SelectItem key={k} value={k}>
                    {DOC_STATUS_LABEL[kind][k]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {projectsOn && (
            <div className="space-y-1.5 sm:col-span-2 lg:col-span-3">
              <Label>Projekt</Label>
              <ProjectSelect
                projects={projects}
                value={h.project_id || null}
                onChange={v => set('project_id', v ?? '')}
                onCreate={async name => {
                  try {
                    const p = await createCompanyProject(companyId, name)
                    setProjects(prev => [p, ...prev])
                    set('project_id', p.id)
                    toast.success(`Utworzono projekt „${p.name}”`)
                  } catch (e) {
                    toast.error((e as Error).message)
                    throw e
                  }
                }}
              />
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Klient</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-1.5 sm:col-span-2 lg:col-span-4">
            <BuyerSearch companyId={companyId} onPick={pickBuyer} />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label>Nazwa / imię i nazwisko</Label>
            <Input
              aria-label="Nazwa / imię i nazwisko"
              value={h.buyer_name}
              onChange={e => set('buyer_name', e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label>NIP (dla firmy)</Label>
            <Input aria-label="NIP (dla firmy)" value={h.buyer_nip} onChange={e => set('buyer_nip', e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label>Telefon</Label>
            <Input aria-label="Telefon" value={h.buyer_phone} onChange={e => set('buyer_phone', e.target.value)} />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label>Adres</Label>
            <AddressAutocomplete
              aria-label="Adres"
              value={h.buyer_address}
              onChange={v => set('buyer_address', v)}
              fill="line1"
              onPick={s => {
                set('buyer_address', s.line1 || s.city)
                if (s.postalCode) set('buyer_postal_code', s.postalCode)
                if (s.city) set('buyer_city', s.city)
              }}
            />
          </div>
          <div className="space-y-1.5">
            <Label>Kod pocztowy</Label>
            <Input
              aria-label="Kod pocztowy"
              value={h.buyer_postal_code}
              onChange={e => set('buyer_postal_code', e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label>Miejscowość</Label>
            <Input aria-label="Miejscowość" value={h.buyer_city} onChange={e => set('buyer_city', e.target.value)} />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label>E-mail</Label>
            <Input
              aria-label="E-mail"
              type="email"
              value={h.buyer_email}
              onChange={e => set('buyer_email', e.target.value)}
            />
          </div>
        </CardContent>
      </Card>

      {vehicle ? (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-3 space-y-0">
            <CardTitle className="flex items-center gap-2 text-base">
              <Car className="h-4 w-4" /> Auto klienta
            </CardTitle>
            <Button size="sm" variant="ghost" onClick={() => setVehicle(null)} aria-label="Usuń auto z oferty">
              <X className="mr-1 h-4 w-4" /> Bez auta
            </Button>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1.5">
              <Label>Nr rejestracyjny</Label>
              <Input
                aria-label="Nr rejestracyjny"
                value={vehicle.registration}
                onChange={e => setV('registration', e.target.value.toUpperCase())}
                placeholder="PO 12345"
              />
            </div>
            <div className="space-y-1.5 sm:col-span-1 lg:col-span-2">
              <Label>VIN</Label>
              <Input
                aria-label="VIN"
                value={vehicle.vin}
                onChange={e => setV('vin', e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
                maxLength={17}
                placeholder="17 znaków"
                className="font-mono"
              />
              {vehicle.vin && !isStandardVin(vehicle.vin) && (
                <p className="text-xs text-amber-700 dark:text-amber-400">
                  Sprawdź VIN: zwykle ma 17 znaków bez liter I, O i Q (teraz: {vehicle.vin.length}). Ofertę zapiszesz i
                  tak.
                </p>
              )}
            </div>
            <div className="space-y-1.5">
              <Label>Rok produkcji</Label>
              <Input
                aria-label="Rok produkcji"
                inputMode="numeric"
                value={vehicle.year}
                onChange={e => setV('year', e.target.value.replace(/\D/g, '').slice(0, 4))}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Marka</Label>
              <Input
                aria-label="Marka"
                value={vehicle.make}
                onChange={e => setV('make', e.target.value)}
                placeholder="Toyota"
              />
            </div>
            <div className="space-y-1.5">
              <Label>Model</Label>
              <Input
                aria-label="Model"
                value={vehicle.model}
                onChange={e => setV('model', e.target.value)}
                placeholder="RAV4"
              />
            </div>
            <div className="space-y-1.5">
              <Label>Kolor</Label>
              <Input aria-label="Kolor" value={vehicle.color} onChange={e => setV('color', e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>Przebieg (km)</Label>
              <Input
                aria-label="Przebieg (km)"
                inputMode="numeric"
                value={vehicle.mileage}
                onChange={e => setV('mileage', e.target.value.replace(/\D/g, ''))}
              />
            </div>
          </CardContent>
        </Card>
      ) : (
        <div>
          <Button variant="outline" size="sm" onClick={() => setVehicle(emptyVehicle())}>
            <Car className="mr-1.5 h-4 w-4" /> Dodaj auto klienta (nr rejestracyjny, VIN)
          </Button>
        </div>
      )}

      {costing ? (
        <OfferCostingCard
          companyId={companyId}
          costing={costing}
          onChange={setCosting}
          onDisable={() => {
            if (!window.confirm('Wyłączyć kalkulację w tej ofercie? Ceny pozycji zostaną takie, jak są teraz.')) return
            setItems(priced.map(({ costing: _c, ...it }) => it))
            setCosting(null)
          }}
          totals={costingTotals}
        >
          {priced.some(it => it.costing) && (
            <div className="space-y-2">
              <Button size="sm" variant="outline" onClick={() => setShowTable(v => !v)}>
                {showTable ? 'Ukryj tabelę kalkulacji' : 'Pokaż tabelę kalkulacji wszystkich pozycji'}
              </Button>
              {showTable && (
                <OfferCostingTable
                  offer={costing}
                  rows={priced.flatMap((it, i) =>
                    it.costing
                      ? [
                          {
                            name: it.name,
                            unit: it.unit,
                            quantity: Number(String(it.quantity).replace(',', '.')) || 0,
                            costing: it.costing,
                            lineNet: calc.items[i]?.net ?? 0,
                          },
                        ]
                      : [],
                  )}
                />
              )}
            </div>
          )}
        </OfferCostingCard>
      ) : (
        costingSettings.settings && (
          <div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                const next = { ...costingSettings.settings!, mode: 'cost' as const }
                setCosting(next)
                setItems(prev =>
                  prev.map(it => {
                    const p = products.find(x => x.id === it.product_id)
                    const c = p ? productCosting(p) : null
                    return c ? { ...it, costing: c } : it
                  }),
                )
              }}
            >
              <Calculator className="mr-1.5 h-4 w-4" /> Włącz kalkulację ceny z kosztów
            </Button>
          </div>
        )
      )}

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0">
          <CardTitle className="text-base">Pozycje</CardTitle>
          {products.length === 0 && (
            <Link href="/invoices/price-list" className="text-sm text-primary hover:underline">
              Uzupełnij cennik usług
            </Link>
          )}
        </CardHeader>
        <CardContent className="space-y-2">
          <datalist id="offer-units">
            {PRICE_UNITS.map(u => (
              <option key={u} value={u} />
            ))}
          </datalist>
          {toReview > 0 && (
            <div className="flex flex-wrap items-center gap-2 rounded-md border border-primary/30 bg-primary/5 px-3 py-2 text-sm">
              <span>
                Do przejrzenia: <strong>{toReview}</strong>{' '}
                {toReview === 1 ? 'pozycja dopasowana' : 'pozycji dopasowanych'} przez AI z zapytania. Treść punktów
                jest z zapytania, parametry z cennika. Akceptacja zapamiętuje sformułowanie na przyszłość.
              </span>
              {highMatches > 0 && (
                <Button size="sm" variant="outline" className="ml-auto" onClick={acceptHigh}>
                  Akceptuj wszystkie od 90% ({highMatches})
                </Button>
              )}
            </div>
          )}
          {items.map((it, i) => (
            <div
              key={i}
              className={`grid gap-2 rounded-lg border p-3 md:grid-cols-12 ${it.match && !it.match.accepted ? 'border-primary/40' : ''}`}
            >
              {it.match && (
                <OfferMatchPanel
                  match={it.match}
                  onAccept={() => acceptMatch(i)}
                  onSwitch={(pid, pct) => switchMatch(i, pid, pct, false)}
                  onPrice={costing ? () => setBuilderFor(i) : undefined}
                />
              )}
              <div className="space-y-1 md:col-span-4">
                <div className="flex items-center justify-between">
                  <Label className="text-xs">{i + 1}. Nazwa</Label>
                  {products.length > 0 && (
                    <CatalogPicker
                      products={products}
                      departments={departments}
                      onPick={p => {
                        // Punkt z zapytania: ręczny wybór pozycji = parametry z niej, treść zostaje, sformułowanie zapamiętane
                        if (it.match) return switchMatch(i, p.id, 100, true)
                        const next = addProduct(p as CatalogProduct)
                        // Materiał podstawowy wpisany ręcznie zostaje przy zmianie pozycji z cennika
                        const base = it.costing?.base
                        updateItem(i, {
                          costing: null,
                          ...next,
                          ...(next.costing && base ? { costing: { ...next.costing, base } } : {}),
                          quantity: it.quantity,
                        })
                      }}
                    />
                  )}
                </div>
                {/* Długie nazwy i opisy (np. z przedmiaru przetargu) zawijają się i pole rośnie z treścią */}
                <Textarea
                  rows={1}
                  aria-label={`${i + 1}. Nazwa`}
                  className="min-h-10 resize-none py-2"
                  value={it.name}
                  onChange={e => updateItem(i, { name: e.target.value.replace(/\r?\n/g, ' ') })}
                />
                <Textarea
                  rows={1}
                  className="min-h-8 resize-y py-1.5 text-xs"
                  placeholder="opis (opcjonalnie)"
                  value={it.description ?? ''}
                  onChange={e => updateItem(i, { description: e.target.value })}
                />
              </div>
              <div className="space-y-1 md:col-span-1">
                <Label className="text-xs">Ilość</Label>
                <Input
                  aria-label="Ilość"
                  inputMode="decimal"
                  value={it.quantity}
                  onChange={e => updateItem(i, { quantity: e.target.value })}
                />
              </div>
              <div className="space-y-1 md:col-span-1">
                <Label className="text-xs">J.m.</Label>
                <Input
                  aria-label="J.m."
                  list="offer-units"
                  value={it.unit}
                  onChange={e => updateItem(i, { unit: e.target.value })}
                />
              </div>
              <div className="space-y-1 md:col-span-2">
                <Label className="text-xs">Cena netto</Label>
                {costing && it.costing ? (
                  <div
                    className="flex h-10 items-center rounded-md border bg-muted/60 px-3 text-sm font-medium tabular-nums"
                    title="Liczona z kalkulacji poniżej"
                  >
                    {priced[i]?.unit_price}
                  </div>
                ) : (
                  <Input
                    inputMode="decimal"
                    value={it.unit_price}
                    onChange={e => updateItem(i, { unit_price: e.target.value })}
                  />
                )}
                {costing && (
                  <button
                    type="button"
                    className="text-[11px] text-primary hover:underline"
                    onClick={() =>
                      it.costing
                        ? updateItem(i, { costing: null, unit_price: priced[i]?.unit_price ?? it.unit_price })
                        : updateItem(i, {
                            costing: withClientLabor(
                              productCosting(products.find(p => p.id === it.product_id) ?? {}) ?? emptyCosting(),
                              costing,
                            ),
                          })
                    }
                  >
                    {it.costing ? 'cena ręcznie' : 'licz z kosztów'}
                  </button>
                )}
                {costing && !it.product_id && (
                  <button
                    type="button"
                    className="ml-2 text-[11px] font-medium text-primary hover:underline"
                    onClick={() => setBuilderFor(i)}
                  >
                    wyceń i dodaj do cennika
                  </button>
                )}
              </div>
              <div className="space-y-1 md:col-span-1">
                <Label className="text-xs">Rabat %</Label>
                <Input
                  aria-label="Rabat %"
                  inputMode="decimal"
                  value={it.discount_pct}
                  onChange={e => updateItem(i, { discount_pct: e.target.value })}
                />
              </div>
              <div className="space-y-1 md:col-span-1">
                <Label className="text-xs">VAT</Label>
                <Select value={it.vat_rate} onValueChange={v => updateItem(i, { vat_rate: v })}>
                  <SelectTrigger aria-label="VAT">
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
              <div className="flex items-end justify-between gap-2 md:col-span-2">
                <div className="text-right text-sm">
                  <div className="font-medium tabular-nums">{formatMoney(calc.items[i]?.net ?? 0)}</div>
                  <div className="text-xs text-muted-foreground tabular-nums">
                    brutto {formatMoney(calc.items[i]?.gross ?? 0)}
                  </div>
                </div>
                <div className="flex items-center">
                  <Button
                    size="sm"
                    variant="ghost"
                    className="px-2"
                    aria-label="Przesuń pozycję w górę"
                    title="Przesuń w górę"
                    disabled={i === 0}
                    onClick={() => moveItem(i, -1)}
                  >
                    <ArrowUp className="h-4 w-4" />
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="px-2"
                    aria-label="Przesuń pozycję w dół"
                    title="Przesuń w dół"
                    disabled={i === items.length - 1}
                    onClick={() => moveItem(i, 1)}
                  >
                    <ArrowDown className="h-4 w-4" />
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="px-2"
                    aria-label="Usuń pozycję"
                    onClick={() => setItems(prev => prev.filter((_, k) => k !== i))}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </div>
              {costing && it.costing && (
                <ItemCostingFields
                  costing={it.costing}
                  offer={costing}
                  quantity={Number(String(it.quantity).replace(',', '.')) || 0}
                  lineNet={calc.items[i]?.net ?? 0}
                  onChange={c => updateItem(i, { costing: c })}
                  itemName={it.name}
                  hints={(() => {
                    const p = it.product_id ? products.find(x => x.id === it.product_id) : null
                    return {
                      catalog: p
                        ? {
                            base: p.cost_base_material ?? null,
                            aux: p.cost_aux_material ?? null,
                            labor: p.cost_labor ?? null,
                            labor_proposal: !!p.cost_labor_proposal,
                            labor_note: p.cost_labor_note ?? null,
                          }
                        : null,
                      history: it.product_id ? (history[it.product_id] ?? null) : null,
                      kits: kitOptions,
                    }
                  })()}
                />
              )}
            </div>
          ))}
          {/* Kolejny wiersz: wybór pozycji z cennika wstawia ją tutaj, a pod nią pojawia się następny wolny wiersz */}
          <div className="grid gap-2 rounded-lg border border-dashed p-3 md:grid-cols-12">
            <div className="space-y-1 md:col-span-9">
              <Label className="text-xs text-muted-foreground">{items.length + 1}. Nowa pozycja</Label>
              {products.length > 0 ? (
                <CatalogPicker
                  products={products}
                  departments={departments}
                  placeholder="Wybierz pozycję z cennika (wpisz fragment nazwy)…"
                  className="h-10 w-full justify-between text-sm"
                  onPick={p => setItems(prev => [...prev.filter(i => i.name.trim()), addProduct(p as CatalogProduct)])}
                />
              ) : (
                <p className="flex h-10 items-center text-sm text-muted-foreground">
                  Cennik jest pusty, dodaj pozycję ręcznie.
                </p>
              )}
            </div>
            <div className="flex items-end md:col-span-3">
              <Button
                variant="outline"
                className="w-full"
                onClick={() =>
                  setItems(prev => [
                    ...prev,
                    costing ? { ...emptyItem(), costing: withClientLabor(emptyCosting(), costing) } : emptyItem(),
                  ])
                }
              >
                <Plus className="mr-1 h-4 w-4" /> Wpisz ręcznie
              </Button>
            </div>
          </div>
          {items.length > 0 && (
            <div className="flex flex-wrap justify-end gap-6 border-t pt-3 text-sm">
              {calc.breakdown.length > 1 &&
                calc.breakdown.map(b => (
                  <span key={b.rate} className="text-muted-foreground">
                    VAT {getVatRate(b.rate).label}: {formatMoney(b.vat)}
                  </span>
                ))}
              <span>
                Netto: <strong className="tabular-nums">{formatMoney(calc.net_total)}</strong>
              </span>
              <span>
                VAT: <strong className="tabular-nums">{formatMoney(calc.vat_total)}</strong>
              </span>
              <span className="text-base">
                Razem brutto: <strong className="tabular-nums">{formatMoney(calc.gross_total)}</strong>
              </span>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Uwagi w ofercie</CardTitle>
        </CardHeader>
        <CardContent>
          <Textarea
            rows={4}
            value={h.notes}
            placeholder="np. Termin realizacji: 3 tygodnie od akceptacji. Cena nie obejmuje materiałów wykończeniowych. Zaliczka 30%."
            onChange={e => set('notes', e.target.value)}
          />
        </CardContent>
      </Card>
      {costing && builderFor !== null && items[builderFor] && (
        <PriceItemBuilder
          open
          onOpenChange={v => !v && setBuilderFor(null)}
          companyId={companyId}
          offer={costing}
          departments={departments}
          line={{
            name: items[builderFor].name,
            unit: items[builderFor].unit,
            description: items[builderFor].description,
            vat_rate: items[builderFor].vat_rate,
            quantity: Number(String(items[builderFor].quantity).replace(',', '.')) || 0,
            costing: items[builderFor].costing ?? null,
            phrase: items[builderFor].match?.source_text ?? null,
          }}
          onApply={r => applyBuilder(builderFor, r)}
        />
      )}
    </div>
  )
}
