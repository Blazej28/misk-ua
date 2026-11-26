'use client'

import { useEffect, useState } from 'react'
import { Calculator, Loader2, Wand2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { formatMoney } from '@/lib/invoicing/calc'
import { calcCosting, type CostingResult, type ItemCosting, type OfferCosting, type OverheadSuggestion } from '@/lib/invoicing/costing'
import { cn } from '@/lib/utils'
import { api } from './api'

/** Czy firma ma kalkulację cen z kosztów (na razie tylko FACHOWCY) i jej domyślne procenty. */
export function useCostingSettings(companyId: string | undefined) {
  const [state, setState] = useState<{ loaded: boolean; settings: OfferCosting | null }>({ loaded: false, settings: null })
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
const pctLabel = (v: number) => `${v.toLocaleString('pl-PL', { maximumFractionDigits: 2 })}%`

function PctInput({ label, value, onChange, hint }: { label: string; value: number; onChange: (v: number) => void; hint?: string }) {
  const [text, setText] = useState(pctStr(value))
  useEffect(() => setText(t => (parsePct(t) === value ? t : pctStr(value))), [value])
  return (
    <div className="space-y-1.5">
      <Label className="text-xs">{label}</Label>
      <div className="relative">
        <Input
          inputMode="decimal"
          className="pr-7"
          value={text}
          onChange={e => {
            setText(e.target.value)
            onChange(parsePct(e.target.value))
          }}
        />
        <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">%</span>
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
    api<{ suggestion: OverheadSuggestion | null; suggestion_error?: string }>(`/api/invoicing/costing?company_id=${companyId}&suggest=1&months=${months}`)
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
      <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs text-primary" onClick={() => setOpen(true)}>
        <Wand2 className="mr-1 h-3.5 w-3.5" /> Policz z kosztów firmy
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Koszty stałe firmy z modułu kosztów</DialogTitle>
            <DialogDescription>
              Koszty ogólne (faktury bez projektu: biuro, auta, polisy, księgowość, wynagrodzenia biurowe na fakturach) podzielone przez koszty przypisane do projektów w tym samym okresie.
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
                Wypłaty pracowników i biura spoza faktur nie są tu ujęte. Jeśli wynik wygląda nierealnie, wpisz procent ręcznie (arkusz zakładał 32%).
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
export function CostingPercentFields({ companyId, value, onChange }: { companyId: string; value: OfferCosting; onChange: (v: OfferCosting) => void }) {
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      <PctInput label="Narzut na straty i transport" value={value.waste_pct} onChange={v => onChange({ ...value, waste_pct: v })} hint="doliczany do materiałów" />
      <div>
        <PctInput label="Koszty stałe firmy" value={value.overhead_pct} onChange={v => onChange({ ...value, overhead_pct: v })} />
        <OverheadSuggestButton companyId={companyId} onUse={pct => onChange({ ...value, overhead_pct: pct })} />
      </div>
      <PctInput label="Zysk" value={value.profit_pct} onChange={v => onChange({ ...value, profit_pct: v })} hint="od kosztu całkowitego" />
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
}: {
  companyId: string
  costing: OfferCosting
  onChange: (c: OfferCosting) => void
  onModeChange: (mode: OfferCosting['mode']) => void
  onDisable: () => void
  totals: CostingTotals
}) {
  const margin = totals.net > 0 ? (totals.profit / totals.net) * 100 : 0
  return (
    <Card className="border-primary/30">
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0">
        <CardTitle className="flex items-center gap-2 text-base">
          <Calculator className="h-4 w-4" /> Kalkulacja ceny (cennik robocizny)
        </CardTitle>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-md border p-0.5 text-sm">
            {(
              [
                ['cost', 'Kosztorys'],
                ['client', 'Dla Andrzeja'],
              ] as const
            ).map(([m, label]) => (
              <button
                key={m}
                type="button"
                className={cn('rounded px-3 py-1', costing.mode === m ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground')}
                onClick={() => costing.mode !== m && onModeChange(m)}
              >
                {label}
              </button>
            ))}
          </div>
          <Button size="sm" variant="ghost" className="text-xs text-muted-foreground" onClick={onDisable}>
            Bez kalkulacji
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <CostingPercentFields companyId={companyId} value={costing} onChange={onChange} />
        <p className="text-xs text-muted-foreground">
          {costing.mode === 'client'
            ? 'Dla Andrzeja: w pozycji wpisujesz materiał podstawowy i ile chcesz wziąć od klienta za robociznę. Materiał pomocniczy i wypłata są z cennika, a cena, koszt i zysk liczą się same.'
            : 'Kosztorys: cena pozycji = (materiał podstawowy + pomocniczy) z narzutem na straty i transport + robocizna, do tego koszty stałe i zysk. Narzut i zysk zmienisz też w pojedynczej pozycji.'}
        </p>
        <div className="grid gap-2 rounded-lg bg-muted/50 p-3 text-sm sm:grid-cols-5">
          <Stat label="Materiały z narzutem" value={formatMoney(totals.material)} />
          <Stat label="Wypłaty (robocizna)" value={formatMoney(totals.labor)} />
          <Stat label="Koszt całkowity" value={formatMoney(totals.cost)} />
          <Stat label="Oferta netto" value={formatMoney(totals.net)} />
          <Stat label={`Zysk (${pctLabel(Math.round(margin * 10) / 10)} ceny)`} value={formatMoney(totals.profit)} strong tone={totals.profit < 0 ? 'bad' : 'good'} />
        </div>
      </CardContent>
    </Card>
  )
}

function Stat({ label, value, strong, tone }: { label: string; value: string; strong?: boolean; tone?: 'good' | 'bad' }) {
  return (
    <div>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className={cn('tabular-nums', strong && 'text-base font-semibold', tone === 'good' && 'text-emerald-600 dark:text-emerald-400', tone === 'bad' && 'text-destructive')}>{value}</div>
    </div>
  )
}

function MoneyField({ label, value, onChange, hint, highlight }: { label: string; value: string; onChange?: (v: string) => void; hint?: string; highlight?: boolean }) {
  return (
    <div className="space-y-1">
      <Label className="text-[11px] text-muted-foreground">{label}</Label>
      {onChange ? (
        <Input inputMode="decimal" className={cn('h-8 text-sm', highlight && 'border-primary')} value={value} placeholder="0" onChange={e => onChange(e.target.value)} />
      ) : (
        <div className="flex h-8 items-center rounded-md bg-muted/60 px-2 text-sm tabular-nums">{value}</div>
      )}
      {hint && <p className="text-[10px] leading-tight text-muted-foreground">{hint}</p>}
    </div>
  )
}

const fmt = (v: number) => v.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** Składniki ceny jednej pozycji oferty i wynik: cena, koszt, zysk na pozycji. */
export function ItemCostingFields({
  costing,
  offer,
  quantity,
  lineNet,
  onChange,
}: {
  costing: ItemCosting
  offer: OfferCosting
  quantity: number
  lineNet: number
  onChange: (c: ItemCosting) => void
}) {
  const r: CostingResult = calcCosting(costing, offer)
  const set = (patch: Partial<ItemCosting>) => onChange({ ...costing, ...patch })
  const client = offer.mode === 'client'
  const lineProfit = lineNet - r.cost * quantity
  return (
    <div className="space-y-2 rounded-md bg-muted/30 p-2 md:col-span-12">
      <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-7">
        <MoneyField label="Mat. podstawowy / j.m." value={costing.base} onChange={v => set({ base: v })} hint="płytki, kasetony…" highlight={client} />
        <MoneyField label="Mat. pomocniczy / j.m." value={costing.aux} onChange={v => set({ aux: v })} hint="z cennika" />
        {client ? (
          <>
            <MoneyField label="Robocizna dla klienta / j.m." value={costing.client_labor ?? ''} onChange={v => set({ client_labor: v })} hint="ile chcesz wziąć" highlight />
            <MoneyField label="Materiał dla klienta / j.m." value={fmt(r.client_material)} />
            <MoneyField label="Wypłata / j.m." value={costing.labor} onChange={v => set({ labor: v })} hint="z cennika" />
          </>
        ) : (
          <>
            <MoneyField label="Robocizna (wypłata) / j.m." value={costing.labor} onChange={v => set({ labor: v })} />
            <div className="space-y-1">
              <Label className="text-[11px] text-muted-foreground">Narzut straty/transp. %</Label>
              <Input
                inputMode="decimal"
                className="h-8 text-sm"
                value={costing.waste_pct ?? ''}
                placeholder={pctStr(offer.waste_pct)}
                onChange={e => set({ waste_pct: e.target.value.trim() ? e.target.value : null })}
              />
            </div>
            <div className="space-y-1">
              <Label className="text-[11px] text-muted-foreground">Zysk %</Label>
              <Input
                inputMode="decimal"
                className="h-8 text-sm"
                value={costing.profit_pct ?? ''}
                placeholder={pctStr(offer.profit_pct)}
                onChange={e => set({ profit_pct: e.target.value.trim() ? e.target.value : null })}
              />
            </div>
          </>
        )}
        <MoneyField label="Koszt całkowity / j.m." value={fmt(r.cost)} hint={`w tym koszty stałe ${fmt(r.overhead)}`} />
        <MoneyField label="Cena / j.m." value={fmt(r.price)} />
      </div>
      <div className="flex flex-wrap justify-end gap-x-5 gap-y-1 text-xs">
        <span className="text-muted-foreground">
          Materiał z narzutem {fmt(r.material)} · koszty stałe {pctLabel(r.overhead_pct)} · zysk {pctLabel(Math.round(r.margin_pct * 10) / 10)} ceny
        </span>
        <span>
          Zysk na pozycji:{' '}
          <strong className={cn('tabular-nums', lineProfit < 0 ? 'text-destructive' : 'text-emerald-600 dark:text-emerald-400')}>{formatMoney(lineProfit)}</strong>
        </span>
      </div>
    </div>
  )
}
