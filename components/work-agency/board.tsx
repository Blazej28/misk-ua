'use client'

import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowRightLeft, UserPlus } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { Input } from '@/components/ui/input'
import { fmtDate } from '@/components/historia-pojazdow/ui'
import { PlacementForm } from '@/components/work-agency/placement-form'
import { selectCls } from '@/components/zlecenia/ui'
import type { Shared } from '@/components/work-agency/ui'
import { matchesQuery } from '@/lib/vehicle-history/core'
import { board, workerName, type BoardRow, type BoardState, type Placement } from '@/lib/work-agency/core'
import { agencyProjects, byProject, orderLabel } from '@/lib/work-agency/projects'

const STATE: Record<BoardState, { label: string; cls: string }> = {
  working: { label: 'pracuje', cls: 'bg-emerald-100 text-emerald-900' },
  planned: { label: 'zacznie wkrótce', cls: 'bg-sky-100 text-sky-900' },
  ready: { label: 'gotowy do pracy', cls: 'bg-violet-100 text-violet-900' },
  not_ready: { label: 'brakuje dokumentów', cls: 'bg-amber-100 text-amber-900' },
}
const COLORS = [
  'bg-sky-200 text-sky-950',
  'bg-emerald-200 text-emerald-950',
  'bg-violet-200 text-violet-950',
  'bg-amber-200 text-amber-950',
  'bg-rose-200 text-rose-950',
  'bg-teal-200 text-teal-950',
  'bg-indigo-200 text-indigo-950',
  'bg-lime-200 text-lime-950',
]
const FILTERS = [
  ['all', 'Wszyscy'],
  ['working', 'Pracują'],
  ['soon', 'Kończą w 14 dni'],
  ['ready', 'Wolni i gotowi'],
  ['not_ready', 'Brakuje dokumentów'],
] as const
type Filter = (typeof FILTERS)[number][0]
const fits = (r: BoardRow, f: Filter) =>
  f === 'all' || (f === 'soon' ? r.soon : f === 'not_ready' ? r.missing.length > 0 : r.state === f)

/** Sąsiednie tygodnie w tym samym miejscu jako jeden pasek. */
function runs(weeks: (Placement | null)[]) {
  const out: { p: Placement | null; span: number }[] = []
  for (const p of weeks) {
    const last = out.at(-1)
    if (last && last.p?.order_id === p?.order_id) last.span++
    else out.push({ p, span: 1 })
  }
  return out
}

/** Tablica „Gdzie kto pracuje”: osoby i kolejne tygodnie, wolni ludzie i wolne miejsca. */
export function AgencyBoard(props: Shared) {
  const { d, today } = props
  const [filter, setFilter] = useState<Filter>('all')
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState('')
  const [project, setProject] = useState('')
  const formRef = useRef<HTMLDivElement>(null)
  // Okno skierowania jest nad tablicą: przy długiej liście przewijamy do niego
  useEffect(() => {
    if (open) formRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [open])
  const b = useMemo(() => board(d, today), [d, today])
  // Jeden projekt = jeden kolor; praca bez projektu ma kolor firmy
  const color = useMemo(() => {
    const keys = [...new Set(d.orders.map(o => o.project_id ?? o.client_name))]
    return new Map(d.orders.map(o => [o.id, COLORS[keys.indexOf(o.project_id ?? o.client_name) % COLORS.length]]))
  }, [d.orders])
  const projects = agencyProjects(d)
  if (!b.rows.length)
    return (
      <EmptyState
        title="Nie ma jeszcze kogo pokazać"
        hint="Zatrudnij kandydata w zakładce „Kandydaci” albo przy zamówieniu kliknij „Skieruj pracownika”. Tu zobaczysz, kto gdzie pracuje i kto jest wolny."
      />
    )
  const rows = b.rows.filter(r => fits(r, filter) && matchesQuery([workerName(r.worker), r.worker.phone], query))
  const groups = byProject(rows, d, today).filter(g => !project || g.key === project)
  const openings = b.openings.filter(x => !project || x.order.project_id === project)
  const moving = b.rows.find(r => r.worker.id === open)
  const free = openings.reduce((s, x) => s + x.free, 0)
  return (
    <div className="space-y-4">
      {free > 0 && (
        <p className="rounded-md border p-3 text-sm" data-testid="wolne-miejsca">
          <span className="font-medium">Wolne miejsca: {free}.</span>{' '}
          {openings
            .slice(0, 6)
            .map(x => `${orderLabel(x.order, d)}: ${x.free}`)
            .join(' · ')}
          {openings.length > 6 && ` · i ${openings.length - 6} innych zamówień`}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {projects.length > 0 && (
          <select
            aria-label="Projekt na tablicy"
            className={`${selectCls} !h-8 !w-auto`}
            value={project}
            onChange={e => setProject(e.target.value)}
          >
            <option value="">Wszystkie projekty</option>
            {projects.map(p => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
            <option value="free">Bez pracy</option>
          </select>
        )}
        {FILTERS.map(([k, label]) => (
          <Button
            key={k}
            size="sm"
            variant={filter === k ? 'default' : 'outline'}
            aria-pressed={filter === k}
            onClick={() => setFilter(k)}
          >
            {label} ({b.rows.filter(r => fits(r, k)).length})
          </Button>
        ))}
        <Input
          aria-label="Szukaj osoby"
          placeholder="Nazwisko albo telefon"
          className="h-8 max-w-52"
          value={query}
          onChange={e => setQuery(e.target.value)}
        />
      </div>
      {moving && (
        <div ref={formRef} className="scroll-mt-24 space-y-2" key={moving.worker.id}>
          <h2 className="font-semibold">{workerName(moving.worker)}: dokąd kierujesz?</h2>
          <PlacementForm {...props} worker={moving.worker} onClose={() => setOpen('')} />
        </div>
      )}
      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full min-w-[48rem] table-fixed text-sm" data-testid="tablica">
          <thead className="bg-muted/40 text-left text-xs text-muted-foreground">
            <tr>
              <th className="sticky left-0 z-10 w-44 bg-muted px-3 py-2 font-medium sm:w-60">Osoba</th>
              {b.weeks.map(w => (
                <th key={w} className="px-1 py-2 text-center font-medium">
                  {w.slice(8)}.{w.slice(5, 7)}
                </th>
              ))}
              <th className="w-28" />
            </tr>
          </thead>
          <tbody>
            {groups.map(g => (
              <Fragment key={g.key}>
                {(groups.length > 1 || projects.length > 0) && (
                  <tr className="border-t bg-muted/60" data-testid="projekt-na-tablicy">
                    <th colSpan={b.weeks.length + 2} className="px-3 py-1.5 text-left font-semibold">
                      <span className="sticky left-3">
                        {g.name} <span className="font-normal text-muted-foreground">({g.rows.length} os.)</span>
                      </span>
                    </th>
                  </tr>
                )}
                {g.rows.map(r => {
                  const working = r.state === 'working'
                  return (
                    <tr key={r.worker.id} className="border-t align-middle">
                      <td className="sticky left-0 z-10 bg-background px-3 py-2">
                        <p className="font-medium">{workerName(r.worker)}</p>
                        <Badge variant="secondary" className={STATE[r.state].cls}>
                          {STATE[r.state].label}
                        </Badge>
                        {r.until && (
                          <p
                            className={`text-xs ${r.soon ? 'font-medium text-red-700 dark:text-red-400' : 'text-muted-foreground'}`}
                          >
                            do {fmtDate(r.until)}
                          </p>
                        )}
                        {r.missing.length > 0 && (
                          <p className="text-xs text-amber-700 dark:text-amber-400">{r.missing.join(', ')}</p>
                        )}
                      </td>
                      {runs(r.weeks).map(({ p, span }, i) => {
                        const o = p && d.orders.find(x => x.id === p.order_id)
                        return (
                          <td key={i} colSpan={span} className="px-0.5 py-1">
                            {p && (
                              <div
                                className={`truncate rounded px-2 py-1.5 text-xs font-medium ${color.get(p.order_id) ?? COLORS[0]}`}
                                title={`${o ? orderLabel(o, d) : 'Zamówienie'}: od ${fmtDate(p.start_date)}${p.end_date ? ` do ${fmtDate(p.end_date)}` : ', bez daty końca'}`}
                              >
                                {o
                                  ? `${d.projects.find(x => x.id === o.project_id)?.name ?? o.client_name}, ${o.job}`
                                  : 'Zamówienie'}
                              </div>
                            )}
                          </td>
                        )
                      })}
                      <td className="px-2 text-right">
                        <Button
                          size="sm"
                          variant="outline"
                          aria-label={`${working ? 'Przenieś' : 'Skieruj'}: ${workerName(r.worker)}`}
                          onClick={() => setOpen(open === r.worker.id ? '' : r.worker.id)}
                        >
                          {working ? (
                            <ArrowRightLeft className="mr-1 h-4 w-4" />
                          ) : (
                            <UserPlus className="mr-1 h-4 w-4" />
                          )}
                          {working ? 'Przenieś' : 'Skieruj'}
                        </Button>
                      </td>
                    </tr>
                  )
                })}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
      {!groups.length && <p className="text-sm text-muted-foreground">Nikt nie pasuje do tego filtra.</p>}
    </div>
  )
}
