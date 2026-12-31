'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  FileText,
  Loader2,
  Pencil,
  Plus,
  Printer,
  Trash2,
  Wrench,
} from 'lucide-react'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'
import { APP_LOCALE } from '@/lib/country'
import { api } from '@/lib/http/client'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { fmtDate, fmtMoney, Page } from '@/components/historia-pojazdow/ui'
import { selectCls } from '@/components/zlecenia/ui'
import { entryValue, isBillable, isSettled, timeTotals, type TimeEntry } from '@/lib/job-time/core'
import { todayLocal } from '@/lib/vehicle-history/core'

interface Job {
  key: string
  name: string
  open: boolean
}
interface Data {
  entries: TimeEntry[]
  jobs: Job[]
  workers: { name: string; cost_rate: number | null; bill_rate: number | null }[]
  /** false = Fakturzysta i „Tylko podgląd”: bez kosztu godziny i kosztu robocizny */
  can_see_costs: boolean
}
const EMPTY = { worker: '', work_date: '', hours: '', job: '', description: '', cost_rate: '', bill_rate: '' }
type Form = typeof EMPTY

const jobKey = (e: TimeEntry) =>
  e.project_id ? `p:${e.project_id}` : e.service_order_id ? `z:${e.service_order_id}` : ''
const dec = (n: number | null) => (n === null ? '' : String(n).replace('.', ','))
const fmtHours = (n: number) => `${n.toLocaleString(APP_LOCALE, { maximumFractionDigits: 2 })} godz.`

function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split('-').map(Number)
  const d = new Date(Date.UTC(y, m - 1 + by, 1))
  return d.toISOString().slice(0, 7)
}
const monthEnd = (month: string) => {
  const [y, m] = month.split('-').map(Number)
  return `${month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`
}

/** Czas pracy na zleceniach: wpisy godzin, sumy na zlecenie, faktura za godziny, zestawienie do wydruku. */
export default function JobTimePage() {
  const { activeCompany } = useApp()
  const companyId = activeCompany?.id
  const router = useRouter()
  const today = todayLocal()
  const [month, setMonth] = useState(today.slice(0, 7))
  const [d, setD] = useState<Data | null>(null)
  const [failed, setFailed] = useState('')
  const [form, setForm] = useState<Form>({ ...EMPTY, work_date: today })
  const [editId, setEditId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [worker, setWorker] = useState('')
  const [job, setJob] = useState('')
  const [picked, setPicked] = useState<Set<string>>(new Set())

  const load = useCallback(
    async (current: () => boolean = () => true) => {
      if (!companyId) return
      try {
        const q = new URLSearchParams({ company_id: companyId, od: `${month}-01`, do: monthEnd(month) })
        const r = await api<Data>(`/api/czas-zlecen?${q}`)
        if (!current()) return
        setD(r)
        setFailed('')
        setPicked(new Set())
      } catch (e) {
        if (current()) setFailed((e as Error).message)
      }
    },
    [companyId, month],
  )
  useEffect(() => {
    let active = true
    void load(() => active)
    return () => {
      active = false
    }
  }, [load])

  const jobs = useMemo(() => new Map((d?.jobs ?? []).map(j => [j.key, j.name])), [d])
  const jobName = (e: TimeEntry) => jobs.get(jobKey(e)) ?? ''
  const entries = (d?.entries ?? []).filter(
    e => (!worker || e.worker === worker) && (!job || (job === 'none' ? !jobKey(e) : jobKey(e) === job)),
  )
  const totals = timeTotals(entries)
  const seesCosts = !!d?.can_see_costs
  const byJob = [...new Set(entries.map(jobKey))]
    .map(k => ({ key: k, name: jobs.get(k) ?? 'Bez zlecenia', ...timeTotals(entries.filter(e => jobKey(e) === k)) }))
    .sort((a, b) => b.hours - a.hours)

  async function act(fn: () => Promise<unknown>, ok: string) {
    setBusy(true)
    try {
      await fn()
      await load()
      toast.success(ok)
      return true
    } catch (e) {
      toast.error((e as Error).message)
      return false
    } finally {
      setBusy(false)
    }
  }
  const pickWorker = (name: string) => {
    const w = d?.workers.find(x => x.name === name)
    // Stawki z ostatniego wpisu tej osoby; wpisanych ręcznie nie zmieniamy
    setForm(f => ({
      ...f,
      worker: name,
      cost_rate: f.cost_rate || (w ? dec(w.cost_rate) : ''),
      bill_rate: f.bill_rate || (w ? dec(w.bill_rate) : ''),
    }))
  }
  async function save() {
    const ok = await act(
      () =>
        editId
          ? api(`/api/czas-zlecen/${editId}`, { method: 'PATCH', body: JSON.stringify(form) })
          : api('/api/czas-zlecen', { method: 'POST', body: JSON.stringify({ company_id: companyId, ...form }) }),
      editId ? 'Zmieniono wpis.' : 'Dodano godziny.',
    )
    if (!ok) return
    // Następny wpis zwykle dotyczy tej samej osoby i zlecenia
    setForm(f => (editId ? { ...EMPTY, work_date: today } : { ...f, hours: '', description: '' }))
    setEditId(null)
  }
  const edit = (e: TimeEntry) => {
    setEditId(e.id)
    setForm({
      worker: e.worker,
      work_date: e.work_date,
      hours: dec(e.hours),
      job: jobKey(e),
      description: e.description ?? '',
      cost_rate: dec(e.cost_rate),
      bill_rate: dec(e.bill_rate),
    })
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }
  const remove = (e: TimeEntry) => {
    if (window.confirm(`Usunąć wpis: ${e.worker}, ${fmtHours(e.hours)}?`))
      void act(() => api(`/api/czas-zlecen/${e.id}`, { method: 'DELETE' }), 'Usunięto wpis.')
  }
  const canPick = (e: TimeEntry) => isBillable(e) && !e.service_order_id
  const pickable = entries.filter(canPick).slice(0, 100)
  const pickedValue = entries.filter(e => picked.has(e.id)).reduce((s, e) => s + entryValue(e), 0)
  const toggle = (id: string) =>
    setPicked(p => {
      const n = new Set(p)
      if (!n.delete(id)) n.add(id)
      return n
    })

  if (!companyId) return <p className="p-6 text-muted-foreground">Wybierz firmę.</p>
  const field = (k: keyof Form, label: string, extra?: { type?: string; placeholder?: string; list?: string }) => (
    <div className="space-y-1">
      <Label htmlFor={`cz-${k}`}>{label}</Label>
      <Input
        id={`cz-${k}`}
        type={extra?.type}
        list={extra?.list}
        placeholder={extra?.placeholder}
        value={form[k]}
        onChange={e => (k === 'worker' ? pickWorker(e.target.value) : setForm(f => ({ ...f, [k]: e.target.value })))}
      />
    </div>
  )
  const monthLabel = new Date(`${month}-15T12:00:00`).toLocaleDateString(APP_LOCALE, { month: 'long', year: 'numeric' })

  return (
    <>
      <div className="print:hidden">
        <Page>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h1 className="flex items-center gap-2 text-2xl font-semibold">
              <Clock className="h-6 w-6 text-primary" /> Czas pracy na zleceniach
            </h1>
            <div className="flex items-center gap-1">
              <Button variant="ghost" aria-label="Poprzedni miesiąc" onClick={() => setMonth(m => shiftMonth(m, -1))}>
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <span className="min-w-36 text-center font-medium">{monthLabel}</span>
              <Button variant="ghost" aria-label="Następny miesiąc" onClick={() => setMonth(m => shiftMonth(m, 1))}>
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          </div>
          {failed && (
            <p className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">{failed}</p>
          )}

          <Card>
            <CardHeader>
              <CardTitle className="text-base">{editId ? 'Zmień wpis' : 'Dodaj godziny'}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-4">
                {field('worker', 'Kto pracował', { list: 'cz-workers' })}
                <datalist id="cz-workers">
                  {(d?.workers ?? []).map(w => (
                    <option key={w.name} value={w.name} />
                  ))}
                </datalist>
                {field('work_date', 'Dzień', { type: 'date' })}
                {field('hours', 'Ile godzin', { placeholder: 'np. 2,5 albo 2:30' })}
                <div className="space-y-1">
                  <Label htmlFor="cz-job">Zlecenie albo projekt</Label>
                  <select
                    id="cz-job"
                    className={selectCls}
                    value={form.job}
                    onChange={e => setForm(f => ({ ...f, job: e.target.value }))}
                  >
                    <option value="">bez zlecenia</option>
                    {(d?.jobs ?? [])
                      .filter(j => j.open || j.key === form.job)
                      .map(j => (
                        <option key={j.key} value={j.key}>
                          {j.name}
                        </option>
                      ))}
                  </select>
                </div>
                <div className="sm:col-span-2">{field('description', 'Co zrobiono')}</div>
                {seesCosts && field('cost_rate', 'Koszt godziny (грн)')}
                {field('bill_rate', 'Stawka netto dla klienta (грн)', { placeholder: 'puste = nie rozliczamy' })}
              </div>
              <div className="flex gap-2">
                <Button disabled={busy || !form.worker.trim() || !form.hours.trim()} onClick={save}>
                  {editId ? <Pencil className="mr-1.5 h-4 w-4" /> : <Plus className="mr-1.5 h-4 w-4" />}{' '}
                  {editId ? 'Zapisz zmianę' : 'Dodaj wpis'}
                </Button>
                {editId && (
                  <Button
                    variant="ghost"
                    onClick={() => {
                      setEditId(null)
                      setForm({ ...EMPTY, work_date: today })
                    }}
                  >
                    Anuluj
                  </Button>
                )}
              </div>
            </CardContent>
          </Card>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Osoba"
              className="h-9 max-w-full rounded-md border border-input bg-transparent px-3 text-sm shadow-xs"
              value={worker}
              onChange={e => setWorker(e.target.value)}
            >
              <option value="">Wszystkie osoby</option>
              {[...new Set((d?.entries ?? []).map(e => e.worker))].sort().map(w => (
                <option key={w}>{w}</option>
              ))}
            </select>
            <select
              aria-label="Zlecenie"
              className="h-9 max-w-72 rounded-md border border-input bg-transparent px-3 text-sm shadow-xs"
              value={job}
              onChange={e => setJob(e.target.value)}
            >
              <option value="">Wszystkie zlecenia</option>
              <option value="none">Bez zlecenia</option>
              {[...new Set((d?.entries ?? []).map(jobKey))]
                .filter(k => k && jobs.has(k))
                .map(k => (
                  <option key={k} value={k}>
                    {jobs.get(k)}
                  </option>
                ))}
            </select>
            <Button variant="outline" disabled={!entries.length} onClick={() => window.print()}>
              <Printer className="mr-1.5 h-4 w-4" /> Drukuj zestawienie
            </Button>
            <Button
              disabled={!picked.size}
              onClick={() => router.push(`/invoices/new?modul=czas&ids=${[...picked].join(',')}`)}
            >
              <FileText className="mr-1.5 h-4 w-4" /> Wystaw fakturę
              {picked.size > 0 && ` (${fmtMoney(pickedValue)} netto)`}
            </Button>
          </div>

          {!d ? (
            !failed && <Loader2 className="mx-auto h-6 w-6 animate-spin text-muted-foreground" />
          ) : !entries.length ? (
            <EmptyState
              title="Nie ma godzin w tym miesiącu"
              hint="Wpisz, kto, ile i przy czym pracował. Godziny ze stawką dla klienta zamienisz potem na fakturę."
            />
          ) : (
            <>
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Razem na zleceniach</CardTitle>
                </CardHeader>
                <CardContent className="overflow-x-auto p-0">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Zlecenie</TableHead>
                        <TableHead className="text-right">Godziny</TableHead>
                        {seesCosts && <TableHead className="text-right">Koszt robocizny</TableHead>}
                        <TableHead className="text-right">Dla klienta netto</TableHead>
                        <TableHead className="text-right">Do rozliczenia</TableHead>
                        <TableHead />
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {byJob.map(j => (
                        <TableRow key={j.key}>
                          <TableCell>{j.name}</TableCell>
                          <TableCell className="text-right tabular-nums">{fmtHours(j.hours)}</TableCell>
                          {seesCosts && <TableCell className="text-right tabular-nums">{fmtMoney(j.cost)}</TableCell>}
                          <TableCell className="text-right tabular-nums">{fmtMoney(j.value)}</TableCell>
                          <TableCell className="text-right tabular-nums">{fmtMoney(j.toBill)}</TableCell>
                          <TableCell className="text-right">
                            {j.key.startsWith('z:') && j.toBill > 0 && (
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={busy}
                                title="Dopisuje wszystkie nierozliczone godziny tego zlecenia, także z innych miesięcy"
                                onClick={() =>
                                  act(
                                    () =>
                                      api('/api/czas-zlecen/na-zlecenie', {
                                        method: 'POST',
                                        body: JSON.stringify({ company_id: companyId, order_id: j.key.slice(2) }),
                                      }),
                                    'Dopisano robociznę do karty zlecenia.',
                                  )
                                }
                              >
                                <Wrench className="mr-1.5 h-4 w-4" /> Dopisz do karty zlecenia
                              </Button>
                            )}
                          </TableCell>
                        </TableRow>
                      ))}
                      <TableRow className="font-medium">
                        <TableCell>Razem</TableCell>
                        <TableCell className="text-right tabular-nums">{fmtHours(totals.hours)}</TableCell>
                        {seesCosts && (
                          <TableCell className="text-right tabular-nums">{fmtMoney(totals.cost)}</TableCell>
                        )}
                        <TableCell className="text-right tabular-nums">{fmtMoney(totals.value)}</TableCell>
                        <TableCell className="text-right tabular-nums">{fmtMoney(totals.toBill)}</TableCell>
                        <TableCell />
                      </TableRow>
                    </TableBody>
                  </Table>
                </CardContent>
              </Card>

              <Card>
                <CardContent className="overflow-x-auto p-0">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="w-8">
                          <input
                            type="checkbox"
                            aria-label="Zaznacz godziny do faktury"
                            disabled={!pickable.length}
                            checked={pickable.length > 0 && pickable.every(e => picked.has(e.id))}
                            onChange={e => setPicked(new Set(e.target.checked ? pickable.map(x => x.id) : []))}
                          />
                        </TableHead>
                        <TableHead>Dzień</TableHead>
                        <TableHead>Kto</TableHead>
                        <TableHead>Zlecenie i opis</TableHead>
                        <TableHead className="text-right">Godziny</TableHead>
                        <TableHead className="text-right">Dla klienta netto</TableHead>
                        <TableHead />
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {entries.map(e => (
                        <TableRow key={e.id}>
                          <TableCell>
                            {canPick(e) && (
                              <input
                                type="checkbox"
                                aria-label={`Do faktury: ${e.worker} ${fmtDate(e.work_date)}`}
                                checked={picked.has(e.id)}
                                disabled={!picked.has(e.id) && picked.size >= 100}
                                onChange={() => toggle(e.id)}
                              />
                            )}
                          </TableCell>
                          <TableCell>{fmtDate(e.work_date)}</TableCell>
                          <TableCell>{e.worker}</TableCell>
                          <TableCell>
                            {jobName(e) || <span className="text-muted-foreground">bez zlecenia</span>}
                            {e.description && <span className="block text-muted-foreground">{e.description}</span>}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">{fmtHours(e.hours)}</TableCell>
                          <TableCell className="text-right tabular-nums">
                            {e.bill_rate === null ? '' : fmtMoney(entryValue(e))}
                          </TableCell>
                          <TableCell className="whitespace-nowrap text-right">
                            {isSettled(e) ? (
                              <Link
                                className="text-sm underline"
                                href={
                                  e.invoice_id ? `/invoices/sales/${e.invoice_id}` : `/zlecenia/${e.service_order_id}`
                                }
                              >
                                {e.invoice_id ? 'na fakturze' : 'na karcie zlecenia'}
                              </Link>
                            ) : (
                              <>
                                <Button size="sm" variant="ghost" aria-label="Zmień wpis" onClick={() => edit(e)}>
                                  <Pencil className="h-4 w-4" />
                                </Button>
                                <Button size="sm" variant="ghost" aria-label="Usuń wpis" onClick={() => remove(e)}>
                                  <Trash2 className="h-4 w-4" />
                                </Button>
                              </>
                            )}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </CardContent>
              </Card>
            </>
          )}
        </Page>
      </div>

      {/* Wydruk dla klienta: bez kosztów firmy */}
      <div className="hidden space-y-4 p-2 text-sm text-black print:block">
        <p className="font-semibold">{activeCompany?.name}</p>
        <p className="text-lg font-semibold">Zestawienie godzin: {monthLabel}</p>
        {job && job !== 'none' && <p>{jobs.get(job)}</p>}
        <table className="w-full border-collapse">
          <thead>
            <tr className="border-b text-left">
              <th>Dzień</th>
              <th>Kto</th>
              <th>Zlecenie i opis</th>
              <th className="text-right">Godziny</th>
            </tr>
          </thead>
          <tbody>
            {[...entries].reverse().map(e => (
              <tr key={e.id} className="border-b">
                <td>{fmtDate(e.work_date)}</td>
                <td>{e.worker}</td>
                <td>{[job ? '' : jobName(e), e.description].filter(Boolean).join(': ')}</td>
                <td className="text-right">{fmtHours(e.hours)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="font-semibold">
              <td colSpan={3} className="text-right">
                Razem
              </td>
              <td className="text-right">{fmtHours(totals.hours)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </>
  )
}
