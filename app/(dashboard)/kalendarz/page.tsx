'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { CalendarClock, CheckCircle2, Download, Loader2, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Card, CardContent } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import type { Deadline } from '@/lib/tax/deadlines'
import { InfoTip } from '@/components/personal/info-tip'

type Item = Deadline
const KIND: Record<Deadline['kind'], { label: string; cls: string }> = {
  vat: { label: 'ПДВ', cls: 'bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-200' },
  pit: {
    label: 'Єдиний податок / ПДФО',
    cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200',
  },
  cit: { label: 'Податок на прибуток', cls: 'bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-200' },
  zus: { label: 'ЄСВ', cls: 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200' },
  payer: { label: 'Працівники', cls: 'bg-cyan-100 text-cyan-800 dark:bg-cyan-950 dark:text-cyan-200' },
  annual: { label: 'Річні', cls: 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-200' },
  report: { label: 'Sprawozdanie', cls: 'bg-slate-200 text-slate-800 dark:bg-slate-800 dark:text-slate-200' },
}
const WEEKDAYS = ['неділя', 'понеділок', 'вівторок', 'середа', 'четвер', 'п’ятниця', 'субота']
const plus = (n: number) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10)
const dpl = (iso: string) => iso.split('-').reverse().join('.')

export default function DeadlinesCalendarPage() {
  const [from, setFrom] = useState(plus(0))
  const [to, setTo] = useState(plus(45))
  const [items, setItems] = useState<Item[]>([])
  const [loading, setLoading] = useState(false)
  const [q, setQ] = useState('')
  const [kinds, setKinds] = useState<Record<string, boolean>>({})
  const [hideZus, setHideZus] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch(`/api/kalendarz?from=${from}&to=${to}`, { cache: 'no-store' })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Не вдалося завантажити')
      setItems(json.items ?? [])
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [from, to])
  useEffect(() => {
    load()
  }, [load])

  const filtered = useMemo(() => {
    const n = q.trim().toLowerCase()
    const anyKind = Object.values(kinds).some(Boolean)
    return items.filter(
      i =>
        (!n || `${i.company} ${i.code} ${i.label}`.toLowerCase().includes(n)) &&
        (!anyKind || kinds[i.kind]) &&
        (!hideZus || i.kind !== 'zus'),
    )
  }, [items, q, kinds, hideZus])
  const byDate = useMemo(() => {
    const m = new Map<string, Item[]>()
    for (const i of filtered) m.set(i.date, [...(m.get(i.date) ?? []), i])
    return [...m.entries()]
  }, [filtered])
  const today = plus(0)

  return (
    <div className="space-y-4 p-4 md:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold">
            <CalendarClock className="h-6 w-6" /> Календар термінів{' '}
            <InfoTip icon="help" label="Що тут видно?">
              Терміни ПДВ, реєстрації податкових накладних, єдиного податку, військового збору, ПДФО, податку на
              прибуток, ЄСВ і звітів за працівників для всіх ваших клієнтів. Термін, що припадає на суботу або неділю,
              перенесено на понеділок (крім реєстрації податкових накладних).
            </InfoTip>
          </h1>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <Label className="text-xs">Від</Label>
            <Input
              aria-label="Od"
              type="date"
              className="w-40"
              value={from}
              onChange={e => e.target.value && setFrom(e.target.value)}
            />
          </div>
          <div>
            <Label className="text-xs">До</Label>
            <Input
              aria-label="До"
              type="date"
              className="w-40"
              value={to}
              onChange={e => e.target.value && setTo(e.target.value)}
            />
          </div>
          <Button aria-label="Оновити" variant="outline" size="icon" onClick={load} disabled={loading}>
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
          </Button>
          <Button variant="outline" asChild>
            <a href={`/api/kalendarz?from=${from}&to=${to}&format=ics`}>
              <Download className="mr-2 h-4 w-4" /> До календаря (.ics)
            </a>
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Input
          placeholder="Пошук компанії або обов’язку"
          value={q}
          onChange={e => setQ(e.target.value)}
          className="w-64"
        />
        {Object.entries(KIND).map(([k, v]) => (
          <button
            key={k}
            type="button"
            onClick={() => setKinds(s => ({ ...s, [k]: !s[k] }))}
            className={`rounded-full px-3 py-1 text-xs font-medium transition hover:opacity-100 hover:ring-2 hover:ring-primary/40 ${v.cls} ${kinds[k] ? 'ring-2 ring-primary' : 'opacity-80'}`}
          >
            {v.label}
          </button>
        ))}
        <label className="ml-2 flex items-center gap-2 text-sm">
          <Switch checked={hideZus} onCheckedChange={setHideZus} /> сховати ЄСВ
        </label>
      </div>

      <Card>
        <CardContent className="overflow-x-auto p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-36">Термін</TableHead>
                <TableHead>Компанія</TableHead>
                <TableHead>Обов’язок</TableHead>
                <TableHead>Період</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {byDate.map(([date, list]) =>
                list.map((i, idx) => (
                  <TableRow
                    key={`${i.companyId}-${i.code}-${i.label}-${i.period}`}
                    className={date < today ? 'opacity-60' : ''}
                  >
                    {idx === 0 && (
                      <TableCell rowSpan={list.length} className="align-top">
                        <div className={`font-semibold ${date === today ? 'text-red-600' : ''}`}>{dpl(date)}</div>
                        <div className="text-xs text-muted-foreground">
                          {WEEKDAYS[new Date(date + 'T12:00:00Z').getUTCDay()]}
                          {i.nominal !== date ? ` (з ${dpl(i.nominal)})` : ''}
                        </div>
                      </TableCell>
                    )}
                    <TableCell className="font-medium">{i.company}</TableCell>
                    <TableCell>
                      <span className={`mr-2 rounded px-1.5 py-0.5 text-xs font-medium ${KIND[i.kind].cls}`}>
                        {i.code}
                      </span>
                      {i.label}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">{i.period}</TableCell>
                  </TableRow>
                )),
              )}
              {!byDate.length && (
                <TableRow>
                  <TableCell colSpan={4} className="py-8 text-center text-sm text-muted-foreground">
                    {loading ? 'Завантаження…' : 'Немає термінів у цьому періоді.'}
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
      <p className="text-xs text-muted-foreground">
        Терміни рахуємо з даних компанії: форма, система оподаткування, ставка єдиного податку, платник ПДВ і працівники
        в кадрах. Доповніть їх у даних компанії, щоб календар був повним. Якщо група єдиного податку невідома, показуємо
        терміни для 1–2 та 3 групи з приміткою. Перевіряйте важливі дати на сайті ДПС.
      </p>
    </div>
  )
}
