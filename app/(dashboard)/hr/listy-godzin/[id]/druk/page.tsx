'use client'

import { use, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { recordCompany, useFollowCompany } from '@/lib/use-follow-company'
import { ArrowLeft, Loader2, Printer } from 'lucide-react'
import { api } from '@/lib/http/client'
import { Button } from '@/components/ui/button'
import { TT, timesheetHolidays } from '@/lib/hr/timesheets/texts'
import { daysOf, rowTotal, sheetTotal, weekdayOf, type Timesheet, type WorkGroup } from '@/lib/hr/timesheets/core'

interface Detail {
  sheet: Timesheet
  group: WorkGroup | null
  workers: { id: string; first_name: string; last_name: string; position: string | null }[]
  company: { name: string | null; address: string | null; city: string | null } | null
}

const CSS = `
  @page { size: A4 landscape; margin: 8mm; }
  .ts-sheet { width: 281mm; margin: 0 auto; background: white; color: #111; padding: 6mm; box-shadow: 0 1px 4px rgba(0,0,0,.15); }
  .ts-sheet table { border-collapse: collapse; width: 100%; }
  .ts-sheet td, .ts-sheet th { border: 1px solid #777; padding: 2px 3px; font-size: 9px; text-align: center; }
  .ts-sheet td.name, .ts-sheet th.name { text-align: left; white-space: nowrap; }
  .ts-sheet .off { background: #f3f3f3; }
  @media print { .ts-sheet { width: auto; padding: 0; box-shadow: none; } }
`

const fmtH = (n: number) => (n ? n.toLocaleString(TT.locale, { maximumFractionDigits: 2 }) : '')
const fmtTime = (iso: string) => new Date(iso).toLocaleString(TT.locale, { dateStyle: 'short', timeStyle: 'short' })

/** Wydruk listy godzin do podpisu (A4 poziomo): godziny dzień po dniu, podpisy pracowników, brygadzisty i Kadr. */
export default function TimesheetPrintPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const [failed, setFailed] = useState<string | null>(null)
  const [d, setD] = useState<Detail | null>(null)
  // Zmiana firmy w nagłówku zamyka kartę poprzedniej firmy
  const { mismatch } = useFollowCompany(recordCompany(d?.sheet), '/hr/listy-godzin')

  useEffect(() => {
    api<Detail>(`/api/hr/timesheets/lists/${id}`)
      .then(setD)
      .catch(e => setFailed((e as Error).message))
  }, [id])

  const view = useMemo(() => {
    if (!d) return null
    const period = d.sheet.period
    const n = daysOf(period)
    const year = Number(period.slice(0, 4))
    const holidays = timesheetHolidays(year)
    const days = Array.from({ length: n }, (_, i) => {
      const wd = weekdayOf(period, i + 1)
      const date = `${period}-${String(i + 1).padStart(2, '0')}`
      return { day: i + 1, wd, off: wd === 0 || wd === 6 || holidays.has(date) }
    })
    const byId = new Map(d.workers.map(w => [w.id, w]))
    const rows = d.sheet.rows
      .filter(r => byId.has(r.worker_id))
      .map(r => ({ w: byId.get(r.worker_id)!, hours: r.hours }))
      .sort((a, b) =>
        `${a.w.last_name} ${a.w.first_name}`.localeCompare(`${b.w.last_name} ${b.w.first_name}`, TT.locale),
      )
    const [y, m] = period.split('-').map(Number)
    return { days, rows, label: `${TT.months[m - 1]} ${y}` }
  }, [d])

  if (mismatch) return <p className="p-6 text-sm text-muted-foreground">Przełączam firmę…</p>
  if (failed) return <p className="p-10 text-center text-sm text-muted-foreground">{failed}</p>
  if (!d || !view) {
    return (
      <div className="flex justify-center p-10">
        <Loader2 className="h-6 w-6 animate-spin" />
      </div>
    )
  }
  const s = d.sheet
  const company = [d.company?.name, d.company?.address, d.company?.city].filter(Boolean).join(', ')

  return (
    <div className="space-y-4">
      <style>{CSS}</style>
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link href={`/hr/listy-godzin?lista=${s.id}`} className="inline-flex items-center gap-1.5 text-sm">
          <ArrowLeft className="h-4 w-4" /> {TT.title}
        </Link>
        <Button onClick={() => window.print()}>
          <Printer className="mr-2 h-4 w-4" /> {TT.printBtn}
        </Button>
      </div>

      <div className="ts-sheet">
        <h1 style={{ fontSize: 16, fontWeight: 700, textAlign: 'center', marginBottom: 4 }}>
          {TT.printTitle} – {view.label}
        </h1>
        <p style={{ fontSize: 10, marginBottom: 6 }}>
          {TT.printCompany}: {company || '—'} · {TT.printGroup}: {d.group?.name ?? '—'} · {TT.printPeriod}: {view.label}{' '}
          · {TT.status[s.status]}
        </p>
        <table>
          <thead>
            <tr>
              <th>#</th>
              <th className="name">{TT.person}</th>
              {view.days.map(x => (
                <th key={x.day} className={x.off ? 'off' : ''}>
                  {x.day}
                  <br />
                  {TT.weekdaysShort[x.wd]}
                </th>
              ))}
              <th>{TT.total}</th>
              <th style={{ minWidth: 70 }}>{TT.printSignWorker}</th>
            </tr>
          </thead>
          <tbody>
            {view.rows.map((r, i) => (
              <tr key={r.w.id}>
                <td>{i + 1}</td>
                <td className="name">
                  {r.w.last_name} {r.w.first_name}
                </td>
                {view.days.map(x => (
                  <td key={x.day} className={x.off ? 'off' : ''}>
                    {fmtH(r.hours[x.day - 1] ?? 0)}
                  </td>
                ))}
                <td>
                  <b>{fmtH(rowTotal(r))}</b>
                </td>
                <td style={{ height: 20 }} />
              </tr>
            ))}
            <tr>
              <td colSpan={2 + view.days.length} style={{ textAlign: 'right' }}>
                <b>{TT.total}</b>
              </td>
              <td>
                <b>{fmtH(sheetTotal(view.rows))}</b>
              </td>
              <td />
            </tr>
          </tbody>
        </table>
        {s.note && <p style={{ fontSize: 10, marginTop: 6 }}>{s.note}</p>}
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 24, marginTop: 28, fontSize: 10 }}>
          <div style={{ flex: 1 }}>
            <div style={{ borderTop: '1px solid #333', paddingTop: 2 }}>{TT.printPreparedBy}</div>
            {s.submitted_name && s.submitted_at && (
              <div>
                {TT.printApprovedElectronically}: {s.submitted_name}, {fmtTime(s.submitted_at)}
              </div>
            )}
          </div>
          <div style={{ flex: 1 }}>
            <div style={{ borderTop: '1px solid #333', paddingTop: 2 }}>{TT.printAcceptedBy}</div>
            {s.accepted_name && s.accepted_at && (
              <div>
                {TT.printApprovedElectronically}: {s.accepted_name}, {fmtTime(s.accepted_at)}
              </div>
            )}
          </div>
        </div>
        <p style={{ fontSize: 8, marginTop: 12, color: '#555' }}>{TT.printNote}</p>
      </div>
    </div>
  )
}
