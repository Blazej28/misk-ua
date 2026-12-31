'use client'

import { APP_LOCALE } from '@/lib/country'
import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import {
  Check,
  ChevronDown,
  ChevronRight,
  ClipboardPaste,
  FileSignature,
  Layers,
  Loader2,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react'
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
import { COMMON_VAT_RATES, getVatRate } from '@/lib/invoicing/vat'
import { matchesSearch } from '@/lib/search-text'
import { PRICE_UNITS, parsePriceLine, type CatalogProduct } from '@/lib/invoicing/offers'
import { useModuleEnabled } from '@/lib/use-company-access'
import { CostingPercentFields, useCostingSettings } from '@/components/invoicing/costing-panel'
import { calcCosting, catalogPrice, hasCatalogCosts, type OfferCosting } from '@/lib/invoicing/costing'
import { kitCost, type CostingKit, type CostingMaterial } from '@/lib/invoicing/materials'
import { PriceListTabs, ProposalBadge } from '@/components/invoicing/price-list-tabs'
import { cn } from '@/lib/utils'
import { DepartmentChips, useProductDepartments } from '@/components/invoicing/product-departments'
import { DepartmentsDialog } from '@/components/invoicing/departments-dialog'
import { ALL_DEPARTMENTS, inDepartment } from '@/lib/invoicing/product-departments'

const NO_CATEGORY = 'Bez kategorii'

const EMPTY = {
  name: '',
  category: '',
  department_id: '',
  description: '',
  kind: 'service' as 'product' | 'service',
  unit: 'm²',
  net_price: '',
  vat_rate: '20',
  active: true,
  cost_base_material: '',
  cost_aux_material: '',
  cost_labor: '',
  kit_id: '',
  cost_labor_proposal: false,
  cost_labor_note: '',
}
const s0 = (v: number | null | undefined) => (v === null || v === undefined ? '' : String(Number(v)))

const money = (v: number | string) =>
  Number(v).toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** Notatka propozycji robocizny (AI albo norma zestawu) — zatwierdzenie przelicza cenę ze wzoru. */
const isLaborProposalNote = (note: string | null | undefined) => !note || /^propozycja/i.test(note.trim())

export default function PriceListPage() {
  const { activeCompany } = useApp()
  const companyId = activeCompany?.id
  const offersOn = useModuleEnabled(companyId, 'offers')
  const [products, setProducts] = useState<CatalogProduct[] | null>(null)
  const [q, setQ] = useState('')
  const [cat, setCat] = useState<string | null>(null)
  // Działy cennika (poziom nad kategorią); pusta lista = firma ich nie używa
  const depts = useProductDepartments(companyId)
  const departments = depts.departments
  const [dept, setDept] = useState<string>(ALL_DEPARTMENTS)
  const [deptOnlyAi, setDeptOnlyAi] = useState(false)
  const [deptDialog, setDeptDialog] = useState(false)
  const [deptAiBusy, setDeptAiBusy] = useState(false)
  const deptName = useMemo(() => new Map(departments.map(d => [d.id, d.name])), [departments])
  const [showInactive, setShowInactive] = useState(false)
  const [open, setOpen] = useState(false)
  const [editId, setEditId] = useState<string | null>(null)
  const [form, setForm] = useState(EMPTY)
  const [saving, setSaving] = useState(false)
  const [pasteOpen, setPasteOpen] = useState(false)
  const [pasteText, setPasteText] = useState('')
  const [pasteVat, setPasteVat] = useState('20')
  // Kalkulacja cen z kosztów (cennik robocizny, tylko firmy z włączoną kalkulacją)
  const costingSettings = useCostingSettings(companyId)
  const costing = costingSettings.settings
  const [costingDraft, setCostingDraft] = useState<OfferCosting | null>(null)
  const [costingSaving, setCostingSaving] = useState(false)
  useEffect(() => setCostingDraft(costing), [costing])
  // Panel kalkulacji domyślnie zwinięty do jednej linii; stan pamiętany w przeglądarce
  const [costingOpen, setCostingOpen] = useState(false)
  useEffect(() => {
    try {
      setCostingOpen(localStorage.getItem('price-list-costing-open') === '1')
    } catch {}
  }, [])
  const toggleCostingOpen = () =>
    setCostingOpen(o => {
      try {
        localStorage.setItem('price-list-costing-open', o ? '0' : '1')
      } catch {}
      return !o
    })
  const costingChanged =
    !!costing &&
    !!costingDraft &&
    (costing.waste_pct !== costingDraft.waste_pct ||
      costing.overhead_pct !== costingDraft.overhead_pct ||
      costing.profit_pct !== costingDraft.profit_pct)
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
  // Zestawy materiałów (zakładka „Zużycie materiałów”): materiał pomocniczy pozycji liczony z zestawu
  const [kitData, setKitData] = useState<{ kits: CostingKit[]; materials: CostingMaterial[] }>({
    kits: [],
    materials: [],
  })
  useEffect(() => {
    if (!costing || !companyId) return
    api<{ kits: CostingKit[]; materials: CostingMaterial[] }>(
      `/api/invoicing/costing/materials?company_id=${companyId}`,
    )
      .then(r => setKitData({ kits: r.kits ?? [], materials: r.materials ?? [] }))
      .catch(() => {})
  }, [costing, companyId])
  const kitById = useMemo(() => new Map(kitData.kits.map(k => [k.id, k])), [kitData.kits])
  const formKit = form.kit_id ? kitById.get(form.kit_id) : undefined
  const formKitCost = formKit ? kitCost(formKit, kitData.materials) : null
  const formKitHasBase = !!formKit?.items.some(i => i.role === 'base')
  const effForm = {
    ...form,
    cost_aux_material: formKitCost ? String(formKitCost.aux) : form.cost_aux_material,
    cost_base_material: formKitCost && formKitHasBase ? String(formKitCost.base) : form.cost_base_material,
  }
  const formHasCosts =
    !!costing && [effForm.cost_base_material, effForm.cost_aux_material, effForm.cost_labor].some(v => v.trim() !== '')
  // Niezatwierdzona robocizna (propozycja AI) nie zmienia ceny w cenniku
  const formPrice = formHasCosts && costing && !form.cost_labor_proposal ? catalogPrice(effForm, costing) : null
  const [aiBusy, setAiBusy] = useState(false)
  const proposeLabor = async () => {
    setAiBusy(true)
    try {
      const r = await api<{ proposed: number; message?: string }>('/api/invoicing/costing/labor', {
        method: 'POST',
        body: JSON.stringify({ company_id: companyId }),
      })
      toast.success(r.message ?? `AI zaproponowało robociznę dla ${r.proposed} poz. (na czerwono, do sprawdzenia)`)
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setAiBusy(false)
    }
  }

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
    () =>
      [...new Set((products ?? []).map(p => p.category?.trim()).filter(Boolean) as string[])].sort((a, b) =>
        a.localeCompare(b, 'pl'),
      ),
    [products],
  )

  const groups = useMemo(() => {
    const shown = inDepartment(products ?? [], departments, dept).filter(
      p =>
        (showInactive || p.active) &&
        (!deptOnlyAi || p.department_ai) &&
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
  }, [products, q, cat, showInactive, departments, dept, deptOnlyAi])

  const startNew = () => {
    setEditId(null)
    setForm({
      ...EMPTY,
      category: cat && cat !== NO_CATEGORY ? cat : '',
      department_id: dept !== ALL_DEPARTMENTS ? dept : '',
    })
    setOpen(true)
  }
  const startEdit = (p: CatalogProduct) => {
    setEditId(p.id)
    setForm({
      name: p.name,
      category: p.category ?? '',
      department_id: p.department_id ?? '',
      description: p.description ?? '',
      kind: p.kind,
      unit: p.unit,
      net_price: String(p.net_price),
      vat_rate: p.vat_rate,
      active: p.active,
      cost_base_material: s0(p.cost_base_material),
      cost_aux_material: s0(p.cost_aux_material),
      cost_labor: s0(p.cost_labor),
      kit_id: p.kit_id ?? '',
      cost_labor_proposal: !!p.cost_labor_proposal,
      cost_labor_note: p.cost_labor_note ?? '',
    })
    setOpen(true)
  }

  const save = async () => {
    if (!form.name.trim()) return toast.error('Podaj nazwę usługi')
    setSaving(true)
    try {
      // Bez kalkulacji w firmie nie wysyłamy pól kosztów; z kalkulacją cena netto = wynik wzoru
      const {
        cost_base_material,
        cost_aux_material,
        cost_labor,
        kit_id,
        cost_labor_proposal,
        cost_labor_note,
        ...plain
      } = effForm
      const costs = {
        cost_base_material,
        cost_aux_material,
        cost_labor,
        // Kolumny z 077 wysyłamy tylko, gdy coś ustawiono (przed migracją zapis idzie bez nich)
        ...(kit_id || editId ? { kit_id: kit_id || null } : {}),
        ...(cost_labor_proposal || editId
          ? { cost_labor_proposal, cost_labor_note: cost_labor_proposal ? cost_labor_note : null }
          : {}),
      }
      const { department_id, ...rest } = plain
      // Dział wysyłamy tylko w firmach z działami (pusty = AI dobierze po zapisie)
      const base = departments.length ? { ...rest, department_id: department_id || null } : rest
      const payload = costing
        ? { ...base, ...costs, ...(formPrice !== null ? { net_price: String(formPrice) } : {}) }
        : base
      if (editId) {
        await api(`/api/invoicing/products/${editId}`, { method: 'PATCH', body: JSON.stringify(payload) })
      } else {
        await api('/api/invoicing/products', {
          method: 'POST',
          body: JSON.stringify({ ...payload, company_id: companyId, currency: 'UAH' }),
        })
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
            currency: 'UAH',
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
  const editingProduct = editId ? products?.find(x => x.id === editId) : undefined
  const editingAiDept =
    !!editingProduct?.department_ai && !!form.department_id && form.department_id === editingProduct.department_id
  const noLabor = (products ?? []).filter(p => p.active && (p.cost_labor === null || p.cost_labor === undefined)).length
  const manualAuxCount = (products ?? []).filter(p => p.active && !p.kit_id && Number(p.cost_aux_material) > 0).length
  const laborProposals = (products ?? []).filter(p => p.cost_labor_proposal).length
  const deptAiCount = (products ?? []).filter(p => p.department_ai).length
  const deptMissing = departments.length ? (products ?? []).filter(p => !p.department_id && !p.department_ai).length : 0
  const confirmDepartment = async (p: CatalogProduct) => {
    try {
      await api(`/api/invoicing/products/${p.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ department_id: p.department_id ?? null }),
      })
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }
  const classifyDepartments = async () => {
    setDeptAiBusy(true)
    try {
      const r = await api<{ assigned: number; checked: number }>('/api/invoicing/product-departments/classify', {
        method: 'POST',
        body: JSON.stringify({ company_id: companyId }),
      })
      toast.success(
        r.assigned ? `AI przypisało dział ${r.assigned} poz. (do sprawdzenia)` : 'AI nie znalazło pasujących działów',
      )
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setDeptAiBusy(false)
    }
  }
  const approveLabor = async (p: CatalogProduct) => {
    try {
      // Propozycja robocizny (AI / norma zestawu) przelicza cenę ze wzoru. Inne oznaczenia „do sprawdzenia”
      // (ceny z arkusza do weryfikacji, cena ostateczna bez rozbicia) zostawiają cenę bez zmian.
      const recompute = !!costing && hasCatalogCosts(p) && isLaborProposalNote(p.cost_labor_note)
      const price = recompute ? catalogPrice(p, costing!) : Number(p.net_price)
      await api(`/api/invoicing/products/${p.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ cost_labor_proposal: false, cost_labor_note: null, net_price: String(price) }),
      })
      toast.success(`Zatwierdzone, cena netto: ${money(price)} грн`)
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 pt-2 pb-8 sm:px-6 lg:px-8">
      {costing && <PriceListTabs active="list" />}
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
          <Input
            className="pl-9"
            placeholder="Szukaj usługi, np. „glazura”, „malow”, „łazien”…"
            value={q}
            onChange={e => setQ(e.target.value)}
          />
        </div>
        {(departments.length > 0 || depts.canManage) && (
          <div className="space-y-2">
            <div className="flex items-start gap-2">
              <DepartmentChips
                className="min-w-0 flex-1 pb-1 sm:flex-wrap"
                departments={departments}
                products={(products ?? []).filter(p => showInactive || p.active)}
                value={dept}
                onChange={v => {
                  setDept(v)
                  setCat(null)
                }}
              />
              {depts.canManage && (
                <Button size="sm" variant="outline" className="ml-auto shrink-0" onClick={() => setDeptDialog(true)}>
                  <Layers className="mr-1.5 h-4 w-4" /> {departments.length ? 'Działy' : 'Dodaj działy'}
                </Button>
              )}
            </div>
            {(deptAiCount > 0 || deptMissing > 0) && (
              <div className="flex flex-wrap items-center gap-2 text-xs">
                {deptAiCount > 0 && (
                  <label className="flex items-center gap-1.5 text-red-700 dark:text-red-300">
                    <Checkbox checked={deptOnlyAi} onCheckedChange={v => setDeptOnlyAi(!!v)} /> Dział od AI do
                    sprawdzenia: {deptAiCount} poz.
                  </label>
                )}
                {deptMissing > 0 && (
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 text-xs"
                    disabled={deptAiBusy}
                    onClick={classifyDepartments}
                  >
                    {deptAiBusy ? (
                      <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="mr-1 h-3.5 w-3.5" />
                    )}{' '}
                    AI: dobierz dział ({deptMissing} poz. bez działu)
                  </Button>
                )}
              </div>
            )}
          </div>
        )}
        {categories.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            <Badge
              variant={cat === null ? 'default' : 'outline'}
              className="cursor-pointer"
              onClick={() => setCat(null)}
            >
              Wszystkie
            </Badge>
            {[...categories, NO_CATEGORY].map(c => (
              <Badge
                key={c}
                variant={cat === c ? 'default' : 'outline'}
                className="cursor-pointer"
                onClick={() => setCat(cat === c ? null : c)}
              >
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
          <button
            type="button"
            onClick={toggleCostingOpen}
            aria-expanded={costingOpen || costingChanged}
            className="flex w-full items-center gap-2 rounded-lg px-4 py-2 text-left text-sm hover:bg-muted/40"
          >
            {costingOpen || costingChanged ? (
              <ChevronDown className="h-4 w-4 shrink-0" />
            ) : (
              <ChevronRight className="h-4 w-4 shrink-0" />
            )}
            <span className="font-medium">Kalkulacja:</span>
            <span className="min-w-0 flex-1 truncate text-muted-foreground">
              narzut {costingDraft.waste_pct}% · koszty stałe {costingDraft.overhead_pct}% · zysk{' '}
              {costingDraft.profit_pct}%
              {laborProposals > 0 && (
                <span className="text-red-700 dark:text-red-300"> · do sprawdzenia {laborProposals} poz.</span>
              )}
              {noLabor > 0 && <> · bez robocizny {noLabor} poz.</>}
            </span>
            <span className="shrink-0 text-xs text-muted-foreground">
              {costingOpen || costingChanged ? 'zwiń' : 'rozwiń'}
            </span>
          </button>
          {(costingOpen || costingChanged) && (
            <CardContent className="space-y-3 border-t p-4">
              <div>
                <h2 className="font-semibold">Kalkulacja cen z kosztów</h2>
                <p className="text-sm text-muted-foreground">
                  Cena netto pozycji z rozpisanymi kosztami = (materiał podstawowy + pomocniczy) z narzutem na straty i
                  transport + robocizna, do tego koszty stałe firmy i zysk. Te procenty są domyślne dla nowych ofert; w
                  ofercie zmienisz je dla całej oferty albo pozycji.
                </p>
              </div>
              <CostingPercentFields companyId={companyId} value={costingDraft} onChange={setCostingDraft} />
              {manualAuxCount > 0 && (
                <p className="text-sm text-amber-700 dark:text-amber-300">
                  Materiał pomocniczy wpisany ręcznie (bez zestawu): {manualAuxCount} poz., oznaczone gwiazdką. Przypisz
                  im zestaw w „Zużyciu materiałów”, żeby liczyły się ze zużycia i cen z faktur.
                </p>
              )}
              {(noLabor > 0 || laborProposals > 0) && (
                <div className="flex flex-wrap items-center gap-2 rounded-md border border-red-200 bg-red-50/60 px-3 py-2 text-sm dark:border-red-900 dark:bg-red-950/20">
                  {laborProposals > 0 && (
                    <span className="text-red-700 dark:text-red-300">Do sprawdzenia: {laborProposals} poz.</span>
                  )}
                  {noLabor > 0 && <span className="text-muted-foreground">Bez robocizny: {noLabor} poz.</span>}
                  {noLabor > 0 && (
                    <Button size="sm" variant="outline" className="ml-auto" disabled={aiBusy} onClick={proposeLabor}>
                      {aiBusy ? (
                        <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                      ) : (
                        <Sparkles className="mr-1.5 h-4 w-4" />
                      )}{' '}
                      AI: zaproponuj robociznę
                    </Button>
                  )}
                </div>
              )}
              {costingChanged && (
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="outline" disabled={costingSaving} onClick={() => saveCosting(false)}>
                    Zapisz procenty
                  </Button>
                  <Button size="sm" disabled={costingSaving} onClick={() => saveCosting(true)}>
                    {costingSaving && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />} Zapisz i przelicz ceny w
                    cenniku
                  </Button>
                </div>
              )}
            </CardContent>
          )}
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
              Dodaj usługi po kolei albo wklej całą listę z Excela (kolumny: nazwa, jednostka, cena netto, VAT,
              kategoria).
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
              <PriceRows
                items={g.items}
                costing={costing}
                kits={kitById}
                onEdit={startEdit}
                onRemove={remove}
                onApproveLabor={approveLabor}
                departmentName={deptName}
                onConfirmDepartment={confirmDepartment}
              />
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

      {depts.canManage && (
        <DepartmentsDialog
          open={deptDialog}
          onOpenChange={setDeptDialog}
          companyId={companyId}
          departments={departments}
          onChange={d => {
            depts.setDepartments(d)
            load()
          }}
        />
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{editId ? 'Edytuj usługę' : 'Nowa usługa w cenniku'}</DialogTitle>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="space-y-1.5">
              <Label>Nazwa</Label>
              <Input
                aria-label="Nazwa"
                autoFocus
                value={form.name}
                placeholder="np. Układanie płytek ściennych"
                onChange={e => setForm({ ...form, name: e.target.value })}
              />
            </div>
            {departments.length > 0 && (
              <div className="space-y-1.5">
                <Label className="flex items-center gap-2">
                  Dział
                  {editingAiDept && <ProposalBadge label="dobrane przez AI, sprawdź" />}
                </Label>
                <Select
                  value={form.department_id || 'auto'}
                  onValueChange={v => setForm({ ...form, department_id: v === 'auto' ? '' : v })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="auto">AI dobierze po zapisie</SelectItem>
                    {departments.map(d => (
                      <SelectItem key={d.id} value={d.id}>
                        {d.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Kategoria</Label>
                <Input
                  aria-label="Kategoria"
                  list="price-categories"
                  value={form.category}
                  placeholder="np. Łazienka"
                  onChange={e => setForm({ ...form, category: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Jednostka</Label>
                <Input
                  aria-label="Jednostka"
                  list="price-units"
                  value={form.unit}
                  onChange={e => setForm({ ...form, unit: e.target.value })}
                />
              </div>
              {costing && (
                <div className="col-span-2 grid grid-cols-3 gap-2 rounded-md bg-muted/40 p-2">
                  {kitData.kits.length > 0 && (
                    <div className="col-span-3 space-y-1">
                      <Label className="text-xs">
                        Zestaw materiałów (materiał pomocniczy z zakładki „Zużycie materiałów”)
                      </Label>
                      <Select
                        value={form.kit_id || 'none'}
                        onValueChange={v => setForm({ ...form, kit_id: v === 'none' ? '' : v })}
                      >
                        <SelectTrigger
                          aria-label="Zestaw materiałów (materiał pomocniczy z zakładki „Zużycie materiałów”)"
                          className="h-9 text-sm"
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="none">Bez zestawu (wpisuję ręcznie)</SelectItem>
                          {kitData.kits.map(k => (
                            <SelectItem key={k.id} value={k.id}>
                              {k.name} ({money(kitCost(k, kitData.materials).aux)} грн/{k.unit})
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      {formKit && formKit.unit !== form.unit && (
                        <p className="text-[11px] text-amber-700 dark:text-amber-400">
                          Zestaw liczony na {formKit.unit}, a pozycja na {form.unit || '—'}.
                        </p>
                      )}
                    </div>
                  )}
                  <div className="space-y-1">
                    <Label className="text-xs">Mat. podstawowy</Label>
                    {formKitCost && formKitHasBase ? (
                      <div className="flex h-10 items-center rounded-md border bg-muted/60 px-3 text-sm tabular-nums">
                        {money(formKitCost.base)}
                      </div>
                    ) : (
                      <Input
                        inputMode="decimal"
                        value={form.cost_base_material}
                        placeholder="w ofercie"
                        onChange={e => setForm({ ...form, cost_base_material: e.target.value })}
                      />
                    )}
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Mat. pomocniczy</Label>
                    {formKitCost ? (
                      <div
                        className="flex h-10 items-center rounded-md border bg-muted/60 px-3 text-sm tabular-nums"
                        title="Z zestawu"
                      >
                        {money(formKitCost.aux)}
                      </div>
                    ) : (
                      <Input
                        inputMode="decimal"
                        value={form.cost_aux_material}
                        placeholder="0"
                        onChange={e => setForm({ ...form, cost_aux_material: e.target.value })}
                      />
                    )}
                  </div>
                  <div className="space-y-1">
                    <Label className={cn('text-xs', form.cost_labor_proposal && 'text-red-600 dark:text-red-400')}>
                      Robocizna (wypłata)
                    </Label>
                    <Input
                      aria-label="Robocizna (wypłata)"
                      inputMode="decimal"
                      className={cn(form.cost_labor_proposal && 'border-red-400 text-red-600 dark:text-red-400')}
                      value={form.cost_labor}
                      placeholder="0"
                      onChange={e => setForm({ ...form, cost_labor: e.target.value })}
                    />
                  </div>
                  {(form.cost_labor_proposal || !!form.cost_labor_note) && (
                    <div className="col-span-3 space-y-1 rounded-md border border-red-200 bg-red-50/60 p-2 text-xs dark:border-red-900 dark:bg-red-950/20">
                      {form.cost_labor_proposal ? (
                        <ProposalBadge />
                      ) : (
                        <span className="font-medium text-emerald-700 dark:text-emerald-400">
                          Zatwierdzona przy zapisie
                        </span>
                      )}
                      {form.cost_labor_note && <p className="text-muted-foreground">{form.cost_labor_note}</p>}
                      <label className="flex items-center gap-2">
                        <Checkbox
                          checked={!form.cost_labor_proposal}
                          onCheckedChange={v => setForm({ ...form, cost_labor_proposal: !v })}
                        />{' '}
                        Sprawdzone, zatwierdzam robociznę (cena przeliczy się z kosztów)
                      </label>
                    </div>
                  )}
                  <p className="col-span-3 text-[11px] text-muted-foreground">
                    Za jednostkę, netto. Z kosztami cena liczy się sama ({costing.waste_pct}% straty i transport,{' '}
                    {costing.overhead_pct}% koszty stałe, {costing.profit_pct}% zysk).
                  </p>
                </div>
              )}
              <div className="space-y-1.5">
                <Label>Cena netto (грн)</Label>
                {formPrice !== null ? (
                  <div className="flex h-10 items-center rounded-md border bg-muted/60 px-3 text-sm font-medium tabular-nums">
                    {money(formPrice)}
                  </div>
                ) : (
                  <Input
                    inputMode="decimal"
                    value={form.net_price}
                    placeholder="0,00"
                    onChange={e => setForm({ ...form, net_price: e.target.value })}
                  />
                )}
              </div>
              <div className="space-y-1.5">
                <Label>Stawka VAT</Label>
                <Select value={form.vat_rate} onValueChange={v => setForm({ ...form, vat_rate: v })}>
                  <SelectTrigger aria-label="Stawka VAT">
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
                  <SelectTrigger aria-label="Rodzaj">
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
              <Textarea
                aria-label="Opis (widoczny w ofercie)"
                rows={2}
                value={form.description}
                placeholder="np. z fugowaniem, bez materiału"
                onChange={e => setForm({ ...form, description: e.target.value })}
              />
            </div>
            <p className="text-xs text-muted-foreground">
              Основна ставка ПДВ – 20%. Якщо ви не платник ПДВ, виберіть «без ПДВ».
            </p>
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
              Skopiuj wiersze z Excela albo wpisz po jednym w linii: nazwa; jednostka; cena netto; VAT (opcjonalnie);
              kategoria (opcjonalnie).
            </DialogDescription>
          </DialogHeader>
          <Textarea
            rows={10}
            className="font-mono text-xs"
            placeholder={
              'Układanie płytek ściennych; m²; 120; 8; Łazienka\nMalowanie dwukrotne; m²; 18; 8; Malowanie\nMontaż WC podwieszanego; szt.; 450'
            }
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

const num = (v: number | string | null | undefined) => (v === null || v === undefined || v === '' ? '—' : money(v))

/**
 * Wiersze cennika: na komputerze siatka ze stałymi kolumnami liczb (nazwa zawija się w swojej kolumnie),
 * na telefonie karty. Z kalkulacją dochodzą kolumny kosztów i zysku.
 */
function PriceRows({
  items,
  costing,
  kits,
  onEdit,
  onRemove,
  onApproveLabor,
  departmentName,
  onConfirmDepartment,
}: {
  items: CatalogProduct[]
  costing: OfferCosting | null
  kits: Map<string, CostingKit>
  onEdit: (p: CatalogProduct) => void
  onRemove: (p: CatalogProduct) => void
  onApproveLabor: (p: CatalogProduct) => void
  departmentName: Map<string, string>
  onConfirmDepartment: (p: CatalogProduct) => void
}) {
  const cols = costing
    ? 'lg:grid-cols-[minmax(0,1fr)_2.75rem_4.5rem_4.5rem_4.5rem_4.5rem_6rem_2.75rem_5rem_4.5rem]'
    : 'lg:grid-cols-[minmax(0,1fr)_4rem_7rem_4rem_7rem_4.5rem]'
  const head = 'text-[11px] font-semibold uppercase tracking-wide text-muted-foreground'
  return (
    <div className="divide-y">
      <div className={`hidden gap-2 px-4 py-2 lg:grid ${cols} ${head}`}>
        <div>Usługa</div>
        <div>J.m.</div>
        {costing && (
          <>
            <div className="text-right">Mat. podst.</div>
            <div className="text-right">Mat. pom.</div>
            <div className="text-right">Robocizna</div>
            <div className="text-right">Zysk</div>
          </>
        )}
        <div className="text-right">Cena netto</div>
        <div>VAT</div>
        <div className="text-right">Cena brutto</div>
        <div />
      </div>
      {items.map(p => {
        const rate = getVatRate(p.vat_rate)
        const gross = Number(p.net_price) * (1 + (rate.taxed ? rate.percent : 0) / 100)
        const costs = !!costing && hasCatalogCosts(p)
        const profit = costs
          ? Number(p.net_price) -
            calcCosting(
              { base: s0(p.cost_base_material), aux: s0(p.cost_aux_material), labor: s0(p.cost_labor) },
              costing!,
            ).cost
          : null
        const kitName = p.kit_id ? kits.get(p.kit_id)?.name : null
        const sub = [
          p.kind === 'product' ? 'towar' : null,
          kitName ? `zestaw: ${kitName}` : null,
          p.description,
          !p.active ? 'nieaktywna' : null,
        ]
          .filter(Boolean)
          .join(' · ')
        // Materiał pomocniczy powinien wynikać z zestawu (zużycie × ceny z faktur), nie z ręcznego wpisu.
        const manualAux = costs && !p.kit_id && Number(p.cost_aux_material) > 0
        const lp = !!p.cost_labor_proposal
        const laborFlag = lp && (
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            <ProposalBadge
              label={isLaborProposalNote(p.cost_labor_note) ? 'robocizna: propozycja, sprawdź' : 'do sprawdzenia'}
            />
            {p.cost_labor_note && !isLaborProposalNote(p.cost_labor_note) && (
              <span className="text-[11px] text-red-600 dark:text-red-400">{p.cost_labor_note}</span>
            )}
            <button
              type="button"
              className="inline-flex items-center gap-0.5 text-[11px] text-primary hover:underline"
              title={p.cost_labor_note ?? undefined}
              onClick={() => onApproveLabor(p)}
            >
              <Check className="h-3 w-3" /> zatwierdź
            </button>
          </div>
        )
        const aiDept = p.department_ai && p.department_id ? departmentName.get(p.department_id) : null
        const deptFlag = aiDept && (
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            <ProposalBadge label={`dział od AI: ${aiDept}, sprawdź`} />
            <button
              type="button"
              className="inline-flex items-center gap-0.5 text-[11px] text-primary hover:underline"
              onClick={() => onConfirmDepartment(p)}
            >
              <Check className="h-3 w-3" /> zatwierdź
            </button>
            <button
              type="button"
              className="text-[11px] text-muted-foreground hover:underline"
              onClick={() => onEdit(p)}
            >
              zmień
            </button>
          </div>
        )
        const actions = (
          <div className="flex justify-end">
            <Button size="sm" variant="ghost" aria-label="Edytuj" onClick={() => onEdit(p)}>
              <Pencil className="h-4 w-4" />
            </Button>
            <Button size="sm" variant="ghost" aria-label="Usuń" onClick={() => onRemove(p)}>
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
        )
        return (
          <div key={p.id} className={p.active ? '' : 'opacity-50'}>
            {/* Komputer */}
            <div className={`hidden items-center gap-2 px-4 py-3 text-sm lg:grid ${cols}`}>
              <div className="min-w-0">
                <div className="break-words font-medium leading-snug">{p.name}</div>
                {sub && <div className="mt-0.5 text-xs text-muted-foreground">{sub}</div>}
                {laborFlag}
                {deptFlag}
              </div>
              <div className="text-muted-foreground">{p.unit}</div>
              {costing && (
                <>
                  <div className="text-right tabular-nums text-muted-foreground">
                    {costs && Number(p.cost_base_material) > 0 ? num(p.cost_base_material) : '—'}
                  </div>
                  <div
                    className={cn(
                      'text-right tabular-nums',
                      manualAux ? 'text-amber-700 dark:text-amber-400' : 'text-muted-foreground',
                    )}
                    title={
                      manualAux
                        ? 'Wpisany ręcznie. Przypisz zestaw w „Zużyciu materiałów”, żeby liczył się ze zużycia i cen z faktur.'
                        : undefined
                    }
                  >
                    {costs ? num(p.cost_aux_material) : '—'}
                    {manualAux && <span className="ml-0.5">*</span>}
                  </div>
                  <div
                    className={cn(
                      'text-right tabular-nums',
                      lp ? 'font-medium text-red-600 dark:text-red-400' : 'text-muted-foreground',
                    )}
                    title={p.cost_labor_note ?? undefined}
                  >
                    {costs ? num(p.cost_labor) : '—'}
                  </div>
                  <div className="text-right tabular-nums text-emerald-700 dark:text-emerald-400">
                    {profit !== null ? money(profit) : '—'}
                  </div>
                </>
              )}
              <div className="whitespace-nowrap text-right font-semibold tabular-nums">
                {money(p.net_price)} {p.currency === 'UAH' ? 'грн' : p.currency}
              </div>
              <div className="text-muted-foreground">{rate.label}</div>
              <div className="whitespace-nowrap text-right tabular-nums text-muted-foreground">{money(gross)}</div>
              {actions}
            </div>
            {/* Telefon i tablet */}
            <div className="space-y-2 px-4 py-3 text-sm lg:hidden">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="break-words font-medium leading-snug">{p.name}</div>
                  {sub && <div className="mt-0.5 text-xs text-muted-foreground">{sub}</div>}
                  {laborFlag}
                  {deptFlag}
                </div>
                {actions}
              </div>
              <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
                <span className="text-base font-semibold tabular-nums">
                  {money(p.net_price)} {p.currency === 'UAH' ? 'грн' : p.currency}
                  <span className="text-xs font-normal text-muted-foreground"> netto / {p.unit}</span>
                </span>
                <span className="text-xs text-muted-foreground tabular-nums">
                  VAT {rate.label} · brutto {money(gross)}
                </span>
              </div>
              {costs && (
                <div className="grid grid-cols-2 gap-x-4 gap-y-0.5 rounded-md bg-muted/40 px-3 py-2 text-xs sm:grid-cols-4">
                  <span className="text-muted-foreground">
                    Mat. podst.{' '}
                    <span className="tabular-nums text-foreground">
                      {Number(p.cost_base_material) > 0 ? num(p.cost_base_material) : '—'}
                    </span>
                  </span>
                  <span className="text-muted-foreground">
                    Mat. pomocn. <span className="tabular-nums text-foreground">{num(p.cost_aux_material)}</span>
                  </span>
                  <span className="text-muted-foreground">
                    Robocizna{' '}
                    <span
                      className={cn(
                        'tabular-nums',
                        lp ? 'font-medium text-red-600 dark:text-red-400' : 'text-foreground',
                      )}
                    >
                      {num(p.cost_labor)}
                    </span>
                  </span>
                  <span className="text-muted-foreground">
                    Zysk{' '}
                    <span className="tabular-nums text-emerald-700 dark:text-emerald-400">
                      {profit !== null ? money(profit) : '—'}
                    </span>
                  </span>
                </div>
              )}
            </div>
          </div>
        )
      })}
    </div>
  )
}
