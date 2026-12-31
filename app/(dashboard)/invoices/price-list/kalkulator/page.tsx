'use client'

import { APP_LOCALE } from '@/lib/country'
import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { Loader2, Printer } from 'lucide-react'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent } from '@/components/ui/card'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { api } from '@/lib/http/client'
import { ListHeader } from '@/components/invoicing/list-layout'
import { PriceListTabs, ProposalBadge } from '@/components/invoicing/price-list-tabs'
import { useCostingSettings } from '@/components/invoicing/costing-panel'
import { matchesSearch } from '@/lib/search-text'
import type { CatalogProduct } from '@/lib/invoicing/offers'
import type { CostingKit, CostingMaterial } from '@/lib/invoicing/materials'
import { kitCalc } from '@/lib/invoicing/kit-calc'
import { cn } from '@/lib/utils'

const money = (v: number) => v.toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const qty = (v: number) => v.toLocaleString(APP_LOCALE, { maximumFractionDigits: 2 })
const num = (s: string) => {
  const x = Number(s.replace(/\s/g, '').replace(',', '.'))
  return Number.isFinite(x) && x > 0 ? x : 0
}
const red = 'text-red-600 dark:text-red-400'

/** Kalkulator: wybierz system (zestaw), wpisz m² albo wymiary ściany, zobacz materiały, opakowania do kupienia, robociznę i cenę. */
export default function KitCalculatorPage() {
  const { activeCompany } = useApp()
  const companyId = activeCompany?.id
  const costing = useCostingSettings(companyId)
  const [kits, setKits] = useState<CostingKit[] | null>(null)
  const [materials, setMaterials] = useState<CostingMaterial[]>([])
  const [products, setProducts] = useState<CatalogProduct[]>([])
  const [q, setQ] = useState('rigips')
  const [kitId, setKitId] = useState('')
  const [mode, setMode] = useState<'area' | 'dims'>('dims')
  const [area, setArea] = useState('')
  const [len, setLen] = useState('')
  const [height, setHeight] = useState('')
  const [openings, setOpenings] = useState('')

  useEffect(() => {
    if (!companyId) return
    Promise.all([
      api<{ kits: CostingKit[]; materials: CostingMaterial[] }>(
        `/api/invoicing/costing/materials?company_id=${companyId}`,
      ),
      api<{ products: CatalogProduct[] }>(`/api/invoicing/products?company_id=${companyId}&all=1`).catch(() => ({
        products: [] as CatalogProduct[],
      })),
    ])
      .then(([m, p]) => {
        setKits(m.kits ?? [])
        setMaterials(m.materials ?? [])
        setProducts(p.products ?? [])
      })
      .catch(e => toast.error((e as Error).message))
  }, [companyId])

  const matMap = useMemo(() => new Map(materials.map(m => [m.id, m])), [materials])
  const shown = (kits ?? []).filter(k => matchesSearch([k.name, k.category], q))
  const groups = useMemo(() => {
    const m = new Map<string, CostingKit[]>()
    for (const k of shown) m.set(k.category ?? 'Inne', [...(m.get(k.category ?? 'Inne') ?? []), k])
    return [...m.entries()]
  }, [shown])
  const kit = (kits ?? []).find(k => k.id === kitId)
  const product = kit
    ? (products.find(p => p.kit_id === kit.id && p.active) ?? products.find(p => p.kit_id === kit.id))
    : undefined
  const amount = mode === 'area' ? num(area) : Math.max(0, num(len) * num(height) - num(openings))
  const calc = kit ? kitCalc(kit, matMap, amount) : null
  const labor = product?.cost_labor != null ? Number(product.cost_labor) * amount : null
  const price = product ? Number(product.net_price) * amount : null

  if (!companyId) return <p className="p-6 text-muted-foreground">Wybierz firmę.</p>
  if (costing.loaded && !costing.settings)
    return (
      <div className="mx-auto max-w-3xl p-8 text-muted-foreground">
        Kalkulator działa razem z kalkulacją cen z kosztów, która nie jest włączona w tej firmie.
      </div>
    )

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 pt-2 pb-8 sm:px-6 lg:px-8">
      <div className="print:hidden">
        <PriceListTabs active="calc" />
      </div>
      <ListHeader
        title="Kalkulator materiałów"
        subtitle="Wybierz system (np. ścianę Rigips), wpisz wymiary albo m², a zobaczysz potrzebne materiały, opakowania do kupienia, robociznę i cenę dla klienta."
        actions={
          kit && amount > 0 ? (
            <Button variant="outline" className="print:hidden" onClick={() => window.print()}>
              <Printer className="mr-1.5 h-4 w-4" /> Drukuj
            </Button>
          ) : undefined
        }
      />

      {kits === null ? (
        <div className="flex justify-center p-10">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      ) : (
        <>
          <Card className="print:hidden">
            <CardContent className="grid gap-4 p-4 md:grid-cols-2">
              <div className="space-y-2 md:col-span-2">
                <Label>System / zestaw</Label>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <Input
                    aria-label="System / zestaw"
                    className="sm:w-56"
                    placeholder="Filtruj, np. CW 75, sufit"
                    value={q}
                    onChange={e => setQ(e.target.value)}
                  />
                  <Select value={kitId} onValueChange={setKitId}>
                    <SelectTrigger className="min-w-0 flex-1">
                      <SelectValue
                        placeholder={shown.length ? `Wybierz z ${shown.length} systemów` : 'Brak systemów dla filtra'}
                      />
                    </SelectTrigger>
                    <SelectContent className="max-h-96">
                      {groups.map(([cat, list]) => (
                        <SelectGroup key={cat}>
                          <SelectLabel>{cat}</SelectLabel>
                          {list.map(k => (
                            <SelectItem key={k.id} value={k.id}>
                              {k.name}
                            </SelectItem>
                          ))}
                        </SelectGroup>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="space-y-2 md:col-span-2">
                <div className="inline-flex rounded-lg bg-muted p-1 text-sm">
                  {(['dims', 'area'] as const).map(m => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setMode(m)}
                      className={cn(
                        'rounded-md px-3 py-1 font-medium',
                        mode === m ? 'bg-background shadow-sm' : 'text-muted-foreground',
                      )}
                    >
                      {m === 'dims' ? 'Wymiary ściany' : `Ilość (${kit?.unit ?? 'm²'})`}
                    </button>
                  ))}
                </div>
                {mode === 'dims' ? (
                  <div className="grid gap-3 sm:grid-cols-3">
                    <div className="space-y-1">
                      <Label>Długość (m)</Label>
                      <Input
                        aria-label="Długość (m)"
                        inputMode="decimal"
                        value={len}
                        onChange={e => setLen(e.target.value)}
                        placeholder="np. 5,2"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label>Wysokość (m)</Label>
                      <Input
                        aria-label="Wysokość (m)"
                        inputMode="decimal"
                        value={height}
                        onChange={e => setHeight(e.target.value)}
                        placeholder="np. 2,7"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label>Minus otwory (m²)</Label>
                      <Input
                        aria-label="Minus otwory (m²)"
                        inputMode="decimal"
                        value={openings}
                        onChange={e => setOpenings(e.target.value)}
                        placeholder="np. drzwi 1,8"
                      />
                    </div>
                  </div>
                ) : (
                  <Input
                    className="sm:w-56"
                    inputMode="decimal"
                    value={area}
                    onChange={e => setArea(e.target.value)}
                    placeholder={`np. 25 ${kit?.unit ?? 'm²'}`}
                  />
                )}
              </div>
            </CardContent>
          </Card>

          {kit && calc && (
            <Card>
              <CardContent className="space-y-4 p-4">
                <div>
                  <div className="font-semibold leading-snug">{kit.name}</div>
                  <div className="text-sm text-muted-foreground">
                    Ilość:{' '}
                    <strong className="tabular-nums text-foreground">
                      {qty(amount)} {kit.unit}
                    </strong>
                    {mode === 'dims' &&
                      amount > 0 &&
                      ` (${len || 0} × ${height || 0} m${num(openings) ? ` − ${openings} m²` : ''})`}
                  </div>
                </div>

                {amount === 0 ? (
                  <p className="text-sm text-muted-foreground">Wpisz wymiary albo ilość, żeby policzyć materiały.</p>
                ) : (
                  <>
                    <div className="overflow-x-auto rounded-md border">
                      <table className="w-full text-sm">
                        <thead className="bg-muted/40 text-xs text-muted-foreground">
                          <tr>
                            <th className="px-2 py-1.5 text-left font-semibold">Materiał</th>
                            <th className="px-2 py-1.5 text-right font-semibold">Na {kit.unit}</th>
                            <th className="px-2 py-1.5 text-right font-semibold">Potrzeba (z zapasem)</th>
                            <th className="px-2 py-1.5 text-right font-semibold">Do kupienia</th>
                            <th className="px-2 py-1.5 text-right font-semibold">Koszt</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y">
                          {calc.lines.map((l, i) => (
                            <tr key={i}>
                              <td className="px-2 py-1.5">
                                {l.name}
                                {l.missing && <span className={cn('ml-1 text-xs', red)}>brak ceny</span>}
                              </td>
                              <td className={cn('px-2 py-1.5 text-right tabular-nums', l.proposal && red)}>
                                {qty(l.per_unit)} {l.unit}
                              </td>
                              <td className="px-2 py-1.5 text-right tabular-nums">
                                {qty(l.need)} {l.unit}
                              </td>
                              <td className="px-2 py-1.5 text-right tabular-nums">
                                {l.packages ? `${l.packages} × ${qty(l.package_qty)} ${l.unit}` : '—'}
                              </td>
                              <td className="px-2 py-1.5 text-right tabular-nums">{money(l.cost_packages)} грн</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    {calc.lines.some(l => l.proposal) && (
                      <p className="text-xs text-muted-foreground">
                        <ProposalBadge label="na czerwono" /> zużycie wg karty producenta albo propozycja, do
                        sprawdzenia w zakładce „Zużycie materiałów”.
                      </p>
                    )}
                    <div className="grid gap-2 text-sm sm:grid-cols-2 lg:grid-cols-4">
                      <Sum label="Materiały wg zużycia" value={`${money(calc.cost)} грн`} />
                      <Sum label="Materiały do kupienia (pełne opak.)" value={`${money(calc.cost_packages)} грн`} />
                      <Sum
                        label="Robocizna (koszt)"
                        value={labor != null ? `${money(labor)} грн` : '—'}
                        hint={
                          product?.cost_labor_proposal
                            ? 'propozycja, sprawdź w cenniku'
                            : !product
                              ? 'system nie jest w cenniku'
                              : undefined
                        }
                        flag={!!product?.cost_labor_proposal}
                      />
                      <Sum
                        label="Cena dla klienta netto (z cennika)"
                        value={price != null ? `${money(price)} грн` : '—'}
                        strong
                      />
                    </div>
                    {product ? (
                      <p className="text-xs text-muted-foreground print:hidden">
                        Cena z cennika usług: {money(Number(product.net_price))} грн/{product.unit} netto (materiał z
                        narzutem, robocizna, koszty stałe i zysk).{' '}
                        <Link href="/invoices/price-list" className="text-primary hover:underline">
                          Otwórz cennik
                        </Link>
                      </p>
                    ) : (
                      <p className="text-xs text-muted-foreground print:hidden">
                        Tego systemu nie ma jeszcze w cenniku usług. Dodasz go w zakładce{' '}
                        <Link href="/invoices/price-list/materialy" className="text-primary hover:underline">
                          Zużycie materiałów
                        </Link>
                        .
                      </p>
                    )}
                  </>
                )}
              </CardContent>
            </Card>
          )}
        </>
      )}
    </div>
  )
}

function Sum({
  label,
  value,
  hint,
  flag,
  strong,
}: {
  label: string
  value: string
  hint?: string
  flag?: boolean
  strong?: boolean
}) {
  return (
    <div className={cn('rounded-md border p-3', strong && 'border-primary/40 bg-primary/5')}>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className={cn('text-lg font-semibold tabular-nums', flag && red)}>{value}</div>
      {hint && <div className={cn('text-[11px]', flag ? red : 'text-muted-foreground')}>{hint}</div>}
    </div>
  )
}
