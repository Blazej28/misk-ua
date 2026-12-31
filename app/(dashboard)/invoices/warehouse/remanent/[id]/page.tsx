'use client'

import { APP_LOCALE } from '@/lib/country'
import { use, useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowLeft, Download, Loader2, Lock, Printer, Save, Search, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Card, CardContent } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { api } from '@/lib/http/client'
import { matchesSearch } from '@/lib/search-text'
import { stocktakeTotals, type Stocktake, type StocktakeLine } from '@/lib/warehouse/stocktake-core'
import { cn } from '@/lib/utils'
import { noFormula } from '@/lib/security/csv-safe'

const money = (v: number) => v.toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const qty = (v: number) => v.toLocaleString(APP_LOCALE, { maximumFractionDigits: 3 })
const parse = (s: string) => {
  const t = s.replace(/\s/g, '').replace(',', '.')
  if (t === '') return null
  const n = Number(t)
  return Number.isFinite(n) && n >= 0 ? n : undefined
}

export default function StocktakeSheetPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const { activeCompany } = useApp()
  const companyId = activeCompany?.id
  const router = useRouter()
  const [st, setSt] = useState<Stocktake | null>(null)
  const [lines, setLines] = useState<StocktakeLine[] | null>(null)
  const [draft, setDraft] = useState<Record<string, string>>({})
  const [q, setQ] = useState('')
  const [onlyDiff, setOnlyDiff] = useState(false)
  const [saving, setSaving] = useState(false)
  const [closing, setClosing] = useState(false)
  const [asZero, setAsZero] = useState(false)

  const load = useCallback(async () => {
    if (!companyId) return
    try {
      const r = await api<{ stocktake: Stocktake; lines: StocktakeLine[] }>(
        `/api/invoicing/warehouse/stocktakes/${id}?company_id=${companyId}`,
      )
      setSt(r.stocktake)
      setLines(r.lines)
      setDraft({})
    } catch (e) {
      toast.error((e as Error).message)
      setLines([])
    }
  }, [companyId, id])
  useEffect(() => {
    load()
  }, [load])

  const post = <T,>(body: Record<string, unknown>) =>
    api<T>(`/api/invoicing/warehouse/stocktakes/${id}`, {
      method: 'POST',
      body: JSON.stringify({ company_id: companyId, ...body }),
    })

  // wiersze z wpisanymi (jeszcze niezapisanymi) ilościami
  const merged = useMemo(
    () =>
      (lines ?? []).map(l => {
        if (!(l.id in draft)) return l
        const v = parse(draft[l.id])
        return { ...l, counted: v === undefined ? l.counted : v }
      }),
    [lines, draft],
  )
  const totals = stocktakeTotals(merged)
  const dirty = Object.keys(draft).length
  const invalid = Object.values(draft).some(v => parse(v) === undefined)
  const isOpen = st?.status === 'open'

  const save = async (quiet = false) => {
    if (!dirty) return true
    if (invalid) {
      toast.error('Popraw ilości zaznaczone na czerwono (liczba 0 lub większa)')
      return false
    }
    setSaving(true)
    try {
      await post({
        action: 'save',
        counts: Object.entries(draft).map(([line_id, v]) => ({ line_id, counted: parse(v) })),
      })
      setLines(merged)
      setDraft({})
      if (!quiet) toast.success('Spis zapisany')
      return true
    } catch (e) {
      toast.error((e as Error).message)
      return false
    } finally {
      setSaving(false)
    }
  }
  const close = async () => {
    if (!(await save(true))) return
    setSaving(true)
    try {
      const r = await post<{ corrections: number }>({ action: 'close', uncounted_as_zero: asZero })
      toast.success(`Remanent zamknięty. Korekt stanów: ${r.corrections}`)
      setClosing(false)
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }
  const remove = async () => {
    if (!window.confirm('Usunąć ten remanent razem ze spisem?')) return
    try {
      await post({ action: 'delete' })
      router.push('/invoices/warehouse/remanent')
    } catch (e) {
      toast.error((e as Error).message)
    }
  }
  const csv = () => {
    const esc = (v: unknown) => `"${noFormula(String(v ?? '')).replace(/"/g, '""')}"`
    const rows = [
      [
        'Lp',
        'Kategoria',
        'Nazwa',
        'J.m.',
        'Stan w programie',
        'Policzono',
        'Różnica',
        'Cena netto',
        'Wartość spisu',
        'Wartość różnicy',
      ],
    ]
    merged.forEach((l, i) => {
      const d = l.counted == null ? null : l.counted - l.expected
      const p = l.unit_price ?? 0
      rows.push([
        String(i + 1),
        l.category ?? '',
        l.name,
        l.unit,
        qty(l.expected),
        l.counted == null ? '' : qty(l.counted),
        d == null ? '' : qty(d),
        l.unit_price == null ? '' : money(p),
        l.counted == null ? '' : money(l.counted * p),
        d == null ? '' : money(d * p),
      ])
    })
    const blob = new Blob(['﻿' + rows.map(r => r.map(esc).join(';')).join('\n')], { type: 'text/csv;charset=utf-8' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `${(st?.title ?? 'remanent').replace(/[^\p{L}\d]+/gu, '-')}-${st?.stocktake_date}.csv`
    a.click()
    URL.revokeObjectURL(a.href)
  }

  const shown = merged.filter(
    l => matchesSearch([l.name, l.category], q) && (!onlyDiff || (l.counted != null && l.counted !== l.expected)),
  )
  const grouped = useMemo(() => {
    const m = new Map<string, StocktakeLine[]>()
    for (const l of shown) m.set(l.category ?? 'Inne', [...(m.get(l.category ?? 'Inne') ?? []), l])
    return [...m.entries()]
  }, [shown])
  let lp = 0

  if (!activeCompany) return <div>Wybierz firmę</div>
  if (lines === null)
    return (
      <div className="flex justify-center p-10">
        <Loader2 className="h-6 w-6 animate-spin" />
      </div>
    )
  if (!st) return <p className="text-sm text-muted-foreground">Nie znaleziono remanentu.</p>

  return (
    <div className="space-y-4 print:space-y-2 print:text-[11px]">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold print:text-lg">{st.title ?? 'Remanent'}</h1>
          <p className="text-sm text-muted-foreground print:text-black">
            {activeCompany.name} · spis z natury, stan na dzień {st.stocktake_date}
            {st.status === 'closed' ? ` · zamknięty ${st.closed_at?.slice(0, 10) ?? ''}` : ' · w trakcie'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2 print:hidden">
          <Button variant="outline" asChild>
            <Link href="/invoices/warehouse/remanent">
              <ArrowLeft className="mr-1.5 h-4 w-4" /> Remanenty
            </Link>
          </Button>
          <Button variant="outline" onClick={() => window.print()}>
            <Printer className="mr-1.5 h-4 w-4" /> Drukuj / PDF
          </Button>
          <Button variant="outline" onClick={csv}>
            <Download className="mr-1.5 h-4 w-4" /> CSV
          </Button>
          {isOpen && (
            <>
              <Button variant="outline" disabled={!dirty || saving} onClick={() => save()}>
                {saving ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Save className="mr-1.5 h-4 w-4" />}{' '}
                Zapisz spis{dirty ? ` (${dirty})` : ''}
              </Button>
              <Button disabled={saving} onClick={() => setClosing(true)}>
                <Lock className="mr-1.5 h-4 w-4" /> Zamknij remanent
              </Button>
              <Button variant="ghost" title="Usuń remanent" onClick={remove}>
                <Trash2 className="h-4 w-4" />
              </Button>
            </>
          )}
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-4 print:grid-cols-4 print:gap-1">
        {[
          ['Spisano pozycji', `${totals.counted} z ${totals.lines}`],
          ['Wartość wg programu', `${money(totals.expectedValue)} грн`],
          ['Wartość spisu', `${money(totals.countedValue)} грн`],
          ['Różnice', `${totals.differences} poz. · ${money(totals.diffValue)} грн`],
        ].map(([k, v]) => (
          <Card key={k} className="print:border-0 print:shadow-none">
            <CardContent className="p-3 print:p-1">
              <div className="text-xs text-muted-foreground print:text-black">{k}</div>
              <div
                className={cn(
                  'text-lg font-semibold tabular-nums print:text-sm',
                  k === 'Różnice' && totals.diffValue < 0 && 'text-red-600',
                )}
              >
                {v}
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
      <p className="text-xs text-muted-foreground print:hidden">
        Wartości liczone po średniej cenie zakupu z faktur (albo ostatniej, gdy średniej brak). Zamknięcie zapisze
        korekty stanów na dzień {st.stocktake_date} dla pozycji z różnicą.
      </p>

      <div className="flex flex-wrap items-center gap-3 print:hidden">
        <div className="relative min-w-[14rem] flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input className="pl-9" placeholder="Szukaj pozycji…" value={q} onChange={e => setQ(e.target.value)} />
        </div>
        <label className="flex items-center gap-2 text-sm text-muted-foreground">
          <Checkbox checked={onlyDiff} onCheckedChange={v => setOnlyDiff(!!v)} /> Tylko różnice
        </label>
      </div>

      <table className="w-full border-collapse text-sm print:text-[10px]">
        <thead>
          <tr className="border-b text-left text-[11px] uppercase tracking-wide text-muted-foreground print:text-black">
            <th className="w-10 py-2 pr-2">Lp</th>
            <th className="py-2 pr-2">Nazwa</th>
            <th className="w-14 py-2 pr-2">J.m.</th>
            <th className="w-24 py-2 pr-2 text-right">W programie</th>
            <th className="w-28 py-2 pr-2 text-right">Policzono</th>
            <th className="w-20 py-2 pr-2 text-right">Różnica</th>
            <th className="w-24 py-2 pr-2 text-right">Cena</th>
            <th className="w-28 py-2 text-right">Wartość spisu</th>
          </tr>
        </thead>
        {grouped.map(([cat, list]) => (
          <tbody key={cat}>
            <tr>
              <td colSpan={8} className="bg-muted/50 px-1 py-1.5 font-semibold print:bg-transparent">
                {cat}
              </td>
            </tr>
            {list.map(l => {
              lp++
              const d = l.counted == null ? null : Math.round((l.counted - l.expected) * 10000) / 10000
              const bad = l.id in draft && parse(draft[l.id]) === undefined
              return (
                <tr key={l.id} className="border-b align-middle print:break-inside-avoid">
                  <td className="py-1 pr-2 tabular-nums text-muted-foreground print:text-black">{lp}</td>
                  <td className="py-1 pr-2">{l.name}</td>
                  <td className="py-1 pr-2">{l.unit}</td>
                  <td className="py-1 pr-2 text-right tabular-nums">{qty(l.expected)}</td>
                  <td className="py-1 pr-2 text-right">
                    {isOpen ? (
                      <>
                        <Input
                          inputMode="decimal"
                          className={cn(
                            'ml-auto h-8 w-24 text-right tabular-nums print:hidden',
                            bad && 'border-red-500 text-red-600',
                          )}
                          value={
                            l.id in draft ? draft[l.id] : l.counted == null ? '' : String(l.counted).replace('.', ',')
                          }
                          onChange={e => setDraft({ ...draft, [l.id]: e.target.value })}
                        />
                        <span className="hidden tabular-nums print:inline">
                          {l.counted == null ? '…………' : qty(l.counted)}
                        </span>
                      </>
                    ) : (
                      <span className="tabular-nums">{l.counted == null ? '—' : qty(l.counted)}</span>
                    )}
                  </td>
                  <td
                    className={cn(
                      'py-1 pr-2 text-right tabular-nums',
                      d != null && d < 0 && 'text-red-600',
                      d != null && d > 0 && 'text-emerald-700 dark:text-emerald-400',
                    )}
                  >
                    {d == null || d === 0 ? (d === 0 ? '0' : '') : `${d > 0 ? '+' : ''}${qty(d)}`}
                  </td>
                  <td className="py-1 pr-2 text-right tabular-nums">
                    {l.unit_price == null ? '—' : money(l.unit_price)}
                  </td>
                  <td className="py-1 text-right tabular-nums">
                    {l.counted == null ? '' : money(l.counted * (l.unit_price ?? 0))}
                  </td>
                </tr>
              )
            })}
          </tbody>
        ))}
      </table>

      <div className="hidden grid-cols-3 gap-8 pt-12 text-xs print:grid">
        {['Komisja spisowa', 'Osoba materialnie odpowiedzialna', 'Zatwierdził'].map(t => (
          <div key={t} className="border-t border-black pt-1 text-center">
            {t}
          </div>
        ))}
      </div>

      <Dialog open={closing} onOpenChange={setClosing}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Zamknąć remanent?</DialogTitle>
            <DialogDescription>
              Spisano {totals.counted} z {totals.lines} pozycji, różnice w {totals.differences} (
              {money(totals.diffValue)} грн). Dla pozycji z różnicą zapiszę korektę stanu na dzień {st.stocktake_date}.
              Po zamknięciu spisu nie da się już zmienić.
            </DialogDescription>
          </DialogHeader>
          {totals.counted < totals.lines && (
            <label className="flex items-start gap-2 text-sm">
              <Checkbox checked={asZero} onCheckedChange={v => setAsZero(!!v)} className="mt-0.5" />
              <span>
                Niespisane pozycje ({totals.lines - totals.counted}) traktuj jako 0 (nie ma ich w magazynie). Bez
                zaznaczenia ich stan zostaje bez zmian.
              </span>
            </label>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setClosing(false)}>
              Anuluj
            </Button>
            <Button disabled={saving} onClick={close}>
              {saving && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />} Zamknij remanent
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
