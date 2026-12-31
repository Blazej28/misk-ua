'use client'

import { APP_LOCALE } from '@/lib/country'
import { useEffect, useState, type ReactNode } from 'react'
import { Calculator, Loader2, Wand2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { formatMoney } from '@/lib/invoicing/calc'
import {
  calcCosting,
  type CostingResult,
  type ItemCosting,
  type ItemPriceHistory,
  type OfferCosting,
  type OverheadSuggestion,
} from '@/lib/invoicing/costing'
import { kitCost, type CostingKit, type CostingMaterial } from '@/lib/invoicing/materials'
import { formulaValue, isFormula } from '@/lib/invoicing/formula'
import { betterTileKit } from '@/lib/invoicing/tile-kit'
import { cn } from '@/lib/utils'
import { api } from './api'

/** Zestaw materiałów / system do wyboru w pozycji oferty (koszty na j.m. policzone z zakładki „Zużycie materiałów”). */
export interface KitOption {
  id: string
  name: string
  unit: string
  category: string | null
  aux: number
  base: number
  hasBase: boolean
  proposals: number
}

export function kitOptionsFrom(kits: CostingKit[], materials: CostingMaterial[]): KitOption[] {
  const map = new Map(materials.map(m => [m.id, m]))
  return kits.map(k => {
    const c = kitCost(k, map)
    return {
      id: k.id,
      name: k.name,
      unit: k.unit,
      category: k.category,
      aux: c.aux,
      base: c.base,
      hasBase: k.items.some(i => i.role === 'base'),
      proposals: c.proposals,
    }
  })
}

/** Czy firma ma kalkulację cen z kosztów (na razie tylko KUPCY) i jej domyślne procenty. */
export function useCostingSettings(companyId: string | undefined) {
  const [state, setState] = useState<{ loaded: boolean; settings: OfferCosting | null }>({
    loaded: false,
    settings: null,
  })
  useEffect(() => {
    if (!companyId) return
    let off = false
    setState({ loaded: false, settings: null })
    api<{ enabled: boolean; settings?: OfferCosting }>(`/api/invoicing/costing?company_id=${companyId}`)
      .then(r => !off && setState({ loaded: true, settings: r.enabled && r.settings ? r.settings : null }))
      .catch(() => !off && setState({ loaded: true, settings: null }))
    return () => {
      off = true
    }
  }, [companyId])
  return { ...state, setSettings: (s: OfferCosting) => setState({ loaded: true, settings: s }) }
}

const pctStr = (v: number) => String(v).replace('.', ',')
const parsePct = (v: string) => {
  const x = Number(v.replace(',', '.'))
  return Number.isFinite(x) && x >= 0 ? x : 0
}
const pctLabel = (v: number) => `${v.toLocaleString(APP_LOCALE, { maximumFractionDigits: 2 })}%`

function PctInput({
  label,
  value,
  onChange,
  hint,
}: {
  label: string
  value: number
  onChange: (v: number) => void
  hint?: string
}) {
  const [text, setText] = useState(pctStr(value))
  useEffect(() => setText(t => (parsePct(t) === value ? t : pctStr(value))), [value])
  return (
    <div className="space-y-1.5">
      <Label className="text-xs">{label}</Label>
      <div className="relative">
        <Input
          aria-label={label}
          inputMode="decimal"
          className="pr-7"
          value={text}
          onChange={e => {
            setText(e.target.value)
            onChange(parsePct(e.target.value))
          }}
        />
        <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">
          %
        </span>
      </div>
      {hint && <p className="text-[11px] leading-tight text-muted-foreground">{hint}</p>}
    </div>
  )
}

/** Okno z propozycją kosztów stałych % liczoną z modułu kosztów (koszty ogólne / koszty projektów). */
export function OverheadSuggestButton({ companyId, onUse }: { companyId: string; onUse: (pct: number) => void }) {
  const [open, setOpen] = useState(false)
  const [months, setMonths] = useState<6 | 12>(12)
  const [loading, setLoading] = useState(false)
  const [data, setData] = useState<{ suggestion: OverheadSuggestion | null; suggestion_error?: string } | null>(null)
  useEffect(() => {
    if (!open) return
    let off = false
    setLoading(true)
    api<{ suggestion: OverheadSuggestion | null; suggestion_error?: string }>(
      `/api/invoicing/costing?company_id=${companyId}&suggest=1&months=${months}`,
    )
      .then(r => !off && setData(r))
      .catch(e => !off && setData({ suggestion: null, suggestion_error: (e as Error).message }))
      .finally(() => !off && setLoading(false))
    return () => {
      off = true
    }
  }, [open, months, companyId])
  const s = data?.suggestion
  return (
    <>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        className="h-7 px-2 text-xs text-primary"
        onClick={() => setOpen(true)}
      >
        <Wand2 className="mr-1 h-3.5 w-3.5" /> Policz z kosztów firmy
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Koszty stałe firmy z modułu kosztów</DialogTitle>
            <DialogDescription>
              Koszty ogólne (faktury bez projektu: biuro, auta, polisy, księgowość, wynagrodzenia biurowe na fakturach)
              podzielone przez koszty przypisane do projektów w tym samym okresie.
            </DialogDescription>
          </DialogHeader>
          <div className="flex gap-2">
            {([6, 12] as const).map(m => (
              <Button key={m} size="sm" variant={months === m ? 'default' : 'outline'} onClick={() => setMonths(m)}>
                Ostatnie {m} mies.
              </Button>
            ))}
          </div>
          {loading ? (
            <div className="flex items-center gap-2 py-4 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Liczę…
            </div>
          ) : s ? (
            <div className="space-y-1.5 text-sm">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Okres</span>
                <span>
                  {s.from} – {s.to}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Koszty ogólne (bez projektu)</span>
                <span className="tabular-nums">{formatMoney(s.overhead)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Koszty projektów</span>
                <span className="tabular-nums">{formatMoney(s.direct)}</span>
              </div>
              <div className="flex justify-between border-t pt-1.5 text-base">
                <span>Koszty stałe</span>
                <strong>{s.pct === null ? 'brak kosztów projektów' : pctLabel(s.pct)}</strong>
              </div>
              <p className="text-xs text-muted-foreground">
                Wypłaty pracowników i biura spoza faktur nie są tu ujęte. Jeśli wynik wygląda nierealnie, wpisz procent
                ręcznie (arkusz zakładał 32%).
              </p>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">{data?.suggestion_error ?? 'Brak danych.'}</p>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Zamknij
            </Button>
            <Button
              disabled={!s || s.pct === null}
              onClick={() => {
                if (s?.pct != null) onUse(s.pct)
                setOpen(false)
              }}
            >
              Użyj {s?.pct != null ? pctLabel(s.pct) : ''}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

/** Pola procentów kalkulacji (narzut na straty i transport, koszty stałe, zysk). */
export function CostingPercentFields({
  companyId,
  value,
  onChange,
}: {
  companyId: string
  value: OfferCosting
  onChange: (v: OfferCosting) => void
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      <PctInput
        label="Narzut na straty i transport"
        value={value.waste_pct}
        onChange={v => onChange({ ...value, waste_pct: v })}
        hint="doliczany do materiałów"
      />
      <div>
        <PctInput
          label="Koszty stałe firmy"
          value={value.overhead_pct}
          onChange={v => onChange({ ...value, overhead_pct: v })}
        />
        <OverheadSuggestButton companyId={companyId} onUse={pct => onChange({ ...value, overhead_pct: pct })} />
      </div>
      <PctInput
        label="Zysk"
        value={value.profit_pct}
        onChange={v => onChange({ ...value, profit_pct: v })}
        hint="od kosztu całkowitego"
      />
    </div>
  )
}

export interface CostingTotals {
  cost: number
  net: number
  profit: number
  labor: number
  material: number
}

/** Karta „Kalkulacja” w ofercie: procenty na całą ofertę, sposób wpisywania i podsumowanie zysku. */
export function OfferCostingCard({
  companyId,
  costing,
  onChange,
  onModeChange,
  onDisable,
  totals,
  children,
}: {
  companyId: string
  costing: OfferCosting
  onChange: (c: OfferCosting) => void
  onModeChange?: (mode: OfferCosting['mode']) => void
  onDisable: () => void
  totals: CostingTotals
  children?: ReactNode
}) {
  const margin = totals.net > 0 ? (totals.profit / totals.net) * 100 : 0
  return (
    <Card className="border-primary/30">
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0">
        <CardTitle className="flex items-center gap-2 text-base">
          <Calculator className="h-4 w-4" /> Kalkulacja ceny (cennik robocizny)
        </CardTitle>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="ghost" className="text-xs text-muted-foreground" onClick={onDisable}>
            Bez kalkulacji
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <CostingPercentFields companyId={companyId} value={costing} onChange={onChange} />
        <p className="text-xs text-muted-foreground">
          Cena pozycji = (materiał podstawowy + pomocniczy) z narzutem na straty i transport + robocizna, do tego koszty
          stałe i zysk. Narzut, koszty stałe i zysk zmienisz też w pojedynczej pozycji. Nowa pozycja z cennika bierze
          wartości z ostatniej zaakceptowanej oferty, jeśli taka jest.
        </p>
        <div className="grid gap-2 rounded-lg bg-muted/50 p-3 text-sm sm:grid-cols-5">
          <Stat label="Materiały z narzutem" value={formatMoney(totals.material)} />
          <Stat label="Wypłaty (robocizna)" value={formatMoney(totals.labor)} />
          <Stat label="Koszt całkowity" value={formatMoney(totals.cost)} />
          <Stat label="Oferta netto" value={formatMoney(totals.net)} />
          <Stat
            label={`Zysk (${pctLabel(Math.round(margin * 10) / 10)} ceny)`}
            value={formatMoney(totals.profit)}
            strong
            tone={totals.profit < 0 ? 'bad' : 'good'}
          />
        </div>
        {children}
      </CardContent>
    </Card>
  )
}

function Stat({
  label,
  value,
  strong,
  tone,
}: {
  label: string
  value: string
  strong?: boolean
  tone?: 'good' | 'bad'
}) {
  return (
    <div>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div
        className={cn(
          'tabular-nums',
          strong && 'text-base font-semibold',
          tone === 'good' && 'text-emerald-700 dark:text-emerald-400',
          tone === 'bad' && 'text-destructive',
        )}
      >
        {value}
      </div>
    </div>
  )
}

/**
 * Pole kwoty, które przyjmuje też formułę jak w arkuszu, np. „=67*1,1” albo „(30+4,2)/2”.
 * Zwykłą liczbę przekazuje od razu; formułę liczy po wyjściu z pola albo Enterze i wpisuje wynik.
 */
function FormulaInput({
  value,
  onChange,
  className,
  title,
}: {
  value: string
  onChange: (v: string) => void
  className?: string
  title?: string
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const preview = draft != null && isFormula(draft) ? formulaValue(draft) : null
  const commit = () => {
    if (draft == null) return
    if (isFormula(draft)) {
      const v = formulaValue(draft)
      if (v != null) onChange(v)
      else toast.error(`Nie umiem policzyć „${draft}”. Dozwolone: liczby, + - * / ( ) i %.`)
    }
    setDraft(null)
  }
  return (
    <div className="relative">
      <Input
        inputMode="text"
        className={className}
        title={title ?? 'Możesz wpisać liczbę albo formułę, np. =67*1,1'}
        value={draft ?? value}
        placeholder="0 lub =formuła"
        onChange={e => {
          const t = e.target.value
          setDraft(t)
          if (!isFormula(t)) onChange(t)
        }}
        onBlur={commit}
        onKeyDown={e => {
          if (e.key === 'Enter') {
            e.preventDefault()
            commit()
          }
          if (e.key === 'Escape') setDraft(null)
        }}
      />
      {draft != null && isFormula(draft) && (
        <div
          className={cn(
            'mt-0.5 text-[11px]',
            preview != null ? 'text-muted-foreground' : 'text-red-600 dark:text-red-400',
          )}
        >
          {preview != null
            ? `= ${Number(preview).toLocaleString(APP_LOCALE, { maximumFractionDigits: 2 })} (Enter)`
            : 'niepełna formuła'}
        </div>
      )}
    </div>
  )
}

function MoneyField({
  label,
  value,
  onChange,
  hint,
  highlight,
  warn,
}: {
  label: string
  value: string
  onChange?: (v: string) => void
  hint?: string
  highlight?: boolean
  /** Czerwone oznaczenie: wartość do sprawdzenia (propozycja AI) */
  warn?: string
}) {
  return (
    <div className="space-y-1">
      <Label className={cn('text-[11px]', warn ? 'text-red-600 dark:text-red-400' : 'text-muted-foreground')}>
        {label}
      </Label>
      {onChange ? (
        <FormulaInput
          value={value}
          onChange={onChange}
          title={warn}
          className={cn(
            'h-8 text-sm',
            highlight && 'border-primary',
            warn && 'border-red-400 text-red-600 dark:text-red-400',
          )}
        />
      ) : (
        <div className="flex h-8 items-center rounded-md bg-muted/60 px-2 text-sm tabular-nums">{value}</div>
      )}
      {warn ? (
        <p className="text-[10px] font-medium leading-tight text-red-600 dark:text-red-400">propozycja AI, sprawdź</p>
      ) : (
        hint && <p className="text-[10px] leading-tight text-muted-foreground">{hint}</p>
      )}
    </div>
  )
}

const fmt = (v: number) => v.toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })

function PctOverride({
  label,
  value,
  placeholder,
  onChange,
}: {
  label: string
  value: string | null | undefined
  placeholder: number
  onChange: (v: string | null) => void
}) {
  return (
    <div className="space-y-1">
      <Label className="text-[11px] text-muted-foreground">{label}</Label>
      <Input
        aria-label={label}
        inputMode="decimal"
        className={cn('h-8 text-sm', value ? 'border-amber-500' : '')}
        value={value ?? ''}
        placeholder={pctStr(placeholder)}
        title={value ? 'Inna wartość niż w całej ofercie' : 'Jak w całej ofercie'}
        onChange={e => onChange(e.target.value.trim() ? e.target.value : null)}
      />
    </div>
  )
}

/** Podpowiedzi z cennika i z wcześniejszych ofert, z przyciskiem „użyj”. */
export interface ItemCostingHints {
  catalog?: {
    base: number | null
    aux: number | null
    labor: number | null
    labor_proposal?: boolean
    labor_note?: string | null
  } | null
  history?: ItemPriceHistory | null
  kits?: KitOption[]
}

function HintChip({
  label,
  aux,
  labor,
  onUse,
  title,
}: {
  label: string
  aux: number
  labor: number
  onUse: () => void
  title?: string
}) {
  return (
    <button
      type="button"
      title={title ?? 'Wstaw te wartości do pozycji'}
      onClick={onUse}
      className="inline-flex items-center gap-1 rounded-full border bg-background px-2 py-0.5 text-[11px] hover:border-primary hover:text-primary"
    >
      <span className="text-muted-foreground">{label}:</span>
      <span className="tabular-nums">
        pom. {fmt(aux)} · rob. {fmt(labor)}
      </span>
    </button>
  )
}

/** Składniki ceny jednej pozycji oferty: wszystkie parametry do zmiany i pełny wynik (jak kolumny arkusza). */
export function ItemCostingFields({
  costing,
  offer,
  quantity,
  lineNet,
  onChange,
  hints,
  itemName,
}: {
  costing: ItemCosting
  offer: OfferCosting
  quantity: number
  lineNet: number
  onChange: (c: ItemCosting) => void
  hints?: ItemCostingHints
  /** Nazwa pozycji oferty: z wymiaru płytki („59,8x59,8cm”) podpowiadamy pasujący zestaw */
  itemName?: string
}) {
  const r: CostingResult = calcCosting(costing, offer)
  const set = (patch: Partial<ItemCosting>) => onChange({ ...costing, ...patch })
  const lineProfit = lineNet - r.cost * quantity
  const h = hints?.history
  const cat = hints?.catalog
  const use = (aux: number, labor: number) => set({ aux: String(aux), labor: String(labor) })
  const kits = hints?.kits ?? []
  const kit = costing.kit_id ? kits.find(k => k.id === costing.kit_id) : undefined
  const laborWarn =
    cat?.labor_proposal && cat.labor != null && Number(String(costing.labor).replace(',', '.')) === Number(cat.labor)
      ? (cat.labor_note ?? 'Propozycja AI')
      : undefined
  const better = itemName ? betterTileKit(itemName, costing.kit_id, kits) : null
  const pickKit = (id: string) => {
    const k = kits.find(x => x.id === id)
    if (!k) return set({ kit_id: null })
    set({ kit_id: k.id, aux: String(k.aux), ...(k.hasBase ? { base: String(k.base) } : {}) })
  }
  return (
    <div className="space-y-2 rounded-md bg-muted/30 p-2 md:col-span-12">
      {kits.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-muted-foreground">Zestaw materiałów / system:</span>
          <select
            className="h-7 max-w-full rounded-md border bg-background px-2 text-xs"
            value={costing.kit_id ?? ''}
            onChange={e => pickKit(e.target.value)}
          >
            <option value="">— bez zestawu —</option>
            {kits.map(k => (
              <option key={k.id} value={k.id}>
                {k.name} (pom. {fmt(k.aux)}
                {k.hasBase ? ` · podst. ${fmt(k.base)}` : ''} грн/{k.unit})
              </option>
            ))}
          </select>
          {better && (
            <button
              type="button"
              className="font-medium text-amber-700 hover:underline dark:text-amber-400"
              title="Wymiar płytki w nazwie pozycji pasuje do innego zestawu niż przypięty w cenniku"
              onClick={() => pickKit(better.id)}
            >
              rozmiar płytki pasuje do „{better.name}” (pom. {fmt(better.aux)} грн) – wstaw
            </button>
          )}
          {kit && kit.proposals > 0 && (
            <a
              href={`/invoices/price-list/materialy?szukaj=${encodeURIComponent(kit.name)}&do-sprawdzenia=1`}
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-red-600 hover:underline dark:text-red-400"
              title="Otwiera zestaw w zakładce „Zużycie materiałów” – zatwierdź go przyciskiem ✓, a napis zniknie"
            >
              zestaw ma {kit.proposals} wartości do sprawdzenia – sprawdź
            </a>
          )}
          {kit && (Number(costing.aux) !== kit.aux || (kit.hasBase && Number(costing.base) !== kit.base)) && (
            <button type="button" className="text-primary hover:underline" onClick={() => pickKit(kit.id)}>
              wstaw ponownie z zestawu
            </button>
          )}
        </div>
      )}
      <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
        <MoneyField
          label="Mat. podstawowy / j.m."
          value={costing.base}
          onChange={v => set({ base: v })}
          hint="płytki, kasetony…"
        />
        <MoneyField label="Mat. pomocniczy / j.m." value={costing.aux} onChange={v => set({ aux: v })} />
        <MoneyField
          label="Robocizna (wypłata) / j.m."
          value={costing.labor}
          onChange={v => set({ labor: v })}
          warn={laborWarn}
        />
        <PctOverride
          label="Straty i transport %"
          value={costing.waste_pct}
          placeholder={offer.waste_pct}
          onChange={v => set({ waste_pct: v })}
        />
        <PctOverride
          label="Koszty stałe %"
          value={costing.overhead_pct}
          placeholder={offer.overhead_pct}
          onChange={v => set({ overhead_pct: v })}
        />
        <PctOverride
          label="Zysk %"
          value={costing.profit_pct}
          placeholder={offer.profit_pct}
          onChange={v => set({ profit_pct: v })}
        />
      </div>
      {(cat || h?.last || h?.avg3) && (
        <div className="flex flex-wrap items-center gap-1.5">
          {cat && (cat.aux != null || cat.labor != null) && (
            <HintChip
              label="Cennik"
              aux={Number(cat.aux ?? 0)}
              labor={Number(cat.labor ?? 0)}
              onUse={() => use(Number(cat.aux ?? 0), Number(cat.labor ?? 0))}
            />
          )}
          {h?.last && (
            <HintChip
              label={`Ostatnio ${h.last.offer_number}${h.last.accepted ? ' (zaakc.)' : ''}`}
              aux={h.last.aux}
              labor={h.last.labor}
              title={`Oferta z ${h.last.date}, cena ${fmt(h.last.price)} / j.m., mat. podst. ${fmt(h.last.base)}`}
              onUse={() => set({ aux: String(h.last!.aux), labor: String(h.last!.labor), base: String(h.last!.base) })}
            />
          )}
          {h?.avg3 && (
            <HintChip
              label={`Średnia z ${h.avg3.count} ost. ofert`}
              aux={h.avg3.aux}
              labor={h.avg3.labor}
              onUse={() => use(h.avg3!.aux, h.avg3!.labor)}
            />
          )}
        </div>
      )}
      <div className="grid grid-cols-2 gap-x-4 gap-y-1 rounded-md border bg-background px-3 py-2 text-xs sm:grid-cols-3 lg:grid-cols-6">
        <Res label="Materiał z narzutem" v={r.material} />
        <Res label="Mat. + robocizna" v={r.direct} />
        <Res label={`Koszty stałe ${pctLabel(r.overhead_pct)}`} v={r.overhead} />
        <Res label="Koszt całkowity" v={r.cost} />
        <Res label="Cena / j.m." v={r.price} strong />
        <Res
          label={`Zysk / j.m. (${pctLabel(Math.round(r.margin_pct * 10) / 10)})`}
          v={r.profit}
          tone={r.profit < 0 ? 'bad' : 'good'}
        />
      </div>
      <div className="flex justify-end text-xs">
        <span>
          Zysk na pozycji ({quantity.toLocaleString(APP_LOCALE)} j.m.):{' '}
          <strong
            className={cn(
              'tabular-nums',
              lineProfit < 0 ? 'text-destructive' : 'text-emerald-700 dark:text-emerald-400',
            )}
          >
            {formatMoney(lineProfit)}
          </strong>
        </span>
      </div>
    </div>
  )
}

function Res({ label, v, strong, tone }: { label: string; v: number; strong?: boolean; tone?: 'good' | 'bad' }) {
  return (
    <div>
      <div className="text-[10px] text-muted-foreground">{label}</div>
      <div
        className={cn(
          'tabular-nums',
          strong && 'font-semibold',
          tone === 'good' && 'text-emerald-700 dark:text-emerald-400',
          tone === 'bad' && 'text-destructive',
        )}
      >
        {fmt(v)}
      </div>
    </div>
  )
}

/** Pełna tabela kalkulacji oferty (jak arkusz): wszystkie parametry i wyniki każdej pozycji w jednym widoku. */
export function OfferCostingTable({
  rows,
  offer,
}: {
  rows: { name: string; quantity: number; unit: string; costing: ItemCosting; lineNet: number }[]
  offer: OfferCosting
}) {
  const th = 'px-2 py-1.5 text-right font-medium whitespace-nowrap'
  const td = 'px-2 py-1.5 text-right tabular-nums whitespace-nowrap'
  let sumCost = 0
  let sumNet = 0
  return (
    <div className="overflow-x-auto rounded-md border">
      <table className="w-full text-xs">
        <thead className="bg-muted/60 text-[11px] text-muted-foreground">
          <tr>
            <th className="px-2 py-1.5 text-left font-medium">Pozycja</th>
            <th className={th}>Ilość</th>
            <th className={th}>Mat. podst.</th>
            <th className={th}>Mat. pom.</th>
            <th className={th}>Straty %</th>
            <th className={th}>Mat. z narz.</th>
            <th className={th}>Robocizna</th>
            <th className={th}>K. stałe %</th>
            <th className={th}>Koszt całk.</th>
            <th className={th}>Zysk %</th>
            <th className={th}>Cena / j.m.</th>
            <th className={th}>Wartość netto</th>
            <th className={th}>Zysk poz.</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {rows.map((row, i) => {
            const r = calcCosting(row.costing, offer)
            const profit = row.lineNet - r.cost * row.quantity
            sumCost += r.cost * row.quantity
            sumNet += row.lineNet
            return (
              <tr key={i}>
                <td className="min-w-[11rem] max-w-[18rem] px-2 py-1.5">
                  <div className="line-clamp-2 leading-snug" title={row.name}>
                    {i + 1}. {row.name}
                  </div>
                </td>
                <td className={td}>
                  {row.quantity.toLocaleString(APP_LOCALE)} {row.unit}
                </td>
                <td className={td}>{fmt(r.base)}</td>
                <td className={td}>{fmt(r.aux)}</td>
                <td className={td}>{pctLabel(r.waste_pct)}</td>
                <td className={td}>{fmt(r.material)}</td>
                <td className={td}>{fmt(r.labor)}</td>
                <td className={td}>{pctLabel(r.overhead_pct)}</td>
                <td className={td}>{fmt(r.cost)}</td>
                <td className={td}>{pctLabel(r.profit_pct)}</td>
                <td className={cn(td, 'font-semibold')}>{fmt(r.price)}</td>
                <td className={td}>{fmt(row.lineNet)}</td>
                <td className={cn(td, profit < 0 ? 'text-destructive' : 'text-emerald-700 dark:text-emerald-400')}>
                  {fmt(profit)}
                </td>
              </tr>
            )
          })}
        </tbody>
        <tfoot className="border-t bg-muted/40 font-medium">
          <tr>
            <td className="px-2 py-1.5" colSpan={8}>
              Razem
            </td>
            <td className={td}>{fmt(sumCost)}</td>
            <td colSpan={2} />
            <td className={td}>{fmt(sumNet)}</td>
            <td
              className={cn(td, sumNet - sumCost < 0 ? 'text-destructive' : 'text-emerald-700 dark:text-emerald-400')}
            >
              {fmt(sumNet - sumCost)}
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
  )
}
