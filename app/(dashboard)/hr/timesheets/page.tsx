'use client'

import { APP_LOCALE } from '@/lib/country'
import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { Clock, Loader2, Pencil, Printer } from 'lucide-react'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'
import type { Timesheet } from '@/lib/types'
import { api } from '@/lib/http/client'
import { MONTHS_PL, defaultIssueDate, parsePeriod, workingDaysInMonth } from '@/lib/hr/attendance/calendar'
import { computeRow } from '@/lib/hr/attendance/compute'
import { fmtMoney } from '@/lib/hr/attendance/bill'
import { fmtHours } from '@/lib/hr/attendance/schedule'
import type { MonthResponse } from '@/lib/hr/attendance/types'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table'

const periodOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
const label = (p: string) => {
  const x = parsePeriod(p)
  return x ? `${MONTHS_PL[x.month - 1]} ${x.year}` : p
}

/** Ostatnie 18 miesięcy i bieżący; domyślnie poprzedni miesiąc do 15. dnia, potem bieżący (jak na listach obecności). */
function periods() {
  const out: string[] = []
  const d = new Date()
  d.setDate(1)
  for (let i = 0; i < 19; i++) {
    out.push(periodOf(d))
    d.setMonth(d.getMonth() - 1)
  }
  return out
}
const defaultPeriod = () => {
  const d = new Date()
  const before15 = d.getDate() <= 15
  d.setDate(1)
  if (before15) d.setMonth(d.getMonth() - 1)
  return periodOf(d)
}

/** Czas pracy: godziny z zapisanych list obecności (kto, ile dni, ile godzin, kwoty z rachunków). */
export default function TimesheetsPage() {
  const { activeCompany } = useApp()
  const companyId = activeCompany?.id
  const [period, setPeriod] = useState(defaultPeriod)
  const [data, setData] = useState<MonthResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [legacy, setLegacy] = useState<(Timesheet & { employee?: { first_name: string; last_name: string } })[]>([])

  useEffect(() => {
    if (!companyId) return
    setLoading(true)
    api<MonthResponse>(`/api/hr/attendance/months?companyId=${encodeURIComponent(companyId)}&period=${period}`)
      .then(setData)
      .catch(e => toast.error((e as Error).message))
      .finally(() => setLoading(false))
  }, [companyId, period])

  // Wpisy z dawnej ewidencji pracowników etatowych (zwykle puste) – pokazujemy tylko, gdy są
  useEffect(() => {
    if (!companyId) return
    fetch(`/api/hr/timesheets?companyId=${encodeURIComponent(companyId)}`)
      .then(r => (r.ok ? r.json() : []))
      .then(v => setLegacy(Array.isArray(v) ? v : []))
      .catch(() => setLegacy([]))
  }, [companyId])

  const items = useMemo(() => {
    const m = data?.month
    if (!m || !data) return []
    const issue = m.issue_date || defaultIssueDate(period)
    const byId = new Map(data.workers.map(w => [w.id, w]))
    return m.rows
      .filter(r => byId.has(r.worker_id))
      .map(r => {
        const w = byId.get(r.worker_id)!
        const { schedule, bill } = computeRow(period, r, w, issue)
        return {
          w,
          days: schedule.days.filter(x => x.hours > 0).length,
          hours: schedule.total,
          rate: Number(w.hourly_rate),
          bill,
        }
      })
      .sort(
        (a, b) =>
          a.w.last_name.localeCompare(b.w.last_name, 'pl') || a.w.first_name.localeCompare(b.w.first_name, 'pl'),
      )
  }, [data, period])

  const sum = items.reduce(
    (s, x) => ({ hours: s.hours + x.hours, gross: s.gross + x.bill.gross, net: s.net + x.bill.net }),
    { hours: 0, gross: 0, net: 0 },
  )
  const workdays = parsePeriod(period) ? workingDaysInMonth(period) : 0

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap items-end gap-4">
          <Select value={period} onValueChange={setPeriod}>
            <SelectTrigger className="w-48">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {periods().map(p => (
                <SelectItem key={p} value={p}>
                  {label(p)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <div>
            <h1 className="text-3xl font-bold">Czas pracy</h1>
            <p className="text-muted-foreground">
              Godziny z list obecności · {label(period)} · {workdays} dni roboczych
            </p>
          </div>
        </div>
        <Link href="/hr/attendance">
          <Button variant="outline">
            <Pencil className="mr-2 h-4 w-4" /> Wpisz lub zmień godziny
          </Button>
        </Link>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Stat title="Osoby z godzinami" value={String(items.length)} />
        <Stat title="Godziny łącznie" value={`${fmtHours(sum.hours)} h`} />
        <Stat title="Do wypłaty (brutto / netto)" value={`${fmtMoney(sum.gross)} / ${fmtMoney(sum.net)} грн`} />
      </div>

      <Card>
        <CardContent className="pt-6">
          {loading ? (
            <Loader2 className="h-5 w-5 animate-spin" />
          ) : !items.length ? (
            <p className="text-center text-muted-foreground">
              Brak zapisanej listy obecności za {label(period)}.{' '}
              <Link className="underline" href="/hr/attendance">
                Wpisz godziny w Listach obecności
              </Link>
              , a pojawią się tutaj.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Osoba</TableHead>
                    <TableHead className="text-right">Dni pracy</TableHead>
                    <TableHead className="text-right">Godziny</TableHead>
                    <TableHead className="text-right">Stawka</TableHead>
                    <TableHead className="text-right">Brutto</TableHead>
                    <TableHead className="text-right">Netto</TableHead>
                    <TableHead className="text-right">Wydruk</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {items.map(x => (
                    <TableRow key={x.w.id}>
                      <TableCell className="font-medium">
                        {x.w.last_name} {x.w.first_name}
                      </TableCell>
                      <TableCell className="text-right">{x.days}</TableCell>
                      <TableCell className="text-right">{fmtHours(x.hours)}</TableCell>
                      <TableCell className="text-right">{fmtMoney(x.rate)} грн</TableCell>
                      <TableCell className="text-right">{fmtMoney(x.bill.gross)} грн</TableCell>
                      <TableCell className="text-right">{fmtMoney(x.bill.net)} грн</TableCell>
                      <TableCell className="text-right">
                        <a
                          className="inline-flex items-center gap-1 text-sm underline"
                          target="_blank"
                          rel="noreferrer"
                          href={`/hr/attendance/print?period=${period}&docs=lists&worker=${x.w.id}`}
                        >
                          <Printer className="h-3.5 w-3.5" /> lista
                        </a>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
                <TableFooter>
                  <TableRow>
                    <TableCell>Razem</TableCell>
                    <TableCell />
                    <TableCell className="text-right">{fmtHours(sum.hours)}</TableCell>
                    <TableCell />
                    <TableCell className="text-right">{fmtMoney(sum.gross)} грн</TableCell>
                    <TableCell className="text-right">{fmtMoney(sum.net)} грн</TableCell>
                    <TableCell />
                  </TableRow>
                </TableFooter>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {legacy.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Ewidencja pracowników etatowych</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {legacy.map(ts => (
              <div key={ts.id} className="flex items-center gap-3 rounded-lg border p-3 text-sm">
                <Clock className="h-4 w-4 text-purple-600" />
                <span className="font-medium">
                  {ts.employee ? `${ts.employee.last_name} ${ts.employee.first_name}` : ''}
                </span>
                <span>{new Date(ts.work_date).toLocaleDateString(APP_LOCALE)}</span>
                <span className="text-muted-foreground">{ts.hours_worked} h</span>
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  )
}

function Stat({ title, value }: { title: string; value: string }) {
  return (
    <Card>
      <CardContent className="pt-6">
        <p className="text-sm text-muted-foreground">{title}</p>
        <p className="text-2xl font-bold">{value}</p>
      </CardContent>
    </Card>
  )
}
