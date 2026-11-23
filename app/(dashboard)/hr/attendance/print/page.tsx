'use client'

import { Suspense, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { ArrowLeft, Loader2, Printer } from 'lucide-react'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'
import { api } from '@/components/invoicing/api'
import { Button } from '@/components/ui/button'
import { MONTHS_PL, defaultIssueDate, parsePeriod } from '@/lib/hr/attendance/calendar'
import { buildSchedule, parseAbsences } from '@/lib/hr/attendance/schedule'
import { computeBill } from '@/lib/hr/attendance/bill'
import { billNumber, type MonthResponse } from '@/lib/hr/attendance/types'
import { AttendanceSheet, BillSheet, PRINT_CSS } from '@/components/hr/attendance-sheets'

export default function AttendancePrintPage() {
  return (
    <Suspense
      fallback={
        <div className="flex justify-center p-10">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      }
    >
      <PrintView />
    </Suspense>
  )
}

function PrintView() {
  const sp = useSearchParams()
  const period = sp.get('period') ?? ''
  const docs = (sp.get('docs') ?? 'all') as 'all' | 'lists' | 'bills'
  const { activeCompany } = useApp()
  const [data, setData] = useState<MonthResponse | null>(null)

  useEffect(() => {
    if (!activeCompany?.id || !parsePeriod(period)) return
    api<MonthResponse>(`/api/hr/attendance/months?companyId=${encodeURIComponent(activeCompany.id)}&period=${period}`)
      .then(setData)
      .catch(e => toast.error((e as Error).message))
  }, [activeCompany?.id, period])

  const items = useMemo(() => {
    if (!data?.month) return []
    const m = data.month
    const issue = m.issue_date || defaultIssueDate(period)
    const byId = new Map(data.workers.map(w => [w.id, w]))
    return m.rows
      .filter(r => byId.has(r.worker_id))
      .map(r => ({ r, w: byId.get(r.worker_id)! }))
      .sort((a, b) => a.w.last_name.localeCompare(b.w.last_name, 'pl') || a.w.first_name.localeCompare(b.w.first_name, 'pl'))
      .map(({ r, w }, i) => {
        const schedule = buildSchedule({
          period,
          hours: r.hours,
          mode: r.mode,
          maxDaily: r.max_daily,
          startTime: r.start_time,
          absences: parseAbsences(r.absences),
          contractStart: w.contract_start,
          contractEnd: w.contract_end,
        })
        const bill = computeBill({
          hours: schedule.total,
          rate: Number(w.hourly_rate),
          birthDate: w.birth_date,
          payDate: issue,
          pit2: w.pit2,
          sickness: w.sickness_insurance,
          student: w.student,
        })
        return { w, schedule, bill, maxDaily: r.max_daily, number: billNumber(m.first_number + i, issue) }
      })
  }, [data, period])

  if (!data)
    return (
      <div className="flex justify-center p-10">
        <Loader2 className="h-6 w-6 animate-spin" />
      </div>
    )

  const p = parsePeriod(period)!
  const monthName = `${MONTHS_PL[p.month - 1]} ${p.year}`
  const m = data.month
  const issue = m?.issue_date || defaultIssueDate(period)

  return (
    <div className="attendance-print space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="sm" asChild>
            <Link href="/hr/attendance">
              <ArrowLeft className="h-4 w-4" />
            </Link>
          </Button>
          <div>
            <h1 className="text-2xl font-bold">
              {docs === 'bills' ? 'Rachunki' : docs === 'lists' ? 'Listy obecności' : 'Listy obecności i rachunki'} · {monthName}
            </h1>
            <p className="text-sm text-muted-foreground">
              {items.length} os. W oknie drukowania wybierz drukarkę albo „Zapisz jako PDF”, format A4.
            </p>
          </div>
        </div>
        <Button onClick={() => window.print()} disabled={!items.length}>
          <Printer className="mr-2 h-4 w-4" /> Drukuj / PDF
        </Button>
      </div>

      {!items.length && <p className="text-muted-foreground print:hidden">Brak zapisanych osób w tym miesiącu.</p>}

      {docs !== 'bills' &&
        items.map(it => (
          <AttendanceSheet
            key={`l-${it.w.id}`}
            worker={it.w}
            days={it.schedule.days}
            total={it.schedule.total}
            maxDaily={it.maxDaily}
            monthName={monthName}
            employer={m?.employer_name || ''}
          />
        ))}
      {docs !== 'lists' &&
        items.map(it => (
          <BillSheet
            key={`b-${it.w.id}`}
            worker={it.w}
            bill={it.bill}
            number={it.number}
            issue={issue}
            place={m?.place || ''}
            employer={m?.employer_name || ''}
            employerAddress={m?.employer_address || ''}
          />
        ))}

      <style>{PRINT_CSS}</style>
    </div>
  )
}
