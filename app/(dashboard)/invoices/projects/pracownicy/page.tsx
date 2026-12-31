'use client'

import { APP_LOCALE } from '@/lib/country'
import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, ArrowRightLeft, Copy, History, Loader2, MessageCircle, Pencil, Plus, UserX } from 'lucide-react'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Label } from '@/components/ui/label'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { api } from '@/lib/http/client'
import { SiteJournal } from '@/components/site-workers/site-journal'
import { SiteHoursHints } from '@/components/site-workers/payroll-hints'
import { WORKER_KIND_LABEL, type WorkerKind } from '@/lib/site-workers/core'
import type { WorkerSource } from '@/app/api/site-workers/sources/route'
import { InfoTip } from '@/components/personal/info-tip'
import { todayInCountry } from '@/lib/today'

interface WorkerRow {
  id: string
  name: string
  phone: string
  kind: WorkerKind
  hourly_rate: number | null
  note: string | null
  active: boolean
  project: { id: string; name: string } | null
  /** Rola na projekcie (opis, bez uprawnień) */
  project_role?: string | null
  assigned_since: string | null
  last_entry_at: string | null
  month_hours: number
}
interface ProjectOpt {
  id: string
  name: string
  status: string
}
interface Data {
  workers: WorkerRow[]
  projects: ProjectOpt[]
  /** Podpowiedzi ról na projekcie: własne role firmy i szablony branży */
  roles?: string[]
  unassigned: number
  misk_whatsapp: string
}

const KIND_TONE: Record<WorkerKind, string> = {
  employee: 'bg-teal-100 text-teal-900 dark:bg-teal-900/40 dark:text-teal-100',
  external: 'bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-100',
  subcontractor: 'bg-indigo-100 text-indigo-900 dark:bg-indigo-900/40 dark:text-indigo-100',
}
const plDay = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}`
const when = (iso: string | null) => {
  if (!iso) return '—'
  const d = new Date(iso)
  const today = new Date().toDateString() === d.toDateString()
  return today
    ? `dziś ${d.toLocaleTimeString(APP_LOCALE, { hour: '2-digit', minute: '2-digit' })}`
    : d.toLocaleDateString(APP_LOCALE, { day: '2-digit', month: '2-digit' })
}
const prettyPhone = (p: string) =>
  p.startsWith('+380') && p.length === 13
    ? `+380 ${p.slice(4, 6)} ${p.slice(6, 9)} ${p.slice(9, 11)} ${p.slice(11)}`
    : p

/** Pracownicy na budowach: kartoteka numerów WhatsApp, przypisanie do budów i przenoszenie, wpisy bez budowy. */
export default function SiteWorkersPage() {
  const { activeCompany } = useApp()
  const companyId = activeCompany?.id ?? null
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [moving, setMoving] = useState<string[] | null>(null)
  const [editing, setEditing] = useState<WorkerRow | 'new' | null>(null)
  const [history, setHistory] = useState<WorkerRow | null>(null)
  const [showUnassigned, setShowUnassigned] = useState(false)
  const [invite, setInvite] = useState<WorkerRow | null>(null)

  const load = useCallback(async () => {
    if (!companyId) return
    try {
      setData(await api<Data>(`/api/site-workers?company_id=${companyId}`))
      setError(null)
    } catch (e) {
      setError((e as Error).message)
    }
  }, [companyId])
  useEffect(() => {
    load()
  }, [load])

  const activeProjects = useMemo(() => (data?.projects ?? []).filter(p => p.status === 'active'), [data])
  const weekHours = useMemo(() => (data?.workers ?? []).reduce((s, w) => s + w.month_hours, 0), [data])

  if (!companyId) return <div className="p-6 text-muted-foreground">Wybierz firmę.</div>
  if (error) return <div className="p-6 text-destructive">{error}</div>
  if (!data) {
    return (
      <div className="flex items-center gap-2 p-6 text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Wczytywanie…
      </div>
    )
  }
  const sel = [...picked]

  return (
    <div className="mx-auto max-w-7xl space-y-5 px-4 pt-2 pb-8 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <Link
            href="/invoices/projects"
            className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:underline"
          >
            <ArrowLeft className="h-4 w-4" /> Projekty
          </Link>
          <h1 className="text-2xl font-semibold">
            Pracownicy na budowach{' '}
            <InfoTip icon="help" label="Co tu widać?">
              Pracownicy piszą do MiSKI na WhatsAppie nazwę budowy, godziny i co zrobili, wysyłają zdjęcia rachunków,
              problemów i postępu prac. Wpisy trafiają do Dziennika budowy w projekcie.
            </InfoTip>
          </h1>
        </div>
        <Button variant="outline" disabled={!sel.length} onClick={() => setMoving(sel)}>
          <ArrowRightLeft className="mr-2 h-4 w-4" /> Przenieś zaznaczonych
        </Button>
        <Button onClick={() => setEditing('new')}>
          <Plus className="mr-2 h-4 w-4" /> Dodaj pracownika
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Stat label="Aktywni pracownicy" value={String(data.workers.length)} />
        <Stat label="Godziny w tym miesiącu (zgłoszone, szacunkowo)" value={`${Math.round(weekHours * 100) / 100} h`} />
        <button type="button" className="text-left" onClick={() => setShowUnassigned(v => !v)}>
          <Stat label="Wpisy bez budowy (do przypięcia)" value={String(data.unassigned)} warn={data.unassigned > 0} />
        </button>
      </div>

      <SiteHoursHints companyId={companyId} period={todayInCountry().slice(0, 7)} only="other" />

      {showUnassigned && (
        <div className="space-y-2 rounded-lg border p-4">
          <h2 className="font-semibold">Wpisy bez budowy</h2>
          <p className="text-sm text-muted-foreground">
            Pracownik nie podał budowy, więc wpis się nie liczy. Zaznacz wpisy i przypnij je do właściwej budowy.
          </p>
          <SiteJournal companyId={companyId} projectId={null} projects={activeProjects} onChanged={load} />
        </div>
      )}

      {data.workers.length === 0 ? (
        <div className="rounded-lg border border-dashed p-10 text-center text-sm text-muted-foreground">
          Nie ma jeszcze pracowników. Dodaj pierwszego: imię, numer WhatsApp i budowę, na której teraz pracuje.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full text-sm">
            <thead className="bg-muted/40 text-left text-xs text-muted-foreground">
              <tr>
                <th className="w-10 px-3 py-2">
                  <Checkbox
                    aria-label="Zaznacz wszystkich"
                    checked={sel.length > 0 && sel.length === data.workers.length}
                    onCheckedChange={v => setPicked(v ? new Set(data.workers.map(w => w.id)) : new Set())}
                  />
                </th>
                <th className="px-3 py-2 font-medium">Pracownik</th>
                <th className="px-3 py-2 font-medium">Telefon (WhatsApp)</th>
                <th className="px-3 py-2 font-medium">Rodzaj</th>
                <th className="px-3 py-2 font-medium">Budowa teraz</th>
                <th className="px-3 py-2 text-right font-medium">Stawka</th>
                <th className="px-3 py-2 text-right font-medium">Godz. w mies.</th>
                <th className="px-3 py-2 font-medium">Ostatni wpis</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {data.workers.map(w => (
                <tr key={w.id} className="border-t">
                  <td className="px-3 py-2">
                    <Checkbox
                      aria-label={`Zaznacz ${w.name}`}
                      checked={picked.has(w.id)}
                      onCheckedChange={v =>
                        setPicked(prev => {
                          const n = new Set(prev)
                          if (v) n.add(w.id)
                          else n.delete(w.id)
                          return n
                        })
                      }
                    />
                  </td>
                  <td className="px-3 py-2 font-medium">{w.name}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-muted-foreground">{prettyPhone(w.phone)}</td>
                  <td className="px-3 py-2">
                    <span
                      className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ${KIND_TONE[w.kind]}`}
                    >
                      {WORKER_KIND_LABEL[w.kind]}
                    </span>
                  </td>
                  <td className="px-3 py-2">
                    <div className="flex items-center gap-2">
                      {w.project ? (
                        <Link href={`/invoices/projects/${w.project.id}`} className="text-primary hover:underline">
                          {w.project.name}
                        </Link>
                      ) : (
                        <span className="text-muted-foreground">— nieprzypisany</span>
                      )}
                      {w.project && w.project_role && (
                        <Badge variant="outline" className="whitespace-nowrap">
                          {w.project_role}
                        </Badge>
                      )}
                      {w.assigned_since && (
                        <span className="text-xs text-muted-foreground">od {plDay(w.assigned_since)}</span>
                      )}
                      <Button size="sm" variant="ghost" className="h-7 px-2" onClick={() => setMoving([w.id])}>
                        przenieś
                      </Button>
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
                    {w.hourly_rate !== null ? `${w.hourly_rate} грн/год` : '—'}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{w.month_hours}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-muted-foreground">{when(w.last_entry_at)}</td>
                  <td className="whitespace-nowrap px-1 py-2 text-right">
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label="Zaproszenie na WhatsApp"
                      onClick={() => setInvite(w)}
                    >
                      <MessageCircle className="h-4 w-4" />
                    </Button>
                    <Button size="icon" variant="ghost" aria-label="Historia budów" onClick={() => setHistory(w)}>
                      <History className="h-4 w-4" />
                    </Button>
                    <Button size="icon" variant="ghost" aria-label="Edytuj" onClick={() => setEditing(w)}>
                      <Pencil className="h-4 w-4" />
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-xs text-muted-foreground">
        Przeniesienie zamyka przypisanie do starej budowy z dzisiejszą datą i otwiera nowe, historia zostaje. O tym, na
        którą budowę idzie wpis, decyduje nazwa budowy w wiadomości pracownika; przypisanie pomaga tylko, gdy nazwa
        pasuje do kilku budów. Każdy pracownik widzi na WhatsAppie wyłącznie swoje wpisy.
      </p>

      <MoveDialog
        companyId={companyId}
        ids={moving}
        projects={activeProjects}
        roles={data.roles ?? []}
        currentRole={
          moving?.length === 1 ? ((data.workers ?? []).find(w => w.id === moving[0])?.project_role ?? '') : ''
        }
        names={(data.workers ?? []).filter(w => moving?.includes(w.id)).map(w => w.name)}
        onClose={() => setMoving(null)}
        onDone={() => {
          setMoving(null)
          setPicked(new Set())
          load()
        }}
      />
      <WorkerDialog
        companyId={companyId}
        worker={editing}
        projects={activeProjects}
        onClose={() => setEditing(null)}
        onSaved={w => {
          setEditing(null)
          load()
          if (w) setInvite(w)
        }}
      />
      <HistoryDialog worker={history} onClose={() => setHistory(null)} />
      <InviteDialog
        worker={invite}
        companyName={activeCompany?.name ?? ''}
        misk={data.misk_whatsapp}
        onClose={() => setInvite(null)}
      />
    </div>
  )
}

function Stat({ label, value, warn }: { label: string; value: string; warn?: boolean }) {
  return (
    <div className={`rounded-lg border p-3 ${warn ? 'border-amber-500/40 bg-amber-500/5' : ''}`}>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={`text-xl font-semibold tabular-nums ${warn ? 'text-amber-700 dark:text-amber-400' : ''}`}>
        {value}
      </p>
    </div>
  )
}

function MoveDialog({
  companyId,
  ids,
  names,
  projects,
  roles,
  currentRole,
  onClose,
  onDone,
}: {
  companyId: string
  ids: string[] | null
  names: string[]
  projects: ProjectOpt[]
  roles: string[]
  currentRole: string
  onClose: () => void
  onDone: () => void
}) {
  const [target, setTarget] = useState('')
  const [role, setRole] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    setTarget('')
    setRole(currentRole)
  }, [ids, currentRole])
  const save = async (projectId: string | null) => {
    setBusy(true)
    try {
      await api('/api/site-workers/move', {
        method: 'POST',
        body: JSON.stringify({
          company_id: companyId,
          worker_ids: ids,
          project_id: projectId,
          ...(projectId ? { role_name: role.trim() || null } : {}),
        }),
      })
      toast.success(projectId ? 'Przeniesiono na budowę' : 'Zdjęto z budowy')
      onDone()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog open={!!ids} onOpenChange={v => !v && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Przenieś na budowę</DialogTitle>
          <DialogDescription>{names.join(', ')}</DialogDescription>
        </DialogHeader>
        <div className="space-y-1">
          <Label htmlFor="mv-project">Nowa budowa</Label>
          <select
            id="mv-project"
            className="h-10 w-full rounded-md border bg-background px-2 text-sm"
            value={target}
            onChange={e => setTarget(e.target.value)}
          >
            <option value="">Wybierz budowę…</option>
            {projects.map(p => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          {projects.length === 0 && (
            <p className="text-xs text-muted-foreground">Brak projektów w trakcie. Dodaj budowę w Projektach.</p>
          )}
        </div>
        <div className="space-y-1">
          <Label htmlFor="mv-role">Rola na budowie (opcjonalnie)</Label>
          <Input
            id="mv-role"
            list="mv-role-list"
            maxLength={60}
            placeholder="np. Brygadzista"
            value={role}
            onChange={e => setRole(e.target.value)}
          />
          <datalist id="mv-role-list">
            {roles.map(r => (
              <option key={r} value={r} />
            ))}
          </datalist>
          <p className="text-xs text-muted-foreground">
            Podpowiedzi z „Ról w firmie”. Rola to opis na projekcie – nie zmienia dostępów w aplikacji.
          </p>
        </div>
        <DialogFooter className="gap-2">
          <Button variant="ghost" disabled={busy} onClick={() => save(null)}>
            <UserX className="mr-2 h-4 w-4" /> Zdejmij z budowy
          </Button>
          <Button disabled={busy || !target} onClick={() => save(target)}>
            {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Przenieś
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function WorkerDialog({
  companyId,
  worker,
  projects,
  onClose,
  onSaved,
}: {
  companyId: string
  worker: WorkerRow | 'new' | null
  projects: ProjectOpt[]
  onClose: () => void
  onSaved: (invite: WorkerRow | null) => void
}) {
  const isNew = worker === 'new'
  const w = worker && worker !== 'new' ? worker : null
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [kind, setKind] = useState<WorkerKind>('employee')
  const [rate, setRate] = useState('')
  const [note, setNote] = useState('')
  const [project, setProject] = useState('')
  const [busy, setBusy] = useState(false)
  const [sources, setSources] = useState<WorkerSource[] | null>(null)
  const [source, setSource] = useState<WorkerSource | null>(null)
  const [query, setQuery] = useState('')
  const [manual, setManual] = useState(false)
  useEffect(() => {
    if (!isNew) return
    setSource(null)
    setQuery('')
    setManual(false)
    api<{ sources: WorkerSource[] }>(`/api/site-workers/sources?company_id=${companyId}`)
      .then(r => setSources(r.sources))
      .catch(() => setSources([]))
  }, [isNew, companyId])
  const matches = useMemo(() => {
    const q = query.trim().toLowerCase()
    return (sources ?? [])
      .filter(x => !q || x.name.toLowerCase().includes(q) || (x.hint ?? '').toLowerCase().includes(q))
      .slice(0, 30)
  }, [sources, query])
  const pick = (x: WorkerSource) => {
    setSource(x)
    setName(x.name)
    setPhone(x.phone ?? '')
    setKind(x.kind)
    setRate(x.hourly_rate !== null ? String(x.hourly_rate) : '')
  }
  useEffect(() => {
    setName(w?.name ?? '')
    setPhone(w?.phone ?? '')
    setKind(w?.kind ?? 'employee')
    setRate(w?.hourly_rate !== null && w?.hourly_rate !== undefined ? String(w.hourly_rate) : '')
    setNote(w?.note ?? '')
    setProject('')
  }, [worker]) // eslint-disable-line react-hooks/exhaustive-deps

  const save = async () => {
    setBusy(true)
    try {
      const body = { company_id: companyId, name, phone, kind, hourly_rate: rate, note }
      if (isNew) {
        const r = await api<{ worker: WorkerRow }>('/api/site-workers', {
          method: 'POST',
          body: JSON.stringify({
            ...body,
            project_id: project || null,
            ...(source ? { source: source.source, employee_id: source.id } : {}),
          }),
        })
        toast.success('Dodano pracownika')
        onSaved(r.worker)
      } else if (w) {
        await api(`/api/site-workers/${w.id}`, { method: 'PATCH', body: JSON.stringify(body) })
        toast.success('Zapisano')
        onSaved(null)
      }
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const deactivate = async () => {
    if (
      !w ||
      !window.confirm(
        `${w.name} przestanie być na liście, a MiSKA nie będzie przyjmować od niego wpisów. Zapisane wpisy zostają. Kontynuować?`,
      )
    )
      return
    setBusy(true)
    try {
      await api(`/api/site-workers/${w.id}`, { method: 'PATCH', body: JSON.stringify({ active: false }) })
      toast.success('Pracownik usunięty z listy')
      onSaved(null)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog open={!!worker} onOpenChange={v => !v && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isNew ? 'Dodaj pracownika' : 'Edytuj pracownika'}</DialogTitle>
          <DialogDescription>
            Pracownik nie dostaje konta w aplikacji. Pisze do MiSKI na WhatsAppie z tego numeru.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-3"
          onSubmit={e => {
            e.preventDefault()
            save()
          }}
        >
          {isNew && !manual && !source && (
            <div className="space-y-2">
              <Label htmlFor="w-search">Wybierz z bazy (Kadry, pracownicy, kontrahenci)</Label>
              <Input
                id="w-search"
                placeholder="Szukaj po nazwisku albo nazwie firmy"
                value={query}
                onChange={e => setQuery(e.target.value)}
                autoFocus
              />
              {sources === null ? (
                <p className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" /> Wczytywanie…
                </p>
              ) : matches.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  {sources.length ? 'Nikogo nie znaleziono.' : 'W bazie firmy nie ma jeszcze osób do wyboru.'}
                </p>
              ) : (
                <ul className="max-h-60 divide-y overflow-y-auto rounded-md border text-sm">
                  {matches.map(x => (
                    <li key={`${x.source}:${x.id}`}>
                      <button
                        type="button"
                        className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-muted/50"
                        onClick={() => pick(x)}
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-medium">{x.name}</span>
                          <span className="block truncate text-xs text-muted-foreground">
                            {WORKER_KIND_LABEL[x.kind]} · {x.hint}
                          </span>
                        </span>
                        <span className="whitespace-nowrap text-xs text-muted-foreground">
                          {x.phone ? prettyPhone(x.phone) : 'brak numeru'}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <Button type="button" variant="link" className="h-auto p-0" onClick={() => setManual(true)}>
                Nie ma w bazie? Dodaj ręcznie (np. pracownik zewnętrzny)
              </Button>
            </div>
          )}
          {isNew && source && (
            <div className="flex items-center justify-between gap-2 rounded-md border bg-muted/40 px-3 py-2 text-sm">
              <span>
                Z bazy: <b>{source.name}</b>
                {!source.phone && (
                  <span className="block text-xs text-muted-foreground">
                    Brak numeru w bazie – wpisz go raz, zapiszę go też w bazie.
                  </span>
                )}
              </span>
              <Button type="button" variant="ghost" size="sm" onClick={() => setSource(null)}>
                Zmień
              </Button>
            </div>
          )}
          {(!isNew || manual || source) && (
            <>
              <div className="space-y-1">
                <Label htmlFor="w-name">Imię i nazwisko albo nazwa firmy</Label>
                <Input id="w-name" value={name} onChange={e => setName(e.target.value)} required />
              </div>
              <div className="space-y-1">
                <Label htmlFor="w-phone">Numer WhatsApp</Label>
                <Input
                  id="w-phone"
                  type="tel"
                  placeholder="600 100 200 albo +380 67 555 1212"
                  value={phone}
                  onChange={e => setPhone(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="w-kind">Rodzaj</Label>
                <select
                  id="w-kind"
                  className="h-10 w-full rounded-md border bg-background px-2 text-sm"
                  value={kind}
                  onChange={e => setKind(e.target.value as WorkerKind)}
                >
                  {(Object.keys(WORKER_KIND_LABEL) as WorkerKind[]).map(k => (
                    <option key={k} value={k}>
                      {WORKER_KIND_LABEL[k]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="w-rate">Stawka godzinowa (грн netto)</Label>
                <Input
                  id="w-rate"
                  inputMode="decimal"
                  placeholder="np. 35"
                  value={rate}
                  onChange={e => setRate(e.target.value)}
                />
                <p className="text-xs text-muted-foreground">
                  Potrzebna do przeniesienia godzin do kosztów projektu. Podwykonawcę na umowę możesz zostawić bez
                  stawki.
                </p>
              </div>
              {isNew && (
                <div className="space-y-1">
                  <Label htmlFor="w-project">Budowa teraz (opcjonalnie)</Label>
                  <select
                    id="w-project"
                    className="h-10 w-full rounded-md border bg-background px-2 text-sm"
                    value={project}
                    onChange={e => setProject(e.target.value)}
                  >
                    <option value="">— bez przypisania</option>
                    {projects.map(p => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div className="space-y-1">
                <Label htmlFor="w-note">Notatka</Label>
                <Input id="w-note" value={note} onChange={e => setNote(e.target.value)} />
              </div>
            </>
          )}
          <DialogFooter className="gap-2">
            {w && (
              <Button type="button" variant="ghost" disabled={busy} onClick={deactivate}>
                <UserX className="mr-2 h-4 w-4" /> Usuń z listy
              </Button>
            )}
            <Button type="submit" disabled={busy || (isNew && !manual && !source)}>
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Zapisz
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function HistoryDialog({ worker, onClose }: { worker: WorkerRow | null; onClose: () => void }) {
  const [rows, setRows] = useState<
    { id: string; project_id: string; project_name: string; date_from: string; date_to: string | null }[] | null
  >(null)
  useEffect(() => {
    setRows(null)
    if (!worker) return
    api<{ assignments: NonNullable<typeof rows> }>(`/api/site-workers/${worker.id}`)
      .then(r => setRows(r.assignments))
      .catch(e => {
        toast.error((e as Error).message)
        setRows([])
      })
  }, [worker])
  return (
    <Dialog open={!!worker} onOpenChange={v => !v && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Historia budów</DialogTitle>
          <DialogDescription>{worker?.name}</DialogDescription>
        </DialogHeader>
        {rows === null ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">Jeszcze nie był przypisany do żadnej budowy.</p>
        ) : (
          <ul className="divide-y rounded-md border text-sm">
            {rows.map(a => (
              <li key={a.id} className="flex justify-between gap-2 px-3 py-2">
                <Link href={`/invoices/projects/${a.project_id}`} className="text-primary hover:underline">
                  {a.project_name}
                </Link>
                <span className="text-muted-foreground">
                  {a.date_from} – {a.date_to ?? 'teraz'}
                </span>
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  )
}

/**
 * Zaproszenie: pracownik musi napisać do MiSKi pierwszy (wtedy przez 24 h MiSKa może mu odpowiadać bez płatnego szablonu Meta).
 * Dajemy gotowy tekst z linkiem wa.me do wysłania SMS-em albo na WhatsAppie.
 */
function InviteDialog({
  worker,
  companyName,
  misk,
  onClose,
}: {
  worker: WorkerRow | null
  companyName: string
  misk: string
  onClose: () => void
}) {
  const link = `${misk}?text=${encodeURIComponent('pomoc')}`
  const text = worker
    ? `Cześć ${worker.name.split(' ')[0]}! Godziny i zdjęcia z budowy dla ${companyName} wysyłasz teraz do MiSKi na WhatsAppie. Kliknij link i wyślij „pomoc”, MiSKa odpisze, jak to działa: ${link}\nPrzykład: „Zielone 8h wylewka”. Bez nazwy budowy wpis się nie liczy.`
    : ''
  const sms = worker ? `sms:${worker.phone}?body=${encodeURIComponent(text)}` : '#'
  const wa = worker ? `https://wa.me/${worker.phone.replace('+', '')}?text=${encodeURIComponent(text)}` : '#'
  return (
    <Dialog open={!!worker} onOpenChange={v => !v && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Wyślij pracownikowi link do MiSKi</DialogTitle>
          <DialogDescription>
            Pracownik musi napisać do MiSKi pierwszy. Wyślij mu tę wiadomość SMS-em albo na WhatsAppie ze swojego
            telefonu.
          </DialogDescription>
        </DialogHeader>
        <p className="whitespace-pre-line rounded-md border bg-muted/40 p-3 text-sm">{text}</p>
        <DialogFooter className="flex-wrap gap-2">
          <Button
            variant="outline"
            onClick={() => {
              navigator.clipboard?.writeText(text).then(
                () => toast.success('Skopiowano'),
                () => toast.error('Nie udało się skopiować'),
              )
            }}
          >
            <Copy className="mr-2 h-4 w-4" /> Kopiuj
          </Button>
          <Button variant="outline" asChild>
            <a href={sms}>SMS</a>
          </Button>
          <Button asChild>
            <a href={wa} target="_blank" rel="noopener noreferrer">
              WhatsApp
            </a>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
