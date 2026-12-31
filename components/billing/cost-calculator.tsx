'use client'

import { APP_LOCALE } from '@/lib/country'
import { useEffect, useMemo, useState } from 'react'
import { ArrowUpToLine, Calculator, Loader2, RotateCcw, Save } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { api } from '@/lib/http/client'
import {
  cleanCostModel,
  computePrices,
  COST_ITEM_LABEL,
  COST_ITEMS,
  DEFAULT_COST_MODEL,
  toPricing,
  type CostItem,
  type CostModel,
  type Volumes,
} from '@/lib/billing/cost-model'
import type { UsagePricing } from '@/lib/billing/pricing'

type ScalarKey = Exclude<keyof CostModel, 'weights'>
type Form = Record<ScalarKey, string> & { weights: Record<CostItem, string> }

const toForm = (m: CostModel): Form => {
  const f = { weights: {} } as Form
  for (const k of Object.keys(m) as (keyof CostModel)[]) if (k !== 'weights') (f[k] as string) = String(m[k])
  for (const i of COST_ITEMS) f.weights[i] = String(m.weights[i])
  return f
}

const GROUPS: { title: string; hint?: string; fields: { key: ScalarKey; label: string; unit: string }[] }[] = [
  {
    title: 'Serwer i AI (miesięcznie)',
    fields: [
      { key: 'vercel_usd', label: 'Vercel: licencje i działanie', unit: 'USD / mies.' },
      { key: 'vercel_build_usd', label: 'Vercel: wdrożenia zmian', unit: 'USD / mies.' },
      { key: 'supabase_usd', label: 'Supabase (baza + kopie)', unit: 'USD / mies.' },
      { key: 'ai_untracked_usd', label: 'AI poza licznikiem firm', unit: 'USD / mies.' },
      { key: 'ai_usd_per_1m', label: 'Średni koszt 1 mln tokenów', unit: 'USD' },
      { key: 'other_pln', label: 'Inne koszty stałe', unit: 'грн / mies.' },
      { key: 'usd_pln', label: 'Kurs USD', unit: 'грн' },
    ],
  },
  {
    title: 'Twoja praca',
    fields: [
      { key: 'work_hours', label: 'Godziny pracy', unit: 'rbh' },
      { key: 'work_rate_pln', label: 'Stawka', unit: 'грн / h netto' },
      { key: 'work_months', label: 'Rozłożyć na', unit: 'miesięcy' },
    ],
  },
  {
    title: 'Archiwum faktur',
    fields: [
      { key: 'invoice_kb', label: 'Rozmiar faktury', unit: 'KB (XML, pozycje, PDF)' },
      { key: 'storage_usd_gb_month', label: 'Cena miejsca', unit: 'USD / GB / mies.' },
      { key: 'archive_years', label: 'Trzymamy przez', unit: 'lat' },
      { key: 'backup_factor', label: 'Kopie zapasowe', unit: '× (2 = dane + kopia)' },
      { key: 'server_copies', label: 'Serwery z danymi', unit: '× (zdublowane serwery = 2)' },
    ],
  },
  {
    title: 'Marża i abonamenty',
    fields: [
      { key: 'margin', label: 'Mnożnik marży', unit: '× (1,2 = +20%)' },
      { key: 'subscriptions_pln', label: 'Suma abonamentów', unit: 'грн / mies. (pokrywa część kosztów)' },
      { key: 'wa_out_direct_pln', label: 'Opłata operatora za wysłaną', unit: 'грн / wiadomość' },
    ],
  },
]

const zl = (n: number, d = 2) =>
  `${n.toLocaleString(APP_LOCALE, { minimumFractionDigits: d, maximumFractionDigits: d })} грн`
const qty = (n: number) => n.toLocaleString(APP_LOCALE)

/**
 * Kalkulator cennika zużycia (superadmin): z kosztów aplikacji liczy podstawę i ceny pozycji.
 * Nie zmienia cennika sam — „Wstaw do cennika” tylko wypełnia formularz powyżej.
 */
export function CostCalculator({ onApply }: { onApply: (p: Partial<UsagePricing>) => void }) {
  const [form, setForm] = useState<Form | null>(null)
  const [volumes, setVolumes] = useState<Record<CostItem, string> | null>(null)
  const [days, setDays] = useState(90)
  const [savedAt, setSavedAt] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    let cancelled = false
    api<{ model: CostModel; volumes: Volumes; days: number; saved_at: string | null }>('/api/billing/cost-model')
      .then(r => {
        if (cancelled) return
        setForm(toForm(r.model))
        const v = {} as Record<CostItem, string>
        for (const i of COST_ITEMS) v[i] = String(r.volumes[i])
        setVolumes(v)
        setDays(r.days)
        setSavedAt(r.saved_at)
      })
      .catch(e => toast.error((e as Error).message))
    return () => {
      cancelled = true
    }
  }, [])

  const model = useMemo(() => (form ? cleanCostModel(form) : null), [form])
  const vols = useMemo(() => {
    if (!volumes) return null
    const v = {} as Volumes
    for (const i of COST_ITEMS) {
      const n = Number(String(volumes[i]).replace(',', '.'))
      v[i] = Number.isFinite(n) && n > 0 ? n : 0
    }
    return v
  }, [volumes])
  const res = useMemo(() => (model && vols ? computePrices(model, vols) : null), [model, vols])

  const saveModel = async () => {
    if (!model) return
    setSaving(true)
    try {
      await api('/api/billing/cost-model', { method: 'PUT', body: JSON.stringify(model) })
      setSavedAt(new Date().toISOString())
      toast.success('Zapisano założenia kalkulatora')
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  if (!form || !volumes || !res || !model) {
    return (
      <div className="flex items-center gap-2 text-sm text-zinc-400">
        <Loader2 className="h-4 w-4 animate-spin" /> Wczytywanie kosztów i zużycia…
      </div>
    )
  }

  const set = (k: ScalarKey, v: string) => setForm({ ...form, [k]: v })
  const balance = res.revenue_pln - res.monthly_cost_pln

  return (
    <div className="space-y-5">
      <div className="flex items-start gap-2 text-sm text-zinc-300">
        <Calculator className="mt-0.5 h-4 w-4 shrink-0 text-zinc-400" />
        <p>
          Podstawa to koszty stałe miesiąca (serwer, AI poza licznikiem, Twoja praca) podzielone przez zużycie ważone
          mnożnikami. Cena pozycji = (podstawa × mnożnik + koszt bezpośredni: tokeny lub archiwum) × marża.
        </p>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        {GROUPS.map(g => (
          <fieldset key={g.title} className="rounded-md border border-zinc-800 p-3">
            <legend className="px-1 text-xs font-medium text-zinc-300">{g.title}</legend>
            <div className="grid gap-3 sm:grid-cols-2">
              {g.fields.map(f => (
                <div key={f.key} className="space-y-1">
                  <Label htmlFor={`cm-${f.key}`} className="text-xs">
                    {f.label}
                  </Label>
                  <Input
                    id={`cm-${f.key}`}
                    inputMode="decimal"
                    value={form[f.key]}
                    onChange={e => set(f.key, e.target.value)}
                  />
                  <p className="text-[11px] text-zinc-400">{f.unit}</p>
                </div>
              ))}
            </div>
          </fieldset>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          ['Serwer', zl(res.server_pln)],
          ['AI poza licznikiem', zl(res.ai_untracked_pln)],
          ['Twoja praca', zl(res.work_pln)],
          ['Do rozłożenia', zl(res.pool_pln)],
        ].map(([l, v]) => (
          <div key={l} className="rounded-md border border-zinc-800 bg-zinc-950 p-3">
            <p className="text-[11px] text-zinc-400">{l} / mies.</p>
            <p className="font-semibold tabular-nums">{v}</p>
          </div>
        ))}
      </div>

      <div className="overflow-x-auto rounded-md border border-zinc-800">
        <table className="w-full min-w-[820px] text-sm">
          <thead className="bg-zinc-950 text-left text-xs text-zinc-400">
            <tr>
              <th className="p-2">Pozycja</th>
              <th className="p-2 text-right">Ilość / mies.</th>
              <th className="p-2 text-right">Mnożnik</th>
              <th className="p-2 text-right">Serwer + praca</th>
              <th className="p-2 text-right">Tokeny AI</th>
              <th className="p-2 text-right">Archiwum</th>
              <th className="p-2 text-right">Koszt</th>
              <th className="p-2 text-right">Cena netto</th>
            </tr>
          </thead>
          <tbody>
            {res.rows.map(r => (
              <tr key={r.item} className="border-t border-zinc-800">
                <td className="p-2">{COST_ITEM_LABEL[r.item]}</td>
                <td className="p-2 text-right">
                  <Input
                    aria-label={`Ilość: ${COST_ITEM_LABEL[r.item]}`}
                    inputMode="numeric"
                    className="ml-auto h-8 w-24 text-right"
                    value={volumes[r.item]}
                    onChange={e => setVolumes({ ...volumes, [r.item]: e.target.value })}
                  />
                </td>
                <td className="p-2 text-right">
                  <Input
                    aria-label={`Mnożnik: ${COST_ITEM_LABEL[r.item]}`}
                    inputMode="decimal"
                    className="ml-auto h-8 w-20 text-right"
                    value={form.weights[r.item]}
                    onChange={e => setForm({ ...form, weights: { ...form.weights, [r.item]: e.target.value } })}
                  />
                </td>
                <td className="p-2 text-right tabular-nums">{zl(r.shared, 4)}</td>
                <td className="p-2 text-right tabular-nums">{r.ai ? zl(r.ai, 4) : '—'}</td>
                <td className="p-2 text-right tabular-nums">{r.archive ? zl(r.archive, 4) : '—'}</td>
                <td className="p-2 text-right tabular-nums">{zl(r.cost, 4)}</td>
                <td className="p-2 text-right font-semibold tabular-nums text-emerald-300">{zl(r.price, 4)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="space-y-1 text-xs text-zinc-400">
        <p>
          Podstawa: <span className="font-medium text-zinc-200">{zl(res.base_pln, 4)}</span> za jednostkę ważoną (
          {qty(res.weighted_units)} jednostek / mies.). Ilości to średnia wszystkich firm (bez wystawcy) z ostatnich{' '}
          {days} dni; możesz je zmienić, np. na spodziewane po pozyskaniu klientów.
        </p>
        <p>
          Przy tych ilościach: przychód z zużycia i abonamentów {zl(res.revenue_pln)} / mies., koszty{' '}
          {zl(res.monthly_cost_pln)} / mies.,{' '}
          <span className={balance >= 0 ? 'text-emerald-300' : 'text-red-300'}>wynik {zl(balance)}</span>.
        </p>
        {res.weighted_units === 0 && (
          <p className="text-amber-300">Brak zużycia do rozłożenia kosztów: wpisz spodziewane ilości.</p>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" onClick={() => onApply(toPricing(res))}>
          <ArrowUpToLine className="mr-2 h-4 w-4" /> Wstaw ceny do cennika
        </Button>
        <Button
          size="sm"
          variant="outline"
          className="border-zinc-700 bg-zinc-900"
          onClick={saveModel}
          disabled={saving}
        >
          {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
          Zapisz założenia
        </Button>
        <Button size="sm" variant="ghost" className="text-zinc-400" onClick={() => setForm(toForm(DEFAULT_COST_MODEL))}>
          <RotateCcw className="mr-2 h-4 w-4" /> Domyślne
        </Button>
        <p className="text-xs text-zinc-400">
          {savedAt ? `Założenia zapisane ${new Date(savedAt).toLocaleDateString(APP_LOCALE)}. ` : ''}„Wstaw” tylko
          wypełnia cennik powyżej; klienci zobaczą ceny dopiero po „Zapisz cennik”.
        </p>
      </div>
    </div>
  )
}
