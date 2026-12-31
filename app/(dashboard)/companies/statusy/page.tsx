'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Bookmark, LayoutGrid, Loader2, Search, Settings2, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { api } from '@/lib/http/client'
import { currentMonth, monthLabelLower, recentMonths, shiftMonth } from '@/lib/months'
import { BOARD_COLUMNS, MARK_STATES, STATE_LABEL, isDone, type BoardKind, type CellState } from '@/lib/office/core'
import { ClientSettingsDialog, type OfficeSettings, type StaffMember } from '@/components/office/client-settings-dialog'
import { InfoTip } from '@/components/personal/info-tip'
import { ClientsPageTabs } from '@/components/nav/page-tabs'
import { useApp } from '@/lib/context'
import type { Readiness } from '@/lib/closing/readiness'
import type { StepState } from '@/lib/closing/steps-core'

interface Cell {
  state: CellState
  auto: CellState
  manual: boolean
}
interface BoardRow {
  id: string
  name: string
  nip: string | null
  tax_form: string
  accountant_user_id: string | null
  hr_user_id: string | null
  settings: OfficeSettings | null
  cells: Record<BoardKind, Cell>
}
interface ViewConfig {
  q?: string
  accountant?: string
  hr?: string
  column?: string
  onlyOpen?: boolean
}
interface SavedView {
  id: string
  name: string
  config: ViewConfig
}

const ALL = '__all__'
const NONE = '__none__'
const CELL_CLS: Record<CellState, string> = {
  none: 'bg-muted text-muted-foreground',
  todo: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200',
  draft: 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-200',
  in_progress: 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-200',
  sent: 'bg-sky-100 text-sky-800 dark:bg-sky-500/20 dark:text-sky-200',
  partial: 'bg-orange-100 text-orange-800 dark:bg-orange-500/20 dark:text-orange-200',
  client_paid: 'bg-teal-100 text-teal-800 dark:bg-teal-500/20 dark:text-teal-200',
  overdue: 'bg-red-100 text-red-800 dark:bg-red-500/20 dark:text-red-200',
  paid: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-200',
  done: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-200',
  na: 'bg-muted text-muted-foreground',
}

export default function ClientStatusBoardPage() {
  const [month, setMonth] = useState(() => shiftMonth(currentMonth(), -1))
  const [rows, setRows] = useState<BoardRow[] | null>(null)
  const [staff, setStaff] = useState<StaffMember[]>([])
  const [views, setViews] = useState<SavedView[]>([])
  const [cfg, setCfg] = useState<ViewConfig>({})
  const [busy, setBusy] = useState<string | null>(null)
  const [settingsFor, setSettingsFor] = useState<BoardRow | null>(null)
  const months = useMemo(() => recentMonths(15, currentMonth()), [])
  const router = useRouter()
  const { userCompanies, setActiveCompany } = useApp()
  // gotowość zamknięcia miesiąca: liczona osobno (dłużej), dochodzi po wczytaniu tablicy
  const [ready, setReady] = useState<Record<string, Readiness | null> | null>(null)
  useEffect(() => {
    let live = true
    setReady(null)
    api<{ readiness: Record<string, Readiness | null> }>(`/api/office/readiness?month=${month}`)
      .then(r => live && setReady(r.readiness))
      .catch(() => live && setReady({}))
    return () => {
      live = false
    }
  }, [month])
  const openClosing = (id: string) => {
    const c = userCompanies.find(x => x.id === id)
    if (c) setActiveCompany(c)
    router.push(`/rozliczenie?month=${month}`)
  }

  const load = useCallback(async () => {
    try {
      const r = await api<{ companies: BoardRow[]; staff: StaffMember[]; views: SavedView[] }>(
        `/api/office/board?month=${month}`,
      )
      setRows(r.companies)
      setStaff(r.staff)
      setViews(r.views)
    } catch (e) {
      toast.error((e as Error).message)
      setRows([])
    }
  }, [month])

  useEffect(() => {
    load()
  }, [load])

  const visible = useMemo(() => {
    const q = (cfg.q ?? '').trim().toLowerCase()
    return (rows ?? []).filter(r => {
      if (q && !r.name.toLowerCase().includes(q) && !(r.nip ?? '').includes(q)) return false
      if (cfg.accountant && (cfg.accountant === NONE ? r.accountant_user_id : r.accountant_user_id !== cfg.accountant))
        return false
      if (cfg.hr && (cfg.hr === NONE ? r.hr_user_id : r.hr_user_id !== cfg.hr)) return false
      const cols = cfg.column ? [cfg.column as BoardKind] : BOARD_COLUMNS.map(c => c.kind)
      if (cfg.onlyOpen && cols.every(k => isDone(r.cells[k].state))) return false
      if (cfg.column && !cfg.onlyOpen && isDone(r.cells[cfg.column as BoardKind].state)) return false
      return true
    })
  }, [rows, cfg])

  const openCount = (k: BoardKind) => (rows ?? []).filter(r => !isDone(r.cells[k].state)).length
  const staffName = (id: string | null) => staff.find(s => s.id === id)?.name ?? null

  const mark = async (r: BoardRow, kind: BoardKind, status: string | null) => {
    setBusy(`${r.id}|${kind}`)
    try {
      await api('/api/office/board', {
        method: 'POST',
        body: JSON.stringify({ action: 'mark', company_id: r.id, month, kind, status }),
      })
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const setOwner = async (r: BoardRow, field: 'accountant_user_id' | 'hr_user_id', value: string) => {
    try {
      await api('/api/office/obligations', {
        method: 'POST',
        body: JSON.stringify({
          action: 'settings',
          company_ids: [r.id],
          patch: { [field]: value === NONE ? null : value },
        }),
      })
      setRows(rs => (rs ?? []).map(x => (x.id === r.id ? { ...x, [field]: value === NONE ? null : value } : x)))
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const saveView = async () => {
    const name = window.prompt('Nazwa widoku, np. „Moi klienci z brakami”')
    if (!name?.trim()) return
    try {
      const r = await api<{ view: SavedView }>('/api/office/board', {
        method: 'POST',
        body: JSON.stringify({ action: 'view_save', name, config: cfg }),
      })
      setViews(v => [...v, r.view])
      toast.success('Zapisano widok')
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const deleteView = async (v: SavedView) => {
    try {
      await api('/api/office/board', { method: 'POST', body: JSON.stringify({ action: 'view_delete', id: v.id }) })
      setViews(vs => vs.filter(x => x.id !== v.id))
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const accountants = staff.filter(s => s.roles.some(r => r.startsWith('accountant')))
  const hrStaff = staff.filter(s => s.roles.includes('hr') || s.roles.some(r => r.startsWith('accountant')))

  return (
    <div className="space-y-5">
      <ClientsPageTabs />
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold">
            <LayoutGrid className="h-6 w-6" />
            Tablica statusów klientów
            <InfoTip icon="help" label="Co tu widać?">
              Za {monthLabelLower(month)}: ZUS, podatek dochodowy, VAT, UPO, zeznanie roczne i komplet dokumentów
              każdego klienta
            </InfoTip>
          </h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <Select value={month} onValueChange={setMonth}>
            <SelectTrigger className="w-[200px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {months.map(p => (
                <SelectItem key={p.value} value={p.value}>
                  Okres: {p.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button variant="outline" asChild>
            <Link href="/tax-obligations/klienci">Składki i podatki klientów</Link>
          </Button>
          <Button variant="outline" asChild>
            <Link href="/companies">Moi klienci</Link>
          </Button>
        </div>
      </div>

      {/* Widoki i filtry */}
      <Card>
        <CardContent className="space-y-3 p-3">
          <div className="flex flex-wrap items-center gap-2">
            <Bookmark className="h-4 w-4 text-muted-foreground" />
            <Button size="sm" variant={Object.keys(cfg).length ? 'outline' : 'secondary'} onClick={() => setCfg({})}>
              Wszyscy
            </Button>
            {views.map(v => (
              <span key={v.id} className="inline-flex items-center">
                <Button
                  size="sm"
                  variant={JSON.stringify(v.config) === JSON.stringify(cfg) ? 'secondary' : 'outline'}
                  className="rounded-r-none"
                  onClick={() => setCfg(v.config)}
                >
                  {v.name}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="rounded-l-none border-l-0 px-2"
                  title="Usuń widok"
                  onClick={() => deleteView(v)}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </span>
            ))}
            <Button size="sm" variant="ghost" onClick={saveView}>
              + Zapisz widok
            </Button>
          </div>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-[1fr_200px_200px_200px_auto]">
            <div className="relative">
              <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                className="pl-8"
                placeholder="Szukaj klienta lub NIP"
                value={cfg.q ?? ''}
                onChange={e => setCfg(c => ({ ...c, q: e.target.value || undefined }))}
              />
            </div>
            <Select
              value={cfg.accountant ?? ALL}
              onValueChange={v => setCfg(c => ({ ...c, accountant: v === ALL ? undefined : v }))}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>Opiekun księgowy: każdy</SelectItem>
                <SelectItem value={NONE}>Bez opiekuna księgowego</SelectItem>
                {accountants.map(s => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={cfg.hr ?? ALL} onValueChange={v => setCfg(c => ({ ...c, hr: v === ALL ? undefined : v }))}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>Opiekun kadrowy: każdy</SelectItem>
                <SelectItem value={NONE}>Bez opiekuna kadrowego</SelectItem>
                {hrStaff.map(s => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select
              value={cfg.column ?? ALL}
              onValueChange={v => setCfg(c => ({ ...c, column: v === ALL ? undefined : v }))}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>Kolumna: wszystkie</SelectItem>
                {BOARD_COLUMNS.map(c => (
                  <SelectItem key={c.kind} value={c.kind}>
                    Niezrobione: {c.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <label className="flex items-center gap-2 text-sm">
              <Switch
                checked={!!cfg.onlyOpen}
                onCheckedChange={v => setCfg(c => ({ ...c, onlyOpen: v || undefined }))}
              />
              Tylko z zaległościami
            </label>
          </div>
        </CardContent>
      </Card>

      {rows === null ? (
        <div className="flex justify-center p-10">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      ) : (
        <Card>
          <CardContent
            className="overflow-x-auto p-0"
            tabIndex={0}
            role="region"
            aria-label="Tabela statusów klientów – przewiń w bok"
          >
            <table className="w-full min-w-[1100px] text-sm">
              <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                <tr>
                  <th className="p-2 pl-3 font-medium">Klient ({visible.length})</th>
                  <th
                    className="p-2 text-center font-medium"
                    title="Kroki z Rozliczenia miesiąca: komplet dokumentów, faktury zaksięgowane, bank rozliczony, JPK wysłany, kwoty wysłane klientowi, miesiąc zamknięty"
                  >
                    Gotowość do zamknięcia
                    <span className="block text-[10px] font-normal">
                      {ready ? `${(rows ?? []).filter(r => ready[r.id]?.closed).length} zamkniętych` : 'liczę…'}
                    </span>
                  </th>
                  <th className="p-2 font-medium">Opiekun księgowy</th>
                  <th className="p-2 font-medium">Opiekun kadrowy</th>
                  {BOARD_COLUMNS.map(c => (
                    <th key={c.kind} className="p-2 text-center font-medium" title={c.hint}>
                      {c.label}
                      <span className="block text-[10px] font-normal">{openCount(c.kind)} do zrobienia</span>
                    </th>
                  ))}
                  <th className="p-2" />
                </tr>
              </thead>
              <tbody>
                {visible.map(r => (
                  <tr key={r.id} className="border-t">
                    <td className="p-2 pl-3">
                      <span className="font-medium">{r.name}</span>
                      {r.tax_form && <span className="block text-xs text-muted-foreground">{r.tax_form}</span>}
                    </td>
                    <td className="p-1.5 text-center">
                      <ReadinessCell
                        r={ready ? (ready[r.id] ?? null) : undefined}
                        name={r.name}
                        onOpen={() => openClosing(r.id)}
                      />
                    </td>
                    <td className="p-2">
                      <Select
                        value={r.accountant_user_id ?? NONE}
                        onValueChange={v => setOwner(r, 'accountant_user_id', v)}
                      >
                        <SelectTrigger className="h-8 w-[150px] text-xs">
                          <SelectValue>{staffName(r.accountant_user_id) ?? '—'}</SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value={NONE}>Brak</SelectItem>
                          {accountants.map(s => (
                            <SelectItem key={s.id} value={s.id}>
                              {s.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </td>
                    <td className="p-2">
                      <Select value={r.hr_user_id ?? NONE} onValueChange={v => setOwner(r, 'hr_user_id', v)}>
                        <SelectTrigger className="h-8 w-[150px] text-xs">
                          <SelectValue>{staffName(r.hr_user_id) ?? '—'}</SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value={NONE}>Brak</SelectItem>
                          {hrStaff.map(s => (
                            <SelectItem key={s.id} value={s.id}>
                              {s.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </td>
                    {BOARD_COLUMNS.map(({ kind, label }) => {
                      const cell = r.cells[kind]
                      return (
                        <td key={kind} className="p-1.5 text-center">
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <button
                                type="button"
                                className={`inline-flex min-w-[92px] items-center justify-center gap-1 rounded-md px-2 py-1 text-xs font-medium ${CELL_CLS[cell.state]}`}
                                disabled={busy === `${r.id}|${kind}`}
                              >
                                {busy === `${r.id}|${kind}` ? (
                                  <Loader2 className="h-3 w-3 animate-spin" />
                                ) : (
                                  STATE_LABEL[cell.state]
                                )}
                                {cell.manual && <span title="oznaczone ręcznie">•</span>}
                              </button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent>
                              <DropdownMenuLabel>
                                {label}: {r.name}
                              </DropdownMenuLabel>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem onClick={() => mark(r, kind, null)}>
                                Automatycznie ({STATE_LABEL[cell.auto]})
                              </DropdownMenuItem>
                              {MARK_STATES.map(s => (
                                <DropdownMenuItem key={s} onClick={() => mark(r, kind, s)}>
                                  {STATE_LABEL[s]}
                                </DropdownMenuItem>
                              ))}
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </td>
                      )
                    })}
                    <td className="p-2">
                      <Button
                        size="icon"
                        variant="ghost"
                        title="Ustawienia klienta"
                        onClick={() =>
                          setSettingsFor({
                            ...r,
                            settings: {
                              tax_reminder_days: null,
                              documents_reminder_day: null,
                              ...(r.settings ?? {}),
                              accountant_user_id: r.accountant_user_id,
                              hr_user_id: r.hr_user_id,
                            },
                          })
                        }
                      >
                        <Settings2 className="h-4 w-4" />
                      </Button>
                    </td>
                  </tr>
                ))}
                {visible.length === 0 && (
                  <tr>
                    <td colSpan={BOARD_COLUMNS.length + 5} className="p-8 text-center text-muted-foreground">
                      Brak klientów dla tych filtrów.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}
      <p className="text-xs text-muted-foreground">
        Статуси рахуються самі: ЄСВ, податок на дохід і ПДВ із сум, надісланих клієнтам, та платежів із виписки,
        документи після підтвердження клієнта. Натисніть статус, щоб позначити його вручну (крапка), наприклад «готово»
        після отримання квитанції.
      </p>

      {settingsFor && (
        <ClientSettingsDialog
          open={!!settingsFor}
          onOpenChange={o => !o && setSettingsFor(null)}
          company={settingsFor}
          settings={settingsFor.settings}
          staff={staff}
          onSaved={load}
        />
      )}
    </div>
  )
}

const STATE_NOTE: Partial<Record<StepState, string>> = {
  partial: 'w toku',
  blocked: 'zablokowane',
  unknown: 'nie wiadomo',
}

/** Komórka „Gotowość do zamknięcia”: procent kroków i lista blokad; undefined = jeszcze się liczy. */
function ReadinessCell({ r, name, onOpen }: { r: Readiness | null | undefined; name: string; onOpen: () => void }) {
  if (r === undefined) return <Loader2 className="mx-auto h-3.5 w-3.5 animate-spin text-muted-foreground" />
  if (r === null) return <span className="text-xs text-muted-foreground">—</span>
  const tone = r.closed
    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-200'
    : r.percent >= 67
      ? 'bg-sky-100 text-sky-800 dark:bg-sky-500/20 dark:text-sky-200'
      : 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-200'
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className={`inline-flex min-w-[92px] flex-col items-center gap-1 rounded-md px-2 py-1 text-xs font-medium ${tone}`}
          aria-label={`Gotowość do zamknięcia: ${r.done} z ${r.total} kroków`}
        >
          <span>{r.closed ? 'Zamknięty' : `${r.percent}% · ${r.done}/${r.total}`}</span>
          <span className="h-1 w-full overflow-hidden rounded-full bg-black/10 dark:bg-white/15" aria-hidden>
            <span className="block h-full rounded-full bg-current" style={{ width: `${r.percent}%` }} />
          </span>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-80">
        <DropdownMenuLabel>
          <span className="block">
            Gotowość do zamknięcia: {r.done} z {r.total} kroków
          </span>
          <span className="block truncate text-xs font-normal text-muted-foreground" title={name}>
            {name}
          </span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {r.blockers.length === 0 ? (
          <p className="px-2 py-1.5 text-sm text-muted-foreground">Nic nie blokuje – miesiąc zamknięty.</p>
        ) : (
          <ul className="space-y-1.5 px-2 py-1.5 text-sm">
            {r.blockers.map(b => (
              <li key={b.key}>
                <span className="font-medium">
                  {b.label}
                  {STATE_NOTE[b.state] && (
                    <span className="font-normal text-muted-foreground"> ({STATE_NOTE[b.state]})</span>
                  )}
                </span>
                <span className="block text-xs text-muted-foreground">{b.detail}</span>
              </li>
            ))}
          </ul>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={onOpen}>Otwórz Rozliczenie miesiąca klienta</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
