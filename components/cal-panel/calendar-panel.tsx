'use client'

import Link from 'next/link'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Loader2,
  PanelLeftClose,
  PanelRightClose,
  Plus,
  Settings2,
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Switch } from '@/components/ui/switch'
import { useApp } from '@/lib/context'
import { cn } from '@/lib/utils'
import {
  addDays,
  addMonths,
  CAL_SOURCES,
  countByDay,
  DEFAULT_LAYOUT,
  monthGrid,
  moveSection,
  visibleItems,
  weekStart,
  WIDTH_PX,
  type CalItem,
  type CalItemKind,
  type CalLayout,
  type CalSection,
  type CalSource,
} from '@/lib/cal-panel/core'
import { CT } from '@/lib/cal-panel/texts'
import { COUNTRY } from '@/lib/przechowalnia/country'
import { setCalLayout, setCalSheet, useCalPanel } from '@/components/cal-panel/layout-store'
import { AbsencesSection } from '@/components/absences/absences-section'
import { absenceDays, type PlannedAbsence } from '@/lib/absences/core'
import { AT } from '@/lib/absences/texts'

const KIND_DOT: Record<CalItemKind, string> = {
  google: 'bg-sky-500',
  tax: 'bg-amber-500',
  pay_in: 'bg-emerald-500',
  pay_out: 'bg-rose-500',
  reminder: 'bg-violet-500',
}
const KIND_LABEL: Record<CalItemKind, string> = {
  google: CT.kindGoogle,
  tax: CT.kindTax,
  pay_in: CT.kindPayIn,
  pay_out: CT.kindPayOut,
  reminder: CT.kindReminder,
}
const SRC_LABEL: Record<CalSource, string> = {
  google: CT.srcGoogle,
  taxes: CT.srcTaxes,
  payments: CT.srcPayments,
  reminders: CT.srcReminders,
}
const SECTION_LABEL: Record<CalSection, string> = { absences: AT.title, month: CT.sectionMonth, week: CT.sectionWeek }
const dm = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}`

interface Data {
  today: string
  items: CalItem[]
  google: { configured: boolean; connected: boolean; error: string | null }
}

/** Panel kalendarza przy krawędzi ekranu (szerokie ekrany). `side` = która krawędź tego miejsca w układzie strony. */
export function CalendarSideDock({ side }: { side: 'left' | 'right' }) {
  const { layout } = useCalPanel()
  if (layout.side !== side) return null
  if (layout.collapsed)
    return (
      <aside
        className={cn(
          'sticky top-16 hidden h-[calc(100svh-4rem)] w-11 shrink-0 flex-col items-center gap-2 bg-background/60 py-3 xl:flex print:hidden',
          side === 'right' ? 'border-l' : 'border-r',
        )}
      >
        <Button
          variant="ghost"
          size="icon"
          title={CT.expand}
          aria-label={CT.expand}
          onClick={() => setCalLayout(l => ({ ...l, collapsed: false }))}
        >
          <CalendarDays className="h-5 w-5 text-primary" />
        </Button>
      </aside>
    )
  return (
    <aside
      style={{ width: WIDTH_PX[layout.width] }}
      className={cn(
        'sticky top-16 hidden h-[calc(100svh-4rem)] shrink-0 overflow-y-auto bg-background/60 xl:block print:hidden',
        side === 'right' ? 'border-l' : 'border-r',
      )}
    >
      <CalendarPanelBody layout={layout} docked={side} />
    </aside>
  )
}

/** Ten sam panel jako wysuwane okno na węższych ekranach (przycisk kalendarza w nagłówku). */
export function CalendarSheet() {
  const { layout, sheetOpen } = useCalPanel()
  return (
    <Sheet open={sheetOpen} onOpenChange={setCalSheet}>
      <SheetContent
        side={layout.side === 'left' ? 'left' : 'right'}
        className="w-[min(100vw,380px)] overflow-y-auto p-0"
      >
        <SheetHeader className="sr-only">
          <SheetTitle>{CT.title}</SheetTitle>
        </SheetHeader>
        {sheetOpen && <CalendarPanelBody layout={layout} />}
      </SheetContent>
    </Sheet>
  )
}

function CalendarPanelBody({ layout, docked }: { layout: CalLayout; docked?: 'left' | 'right' }) {
  const { activeCompany } = useApp()
  const companyId = activeCompany?.id ?? null
  const [data, setData] = useState<Data | null>(null)
  const [loading, setLoading] = useState(false)
  const [month, setMonth] = useState<string | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [absences, setAbsences] = useState<PlannedAbsence[]>([])

  const today = data?.today ?? new Date().toISOString().slice(0, 10)
  const monthIso = month ?? `${today.slice(0, 7)}-01`
  const grid = useMemo(() => monthGrid(monthIso), [monthIso])
  const sel = selected ?? today
  const wStart = weekStart(sel)
  const wEnd = addDays(wStart, 6)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const q = new URLSearchParams({ from: grid[0], to: grid[41] })
      if (companyId) q.set('company_id', companyId)
      const r = await fetch(`/api/kalendarz-panel?${q}`, { cache: 'no-store' })
      const j = await r.json().catch(() => null)
      if (!r.ok || !j) throw new Error(j?.error || CT.loadError)
      setData({ today: j.today, items: j.items ?? [], google: j.google })
    } catch {
      setData(d => d ?? null)
    } finally {
      setLoading(false)
    }
  }, [grid, companyId])

  // planowane nieobecności firmy (sekcja na górze i pomarańczowe kreski w siatce)
  const loadAbsences = useCallback(async () => {
    if (!companyId) return setAbsences([])
    const q = new URLSearchParams({ company_id: companyId, from: grid[0], to: grid[41] })
    const j = await fetch(`/api/nieobecnosci?${q}`, { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .catch(() => null)
    if (j?.absences) setAbsences(j.absences)
  }, [grid, companyId])

  useEffect(() => {
    load()
  }, [load])
  useEffect(() => {
    loadAbsences()
  }, [loadAbsences])
  // co 5 minut i po powrocie do karty – nowe spotkania z Google i opłacone faktury
  useEffect(() => {
    const t = setInterval(load, 5 * 60000)
    const onVis = () => document.visibilityState === 'visible' && load()
    document.addEventListener('visibilitychange', onVis)
    return () => {
      clearInterval(t)
      document.removeEventListener('visibilitychange', onVis)
    }
  }, [load])

  const items = useMemo(() => visibleItems(data?.items ?? [], layout), [data, layout])
  const perDay = useMemo(() => countByDay(items), [items])
  const weekItems = items.filter(i => i.date >= wStart && i.date <= wEnd)
  const absent = useMemo(() => absenceDays(absences, grid[0], grid[41]), [absences, grid])

  const toggleDone = async (i: CalItem) => {
    const done = !i.done
    setData(d => d && { ...d, items: d.items.map(x => (x.key === i.key ? { ...x, done } : x)) })
    const r = await fetch('/api/kalendarz-panel', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key: i.key, date: i.date, done }),
    }).catch(() => null)
    if (!r?.ok) {
      toast.error(CT.loadError)
      setData(d => d && { ...d, items: d.items.map(x => (x.key === i.key ? { ...x, done: !done } : x)) })
    }
  }

  const sections = layout.order.filter(s => !layout.hidden.includes(s))

  return (
    <div className="flex flex-col gap-4 p-3">
      <div className="flex items-center gap-1">
        <CalendarDays className="h-4 w-4 text-primary" />
        <h2 className="flex-1 text-sm font-semibold">{CT.title}</h2>
        {loading && <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />}
        <LayoutSettings layout={layout} />
        {docked && (
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8"
            title={CT.collapse}
            aria-label={CT.collapse}
            onClick={() => setCalLayout(l => ({ ...l, collapsed: true }))}
          >
            {docked === 'right' ? <PanelRightClose className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
          </Button>
        )}
      </div>

      {sections.map(s =>
        s === 'absences' ? (
          <AbsencesSection
            key="absences"
            monthIso={monthIso}
            today={today}
            absences={absences}
            companyId={companyId}
            onChanged={() => {
              loadAbsences()
              load()
            }}
          />
        ) : s === 'month' ? (
          <MonthGrid
            key="month"
            monthIso={monthIso}
            grid={grid}
            today={today}
            selected={sel}
            weekFrom={wStart}
            weekTo={wEnd}
            perDay={perDay}
            absent={absent}
            onMonth={n => setMonth(addMonths(monthIso, n))}
            onToday={() => {
              setMonth(null)
              setSelected(null)
            }}
            onSelect={d => {
              setSelected(d)
              if (d.slice(0, 7) !== monthIso.slice(0, 7)) setMonth(`${d.slice(0, 7)}-01`)
            }}
          />
        ) : (
          <WeekTasks
            key="week"
            title={wStart === weekStart(today) ? CT.weekThis : CT.weekTitle(dm(wStart), dm(wEnd))}
            from={wStart}
            today={today}
            selected={sel}
            items={weekItems}
            loading={loading && !data}
            companyId={companyId}
            onToggle={toggleDone}
            onAdded={load}
          />
        ),
      )}

      {layout.sources.google && data?.google?.configured && (!data.google.connected || data.google.error) && (
        <Link
          href="/integrations/kalendarz-google"
          className="text-xs font-medium text-primary underline-offset-2 hover:underline"
        >
          {data.google.connected ? CT.googleError : CT.googleConnect}
        </Link>
      )}
    </div>
  )
}

function MonthGrid(p: {
  monthIso: string
  grid: string[]
  today: string
  selected: string
  weekFrom: string
  weekTo: string
  perDay: Map<string, { open: number; kinds: Set<CalItemKind> }>
  absent: Map<string, string[]>
  onMonth: (n: -1 | 1) => void
  onToday: () => void
  onSelect: (d: string) => void
}) {
  const locale = COUNTRY.locale
  const title = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(`${p.monthIso}T00:00:00Z`),
  )
  return (
    <section>
      <div className="mb-1 flex items-center gap-1">
        <span className="flex-1 text-sm font-medium capitalize">{title}</span>
        <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={p.onToday}>
          {CT.today}
        </Button>
        <Button variant="ghost" size="icon" className="h-7 w-7" aria-label={CT.prevMonth} onClick={() => p.onMonth(-1)}>
          <ChevronLeft className="h-4 w-4" />
        </Button>
        <Button variant="ghost" size="icon" className="h-7 w-7" aria-label={CT.nextMonth} onClick={() => p.onMonth(1)}>
          <ChevronRight className="h-4 w-4" />
        </Button>
      </div>
      <div className="grid grid-cols-7 gap-0.5 text-center text-[11px] text-muted-foreground">
        {CT.weekdays.map(w => (
          <div key={w} className="py-1 font-medium">
            {w}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-0.5">
        {p.grid.map(d => {
          const info = p.perDay.get(d)
          const inMonth = d.slice(0, 7) === p.monthIso.slice(0, 7)
          const inWeek = d >= p.weekFrom && d <= p.weekTo
          const away = p.absent.get(d)
          return (
            <button
              key={d}
              type="button"
              onClick={() => p.onSelect(d)}
              title={away ? `${AT.bannerTitle}: ${away.join(', ')}` : undefined}
              className={cn(
                'flex h-10 flex-col items-center justify-center rounded-md text-xs transition-colors hover:bg-muted',
                away && 'border-b-2 border-orange-400',
                !inMonth && 'text-muted-foreground/50',
                inWeek && 'bg-primary/5',
                d === p.today && 'font-bold text-primary ring-1 ring-primary/40',
                d === p.selected && 'bg-primary text-primary-foreground hover:bg-primary/90',
              )}
            >
              <span>{Number(d.slice(8, 10))}</span>
              <span className="mt-0.5 flex h-1.5 gap-0.5">
                {info &&
                  [...info.kinds]
                    .slice(0, 3)
                    .map(k => (
                      <span
                        key={k}
                        className={cn('h-1.5 w-1.5 rounded-full', KIND_DOT[k], info.open === 0 && 'opacity-40')}
                      />
                    ))}
              </span>
            </button>
          )
        })}
      </div>
    </section>
  )
}

function WeekTasks(p: {
  title: string
  from: string
  today: string
  selected: string
  items: CalItem[]
  loading: boolean
  companyId: string | null
  onToggle: (i: CalItem) => void
  onAdded: () => void
}) {
  const locale = COUNTRY.locale
  const [adding, setAdding] = useState(false)
  const [text, setText] = useState('')
  const [date, setDate] = useState(p.selected)
  const [time, setTime] = useState('')
  const [saving, setSaving] = useState(false)
  useEffect(() => setDate(p.selected), [p.selected])

  const days = Array.from({ length: 7 }, (_, i) => addDays(p.from, i)).filter(d => p.items.some(i => i.date === d))
  const dayLabel = (d: string) =>
    new Intl.DateTimeFormat(locale, { weekday: 'short', day: '2-digit', month: '2-digit', timeZone: 'UTC' }).format(
      new Date(`${d}T00:00:00Z`),
    )

  const save = async () => {
    if (!text.trim()) return
    setSaving(true)
    try {
      const r = await fetch('/api/kalendarz-panel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ company_id: p.companyId, text, date, time: time || null }),
      })
      const j = await r.json().catch(() => null)
      if (!r.ok) throw new Error(j?.error || CT.loadError)
      toast.success(CT.added)
      setText('')
      setTime('')
      setAdding(false)
      p.onAdded()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <section>
      <div className="mb-2 flex items-center gap-1">
        <h3 className="flex-1 text-sm font-medium">{p.title}</h3>
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7"
          title={CT.addTask}
          aria-label={CT.addTask}
          onClick={() => setAdding(a => !a)}
        >
          <Plus className="h-4 w-4" />
        </Button>
      </div>
      {adding && (
        <div className="mb-3 space-y-2 rounded-lg border bg-card p-2">
          <Input
            autoFocus
            value={text}
            maxLength={300}
            placeholder={CT.addPlaceholder}
            onChange={e => setText(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && save()}
            className="h-8 text-sm"
          />
          <div className="flex gap-2">
            <Input type="date" value={date} onChange={e => setDate(e.target.value)} className="h-8 text-xs" />
            <Input type="time" value={time} onChange={e => setTime(e.target.value)} className="h-8 w-24 text-xs" />
          </div>
          <div className="flex justify-end gap-1">
            <Button variant="ghost" size="sm" className="h-7" onClick={() => setAdding(false)}>
              {CT.addCancel}
            </Button>
            <Button size="sm" className="h-7" disabled={saving || !text.trim()} onClick={save}>
              {saving && <Loader2 className="mr-1 h-3 w-3 animate-spin" />}
              {CT.addSave}
            </Button>
          </div>
        </div>
      )}
      {p.loading ? (
        <p className="text-xs text-muted-foreground">{CT.loading}</p>
      ) : !days.length ? (
        <p className="text-xs text-muted-foreground">{CT.nothing}</p>
      ) : (
        <div className="space-y-3">
          {days.map(d => (
            <div key={d}>
              <div
                className={cn(
                  'mb-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground',
                  d === p.today && 'text-primary',
                  d === p.selected && 'underline underline-offset-4',
                )}
              >
                {d === p.today ? `${CT.today} · ` : ''}
                {dayLabel(d)}
              </div>
              <ul className="space-y-1">
                {p.items
                  .filter(i => i.date === d)
                  .map(i => (
                    <TaskRow key={i.key} item={i} onToggle={() => p.onToggle(i)} />
                  ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}

function TaskRow({ item: i, onToggle }: { item: CalItem; onToggle: () => void }) {
  const body = (
    <>
      <span className={cn('block truncate text-sm leading-tight', i.done && 'text-muted-foreground line-through')}>
        {i.time && <span className="mr-1 tabular-nums text-muted-foreground">{i.time}</span>}
        {i.title}
        {i.external && <ExternalLink className="ml-1 inline h-3 w-3 text-muted-foreground" />}
      </span>
      {i.sub && <span className="block truncate text-[11px] text-muted-foreground">{i.sub}</span>}
    </>
  )
  return (
    <li className="group flex items-start gap-2 rounded-md px-1 py-1 hover:bg-muted/60">
      <Checkbox
        checked={i.done}
        onCheckedChange={onToggle}
        className="mt-0.5"
        aria-label={i.done ? CT.markUndone : CT.markDone}
        title={i.done ? CT.markUndone : CT.markDone}
      />
      <span className={cn('mt-1.5 h-2 w-2 shrink-0 rounded-full', KIND_DOT[i.kind])} title={KIND_LABEL[i.kind]} />
      <div className="min-w-0 flex-1">
        {i.href ? (
          i.external ? (
            <a href={i.href} target="_blank" rel="noopener noreferrer" className="block hover:underline">
              {body}
            </a>
          ) : (
            <Link href={i.href} className="block hover:underline">
              {body}
            </Link>
          )
        ) : (
          body
        )}
      </div>
    </li>
  )
}

function LayoutSettings({ layout }: { layout: CalLayout }) {
  const set = (patch: Partial<CalLayout>) => setCalLayout(l => ({ ...l, ...patch }))
  const choice = <T extends string>(value: T, current: T, label: string, onPick: (v: T) => void) => (
    <Button
      key={value}
      size="sm"
      variant={value === current ? 'default' : 'outline'}
      className="h-7 flex-1 px-2 text-xs"
      onClick={() => onPick(value)}
    >
      {label}
    </Button>
  )
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" className="h-8 w-8" title={CT.settings} aria-label={CT.settings}>
          <Settings2 className="h-4 w-4" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 space-y-4 text-sm">
        <div>
          <div className="mb-1.5 text-xs font-semibold text-muted-foreground">{CT.sSide}</div>
          <div className="flex gap-1">
            {choice('right', layout.side, CT.sideRight, v => set({ side: v, collapsed: false }))}
            {choice('left', layout.side, CT.sideLeft, v => set({ side: v, collapsed: false }))}
            {choice('hidden', layout.side, CT.sideHidden, v => {
              set({ side: v })
              toast(CT.hiddenInfo)
            })}
          </div>
        </div>
        <div>
          <div className="mb-1.5 text-xs font-semibold text-muted-foreground">{CT.sWidth}</div>
          <div className="flex gap-1">
            {choice('narrow', layout.width, CT.widthNarrow, v => set({ width: v }))}
            {choice('normal', layout.width, CT.widthNormal, v => set({ width: v }))}
            {choice('wide', layout.width, CT.widthWide, v => set({ width: v }))}
          </div>
        </div>
        <div>
          <div className="mb-1.5 text-xs font-semibold text-muted-foreground">{CT.sSections}</div>
          <ul className="space-y-1">
            {layout.order.map((s, idx) => {
              const shown = !layout.hidden.includes(s)
              return (
                <li key={s} className="flex items-center gap-2">
                  <Switch
                    checked={shown}
                    disabled={shown && layout.order.length - layout.hidden.length <= 1}
                    onCheckedChange={v =>
                      set({ hidden: v ? layout.hidden.filter(h => h !== s) : [...layout.hidden, s] })
                    }
                  />
                  <span className="flex-1">{SECTION_LABEL[s]}</span>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-6 w-6"
                    disabled={idx === 0}
                    aria-label={CT.moveUp}
                    title={CT.moveUp}
                    onClick={() => setCalLayout(l => moveSection(l, s, -1))}
                  >
                    <ArrowUp className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-6 w-6"
                    disabled={idx === layout.order.length - 1}
                    aria-label={CT.moveDown}
                    title={CT.moveDown}
                    onClick={() => setCalLayout(l => moveSection(l, s, 1))}
                  >
                    <ArrowDown className="h-3.5 w-3.5" />
                  </Button>
                </li>
              )
            })}
          </ul>
        </div>
        <div>
          <div className="mb-1.5 text-xs font-semibold text-muted-foreground">{CT.sSources}</div>
          <ul className="space-y-1.5">
            {CAL_SOURCES.map(s => (
              <li key={s} className="flex items-center gap-2">
                <Switch
                  checked={layout.sources[s]}
                  onCheckedChange={v => set({ sources: { ...layout.sources, [s]: v } })}
                />
                <span>{SRC_LABEL[s]}</span>
              </li>
            ))}
            <li className="flex items-center gap-2">
              <Switch checked={layout.showDone} onCheckedChange={v => set({ showDone: v })} />
              <span>{CT.showDone}</span>
            </li>
          </ul>
        </div>
        <Button variant="outline" size="sm" className="w-full" onClick={() => setCalLayout(DEFAULT_LAYOUT)}>
          {CT.reset}
        </Button>
      </PopoverContent>
    </Popover>
  )
}
