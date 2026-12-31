'use client'

import { APP_LOCALE, APP_TIME_ZONE } from '@/lib/country'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  Camera,
  Check,
  Clock,
  Loader2,
  NotebookPen,
  Pencil,
  Receipt,
  RotateCcw,
  Undo2,
  Wallet,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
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
import {
  ENTRY_KIND_LABEL,
  ENTRY_STATUS_LABEL,
  fmtHours,
  laborCost,
  todayWarsaw,
  type EntryKind,
  type EntryStatus,
  type WorkerKind,
} from '@/lib/site-workers/core'
import { round2 } from '@/lib/utils'

export interface JournalEntryRow {
  id: string
  worker_id: string
  worker_name: string
  worker_kind: WorkerKind
  hourly_rate: number | null
  project_id: string | null
  work_date: string
  kind: EntryKind
  hours: number | null
  description: string | null
  files: { url: string; mime: string; name: string }[]
  amount: number | null
  counterparty: string | null
  status: EntryStatus
  cost_amount: number | null
  raw_text: string | null
  created_at: string
}

const KIND_ICON: Record<EntryKind, typeof Clock> = {
  hours: Clock,
  receipt: Receipt,
  problem: AlertTriangle,
  progress: Camera,
  note: NotebookPen,
}
const KIND_TONE: Record<EntryKind, string> = {
  hours: 'bg-teal-100 text-teal-900 dark:bg-teal-900/40 dark:text-teal-100',
  receipt: 'bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-100',
  problem: 'bg-red-100 text-red-900 dark:bg-red-900/40 dark:text-red-100',
  progress: 'bg-indigo-100 text-indigo-900 dark:bg-indigo-900/40 dark:text-indigo-100',
  note: 'bg-muted text-foreground',
}
const zl = (n: number) => `${n.toLocaleString('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} грн`
const plDay = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`
const time = (iso: string) =>
  new Date(iso).toLocaleTimeString(APP_LOCALE, { hour: '2-digit', minute: '2-digit', timeZone: APP_TIME_ZONE })

type Period = 'week' | 'month' | 'prev' | 'all'
function periodFrom(p: Period): { from?: string; to?: string } {
  const t = todayWarsaw()
  if (p === 'all') return {}
  if (p === 'month') return { from: `${t.slice(0, 7)}-01` }
  if (p === 'prev') {
    const d = new Date(`${t.slice(0, 7)}-01T12:00:00Z`)
    d.setUTCMonth(d.getUTCMonth() - 1)
    const from = d.toISOString().slice(0, 10)
    const to = new Date(`${t.slice(0, 7)}-01T12:00:00Z`)
    to.setUTCDate(0)
    return { from, to: to.toISOString().slice(0, 10) }
  }
  const dow = (new Date(`${t}T12:00:00Z`).getUTCDay() + 6) % 7
  const f = new Date(`${t}T12:00:00Z`)
  f.setUTCDate(f.getUTCDate() - dow)
  return { from: f.toISOString().slice(0, 10) }
}

/**
 * Dziennik budowy: wpisy pracowników z WhatsAppa dla projektu (albo wpisy bez budowy, gdy projectId = null).
 * Przegląd (zatwierdź / odrzuć / rozwiązany), poprawki, przypięcie do budowy i przeniesienie do kosztów.
 */
export function SiteJournal({
  companyId,
  projectId,
  projects,
  onChanged,
}: {
  companyId: string
  projectId: string | null
  /** Budowy do przypięcia wpisów (lista „bez budowy” albo przeniesienie na inną) */
  projects?: { id: string; name: string }[]
  onChanged?: () => void
}) {
  const [rows, setRows] = useState<JournalEntryRow[] | null>(null)
  const [period, setPeriod] = useState<Period>('month')
  const [kind, setKind] = useState<EntryKind | 'all' | 'review' | 'photos'>('all')
  /** Ludzie przypisani teraz do tego projektu z rolą (opis na projekcie) */
  const [team, setTeam] = useState<{ id: string; name: string; role: string | null }[] | null>(null)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const [editing, setEditing] = useState<JournalEntryRow | null>(null)
  const [target, setTarget] = useState('')

  const load = useCallback(async () => {
    try {
      const p = periodFrom(projectId ? period : 'all')
      const qs = new URLSearchParams({
        company_id: companyId,
        ...(projectId ? { project_id: projectId } : { unassigned: '1' }),
        ...(p.from ? { from: p.from } : {}),
        ...(p.to ? { to: p.to } : {}),
      })
      const r = await api<{ entries: JournalEntryRow[] }>(`/api/site-workers/entries?${qs}`)
      setRows(r.entries)
      setPicked(new Set())
    } catch (e) {
      toast.error((e as Error).message)
      setRows([])
    }
  }, [companyId, projectId, period])
  useEffect(() => {
    load()
  }, [load])
  useEffect(() => {
    if (!projectId) return
    api<{ workers: { id: string; name: string; project: { id: string } | null; project_role?: string | null }[] }>(
      `/api/site-workers?company_id=${encodeURIComponent(companyId)}`,
    )
      .then(r =>
        setTeam(
          r.workers
            .filter(w => w.project?.id === projectId)
            .map(w => ({ id: w.id, name: w.name, role: w.project_role ?? null })),
        ),
      )
      .catch(() => setTeam([]))
  }, [companyId, projectId])

  // Galeria: wszystkie zdjęcia z wpisów (pracownicy z WhatsAppa), najnowsze pierwsze
  const photos = useMemo(
    () =>
      (rows ?? []).flatMap(r =>
        r.files.filter(f => f.mime.startsWith('image/')).map((f, i) => ({ key: `${r.id}-${i}`, url: f.url, row: r })),
      ),
    [rows],
  )

  const shown = useMemo(
    () =>
      (rows ?? []).filter(r =>
        kind === 'all' || kind === 'photos' ? true : kind === 'review' ? r.status === 'new' : r.kind === kind,
      ),
    [rows, kind],
  )

  // Godziny są SZACUNKOWE (nieoficjalne). Zaakceptowane = podpowiedź do wypłaty (Kadry) albo do faktury podwykonawcy.
  const hoursByWorker = useMemo(() => {
    const m = new Map<string, { name: string; hours: number; accepted: number; estimate: number | null }>()
    for (const r of rows ?? []) {
      if (r.kind !== 'hours' || r.status === 'rejected') continue
      const t = m.get(r.worker_id) ?? { name: r.worker_name, hours: 0, accepted: 0, estimate: 0 }
      t.hours += Number(r.hours) || 0
      if (r.status === 'approved' || r.status === 'in_costs') {
        t.accepted += Number(r.hours) || 0
        const c = laborCost(r.hours, r.hourly_rate)
        t.estimate = c === null || t.estimate === null ? null : t.estimate + c
      }
      m.set(r.worker_id, t)
    }
    return [...m.values()].sort((a, b) => b.hours - a.hours)
  }, [rows])
  const totalHours = hoursByWorker.reduce((s, w) => s + w.hours, 0)
  const totalAccepted = hoursByWorker.reduce((s, w) => s + w.accepted, 0)
  const totalEstimate = hoursByWorker.every(w => w.estimate !== null)
    ? hoursByWorker.reduce((s, w) => s + (w.estimate ?? 0), 0)
    : null

  const act = async (action: string, ids: string[], extra: Record<string, unknown> = {}, ok = 'Zapisano') => {
    if (!ids.length) return
    setBusy(true)
    try {
      const r = await api<{ moved?: number; skipped?: string[] }>('/api/site-workers/entries', {
        method: 'PATCH',
        body: JSON.stringify({ company_id: companyId, ids, action, ...extra }),
      })
      if (action === 'to_costs') {
        if (r.moved) toast.success(`Przeniesiono do kosztów: ${r.moved}`)
        if (r.skipped?.length)
          toast.warning(`Pominięte: ${r.skipped.slice(0, 4).join('; ')}${r.skipped.length > 4 ? '…' : ''}`)
        if (!r.moved && !r.skipped?.length) toast.info('Nic do przeniesienia (wpisy już w kosztach albo odrzucone)')
      } else toast.success(ok)
      await load()
      onChanged?.()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const toggle = (id: string, v: boolean) =>
    setPicked(prev => {
      const n = new Set(prev)
      if (v) n.add(id)
      else n.delete(id)
      return n
    })
  const sel = [...picked]
  const otherProjects = (projects ?? []).filter(p => p.id !== projectId)

  return (
    <div className="space-y-3">
      {projectId && team && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-muted/30 p-2 text-sm">
          <span className="font-medium">Zespół projektu:</span>
          {team.length === 0 ? (
            <span className="text-muted-foreground">
              nikt nie jest przypisany (Sprzedaż → Pracownicy na budowach → „przenieś” albo na WhatsAppie „przypisz Jan
              Kowalski do tego projektu jako brygadzista”)
            </span>
          ) : (
            team.map(t => (
              <span key={t.id} className="rounded-full border bg-background px-2 py-0.5">
                {t.name}
                {t.role && <span className="text-muted-foreground"> · {t.role}</span>}
              </span>
            ))
          )}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {projectId && (
          <select
            aria-label="Okres"
            className="h-9 rounded-md border bg-background px-2 text-sm"
            value={period}
            onChange={e => setPeriod(e.target.value as Period)}
          >
            <option value="week">Ten tydzień</option>
            <option value="month">Ten miesiąc</option>
            <option value="prev">Poprzedni miesiąc</option>
            <option value="all">Wszystko</option>
          </select>
        )}
        {(['all', 'review', 'hours', 'receipt', 'problem', 'progress', 'note'] as const).map(k => (
          <Button key={k} size="sm" variant={kind === k ? 'default' : 'outline'} onClick={() => setKind(k)}>
            {k === 'all'
              ? 'Wszystko'
              : k === 'review'
                ? `Do przejrzenia (${(rows ?? []).filter(r => r.status === 'new').length})`
                : ENTRY_KIND_LABEL[k]}
          </Button>
        ))}
        <Button size="sm" variant={kind === 'photos' ? 'default' : 'outline'} onClick={() => setKind('photos')}>
          <Camera className="mr-1 h-4 w-4" /> Zdjęcia ({photos.length})
        </Button>
      </div>

      <div className="flex flex-wrap items-start gap-4">
        <div className="min-w-0 flex-[999_1_520px] space-y-2">
          {sel.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-muted/40 p-2 text-sm">
              <span className="px-1 font-medium">Zaznaczone: {sel.length}</span>
              {projectId && (
                <>
                  <Button size="sm" disabled={busy} onClick={() => act('approve', sel, {}, 'Zaakceptowano')}>
                    <Check className="mr-1 h-4 w-4" /> Akceptuj
                  </Button>
                  <Button size="sm" variant="outline" disabled={busy} onClick={() => act('to_costs', sel)}>
                    <Wallet className="mr-1 h-4 w-4" /> Rachunki do kosztów
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() => act('undo_costs', sel, {}, 'Cofnięto z kosztów')}
                  >
                    <Undo2 className="mr-1 h-4 w-4" /> Cofnij z kosztów
                  </Button>
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => act('reject', sel, {}, 'Odrzucono')}>
                    <X className="mr-1 h-4 w-4" /> Odrzuć
                  </Button>
                </>
              )}
              {(projects?.length ?? 0) > 0 && (
                <span className="flex items-center gap-1">
                  <select
                    aria-label="Budowa"
                    className="h-8 max-w-[14rem] rounded-md border bg-background px-2 text-sm"
                    value={target}
                    onChange={e => setTarget(e.target.value)}
                  >
                    <option value="">{projectId ? 'Przenieś na budowę…' : 'Przypnij do budowy…'}</option>
                    {otherProjects.map(p => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy || !target}
                    onClick={() =>
                      act('set_project', sel, { project_id: target }, 'Przypięto do budowy').then(() => setTarget(''))
                    }
                  >
                    OK
                  </Button>
                </span>
              )}
            </div>
          )}

          {rows === null ? (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Wczytywanie…
            </p>
          ) : kind === 'photos' ? (
            photos.length === 0 ? (
              <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
                Brak zdjęć w tym okresie. Zdjęcia i paragony, które pracownicy przypisani do projektu wyślą MiSKi na
                WhatsAppie, pojawią się tutaj (nic się samo nie księguje).
              </p>
            ) : (
              <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
                {photos.map(ph => (
                  <li key={ph.key} className="overflow-hidden rounded-lg border bg-card">
                    <a href={ph.url} target="_blank" rel="noopener noreferrer" className="block">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={ph.url}
                        alt={`${ENTRY_KIND_LABEL[ph.row.kind]}: ${ph.row.worker_name}, ${plDay(ph.row.work_date)}`}
                        className="aspect-square w-full object-cover"
                        loading="lazy"
                      />
                    </a>
                    <div className="space-y-0.5 p-2 text-xs">
                      <div className="flex items-center justify-between gap-1">
                        <span className="truncate font-medium">{ph.row.worker_name}</span>
                        <Badge variant={ph.row.status === 'new' ? 'secondary' : 'outline'} className="shrink-0">
                          {ENTRY_STATUS_LABEL[ph.row.status]}
                        </Badge>
                      </div>
                      <p className="text-muted-foreground">
                        {ENTRY_KIND_LABEL[ph.row.kind]} · {plDay(ph.row.work_date)} {time(ph.row.created_at)}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            )
          ) : shown.length === 0 ? (
            <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
              {projectId
                ? 'Brak wpisów w tym okresie. Pracownicy dodają je na WhatsAppie, pisząc do MiSKI nazwę budowy i godziny, np. „Zielone 8h wylewka”.'
                : 'Brak wpisów bez budowy.'}
            </p>
          ) : (
            <ul className="space-y-2">
              {shown.map(r => {
                const Icon = KIND_ICON[r.kind]
                const cost =
                  r.kind === 'hours'
                    ? r.status === 'in_costs'
                      ? r.cost_amount
                      : laborCost(r.hours, r.hourly_rate)
                    : r.amount
                return (
                  <li
                    key={r.id}
                    className={`flex gap-3 rounded-lg border bg-card p-3 ${r.status === 'rejected' ? 'opacity-60' : ''}`}
                  >
                    <Checkbox
                      className="mt-1"
                      aria-label="Zaznacz wpis"
                      checked={picked.has(r.id)}
                      onCheckedChange={v => toggle(r.id, !!v)}
                    />
                    {r.files[0]?.mime.startsWith('image/') ? (
                      <a href={r.files[0].url} target="_blank" rel="noopener noreferrer" className="shrink-0">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={r.files[0].url}
                          alt={`Zdjęcie: ${ENTRY_KIND_LABEL[r.kind]}`}
                          className="h-16 w-16 rounded-md object-cover"
                        />
                      </a>
                    ) : r.files[0] ? (
                      <a
                        href={r.files[0].url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex h-16 w-16 shrink-0 items-center justify-center rounded-md bg-muted text-xs"
                      >
                        PDF
                      </a>
                    ) : null}
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-sm">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ${KIND_TONE[r.kind]}`}
                        >
                          <Icon className="h-3 w-3" /> {ENTRY_KIND_LABEL[r.kind]}
                        </span>
                        <span className="font-medium">{r.worker_name}</span>
                        <span className="text-xs text-muted-foreground">
                          {plDay(r.work_date)} · wysłane {time(r.created_at)}
                        </span>
                        <Badge
                          variant={r.status === 'new' ? 'secondary' : r.status === 'in_costs' ? 'default' : 'outline'}
                        >
                          {ENTRY_STATUS_LABEL[r.status]}
                        </Badge>
                      </div>
                      <p className="text-sm">
                        {r.kind === 'hours' && r.hours !== null && <b>{fmtHours(Number(r.hours))}</b>}
                        {r.kind === 'receipt' && (r.counterparty || r.amount !== null) && (
                          <b>
                            {[r.counterparty, r.amount !== null ? zl(Number(r.amount)) : null]
                              .filter(Boolean)
                              .join(' · ')}
                          </b>
                        )}
                        {r.description && (
                          <span>
                            {(r.kind === 'hours' && r.hours !== null) || r.amount !== null ? ' · ' : ''}
                            {r.description}
                          </span>
                        )}
                        {r.files.length > 1 && (
                          <span className="text-muted-foreground"> · {r.files.length} zdjęcia</span>
                        )}
                      </p>
                      {r.raw_text && r.raw_text !== r.description && (
                        <p className="truncate text-xs text-muted-foreground" title={r.raw_text}>
                          „{r.raw_text}”
                        </p>
                      )}
                      {cost !== null && r.kind === 'hours' && (
                        <p className="text-xs text-muted-foreground">Szacunkowo {zl(Number(cost))} (nieoficjalnie)</p>
                      )}
                      {r.kind === 'hours' && r.hourly_rate === null && (
                        <p className="text-xs text-muted-foreground">Bez stawki pracownika – bez szacunkowej kwoty.</p>
                      )}
                    </div>
                    <div className="flex shrink-0 flex-col gap-1">
                      {r.status !== 'in_costs' && (
                        <Button size="icon" variant="ghost" aria-label="Popraw wpis" onClick={() => setEditing(r)}>
                          <Pencil className="h-4 w-4" />
                        </Button>
                      )}
                      {r.kind === 'problem' && r.status !== 'resolved' && (
                        <Button
                          size="icon"
                          variant="ghost"
                          aria-label="Oznacz jako rozwiązany"
                          onClick={() => act('resolve', [r.id], {}, 'Oznaczono jako rozwiązany')}
                        >
                          <Check className="h-4 w-4" />
                        </Button>
                      )}
                      {(r.status === 'rejected' || r.status === 'resolved') && (
                        <Button
                          size="icon"
                          variant="ghost"
                          aria-label="Przywróć do przejrzenia"
                          onClick={() => act('reopen', [r.id], {}, 'Przywrócono')}
                        >
                          <RotateCcw className="h-4 w-4" />
                        </Button>
                      )}
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </div>

        {projectId && (
          <div className="w-full space-y-2 rounded-lg border p-4 sm:w-80 sm:flex-1">
            <p className="font-semibold">Godziny w okresie (szacunkowe)</p>
            {hoursByWorker.length === 0 ? (
              <p className="text-sm text-muted-foreground">Brak godzin.</p>
            ) : (
              <ul className="space-y-1 text-sm">
                {hoursByWorker.map(w => (
                  <li key={w.name} className="flex justify-between gap-2">
                    <span className="truncate">{w.name}</span>
                    <span className="text-right tabular-nums">
                      {fmtHours(round2(w.hours))}
                      {w.accepted > 0 && (
                        <span className="block text-xs text-muted-foreground">
                          zaakceptowane {fmtHours(round2(w.accepted))}
                          {w.estimate !== null && ` ≈ ${zl(w.estimate)}`}
                        </span>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <div className="flex justify-between border-t pt-2 text-sm font-semibold">
              <span>Razem</span>
              <span className="text-right tabular-nums">
                {fmtHours(round2(totalHours))}
                {totalAccepted > 0 && (
                  <span className="block text-xs font-normal text-muted-foreground">
                    zaakceptowane {fmtHours(round2(totalAccepted))}
                    {totalEstimate !== null && ` ≈ ${zl(totalEstimate)}`}
                  </span>
                )}
              </span>
            </div>
            <Button
              className="w-full"
              disabled={
                busy || !(rows ?? []).some(r => r.kind === 'receipt' && (r.status === 'new' || r.status === 'approved'))
              }
              onClick={() => {
                const ids = (rows ?? []).filter(r => r.status === 'approved' && r.kind === 'receipt').map(r => r.id)
                if (!ids.length) return toast.info('Najpierw zaakceptuj rachunki (zaznacz je i „Akceptuj”).')
                act('to_costs', ids)
              }}
            >
              <Wallet className="mr-2 h-4 w-4" /> Zaakceptowane rachunki do kosztów
            </Button>
            <p className="text-xs text-muted-foreground">
              Godziny od pracowników są szacunkowe i nie wchodzą do kosztów projektu. Po weryfikacji i akceptacji
              pojawiają się jako podpowiedź: dodatek do wypłaty w Kadrach albo kwota do faktury podwykonawcy. Oficjalne
              kwoty ustalają Kadry według wcześniejszych ustaleń. Rachunki po akceptacji trafiają do Moich dokumentów
              jako paragon przypięty do tej budowy.
            </p>
          </div>
        )}
      </div>

      <Dialog open={!!editing} onOpenChange={v => !v && setEditing(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Popraw wpis</DialogTitle>
            <DialogDescription>
              {editing?.worker_name} · {editing ? ENTRY_KIND_LABEL[editing.kind] : ''}
            </DialogDescription>
          </DialogHeader>
          {editing && (
            <EditForm
              key={editing.id}
              row={editing}
              busy={busy}
              onSave={async patch => {
                await act('edit', [editing.id], patch, 'Poprawiono wpis')
                setEditing(null)
              }}
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}

function EditForm({
  row,
  busy,
  onSave,
}: {
  row: JournalEntryRow
  busy: boolean
  onSave: (patch: Record<string, unknown>) => Promise<void>
}) {
  const [date, setDate] = useState(row.work_date)
  const [hours, setHours] = useState(row.hours !== null ? String(row.hours) : '')
  const [amount, setAmount] = useState(row.amount !== null ? String(row.amount) : '')
  const [desc, setDesc] = useState(row.description ?? '')
  return (
    <form
      className="space-y-3"
      onSubmit={e => {
        e.preventDefault()
        onSave({
          work_date: date,
          description: desc,
          ...(row.kind === 'hours' ? { hours } : {}),
          ...(row.kind === 'receipt' ? { amount } : {}),
        })
      }}
    >
      <div className="space-y-1">
        <Label htmlFor="sj-date">Dzień pracy</Label>
        <Input id="sj-date" type="date" value={date} onChange={e => setDate(e.target.value)} />
      </div>
      {row.kind === 'hours' && (
        <div className="space-y-1">
          <Label htmlFor="sj-hours">Godziny</Label>
          <Input id="sj-hours" inputMode="decimal" value={hours} onChange={e => setHours(e.target.value)} />
        </div>
      )}
      {row.kind === 'receipt' && (
        <div className="space-y-1">
          <Label htmlFor="sj-amount">Kwota brutto (грн)</Label>
          <Input id="sj-amount" inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} />
        </div>
      )}
      <div className="space-y-1">
        <Label htmlFor="sj-desc">Opis prac</Label>
        <Input id="sj-desc" value={desc} onChange={e => setDesc(e.target.value)} />
      </div>
      <DialogFooter>
        <Button type="submit" disabled={busy}>
          {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Zapisz
        </Button>
      </DialogFooter>
    </form>
  )
}
