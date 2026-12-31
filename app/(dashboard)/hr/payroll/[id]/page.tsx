'use client'

import { APP_LOCALE } from '@/lib/country'
import Link from 'next/link'
import { Fragment, useCallback, useEffect, useState } from 'react'
import { useParams } from 'next/navigation'
import type { PayrollList, PayrollEntry } from '@/lib/types'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Badge } from '@/components/ui/badge'
import { recordCompany, useFollowCompany } from '@/lib/use-follow-company'
import { toast } from 'sonner'
import { Calculator, ChevronDown, ChevronRight, Download, FileSpreadsheet, Printer, Users } from 'lucide-react'
import { noFormula } from '@/lib/security/csv-safe'

type Line = { label: string; amount: number }
type Entry = PayrollEntry & {
  employee?: { first_name?: string; last_name?: string } | null
  details?: { name?: string; benefits?: number; ppkEmployer?: number; lines?: Line[]; warnings?: string[] } | null
}

const STATUS: Record<string, { label: string; cls: string }> = {
  draft: { label: 'Projekt', cls: 'bg-gray-100 text-gray-800' },
  calculated: { label: 'Naliczona', cls: 'bg-blue-100 text-blue-800' },
  ai_reviewed: { label: 'Zweryfikowana', cls: 'bg-purple-100 text-purple-800' },
  sent_to_client: { label: 'Wysłana klientowi', cls: 'bg-orange-100 text-orange-800' },
  client_approved: { label: 'Zaakceptowana przez klienta', cls: 'bg-teal-100 text-teal-800' },
  approved_by_accountant: { label: 'Zatwierdzona', cls: 'bg-green-100 text-green-800' },
  paid: { label: 'Wypłacona', cls: 'bg-emerald-100 text-emerald-800' },
  booked: { label: 'Zaksięgowana', cls: 'bg-emerald-100 text-emerald-800' },
  archived: { label: 'Archiwum', cls: 'bg-gray-100 text-gray-800' },
}
const LOCKED = ['approved_by_accountant', 'paid', 'booked', 'archived']
const TYPE: Record<string, string> = {
  employment_contract: 'Umowa o pracę',
  civil_law: 'Zlecenie',
  task_order: 'Dzieło',
  b2b: 'B2B',
}

const zl = (n: number | null | undefined) =>
  (Number(n) || 0).toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const nameOf = (e: Entry) =>
  e.details?.name || `${e.employee?.first_name ?? ''} ${e.employee?.last_name ?? ''}`.trim() || 'Pracownik'
const grossOf = (e: Entry) =>
  (Number(e.gross_salary) || 0) + (Number(e.bonuses) || 0) + (Number(e.details?.benefits) || 0)

export default function PayrollDetailPage() {
  const { id } = useParams<{ id: string }>()
  const [payroll, setPayroll] = useState<PayrollList | null>(null)
  const [entries, setEntries] = useState<Entry[]>([])
  const [warnings, setWarnings] = useState<string[]>([])
  const [open, setOpen] = useState<Record<string, boolean>>({})
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  // Zmiana firmy w nagłówku zamyka kartę poprzedniej firmy
  const { mismatch } = useFollowCompany(recordCompany(payroll), '/hr/payroll')

  const load = useCallback(async () => {
    try {
      const [l, e] = await Promise.all([
        fetch(`/api/hr/payroll/${id}`),
        fetch(`/api/hr/payroll/entries?payrollListId=${id}`),
      ])
      if (l.ok) setPayroll(await l.json())
      if (e.ok) setEntries(await e.json())
    } catch {
      toast.error('Błąd podczas ładowania listy płac')
    } finally {
      setLoading(false)
    }
  }, [id])

  useEffect(() => {
    if (id) load()
  }, [id, load])

  const calculate = async () => {
    setBusy(true)
    try {
      const res = await fetch(`/api/hr/payroll/${id}/calculate`, { method: 'POST' })
      const j = await res.json().catch(() => ({}))
      if (res.status === 409) await load() // listę zatwierdził w międzyczasie ktoś inny
      if (!res.ok) throw new Error(j.error || 'Nie udało się naliczyć listy')
      setWarnings(j.warnings ?? [])
      toast.success(`Naliczono ${j.entries} ${j.entries === 1 ? 'osobę' : 'osób'}`)
      await load()
    } catch (err) {
      toast.error((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const setStatus = async (status: string) => {
    const res = await fetch(`/api/hr/payroll/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    })
    if (!res.ok) return toast.error('Nie udało się zmienić statusu')
    toast.success('Zapisano')
    load()
  }

  const saveBonus = async (entry: Entry, value: string) => {
    const bonuses = Number(value.replace(',', '.')) || 0
    if (bonuses === (Number(entry.bonuses) || 0)) return
    const res = await fetch('/api/hr/payroll/entries', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: entry.id, bonuses }),
    })
    if (!res.ok) return toast.error('Nie udało się zapisać premii')
    await calculate()
  }

  const exportCsv = () => {
    const head = [
      'Pracownik',
      'Umowa',
      'Brutto',
      'Premia',
      'ZUS pracownika',
      'Zdrowotna',
      'PIT',
      'PPK',
      'Netto',
      'Koszt pracodawcy',
    ]
    const rows = entries.map(e => [
      nameOf(e),
      TYPE[e.contract_type] ?? e.contract_type,
      grossOf(e),
      e.bonuses,
      e.zus_employee,
      e.health_insurance,
      e.pit_tax,
      e.zus_ppk,
      e.net_salary,
      e.zus_employer,
    ])
    const csv = [head, ...rows]
      .map(r =>
        r
          .map(v =>
            typeof v === 'number' ? String(v).replace('.', ',') : `"${noFormula(String(v ?? '')).replace(/"/g, '""')}"`,
          )
          .join(';'),
      )
      .join('\n')
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }))
    a.download = `${payroll?.name ?? 'lista-plac'}.csv`
    a.click()
  }

  if (mismatch) return <p className="p-6 text-sm text-muted-foreground">Przełączam firmę…</p>
  if (loading) return <div>Ładowanie...</div>
  if (!payroll) return <div>Nie znaleziono listy płac</div>

  const locked = LOCKED.includes(payroll.status)
  const st = STATUS[payroll.status] ?? { label: payroll.status, cls: 'bg-gray-100' }
  const totalEmployer = entries.reduce((a, e) => a + (Number(e.zus_employer) || 0), 0)
  const totalGross = entries.reduce((a, e) => a + grossOf(e), 0)

  return (
    <div className="space-y-6 print:space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">{payroll.name}</h1>
          <p className="mt-1 text-muted-foreground">
            {new Date(payroll.pay_period_start).toLocaleDateString(APP_LOCALE)} –{' '}
            {new Date(payroll.pay_period_end).toLocaleDateString(APP_LOCALE)}
            {payroll.payment_date && <> · wypłata {new Date(payroll.payment_date).toLocaleDateString(APP_LOCALE)}</>}
          </p>
        </div>
        <Badge className={st.cls}>{st.label}</Badge>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Brutto (z chorobowym)</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold">{zl(totalGross)} грн</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Do wypłaty netto</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold text-green-700 dark:text-green-400">{zl(payroll.total_net)} грн</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Koszt pracodawcy ponad brutto</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold text-orange-700 dark:text-orange-400">{zl(totalEmployer)} грн</p>
          </CardContent>
        </Card>
      </div>

      {warnings.length > 0 && (
        <Card className="border-amber-300 bg-amber-50 dark:bg-amber-950/30">
          <CardContent className="space-y-1 pt-4 text-sm">
            {warnings.map(w => (
              <p key={w}>⚠ {w}</p>
            ))}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle>Pracownicy na liście</CardTitle>
              <CardDescription>
                {entries.length
                  ? `${entries.length} ${entries.length === 1 ? 'osoba' : 'osób'}. Kliknij wiersz, żeby zobaczyć wyliczenie.`
                  : 'Lista jest pusta. „Nalicz listę płac” pobierze umowy, nieobecności i L4 z Kadr.'}
              </CardDescription>
            </div>
            <div className="flex flex-wrap gap-2 print:hidden">
              {!locked && (
                <Button size="sm" onClick={calculate} disabled={busy}>
                  <Calculator className="mr-2 h-4 w-4" />
                  {entries.length ? 'Nalicz ponownie' : 'Nalicz listę płac'}
                </Button>
              )}
              <Button variant="outline" size="sm" onClick={exportCsv} disabled={!entries.length}>
                <Download className="mr-2 h-4 w-4" />
                CSV
              </Button>
              <Button variant="outline" size="sm" onClick={() => window.print()} disabled={!entries.length}>
                <Printer className="mr-2 h-4 w-4" />
                Drukuj
              </Button>
              <Button variant="outline" size="sm" asChild disabled={!entries.length}>
                <Link href={`/hr/payroll/zbiorcza?list=${id}`}>
                  <FileSpreadsheet className="mr-2 h-4 w-4" />
                  Lista płac zbiorcza
                </Link>
              </Button>
              <Button variant="outline" size="sm" asChild>
                <Link href="/hr/employees">
                  <Users className="mr-2 h-4 w-4" />
                  Pracownicy
                </Link>
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Pracownik</TableHead>
                  <TableHead>Umowa</TableHead>
                  <TableHead className="text-right">Brutto</TableHead>
                  <TableHead className="text-right">Premia</TableHead>
                  <TableHead className="text-right">ZUS</TableHead>
                  <TableHead className="text-right">Zdrowotna</TableHead>
                  <TableHead className="text-right">PIT</TableHead>
                  <TableHead className="text-right">PPK</TableHead>
                  <TableHead className="text-right">Netto</TableHead>
                  <TableHead className="text-right">Koszt pracodawcy</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {entries.map(e => (
                  <Fragment key={e.id}>
                    <TableRow className="cursor-pointer" onClick={() => setOpen(o => ({ ...o, [e.id]: !o[e.id] }))}>
                      <TableCell className="font-medium">
                        <span className="inline-flex items-center gap-1">
                          {open[e.id] ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                          {nameOf(e)}
                        </span>
                      </TableCell>
                      <TableCell>{TYPE[e.contract_type] ?? e.contract_type}</TableCell>
                      <TableCell className="text-right">{zl(grossOf(e))}</TableCell>
                      <TableCell className="text-right" onClick={ev => ev.stopPropagation()}>
                        {locked ? (
                          zl(e.bonuses)
                        ) : (
                          <Input
                            className="ml-auto h-8 w-24 text-right"
                            inputMode="decimal"
                            defaultValue={Number(e.bonuses) ? String(e.bonuses).replace('.', ',') : ''}
                            placeholder="0"
                            onBlur={ev => saveBonus(e, ev.target.value)}
                          />
                        )}
                      </TableCell>
                      <TableCell className="text-right">{zl(e.zus_employee)}</TableCell>
                      <TableCell className="text-right">{zl(e.health_insurance)}</TableCell>
                      <TableCell className="text-right">{zl(e.pit_tax)}</TableCell>
                      <TableCell className="text-right">{zl(e.zus_ppk)}</TableCell>
                      <TableCell className="text-right font-semibold text-green-700 dark:text-green-400">
                        {zl(e.net_salary)}
                      </TableCell>
                      <TableCell className="text-right">{zl(e.zus_employer)}</TableCell>
                    </TableRow>
                    {open[e.id] && (
                      <TableRow>
                        <TableCell colSpan={10} className="bg-muted/40">
                          <div className="space-y-1 text-sm">
                            {(
                              e.details?.lines ??
                              (e.notes ?? '')
                                .split('\n')
                                .filter(Boolean)
                                .map(l => ({ label: l, amount: NaN }))
                            ).map((l, i) => (
                              <div key={i} className="flex justify-between gap-4">
                                <span>{l.label}</span>
                                {Number.isFinite(l.amount) && <span className="tabular-nums">{zl(l.amount)} грн</span>}
                              </div>
                            ))}
                            {(e.details?.warnings ?? []).map(w => (
                              <p key={w} className="text-amber-700">
                                ⚠ {w}
                              </p>
                            ))}
                          </div>
                        </TableCell>
                      </TableRow>
                    )}
                  </Fragment>
                ))}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      <div className="flex flex-wrap justify-end gap-2 print:hidden">
        {payroll.status === 'calculated' && (
          <Button onClick={() => setStatus('approved_by_accountant')}>Zatwierdź listę</Button>
        )}
        {payroll.status === 'approved_by_accountant' && (
          <>
            <Button variant="outline" onClick={() => setStatus('calculated')}>
              Cofnij zatwierdzenie
            </Button>
            <Button onClick={() => setStatus('paid')}>Oznacz jako wypłaconą</Button>
          </>
        )}
      </div>
    </div>
  )
}
