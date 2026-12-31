'use client'

import { useLoadTicket } from '@/lib/use-current-load'
import Link from 'next/link'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Columns2,
  ExternalLink,
  Layers,
  Loader2,
  PanelLeftClose,
  Pencil,
  PanelRightClose,
  Pin,
  PinOff,
  Plus,
  Settings2,
  Trash2,
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Slider } from '@/components/ui/slider'
import { Switch } from '@/components/ui/switch'
import { useApp } from '@/lib/context'
import { cn } from '@/lib/utils'
import {
  addDays,
  addMonths,
  CALENDAR_CHANGED,
  CAL_SOURCES,
  countByDay,
  DEFAULT_LAYOUT,
  monthGrid,
  moveSection,
  OPACITY_MAX,
  OPACITY_MIN,
  spanLength,
  visibleItems,
  weekStart,
  WIDTH_PX,
  type CalItem,
  type CalItemKind,
  type CalLayout,
  type CalSection,
  type CalSource,
} from '@/lib/cal-panel/core'
import { useFeature } from '@/lib/feature-flags/client'
import { CT } from '@/lib/cal-panel/texts'
import { COUNTRY } from '@/lib/przechowalnia/country'
import { setCalLayout, setCalSheet, startCalPanelQuiet, useCalPanel } from '@/components/cal-panel/layout-store'
import { AbsencesSection } from '@/components/absences/absences-section'
import { absenceDays, type PlannedAbsence } from '@/lib/absences/core'
import { AT } from '@/lib/absences/texts'
import { todayInCountry } from '@/lib/today'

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
  const workspaceV2 = useFeature('workspace_v2').on
  useEffect(() => {
    if (workspaceV2) startCalPanelQuiet()
  }, [workspaceV2])
  if (layout.side !== side) return null
  if (layout.mode === 'overlay') return <CalendarOverlay side={side} layout={layout} />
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
        'sticky top-16 hidden h-[calc(100svh-4rem)] shrink-0 overflow-y-auto overflow-x-hidden bg-background xl:block print:hidden',
        side === 'right' ? 'border-l' : 'border-r',
      )}
    >
      <CalendarPanelBody layout={layout} docked={side} />
    </aside>
  )
}

/** Elementy poza panelem, których kliknięcie nie chowa podglądu (okienka, listy, ikona kalendarza w nagłówku, komunikaty). */
const KEEP_OPEN_SELECTOR =
  '[data-radix-popper-content-wrapper],[role="dialog"],[role="alertdialog"],[data-cal-toggle],[data-sonner-toaster]'

/**
 * Panel „na wierzchu”: leży nad treścią strony (wrapper ma zerową szerokość, więc układ strony się nie przesuwa),
 * tło półprzezroczyste wg „Krycie tła”. Nieprzypięty chowa się po kliknięciu w stronę albo Esc; przycisk obok pinezki zagnieżdża go obok strony.
 */
function CalendarOverlay({ side, layout }: { side: 'left' | 'right'; layout: CalLayout }) {
  const ref = useRef<HTMLElement>(null)
  const width = WIDTH_PX[layout.width]
  const { quiet } = useCalPanel()
  const open = !layout.collapsed && !(quiet && !layout.pinned)

  useEffect(() => {
    if (!open || layout.pinned) return
    const close = () => setCalLayout(l => ({ ...l, collapsed: true }))
    const onDown = (e: PointerEvent) => {
      const t = e.target as Element | null
      if (!t || ref.current?.contains(t) || t.closest?.(KEEP_OPEN_SELECTOR)) return
      close()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('[data-radix-popper-content-wrapper],[role="dialog"]')) close()
    }
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open, layout.pinned])

  return (
    <div className="relative z-30 hidden w-0 shrink-0 xl:block print:hidden">
      {open ? (
        <aside
          ref={ref}
          style={{
            width,
            marginLeft: side === 'right' ? -width : 0,
            // oklab, nie oklch: mieszanie z transparent w oklch gubi odcień i tło robi się różowawe
            background: `color-mix(in oklab, var(--background) ${layout.opacity}%, transparent)`,
          }}
          className={cn(
            'sticky top-16 h-[calc(100svh-4rem)] overflow-y-auto overflow-x-hidden shadow-2xl',
            side === 'right' ? 'border-l' : 'border-r',
          )}
        >
          <CalendarPanelBody layout={layout} docked={side} overlay />
        </aside>
      ) : (
        <div
          style={{ marginLeft: side === 'right' ? -44 : 0 }}
          className={cn(
            'sticky top-20 mt-4 flex w-11 justify-center rounded-md border bg-background/90 py-1 shadow-md',
            side === 'right' ? 'rounded-r-none border-r-0' : 'rounded-l-none border-l-0',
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
        </div>
      )}
    </div>
  )
}

/** Ten sam panel jako wysuwane okno na węższych ekranach (przycisk kalendarza w nagłówku). */
export function CalendarSheet() {
  const { layout, sheetOpen } = useCalPanel()
  return (
    <Sheet open={sheetOpen} onOpenChange={setCalSheet}>
      <SheetContent
        side={layout.side === 'left' ? 'left' : 'right'}
        className="w-[min(100vw,380px)] overflow-y-auto overflow-x-hidden p-0"
      >
        <SheetHeader className="sr-only">
          <SheetTitle>{CT.title}</SheetTitle>
        </SheetHeader>
        {sheetOpen && <CalendarPanelBody layout={layout} inSheet />}
      </SheetContent>
    </Sheet>
  )
}

function CalendarPanelBody({
  layout,
  docked,
  overlay,
  inSheet,
}: {
  layout: CalLayout
  docked?: 'left' | 'right'
  overlay?: boolean
  /** W wysuwanym oknie (telefon): miejsce na krzyżyk zamykania w prawym górnym rogu. */
  inSheet?: boolean
}) {
  const { activeCompany } = useApp()
  const companyId = activeCompany?.id ?? null
  const [data, setData] = useState<Data | null>(null)
  const [loading, setLoading] = useState(false)
  const [month, setMonth] = useState<string | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [absences, setAbsences] = useState<PlannedAbsence[]>([])

  const today = data?.today ?? todayInCountry()
  const monthIso = month ?? `${today.slice(0, 7)}-01`
  const grid = useMemo(() => monthGrid(monthIso), [monthIso])
  const sel = selected ?? today
  const wStart = weekStart(sel)
  const wEnd = addDays(wStart, 6)

  const loadKey = `${companyId}|${grid[0]}`
  const ticket = useLoadTicket(loadKey)
  const absTicket = useLoadTicket(loadKey)
  const load = useCallback(async () => {
    const isCurrent = ticket(loadKey)
    setLoading(true)
    try {
      const q = new URLSearchParams({ from: grid[0], to: grid[41] })
      if (companyId) q.set('company_id', companyId)
      const r = await fetch(`/api/kalendarz-panel?${q}`, { cache: 'no-store' })
      const j = await r.json().catch(() => null)
      if (!isCurrent()) return
      if (!r.ok || !j) throw new Error(j?.error || CT.loadError)
      setData({ today: j.today, items: j.items ?? [], google: j.google })
    } catch {
      setData(d => d ?? null)
    } finally {
      if (isCurrent()) setLoading(false)
    }
  }, [grid, companyId, loadKey, ticket])

  // planowane nieobecności firmy (sekcja na górze i pomarańczowe kreski w siatce)
  const loadAbsences = useCallback(async () => {
    if (!companyId) return setAbsences([])
    const isCurrent = absTicket(loadKey)
    const q = new URLSearchParams({ company_id: companyId, from: grid[0], to: grid[41] })
    const j = await fetch(`/api/nieobecnosci?${q}`, { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .catch(() => null)
    if (j?.absences && isCurrent()) setAbsences(j.absences)
  }, [grid, companyId, loadKey, absTicket])

  useEffect(() => {
    load()
  }, [load])
  useEffect(() => {
    loadAbsences()
  }, [loadAbsences])
  // co 5 minut i po powrocie do karty – nowe spotkania z Google i opłacone faktury
  useEffect(() => {
    const t = setInterval(() => document.visibilityState === 'visible' && load(), 5 * 60000)
    const onVis = () => document.visibilityState === 'visible' && load()
    const onChanged = () => load()
    document.addEventListener('visibilitychange', onVis)
    window.addEventListener(CALENDAR_CHANGED, onChanged)
    return () => {
      clearInterval(t)
      document.removeEventListener('visibilitychange', onVis)
      window.removeEventListener(CALENDAR_CHANGED, onChanged)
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
    <div className="flex min-w-0 flex-col gap-4 p-3">
      <div className={cn('flex items-center gap-1', inSheet && 'pr-9')}>
        <CalendarDays className="h-4 w-4 text-primary" />
        <h2 className="flex-1 text-sm font-semibold">{CT.title}</h2>
        {loading && <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />}
        {overlay && (
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8"
            title={layout.pinned ? CT.unpin : CT.pin}
            aria-label={layout.pinned ? CT.unpin : CT.pin}
            aria-pressed={layout.pinned}
            onClick={() => setCalLayout(l => ({ ...l, pinned: !l.pinned }))}
          >
            {layout.pinned ? <Pin className="h-4 w-4 fill-current text-primary" /> : <PinOff className="h-4 w-4" />}
          </Button>
        )}
        {docked && (
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8"
            title={overlay ? CT.nest : CT.unnest}
            aria-label={overlay ? CT.nest : CT.unnest}
            aria-pressed={!overlay}
            onClick={() =>
              setCalLayout(l => ({ ...l, mode: l.mode === 'overlay' ? 'dock' : 'overlay', collapsed: false }))
            }
          >
            {overlay ? <Columns2 className="h-4 w-4" /> : <Layers className="h-4 w-4 text-primary" />}
          </Button>
        )}
        <LayoutSettings layout={layout} docked={docked} />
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
                !inMonth && 'text-muted-foreground',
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

interface EventDraft {
  text: string
  date: string
  time: string
  end: string
}

/** Formularz własnego zadania/wydarzenia: „Dodaj” i „Zmień” (z „Usuń”). */
function EventForm(p: {
  initial: EventDraft
  submitLabel: string
  onSubmit: (d: EventDraft) => Promise<boolean>
  onCancel: () => void
  onDelete?: () => Promise<void>
}) {
  const [d, setD] = useState<EventDraft>(p.initial)
  const [multi, setMulti] = useState(!!p.initial.end && p.initial.end > p.initial.date)
  const [saving, setSaving] = useState(false)
  const [confirmDel, setConfirmDel] = useState(false)
  const set = (patch: Partial<EventDraft>) => setD(x => ({ ...x, ...patch }))
  const endBad = multi && !!d.end && d.end < d.date

  const submit = async () => {
    if (!d.text.trim() || endBad) return
    setSaving(true)
    await p.onSubmit({ ...d, end: multi ? d.end : '' })
    setSaving(false)
  }

  return (
    <div className="mb-3 space-y-2 rounded-lg border bg-card p-2">
      <Input
        autoFocus
        value={d.text}
        maxLength={300}
        placeholder={CT.addPlaceholder}
        onChange={e => set({ text: e.target.value })}
        onKeyDown={e => e.key === 'Enter' && submit()}
        className="h-8 md:text-sm"
      />
      <div className="flex items-end gap-2">
        <label className="min-w-0 flex-1 text-[11px] text-muted-foreground">
          {multi ? CT.fFrom : CT.fDate}
          <Input
            type="date"
            value={d.date}
            onChange={e => {
              const v = e.target.value
              // przesunięcie początku przesuwa też koniec (ta sama długość)
              if (multi && d.end && v && d.date) {
                const len = spanLength(d.date, d.end)
                set({ date: v, end: addDays(v, len - 1) })
              } else set({ date: v })
            }}
            className="h-8 min-w-0 md:text-xs"
          />
        </label>
        {multi ? (
          <label className="min-w-0 flex-1 text-[11px] text-muted-foreground">
            {CT.fTo}
            <Input
              type="date"
              value={d.end}
              min={d.date}
              onChange={e => set({ end: e.target.value })}
              className={cn('h-8 min-w-0 md:text-xs', endBad && 'border-destructive')}
            />
          </label>
        ) : (
          <label className="w-24 min-w-0 shrink-0 text-[11px] text-muted-foreground">
            {CT.fTime}
            <Input
              type="time"
              value={d.time}
              onChange={e => set({ time: e.target.value })}
              className="h-8 min-w-0 md:text-xs"
            />
          </label>
        )}
      </div>
      <label className="flex items-center gap-2 text-xs">
        <Checkbox
          checked={multi}
          onCheckedChange={v => {
            const on = v === true
            setMulti(on)
            if (on && (!d.end || d.end <= d.date)) set({ end: addDays(d.date, 1), time: '' })
          }}
        />
        {CT.fMultiDay}
        {multi && <span className="text-muted-foreground">· {CT.fMultiDayHint}</span>}
      </label>
      {endBad && <p className="text-[11px] text-destructive">{CT.endBeforeStart}</p>}
      <div className="flex items-center justify-end gap-1">
        {p.onDelete &&
          (confirmDel ? (
            <Button
              variant="destructive"
              size="sm"
              className="mr-auto h-7"
              disabled={saving}
              onClick={async () => {
                setSaving(true)
                await p.onDelete!()
                setSaving(false)
              }}
            >
              {CT.removeConfirm}
            </Button>
          ) : (
            <Button
              variant="ghost"
              size="sm"
              className="mr-auto h-7 text-destructive hover:text-destructive"
              onClick={() => setConfirmDel(true)}
            >
              <Trash2 className="mr-1 h-3.5 w-3.5" />
              {CT.remove}
            </Button>
          ))}
        <Button variant="ghost" size="sm" className="h-7" onClick={p.onCancel}>
          {CT.addCancel}
        </Button>
        <Button size="sm" className="h-7" disabled={saving || !d.text.trim() || endBad} onClick={submit}>
          {saving && <Loader2 className="mr-1 h-3 w-3 animate-spin" />}
          {p.submitLabel}
        </Button>
      </div>
    </div>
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
  // klucz edytowanej pozycji + dzień, w którym kliknięto (wydarzenie na kilka dni jest w kilku dniach)
  const [editing, setEditing] = useState<{ key: string; day: string } | null>(null)

  const days = Array.from({ length: 7 }, (_, i) => addDays(p.from, i)).filter(d => p.items.some(i => i.date === d))
  const dayLabel = (d: string) =>
    new Intl.DateTimeFormat(locale, { weekday: 'short', day: '2-digit', month: '2-digit', timeZone: 'UTC' }).format(
      new Date(`${d}T00:00:00Z`),
    )

  const send = async (method: 'POST' | 'PATCH' | 'DELETE', body?: Record<string, unknown>, id?: string) => {
    try {
      const r = await fetch(`/api/kalendarz-panel${id ? `?id=${encodeURIComponent(id)}` : ''}`, {
        method,
        headers: body ? { 'Content-Type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      })
      const j = await r.json().catch(() => null)
      if (!r.ok) throw new Error(j?.error || CT.loadError)
      return true
    } catch (e) {
      toast.error((e as Error).message)
      return false
    }
  }
  const fields = (d: EventDraft) => ({
    text: d.text,
    date: d.date,
    time: d.end ? null : d.time || null,
    end_date: d.end || null,
  })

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
          onClick={() => {
            setEditing(null)
            setAdding(a => !a)
          }}
        >
          <Plus className="h-4 w-4" />
        </Button>
      </div>
      {adding && (
        <EventForm
          key={p.selected}
          initial={{ text: '', date: p.selected, time: '', end: '' }}
          submitLabel={CT.addSave}
          onCancel={() => setAdding(false)}
          onSubmit={async d => {
            const ok = await send('POST', { company_id: p.companyId, ...fields(d) })
            if (ok) {
              toast.success(CT.added)
              setAdding(false)
              p.onAdded()
            }
            return ok
          }}
        />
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
                  .map(i =>
                    editing && editing.key === i.key && editing.day === d && i.id ? (
                      <li key={i.key}>
                        <EventForm
                          initial={{
                            text: i.title,
                            date: i.start ?? i.date,
                            time: i.allDay ? '' : (i.start ?? i.date) === i.date ? (i.time ?? '') : '',
                            end: i.end ?? '',
                          }}
                          submitLabel={CT.editSave}
                          onCancel={() => setEditing(null)}
                          onSubmit={async f => {
                            const ok = await send('PATCH', { id: i.id, ...fields(f) })
                            if (ok) {
                              toast.success(CT.saved)
                              setEditing(null)
                              p.onAdded()
                            }
                            return ok
                          }}
                          onDelete={async () => {
                            if (await send('DELETE', undefined, i.id!)) {
                              toast.success(CT.removed)
                              setEditing(null)
                              p.onAdded()
                            }
                          }}
                        />
                      </li>
                    ) : (
                      <TaskRow
                        key={i.key}
                        item={i}
                        onToggle={() => p.onToggle(i)}
                        onEdit={
                          i.id
                            ? () => {
                                setAdding(false)
                                setEditing({ key: i.key, day: d })
                              }
                            : undefined
                        }
                      />
                    ),
                  )}
              </ul>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}

function TaskRow({ item: i, onToggle, onEdit }: { item: CalItem; onToggle: () => void; onEdit?: () => void }) {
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
            <a
              href={i.href}
              target="_blank"
              rel="noopener noreferrer"
              className="block hover:underline"
              title={i.kind === 'google' ? CT.googleEdit : undefined}
            >
              {body}
            </a>
          ) : (
            <Link href={i.href} className="block hover:underline">
              {body}
            </Link>
          )
        ) : onEdit ? (
          <button type="button" className="block w-full text-left hover:underline" title={CT.edit} onClick={onEdit}>
            {body}
          </button>
        ) : (
          body
        )}
      </div>
      {onEdit && (
        <Button
          variant="ghost"
          size="icon"
          className="h-6 w-6 shrink-0 text-muted-foreground"
          title={CT.edit}
          aria-label={CT.edit}
          onClick={onEdit}
        >
          <Pencil className="h-3.5 w-3.5" />
        </Button>
      )}
    </li>
  )
}

/** Prostokąt panelu na wysokości przycisku ustawień: punkt zaczepienia okna obok panelu. */
function panelAnchorRect(button: HTMLElement | null): DOMRect {
  const b = button?.getBoundingClientRect() ?? new DOMRect()
  const panel = button?.closest('aside')?.getBoundingClientRect()
  return panel ? new DOMRect(panel.x, b.y, panel.width, b.height) : b
}

function LayoutSettings({ layout, docked }: { layout: CalLayout; docked?: 'left' | 'right' }) {
  const triggerRef = useRef<HTMLButtonElement>(null)
  // Okno ustawień staje obok panelu, nie na nim – zmianę krycia i sekcji widać od razu
  const panelRef = useRef({ getBoundingClientRect: () => panelAnchorRect(triggerRef.current) })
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
        <Button
          ref={triggerRef}
          variant="ghost"
          size="icon"
          className="h-8 w-8"
          title={CT.settings}
          aria-label={CT.settings}
        >
          <Settings2 className="h-4 w-4" />
        </Button>
      </PopoverTrigger>
      {docked && <PopoverAnchor virtualRef={panelRef} />}
      <PopoverContent
        align={docked ? 'start' : 'end'}
        side={docked === 'right' ? 'left' : docked === 'left' ? 'right' : 'bottom'}
        className="max-h-(--radix-popover-content-available-height) w-72 space-y-4 overflow-y-auto text-sm"
      >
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
          <div className="mb-1.5 text-xs font-semibold text-muted-foreground">{CT.sMode}</div>
          <div className="flex gap-1">
            {choice('overlay', layout.mode, CT.modeOverlay, v => set({ mode: v }))}
            {choice('dock', layout.mode, CT.modeDock, v => set({ mode: v }))}
          </div>
          <p className="mt-1 text-[11px] text-muted-foreground">
            {layout.mode === 'overlay' ? CT.modeOverlayHint : CT.modeDockHint}
          </p>
          {layout.mode === 'overlay' && (
            <div className="mt-2 space-y-2">
              <div className="flex items-center gap-2">
                <span className="w-20 shrink-0 text-xs">{CT.sOpacity}</span>
                <Slider
                  min={OPACITY_MIN}
                  max={OPACITY_MAX}
                  step={5}
                  value={[layout.opacity]}
                  onValueChange={([v]) => set({ opacity: v })}
                  aria-label={CT.sOpacity}
                />
                <span className="w-9 text-right text-xs tabular-nums">{layout.opacity}%</span>
              </div>
              <p className="text-[11px] text-muted-foreground">{CT.sOpacityHint}</p>
              <label className="flex items-center gap-2">
                <Switch checked={layout.pinned} onCheckedChange={v => set({ pinned: v })} />
                <span className="text-xs">{CT.pinnedLabel}</span>
              </label>
            </div>
          )}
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
