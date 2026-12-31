'use client'

import { APP_LOCALE } from '@/lib/country'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Loader2, Plus, Sparkles, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { SearchableSelect } from '@/components/ui/searchable-select'
import { calcCosting, type ItemCosting, type OfferCosting } from '@/lib/invoicing/costing'
import {
  MATERIAL_UNITS,
  kitCost,
  kitItemCost,
  materialUnitPrice,
  type CostingKit,
  type CostingMaterial,
  type KitItemRole,
} from '@/lib/invoicing/materials'
import type { ProductDepartment } from '@/lib/invoicing/product-departments'
import type { CatalogProduct } from '@/lib/invoicing/offers'
import { cn } from '@/lib/utils'
import { api } from './api'

/**
 * Wycena pozycji oferty, której nie ma w cenniku: skład materiałów (zużycie na j.m. × ceny materiałów z faktur),
 * robocizna, narzuty i zysk jak w kalkulacji cennika. Wynik można wstawić tylko do oferty albo zapisać
 * jako nową pozycję cennika (z zestawem materiałów i działem), żeby kolejne zapytania trafiały w nią same.
 */

interface Row {
  material_id: string
  consumption: string
  reserve_pct: string
  role: KitItemRole
  note: string | null
  ai: boolean
}

interface Draft {
  catalog_name: string | null
  department: string | null
  department_id: string | null
  kit_id: string | null
  materials: { material_id: string; consumption: number; reserve_pct: number; role: KitItemRole; note: string | null }[]
  missing: string[]
  labor: number | null
  labor_note: string | null
  base_note: string | null
}

export interface BuilderLine {
  name: string
  unit: string
  description?: string | null
  vat_rate: string
  quantity: number
  costing?: ItemCosting | null
  /** Treść punktu z zapytania (zapamiętywana przy nowej pozycji cennika) */
  phrase?: string | null
}

export interface BuilderResult {
  costing: ItemCosting
  product?: CatalogProduct
  remembered?: boolean
}

const n = (v: string | number | null | undefined) => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0
  const x = Number(
    String(v ?? '')
      .replace(/\s/g, '')
      .replace(',', '.'),
  )
  return Number.isFinite(x) ? x : 0
}
const fmt = (v: number) => v.toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const s4 = (v: number) => String(Math.round(v * 10000) / 10000)

export function PriceItemBuilder({
  open,
  onOpenChange,
  companyId,
  offer,
  line,
  departments,
  onApply,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  companyId: string
  offer: OfferCosting
  line: BuilderLine
  departments: ProductDepartment[]
  onApply: (r: BuilderResult) => void
}) {
  const [materials, setMaterials] = useState<CostingMaterial[]>([])
  const [kits, setKits] = useState<CostingKit[]>([])
  const [loading, setLoading] = useState(false)
  const [aiBusy, setAiBusy] = useState(false)
  const [saving, setSaving] = useState(false)
  const [name, setName] = useState(line.name)
  const [unit, setUnit] = useState(line.unit)
  const [deptId, setDeptId] = useState('')
  const [deptAi, setDeptAi] = useState(false)
  const [rows, setRows] = useState<Row[]>([])
  const [kitId, setKitId] = useState<string | null>(null)
  const [baseManual, setBaseManual] = useState('')
  const [labor, setLabor] = useState('')
  const [laborNote, setLaborNote] = useState<string | null>(null)
  const [laborAi, setLaborAi] = useState(false)
  const [hints, setHints] = useState<{ missing: string[]; base_note: string | null }>({ missing: [], base_note: null })
  const [newMat, setNewMat] = useState<{ name: string; package_qty: string; unit: string; price_net: string } | null>(
    null,
  )
  const started = useRef(false)

  const matById = useMemo(() => new Map(materials.map(m => [m.id, m])), [materials])
  const kitRows = (k: CostingKit): Row[] =>
    k.items.map(i => ({
      material_id: i.material_id,
      consumption: String(i.consumption),
      reserve_pct: String(i.reserve_pct),
      role: i.role,
      note: i.note,
      ai: false,
    }))

  // Otwarcie: materiały i zestawy, start od kalkulacji wpisanej w pozycji; bez niej od razu propozycja AI
  useEffect(() => {
    if (!open) {
      started.current = false
      return
    }
    if (started.current) return
    started.current = true
    setName(line.name)
    setUnit(line.unit)
    setDeptId('')
    setDeptAi(false)
    setRows([])
    setKitId(null)
    setBaseManual(line.costing?.base ?? '')
    setLabor(line.costing?.labor ?? '')
    setLaborNote(null)
    setLaborAi(false)
    setHints({ missing: [], base_note: null })
    setNewMat(null)
    setLoading(true)
    api<{ materials: CostingMaterial[]; kits: CostingKit[] }>(
      `/api/invoicing/costing/materials?company_id=${companyId}`,
    )
      .then(r => {
        setMaterials(r.materials ?? [])
        setKits(r.kits ?? [])
        const k = line.costing?.kit_id ? (r.kits ?? []).find(x => x.id === line.costing!.kit_id) : undefined
        if (k) {
          setRows(kitRows(k))
          setKitId(k.id)
          if (k.items.some(i => i.role === 'base')) setBaseManual('')
        }
        const hasOwn = !!line.costing && [line.costing.labor, line.costing.aux, line.costing.base].some(v => n(v) > 0)
        if (!hasOwn) runAi(r.materials ?? [], r.kits ?? [])
      })
      .catch(e => toast.error((e as Error).message))
      .finally(() => setLoading(false))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const runAi = async (mats = materials, kitList = kits) => {
    setAiBusy(true)
    try {
      const r = await api<{ draft: Draft }>('/api/invoicing/costing/draft', {
        method: 'POST',
        body: JSON.stringify({
          company_id: companyId,
          name: line.phrase || line.name,
          unit: line.unit,
          description: line.description,
        }),
      })
      const d = r.draft
      if (d.catalog_name) setName(d.catalog_name)
      if (d.department_id) {
        setDeptId(d.department_id)
        setDeptAi(true)
      }
      const known = new Set(mats.map(m => m.id))
      const fromKit = d.kit_id ? kitList.find(k => k.id === d.kit_id) : undefined
      if (fromKit) {
        setRows(kitRows(fromKit))
        setKitId(fromKit.id)
      } else if (d.materials.length) {
        setRows(
          d.materials
            .filter(m => known.has(m.material_id))
            .map(m => ({
              material_id: m.material_id,
              consumption: String(m.consumption),
              reserve_pct: String(m.reserve_pct),
              role: m.role,
              note: m.note,
              ai: true,
            })),
        )
        setKitId(null)
      }
      if (d.labor != null) {
        setLabor(String(d.labor))
        setLaborNote(d.labor_note)
        setLaborAi(true)
      }
      setHints({ missing: d.missing, base_note: d.base_note })
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setAiBusy(false)
    }
  }

  const setRow = (i: number, patch: Partial<Row>) => {
    setRows(prev => prev.map((r, k) => (k === i ? { ...r, ...patch, ai: false } : r)))
    setKitId(null)
  }
  const removeRow = (i: number) => {
    setRows(prev => prev.filter((_, k) => k !== i))
    setKitId(null)
  }
  const addRow = (material_id = '') => {
    setRows(prev => [...prev, { material_id, consumption: '', reserve_pct: '10', role: 'aux', note: null, ai: false }])
    setKitId(null)
  }

  const itemsForKit = rows.filter(r => r.material_id && n(r.consumption) > 0)
  const cost = kitCost(
    {
      items: itemsForKit.map(r => ({
        material_id: r.material_id,
        consumption: n(r.consumption),
        reserve_pct: n(r.reserve_pct),
        role: r.role,
        source: 'user',
        proposal: false,
        note: null,
      })),
    },
    matById,
  )
  const hasBaseRows = itemsForKit.some(r => r.role === 'base')
  const base = hasBaseRows ? cost.base : n(baseManual)
  const costing: ItemCosting = {
    base: base ? s4(base) : '',
    aux: itemsForKit.length ? s4(cost.aux) : '',
    labor: labor.trim(),
    kit_id: kitId,
  }
  const res = calcCosting(costing, offer)
  const canSave = name.trim() && (itemsForKit.length > 0 || n(labor) > 0 || n(baseManual) > 0)

  const materialOptions = useMemo(
    () =>
      materials.map(m => ({
        value: m.id,
        label: `${m.name}${m.brand ? ` ${m.brand}` : ''} · ${fmt(materialUnitPrice(m))} грн/${m.unit}`,
        keywords: [m.category, m.brand].filter(Boolean).join(' '),
      })),
    [materials],
  )

  const saveMaterial = async () => {
    if (!newMat) return
    try {
      const r = await api<{ material: CostingMaterial }>('/api/invoicing/costing/materials', {
        method: 'POST',
        body: JSON.stringify({ company_id: companyId, type: 'material', ...newMat, source: 'user' }),
      })
      const m = { ...r.material, package_qty: Number(r.material.package_qty), price_net: Number(r.material.price_net) }
      setMaterials(prev => [...prev, m])
      addRow(m.id)
      setNewMat(null)
      toast.success(`Dodano materiał „${m.name}”`)
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const applyOnly = () => {
    onApply({ costing })
    onOpenChange(false)
  }

  const saveToCatalog = async () => {
    setSaving(true)
    try {
      const usesKitAsIs = !!kitId
      const r = await api<{ product: CatalogProduct; kit_id: string | null; remembered: boolean }>(
        '/api/invoicing/costing/new-item',
        {
          method: 'POST',
          body: JSON.stringify({
            company_id: companyId,
            name: name.trim(),
            unit: unit.trim() || line.unit,
            vat_rate: line.vat_rate,
            department_id: deptId || null,
            department_ai: deptAi,
            department_name: departments.find(d => d.id === deptId)?.name ?? null,
            base_manual: hasBaseRows ? null : baseManual,
            labor,
            labor_note: laborAi ? laborNote : null,
            ...(usesKitAsIs
              ? { kit_id: kitId }
              : {
                  items: itemsForKit.map(r => ({
                    material_id: r.material_id,
                    consumption: r.consumption,
                    reserve_pct: r.reserve_pct,
                    role: r.role,
                    source: r.ai ? 'ai' : 'user',
                    proposal: false,
                    note: r.note,
                  })),
                }),
            phrase: line.phrase || line.name,
          }),
        },
      )
      onApply({ product: r.product, remembered: r.remembered, costing: { ...costing, kit_id: r.kit_id } })
      toast.success(`Dodano do cennika: ${r.product.name}`)
      onOpenChange(false)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Wycena pozycji spoza cennika</DialogTitle>
          <DialogDescription className="line-clamp-2">{line.phrase || line.name}</DialogDescription>
        </DialogHeader>

        {loading ? (
          <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Wczytuję materiały…
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2 rounded-md border border-primary/30 bg-primary/5 px-3 py-2 text-xs">
              <Sparkles className="h-3.5 w-3.5 text-primary" />
              {aiBusy ? (
                <span className="flex items-center gap-1.5">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" /> AI dobiera materiały z Twojej bazy, zużycie i
                  robociznę…
                </span>
              ) : (
                <span className="text-muted-foreground">
                  Propozycja AI jest oznaczona na czerwono. Sprawdź zużycie i robociznę, zanim zapiszesz.
                </span>
              )}
              <Button
                size="sm"
                variant="outline"
                className="ml-auto h-7 text-xs"
                disabled={aiBusy}
                onClick={() => runAi()}
              >
                {aiBusy ? (
                  <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="mr-1 h-3.5 w-3.5" />
                )}{' '}
                Zaproponuj wycenę (AI)
              </Button>
            </div>

            <div className="grid gap-3 sm:grid-cols-6">
              <div className="space-y-1 sm:col-span-4">
                <Label className="text-xs">Nazwa w cenniku</Label>
                <Input aria-label="Nazwa w cenniku" value={name} onChange={e => setName(e.target.value)} />
              </div>
              <div className="space-y-1 sm:col-span-2">
                <Label className="text-xs">J.m.</Label>
                <Input aria-label="J.m." list="offer-units" value={unit} onChange={e => setUnit(e.target.value)} />
              </div>
              {departments.length > 0 && (
                <div className="space-y-1 sm:col-span-6">
                  <Label className={cn('text-xs', deptAi && 'text-red-600 dark:text-red-400')}>
                    Dział cennika{deptAi ? ' (propozycja AI)' : ''}
                  </Label>
                  <select
                    aria-label={`Dział cennika${deptAi ? ' (propozycja AI)' : ''}`}
                    className={cn(
                      'h-9 w-full rounded-md border bg-background px-2 text-sm',
                      deptAi && 'border-red-400',
                    )}
                    value={deptId}
                    onChange={e => {
                      setDeptId(e.target.value)
                      setDeptAi(false)
                    }}
                  >
                    <option value="">AI dobierze po zapisie</option>
                    {departments
                      .filter(d => !d.is_fallback)
                      .map(d => (
                        <option key={d.id} value={d.id}>
                          {d.name}
                        </option>
                      ))}
                  </select>
                </div>
              )}
            </div>

            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <Label className="text-sm">Materiały na 1 {unit || 'j.m.'}</Label>
                {kits.length > 0 && (
                  <select
                    className="ml-auto h-7 max-w-[16rem] rounded-md border bg-background px-2 text-xs"
                    value=""
                    onChange={e => {
                      const k = kits.find(x => x.id === e.target.value)
                      if (!k) return
                      setRows(kitRows(k))
                      setKitId(k.id)
                    }}
                  >
                    <option value="">Wstaw skład z zestawu…</option>
                    {kits.map(k => (
                      <option key={k.id} value={k.id}>
                        {k.name} ({k.unit})
                      </option>
                    ))}
                  </select>
                )}
              </div>
              {kitId && (
                <p className="text-[11px] text-muted-foreground">
                  Skład z zestawu „{kits.find(k => k.id === kitId)?.name}”. Zmiana składu zapisze nowy zestaw dla tej
                  pozycji.
                </p>
              )}
              {rows.length > 0 && (
                <div className="overflow-x-auto rounded-md border">
                  <table className="w-full text-xs">
                    <thead className="bg-muted/60 text-[11px] text-muted-foreground">
                      <tr>
                        <th className="px-2 py-1.5 text-left font-medium">Materiał (cena z bazy / faktur)</th>
                        <th className="px-2 py-1.5 text-right font-medium">Zużycie / {unit || 'j.m.'}</th>
                        <th className="px-2 py-1.5 text-right font-medium">Zapas %</th>
                        <th className="px-2 py-1.5 text-left font-medium">Rodzaj</th>
                        <th className="px-2 py-1.5 text-right font-medium">Koszt / {unit || 'j.m.'}</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {rows.map((r, i) => {
                        const m = matById.get(r.material_id)
                        const c = kitItemCost({ consumption: n(r.consumption), reserve_pct: n(r.reserve_pct) }, m)
                        return (
                          <tr key={i} className={r.ai ? 'bg-red-50/50 dark:bg-red-950/20' : ''}>
                            <td className="min-w-[14rem] px-2 py-1">
                              <SearchableSelect
                                options={materialOptions}
                                value={r.material_id}
                                onChange={v => setRow(i, { material_id: v })}
                                placeholder="Wybierz materiał…"
                                searchPlaceholder="Szukaj materiału…"
                                className="h-8 w-full justify-between text-xs"
                                onCreate={q => setNewMat({ name: q, package_qty: '1', unit: 'szt.', price_net: '' })}
                                createLabel="Nowy materiał"
                              />
                              {r.ai && r.note && (
                                <p className="mt-0.5 text-[10px] text-red-600 dark:text-red-400">AI: {r.note}</p>
                              )}
                              {m?.source === 'faktura' && (
                                <p className="mt-0.5 text-[10px] text-muted-foreground">cena z faktury zakupu</p>
                              )}
                            </td>
                            <td className="px-2 py-1">
                              <div className="flex items-center justify-end gap-1">
                                <Input
                                  inputMode="decimal"
                                  className={cn(
                                    'h-8 w-20 text-right text-xs',
                                    r.ai && 'border-red-400 text-red-600 dark:text-red-400',
                                  )}
                                  value={r.consumption}
                                  onChange={e => setRow(i, { consumption: e.target.value })}
                                />
                                <span className="w-8 text-muted-foreground">{m?.unit ?? ''}</span>
                              </div>
                            </td>
                            <td className="px-2 py-1">
                              <Input
                                inputMode="decimal"
                                className="ml-auto h-8 w-16 text-right text-xs"
                                value={r.reserve_pct}
                                onChange={e => setRow(i, { reserve_pct: e.target.value })}
                              />
                            </td>
                            <td className="px-2 py-1">
                              <select
                                className="h-8 rounded-md border bg-background px-1 text-xs"
                                value={r.role}
                                onChange={e => setRow(i, { role: e.target.value as KitItemRole })}
                              >
                                <option value="aux">pomocniczy</option>
                                <option value="base">podstawowy</option>
                              </select>
                            </td>
                            <td className="px-2 py-1 text-right tabular-nums">{fmt(c)}</td>
                            <td className="px-1 py-1">
                              <Button
                                size="sm"
                                variant="ghost"
                                className="h-7 w-7 p-0"
                                aria-label="Usuń materiał"
                                onClick={() => removeRow(i)}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => addRow()}>
                  <Plus className="mr-1 h-3.5 w-3.5" /> Dodaj materiał
                </Button>
                {materials.length === 0 && (
                  <span className="text-xs text-muted-foreground">
                    Baza materiałów jest pusta. Dodaj materiał albo wpisz same kwoty poniżej.
                  </span>
                )}
              </div>
              {hints.missing.length > 0 && (
                <p className="text-xs text-amber-700 dark:text-amber-400">
                  AI: w bazie brakuje {hints.missing.join(', ')}. Dodaj je przyciskiem „Nowy materiał” w liście wyboru,
                  jeśli są potrzebne.
                </p>
              )}
              {newMat && (
                <div className="grid gap-2 rounded-md border bg-muted/30 p-2 sm:grid-cols-12">
                  <div className="space-y-1 sm:col-span-5">
                    <Label className="text-[11px]">Nowy materiał</Label>
                    <Input
                      aria-label="Nowy materiał"
                      className="h-8 text-xs"
                      value={newMat.name}
                      onChange={e => setNewMat({ ...newMat, name: e.target.value })}
                    />
                  </div>
                  <div className="space-y-1 sm:col-span-2">
                    <Label className="text-[11px]">W opakowaniu</Label>
                    <Input
                      aria-label="W opakowaniu"
                      inputMode="decimal"
                      className="h-8 text-xs"
                      value={newMat.package_qty}
                      onChange={e => setNewMat({ ...newMat, package_qty: e.target.value })}
                    />
                  </div>
                  <div className="space-y-1 sm:col-span-2">
                    <Label className="text-[11px]">Jednostka</Label>
                    <select
                      aria-label="Jednostka"
                      className="h-8 w-full rounded-md border bg-background px-1 text-xs"
                      value={newMat.unit}
                      onChange={e => setNewMat({ ...newMat, unit: e.target.value })}
                    >
                      {MATERIAL_UNITS.map(u => (
                        <option key={u}>{u}</option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1 sm:col-span-3">
                    <Label className="text-[11px]">Cena netto opakowania</Label>
                    <Input
                      aria-label="Cena netto opakowania"
                      inputMode="decimal"
                      className="h-8 text-xs"
                      value={newMat.price_net}
                      onChange={e => setNewMat({ ...newMat, price_net: e.target.value })}
                    />
                  </div>
                  <div className="flex justify-end gap-2 sm:col-span-12">
                    <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => setNewMat(null)}>
                      Anuluj
                    </Button>
                    <Button size="sm" className="h-7 text-xs" onClick={saveMaterial}>
                      Dodaj do bazy materiałów
                    </Button>
                  </div>
                </div>
              )}
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              {!hasBaseRows && (
                <div className="space-y-1">
                  <Label className="text-xs">Materiał podstawowy / {unit || 'j.m.'} (wpisany ręcznie)</Label>
                  <Input
                    aria-label={`Materiał podstawowy / ${unit || 'j.m.'} (wpisany ręcznie)`}
                    inputMode="decimal"
                    placeholder="0"
                    value={baseManual}
                    onChange={e => setBaseManual(e.target.value)}
                  />
                  <p className="text-[11px] leading-tight text-muted-foreground">
                    {hints.base_note ??
                      'Np. płytki wybrane przez klienta. Zostaw puste, jeśli wpisujesz je w każdej ofercie.'}
                  </p>
                </div>
              )}
              <div className="space-y-1">
                <Label className={cn('text-xs', laborAi && 'text-red-600 dark:text-red-400')}>
                  Robocizna (wypłata) / {unit || 'j.m.'}
                </Label>
                <Input
                  aria-label={`Robocizna (wypłata) / ${unit || 'j.m.'}`}
                  inputMode="decimal"
                  placeholder="0"
                  className={cn(laborAi && 'border-red-400 text-red-600 dark:text-red-400')}
                  value={labor}
                  onChange={e => {
                    setLabor(e.target.value)
                    setLaborAi(false)
                  }}
                />
                {laborAi && laborNote && (
                  <p className="text-[11px] leading-tight text-red-600 dark:text-red-400">AI: {laborNote}</p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-x-4 gap-y-1 rounded-md border bg-muted/30 px-3 py-2 text-xs sm:grid-cols-4">
              <Res label="Mat. podstawowy" v={res.base} />
              <Res label="Mat. pomocniczy" v={res.aux} />
              <Res label={`Materiał z narzutem ${res.waste_pct}%`} v={res.material} />
              <Res label="Robocizna" v={res.labor} />
              <Res label={`Koszty stałe ${res.overhead_pct}%`} v={res.overhead} />
              <Res label="Koszt całkowity" v={res.cost} />
              <Res label={`Zysk ${res.profit_pct}%`} v={res.profit} />
              <Res label={`Cena / ${unit || 'j.m.'}`} v={res.price} strong />
            </div>
            <p className="text-right text-xs text-muted-foreground">
              W tej ofercie: {line.quantity.toLocaleString('uk-UA')} {unit} × {fmt(res.price)} ={' '}
              <strong className="text-foreground">{fmt(res.price * line.quantity)} грн netto</strong>. Narzut, koszty
              stałe i zysk są z karty kalkulacji oferty.
            </p>
          </div>
        )}

        <DialogFooter className="gap-2 sm:gap-2">
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Anuluj
          </Button>
          <Button variant="outline" disabled={loading || !canSave} onClick={applyOnly}>
            Tylko w tej ofercie
          </Button>
          <Button disabled={loading || saving || !canSave} onClick={saveToCatalog}>
            {saving && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />} Zapisz w cenniku i wstaw
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function Res({ label, v, strong }: { label: string; v: number; strong?: boolean }) {
  return (
    <div>
      <div className="text-[10px] text-muted-foreground">{label}</div>
      <div className={cn('tabular-nums', strong && 'text-sm font-semibold')}>{fmt(v)}</div>
    </div>
  )
}
