'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { CheckCircle2, ClipboardCheck, History, Loader2, Pencil, Plus, Printer, Send, Undo2, Users } from 'lucide-react'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'
import { api } from '@/lib/http/client'
import { TT, timesheetHolidays } from '@/lib/hr/timesheets/texts'
import {
  canDo,
  daysOf,
  EDITABLE,
  rowTotal,
  sheetTotal,
  weekdayOf,
  type Timesheet,
  type TimesheetEvent,
  type TimesheetRow,
  type TimesheetStatus,
  type WorkGroup,
} from '@/lib/hr/timesheets/core'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Checkbox } from '@/components/ui/checkbox'
import { Textarea } from '@/components/ui/textarea'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'

interface WorkerLite {
  id: string
  first_name: string
  last_name: string
  position?: string | null
}
interface SheetSummary {
  id: string
  group_id: string
  status: TimesheetStatus
  total: number
  submitted_name: string | null
  submitted_at: string | null
  return_note: string | null
}
interface Overview {
  hr: boolean
  me: string
  groups: WorkGroup[]
  sheets: SheetSummary[]
  workers: WorkerLite[]
  members: { id: string; name: string; role: string }[]
  pending: { id: string; group_id: string; period: string; submitted_name: string | null }[]
}
interface Detail {
  sheet: Timesheet
  group: WorkGroup | null
  workers: WorkerLite[]
  events: TimesheetEvent[]
  hr: boolean
  leader: boolean
}

const periodOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
const periodLabel = (p: string) => {
  const [y, m] = p.split('-').map(Number)
  return `${TT.months[m - 1]} ${y}`
}
function periods() {
  const out: string[] = []
  const d = new Date()
  d.setDate(1)
  d.setMonth(d.getMonth() + 1)
  for (let i = 0; i < 15; i++) {
    out.push(periodOf(d))
    d.setMonth(d.getMonth() - 1)
  }
  return out
}
const fmtH = (n: number) => n.toLocaleString(TT.locale, { maximumFractionDigits: 2 })
const fmtTime = (iso: string) => new Date(iso).toLocaleString(TT.locale, { dateStyle: 'short', timeStyle: 'short' })
const personName = (w: WorkerLite) => `${w.last_name} ${w.first_name}`

const STATUS_STYLE: Record<string, string> = {
  none: 'bg-muted text-muted-foreground',
  draft: 'bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-100',
  submitted: 'bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-100',
  accepted: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-900/40 dark:text-emerald-100',
  returned: 'bg-red-100 text-red-900 dark:bg-red-900/40 dark:text-red-100',
}
export function StatusBadge({ status }: { status: string | null }) {
  const s = status ?? 'none'
  return <Badge className={`border-0 ${STATUS_STYLE[s] ?? ''}`}>{TT.status[s] ?? s}</Badge>
}

/** Listy godzin od brygadzistów: brygadzista wypełnia i zatwierdza, Kadry przyjmują albo zwracają. */
export function TimesheetsScreen() {
  const { activeCompany } = useApp()
  const companyId = activeCompany?.id
  const router = useRouter()
  const search = useSearchParams()
  const listParam = search?.get('lista') ?? null
  const [period, setPeriod] = useState(() => periodOf(new Date()))
  const [data, setData] = useState<Overview | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [open, setOpen] = useState<{ groupId: string; sheetId: string | null } | null>(null)
  const [groupDialog, setGroupDialog] = useState<WorkGroup | 'new' | null>(null)

  const load = useCallback(() => {
    if (!companyId) return
    setLoading(true)
    api<Overview>(`/api/hr/timesheets/lists?companyId=${encodeURIComponent(companyId)}&period=${period}`)
      .then(d => {
        setData(d)
        setError(null)
      })
      .catch(e => setError((e as Error).message))
      .finally(() => setLoading(false))
  }, [companyId, period])
  useEffect(load, [load])

  // Link z powiadomienia: ?lista=<id> otwiera tę listę (i jej miesiąc)
  useEffect(() => {
    if (!listParam) return
    api<Detail>(`/api/hr/timesheets/lists/${listParam}`)
      .then(d => {
        setPeriod(d.sheet.period)
        setOpen({ groupId: d.sheet.group_id, sheetId: d.sheet.id })
      })
      .catch(e => toast.error((e as Error).message))
  }, [listParam])

  const sheetByGroup = useMemo(() => new Map((data?.sheets ?? []).map(s => [s.group_id, s])), [data])
  const memberName = useMemo(() => new Map((data?.members ?? []).map(m => [m.id, m.name])), [data])
  const groupName = useMemo(() => new Map((data?.groups ?? []).map(g => [g.id, g.name])), [data])
  const visibleGroups = (data?.groups ?? []).filter(g => g.active || data?.hr)

  const closeEditor = () => {
    setOpen(null)
    if (listParam) router.replace('/hr/listy-godzin')
    load()
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap items-end gap-4">
          <div className="space-y-1">
            <Label>{TT.month}</Label>
            <Select
              value={period}
              onValueChange={v => {
                setPeriod(v)
                setOpen(null)
              }}
            >
              <SelectTrigger aria-label={TT.month} className="w-48">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {periods().map(p => (
                  <SelectItem key={p} value={p}>
                    {periodLabel(p)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <h1 className="flex items-center gap-2 text-3xl font-bold">
              <ClipboardCheck className="h-7 w-7" /> {TT.title}
            </h1>
            <p className="max-w-3xl text-muted-foreground">{data?.hr ? TT.subtitle : TT.subtitleLeader}</p>
          </div>
        </div>
        {data?.hr && (
          <div className="flex flex-wrap gap-2">
            <Link href="/hr/attendance">
              <Button variant="outline">{TT.attendanceLink}</Button>
            </Link>
            <Button onClick={() => setGroupDialog('new')}>
              <Plus className="mr-2 h-4 w-4" /> {TT.newGroup}
            </Button>
          </div>
        )}
      </div>

      {error && <p className="rounded-md border border-red-300 p-3 text-sm text-red-700">{error}</p>}

      {data?.hr && data.pending.length > 0 && (
        <Card className="border-amber-300">
          <CardHeader className="pb-2">
            <CardTitle className="text-lg">
              {TT.toAccept} ({data.pending.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            {data.pending.map(p => (
              <Button
                key={p.id}
                variant="outline"
                size="sm"
                onClick={() => {
                  setPeriod(p.period)
                  setOpen({ groupId: p.group_id, sheetId: p.id })
                }}
              >
                {groupName.get(p.group_id) ?? '…'} · {periodLabel(p.period)}
                {p.submitted_name ? ` · ${p.submitted_name}` : ''}
              </Button>
            ))}
          </CardContent>
        </Card>
      )}

      {open && data ? (
        <TimesheetEditor
          key={`${open.groupId}-${period}-${open.sheetId ?? 'new'}`}
          companyId={companyId!}
          period={period}
          group={data.groups.find(g => g.id === open.groupId) ?? null}
          sheetId={open.sheetId ?? sheetByGroup.get(open.groupId)?.id ?? null}
          workers={data.workers}
          onClose={closeEditor}
          onSaved={id => setOpen({ groupId: open.groupId, sheetId: id })}
        />
      ) : (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <Users className="h-5 w-5" /> {data?.hr ? TT.groups : periodLabel(period)}
            </CardTitle>
            {data?.hr && <CardDescription>{TT.groupsHint}</CardDescription>}
          </CardHeader>
          <CardContent>
            {loading ? (
              <Loader2 className="h-5 w-5 animate-spin" />
            ) : !visibleGroups.length ? (
              <p className="text-muted-foreground">{data?.hr ? TT.noGroups : TT.noGroupsLeader}</p>
            ) : (
              <div className="divide-y">
                {visibleGroups.map(g => {
                  const s = sheetByGroup.get(g.id)
                  return (
                    <div key={g.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                      <div className="min-w-0">
                        <p className="font-medium">
                          {g.name}
                          {!g.active && <span className="ml-2 text-xs text-muted-foreground">({TT.inactive})</span>}
                        </p>
                        <p className="text-sm text-muted-foreground">
                          {g.worker_ids.length} {TT.people}
                          {data?.hr && g.leader_user_ids.length > 0 && (
                            <> · {g.leader_user_ids.map(id => memberName.get(id) ?? '…').join(', ')}</>
                          )}
                          {s ? ` · ${fmtH(s.total)} ${TT.hoursShort}` : ''}
                          {s?.submitted_name ? ` · ${s.submitted_name}` : ''}
                        </p>
                        {s?.status === 'returned' && s.return_note && (
                          <p className="text-sm text-red-700">„{s.return_note}”</p>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        <StatusBadge status={s?.status ?? null} />
                        {data?.hr && (
                          <Button variant="ghost" size="sm" onClick={() => setGroupDialog(g)} title={TT.editGroup}>
                            <Pencil className="h-4 w-4" />
                          </Button>
                        )}
                        <Button size="sm" onClick={() => setOpen({ groupId: g.id, sheetId: s?.id ?? null })}>
                          {s && !EDITABLE.includes(s.status) ? TT.open : TT.fill}
                        </Button>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {groupDialog && data && (
        <GroupDialog
          companyId={companyId!}
          group={groupDialog === 'new' ? null : groupDialog}
          members={data.members}
          workers={data.workers}
          onClose={changed => {
            setGroupDialog(null)
            if (changed) load()
          }}
        />
      )}
    </div>
  )
}

function TimesheetEditor({
  companyId,
  period,
  group,
  sheetId,
  workers,
  onClose,
  onSaved,
}: {
  companyId: string
  period: string
  group: WorkGroup | null
  sheetId: string | null
  workers: WorkerLite[]
  onClose: () => void
  onSaved: (id: string) => void
}) {
  const n = daysOf(period)
  const [detail, setDetail] = useState<Detail | null>(null)
  const [rows, setRows] = useState<TimesheetRow[]>([])
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(!!sheetId)
  const [dirty, setDirty] = useState(false)
  const [submitOpen, setSubmitOpen] = useState(false)
  const [returnOpen, setReturnOpen] = useState(false)

  const groupWorkers = useMemo(() => {
    const pool = new Map([...workers, ...(detail?.workers ?? [])].map(w => [w.id, w]))
    const ids = [...new Set([...(group?.worker_ids ?? detail?.group?.worker_ids ?? []), ...rows.map(r => r.worker_id)])]
    return ids
      .map(id => pool.get(id))
      .filter((w): w is WorkerLite => !!w)
      .sort((a, b) => personName(a).localeCompare(personName(b), TT.locale))
  }, [workers, detail, group, rows])

  const applySheet = (d: Detail) => {
    setDetail(d)
    setRows(d.sheet.rows)
    setNote(d.sheet.note ?? '')
    setDirty(false)
  }

  useEffect(() => {
    if (!sheetId) return
    setLoading(true)
    api<Detail>(`/api/hr/timesheets/lists/${sheetId}`)
      .then(applySheet)
      .catch(e => toast.error((e as Error).message))
      .finally(() => setLoading(false))
  }, [sheetId])

  const status = detail?.sheet.status ?? null
  const who = { leader: detail ? detail.leader : true, hr: detail ? detail.hr : false }
  // bez zapisanej listy: może ją zacząć każdy, kto widzi grupę (Kadry albo brygadzista)
  const editable = !detail || canDo('save', status, { leader: true, hr: true })
  const year = Number(period.slice(0, 4))
  const holidays = useMemo(() => timesheetHolidays(year), [year])
  const dayInfo = Array.from({ length: n }, (_, i) => {
    const wd = weekdayOf(period, i + 1)
    const date = `${period}-${String(i + 1).padStart(2, '0')}`
    return { day: i + 1, wd, off: wd === 0 || wd === 6 || holidays.has(date), holiday: holidays.get(date) }
  })

  const hoursOf = (workerId: string) =>
    rows.find(r => r.worker_id === workerId)?.hours ?? Array.from({ length: n }, () => 0)
  const setCell = (workerId: string, day: number, v: number) => {
    setDirty(true)
    setRows(prev => {
      const cur = prev.find(r => r.worker_id === workerId)
      const hours = [...(cur?.hours ?? Array.from({ length: n }, () => 0))]
      while (hours.length < n) hours.push(0)
      hours[day - 1] = v
      return cur
        ? prev.map(r => (r.worker_id === workerId ? { ...r, hours } : r))
        : [...prev, { worker_id: workerId, hours }]
    })
  }
  const fillDefault = () => {
    setDirty(true)
    setRows(groupWorkers.map(w => ({ worker_id: w.id, hours: dayInfo.map(d => (d.off ? 0 : 8)) })))
  }
  const clearAll = () => {
    setDirty(true)
    setRows(groupWorkers.map(w => ({ worker_id: w.id, hours: dayInfo.map(() => 0) })))
  }

  const save = async (): Promise<string | null> => {
    const gid = group?.id ?? detail?.sheet.group_id
    if (!gid) return null
    setBusy(true)
    try {
      const allRows = groupWorkers.map(w => ({ worker_id: w.id, hours: hoursOf(w.id) }))
      const r = await api<{ sheet: Timesheet }>('/api/hr/timesheets/lists', {
        method: 'PUT',
        body: JSON.stringify({ company_id: companyId, group_id: gid, period, rows: allRows, note: note || null }),
      })
      setDirty(false)
      if (!detail) onSaved(r.sheet.id)
      else {
        const d = await api<Detail>(`/api/hr/timesheets/lists/${r.sheet.id}`)
        applySheet(d)
      }
      return r.sheet.id
    } catch (e) {
      toast.error((e as Error).message)
      return null
    } finally {
      setBusy(false)
    }
  }

  const act = async (action: 'submit' | 'withdraw' | 'accept' | 'return', extra: Record<string, unknown> = {}) => {
    let id = detail?.sheet.id ?? null
    if (action === 'submit' && (dirty || !id)) id = await save()
    if (!id) return false
    setBusy(true)
    try {
      await api(`/api/hr/timesheets/lists/${id}`, { method: 'POST', body: JSON.stringify({ action, ...extra }) })
      toast.success(
        action === 'submit'
          ? TT.submitted
          : action === 'withdraw'
            ? TT.withdrawn
            : action === 'accept'
              ? TT.accepted
              : TT.returned,
      )
      applySheet(await api<Detail>(`/api/hr/timesheets/lists/${id}`))
      return true
    } catch (e) {
      toast.error((e as Error).message)
      return false
    } finally {
      setBusy(false)
    }
  }

  const total = sheetTotal(groupWorkers.map(w => ({ hours: hoursOf(w.id) })))
  const name = group?.name ?? detail?.group?.name ?? ''

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 space-y-0">
        <div>
          <CardTitle className="flex flex-wrap items-center gap-2 text-xl">
            {name} · {periodLabel(period)} <StatusBadge status={status ?? (rows.length ? 'draft' : null)} />
          </CardTitle>
          <CardDescription>
            {TT.total}: {fmtH(total)} {TT.hoursShort}
            {detail?.sheet.submitted_name && detail.sheet.submitted_at && (
              <>
                {' '}
                · {TT.printApprovedElectronically}: {detail.sheet.submitted_name}, {fmtTime(detail.sheet.submitted_at)}
              </>
            )}
          </CardDescription>
        </div>
        <div className="flex flex-wrap gap-2">
          {detail && (
            <a href={`/hr/listy-godzin/${detail.sheet.id}/druk`} target="_blank" rel="noreferrer">
              <Button variant="outline" size="sm">
                <Printer className="mr-2 h-4 w-4" /> {TT.print}
              </Button>
            </a>
          )}
          <Button variant="ghost" size="sm" onClick={onClose}>
            {TT.cancel}
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {loading ? (
          <Loader2 className="h-5 w-5 animate-spin" />
        ) : (
          <>
            {status === 'returned' && detail?.sheet.return_note && (
              <p className="rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-800 dark:bg-red-950/30 dark:text-red-200">
                {TT.status.returned}: „{detail.sheet.return_note}”
              </p>
            )}
            {status === 'submitted' && <p className="text-sm text-muted-foreground">{TT.readOnly}</p>}
            {status === 'accepted' && <p className="text-sm text-emerald-700">{TT.acceptedInfo}</p>}

            {editable && (
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" size="sm" onClick={fillDefault}>
                  {TT.copyDefault}
                </Button>
                <Button variant="ghost" size="sm" onClick={clearAll}>
                  {TT.clearAll}
                </Button>
              </div>
            )}

            <div className="overflow-x-auto rounded-md border">
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="bg-muted/60">
                    <th className="sticky left-0 z-10 min-w-[160px] bg-muted p-2 text-left">{TT.person}</th>
                    {dayInfo.map(d => (
                      <th
                        key={d.day}
                        title={d.holiday}
                        className={`min-w-[38px] p-1 text-center font-normal ${d.off ? 'bg-red-50 text-red-700 dark:bg-red-950/30 dark:text-red-300' : ''}`}
                      >
                        <div className="font-semibold">{d.day}</div>
                        <div>{TT.weekdaysShort[d.wd]}</div>
                      </th>
                    ))}
                    <th className="min-w-[56px] p-2 text-right">{TT.total}</th>
                  </tr>
                </thead>
                <tbody>
                  {groupWorkers.map(w => {
                    const hrs = hoursOf(w.id)
                    return (
                      <tr key={w.id} className="border-t">
                        <td className="sticky left-0 z-10 bg-background p-2 font-medium">{personName(w)}</td>
                        {dayInfo.map(d => (
                          <td key={d.day} className={`p-0.5 ${d.off ? 'bg-red-50/60 dark:bg-red-950/20' : ''}`}>
                            {editable ? (
                              <input
                                inputMode="decimal"
                                aria-label={`${personName(w)} ${d.day}`}
                                className="h-7 w-9 rounded border bg-background text-center text-xs"
                                value={hrs[d.day - 1] ? String(hrs[d.day - 1]).replace('.', ',') : ''}
                                onChange={e => {
                                  const raw = e.target.value.replace(',', '.').trim()
                                  const v = raw === '' ? 0 : Number(raw)
                                  if (Number.isFinite(v) && v >= 0 && v <= 24) setCell(w.id, d.day, v)
                                }}
                              />
                            ) : (
                              <div className="text-center">{hrs[d.day - 1] ? fmtH(hrs[d.day - 1]) : ''}</div>
                            )}
                          </td>
                        ))}
                        <td className="p-2 text-right font-semibold">{fmtH(rowTotal({ hours: hrs }))}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>

            <div className="space-y-1">
              <Label>{TT.note}</Label>
              <Textarea
                aria-label={TT.note}
                value={note}
                disabled={!editable}
                maxLength={1000}
                onChange={e => {
                  setNote(e.target.value)
                  setDirty(true)
                }}
              />
            </div>

            <div className="flex flex-wrap gap-2">
              {editable && (
                <>
                  <Button variant="outline" disabled={busy} onClick={() => save()}>
                    {TT.saveDraft}
                  </Button>
                  <Button disabled={busy || !groupWorkers.length} onClick={() => setSubmitOpen(true)}>
                    <Send className="mr-2 h-4 w-4" /> {TT.submit}
                  </Button>
                </>
              )}
              {detail && canDo('withdraw', status, who) && (
                <Button variant="outline" disabled={busy} onClick={() => act('withdraw')}>
                  <Undo2 className="mr-2 h-4 w-4" /> {TT.withdraw}
                </Button>
              )}
              {detail && canDo('accept', status, who) && (
                <Button disabled={busy} onClick={() => act('accept')}>
                  <CheckCircle2 className="mr-2 h-4 w-4" /> {TT.accept}
                </Button>
              )}
              {detail && canDo('return', status, who) && (
                <Button variant="destructive" disabled={busy} onClick={() => setReturnOpen(true)}>
                  {TT.returnBtn}
                </Button>
              )}
              {busy && <Loader2 className="h-5 w-5 animate-spin self-center" />}
            </div>

            {!!detail?.events.length && (
              <div className="space-y-1">
                <p className="flex items-center gap-1 text-sm font-medium">
                  <History className="h-4 w-4" /> {TT.history}
                </p>
                <ul className="space-y-0.5 text-sm text-muted-foreground">
                  {detail.events.map(e => (
                    <li key={e.id}>
                      {fmtTime(e.created_at)} · {TT.events[e.action] ?? e.action}
                      {e.user_name ? ` · ${e.user_name}` : ''}
                      {e.note ? ` · „${e.note}”` : ''}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}
      </CardContent>

      {submitOpen && (
        <SubmitDialog
          busy={busy}
          onClose={() => setSubmitOpen(false)}
          onSubmit={async name => {
            if (await act('submit', { confirm: true, name })) setSubmitOpen(false)
          }}
        />
      )}
      {returnOpen && (
        <ReturnDialog
          busy={busy}
          onClose={() => setReturnOpen(false)}
          onSubmit={async text => {
            if (await act('return', { note: text })) setReturnOpen(false)
          }}
        />
      )}
    </Card>
  )
}

function SubmitDialog({
  busy,
  onClose,
  onSubmit,
}: {
  busy: boolean
  onClose: () => void
  onSubmit: (name: string) => void
}) {
  const { currentUser } = useApp()
  const [confirm, setConfirm] = useState(false)
  const [name, setName] = useState(currentUser?.name ?? '')
  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{TT.submitTitle}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1">
            <Label>{TT.submitName}</Label>
            <Input aria-label={TT.submitName} value={name} maxLength={120} onChange={e => setName(e.target.value)} />
          </div>
          <label className="flex items-start gap-2 text-sm">
            <Checkbox checked={confirm} onCheckedChange={c => setConfirm(c === true)} className="mt-0.5" />
            {TT.submitConfirm}
          </label>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            {TT.cancel}
          </Button>
          <Button disabled={!confirm || !name.trim() || busy} onClick={() => onSubmit(name.trim())}>
            <Send className="mr-2 h-4 w-4" /> {TT.submit}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function ReturnDialog({
  busy,
  onClose,
  onSubmit,
}: {
  busy: boolean
  onClose: () => void
  onSubmit: (note: string) => void
}) {
  const [text, setText] = useState('')
  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{TT.returnBtn}</DialogTitle>
        </DialogHeader>
        <div className="space-y-1">
          <Label>{TT.returnNote}</Label>
          <Textarea aria-label={TT.returnNote} value={text} maxLength={1000} onChange={e => setText(e.target.value)} />
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            {TT.cancel}
          </Button>
          <Button variant="destructive" disabled={!text.trim() || busy} onClick={() => onSubmit(text.trim())}>
            {TT.returnBtn}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function GroupDialog({
  companyId,
  group,
  members,
  workers,
  onClose,
}: {
  companyId: string
  group: WorkGroup | null
  members: { id: string; name: string }[]
  workers: WorkerLite[]
  onClose: (changed: boolean) => void
}) {
  const [name, setName] = useState(group?.name ?? '')
  const [leaders, setLeaders] = useState<string[]>(group?.leader_user_ids ?? [])
  const [ids, setIds] = useState<string[]>(group?.worker_ids ?? [])
  const [active, setActive] = useState(group?.active ?? true)
  const [busy, setBusy] = useState(false)
  const toggle = (list: string[], id: string, on: boolean) =>
    on ? [...new Set([...list, id])] : list.filter(x => x !== id)

  const save = async () => {
    setBusy(true)
    try {
      await api('/api/hr/timesheets/groups', {
        method: 'POST',
        body: JSON.stringify({
          company_id: companyId,
          id: group?.id,
          name,
          leader_user_ids: leaders,
          worker_ids: ids,
          active,
        }),
      })
      toast.success(TT.saved)
      onClose(true)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const remove = async () => {
    if (!group || !window.confirm(TT.deleteConfirm)) return
    setBusy(true)
    try {
      await api(`/api/hr/timesheets/groups?companyId=${encodeURIComponent(companyId)}&id=${group.id}`, {
        method: 'DELETE',
      })
      onClose(true)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={o => !o && onClose(false)}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{group ? TT.editGroup : TT.newGroup}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1">
            <Label>{TT.groupName}</Label>
            <Input aria-label={TT.groupName} value={name} maxLength={120} onChange={e => setName(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label>{TT.leaders}</Label>
            <p className="text-xs text-muted-foreground">{TT.leadersHint}</p>
            <div className="grid max-h-40 gap-1 overflow-y-auto rounded-md border p-2 sm:grid-cols-2">
              {members.map(m => (
                <label key={m.id} className="flex items-center gap-2 text-sm">
                  <Checkbox
                    checked={leaders.includes(m.id)}
                    onCheckedChange={c => setLeaders(toggle(leaders, m.id, c === true))}
                  />
                  {m.name}
                </label>
              ))}
            </div>
          </div>
          <div className="space-y-1">
            <Label>
              {TT.workers} ({ids.length})
            </Label>
            {!workers.length ? (
              <p className="text-sm text-muted-foreground">{TT.noWorkers}</p>
            ) : (
              <div className="grid max-h-60 gap-1 overflow-y-auto rounded-md border p-2 sm:grid-cols-2">
                {workers.map(w => (
                  <label key={w.id} className="flex items-center gap-2 text-sm">
                    <Checkbox
                      checked={ids.includes(w.id)}
                      onCheckedChange={c => setIds(toggle(ids, w.id, c === true))}
                    />
                    {personName(w)}
                    {w.position ? <span className="text-xs text-muted-foreground">· {w.position}</span> : null}
                  </label>
                ))}
              </div>
            )}
          </div>
          {group && (
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={active} onCheckedChange={c => setActive(c === true)} /> {TT.activeLabel}
            </label>
          )}
        </div>
        <DialogFooter className="gap-2 sm:justify-between">
          {group ? (
            <Button variant="ghost" className="text-red-600" disabled={busy} onClick={remove}>
              {TT.delete}
            </Button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <Button variant="ghost" onClick={() => onClose(false)}>
              {TT.cancel}
            </Button>
            <Button disabled={busy || !name.trim()} onClick={save}>
              {TT.save}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
