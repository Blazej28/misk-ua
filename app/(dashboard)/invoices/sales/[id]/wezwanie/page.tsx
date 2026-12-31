'use client'

import { APP_LOCALE } from '@/lib/country'
import { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { recordCompany, useFollowCompany } from '@/lib/use-follow-company'
import { useParams } from 'next/navigation'
import { ArrowLeft } from 'lucide-react'
import { RecordLoading } from '@/components/ui/record-loading'
import { PrintPdfButtons } from '@/components/invoicing/print-pdf-buttons'
import { safeFilePart } from '@/lib/invoicing/print-name'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Card, CardContent } from '@/components/ui/card'
import { api } from '@/lib/http/client'
import { formatAccount } from '@/lib/invoicing/validators'
import { daysLate, lateInterest } from '@/lib/invoicing/late-interest'
import { todayInCountry } from '@/lib/today'

/* eslint-disable @typescript-eslint/no-explicit-any */

const RATE_KEY = 'ua-late-interest-rate'
const fmt = (v: number) => v.toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const today = () => todayInCountry()
const plusDays = (iso: string, d: number) => {
  const x = new Date(iso + 'T12:00:00Z')
  x.setUTCDate(x.getUTCDate() + d)
  return x.toISOString().slice(0, 10)
}
const pl = (iso: string) => iso.split('-').reverse().join('.')

export default function DemandLetterPage() {
  const { id } = useParams<{ id: string }>()
  const docRef = useRef<HTMLDivElement>(null)
  const [inv, setInv] = useState<any>(null)
  const [date, setDate] = useState(today())
  const [deadlineDays, setDeadlineDays] = useState(7)
  const [withInterest, setWithInterest] = useState(true)
  const [rate, setRate] = useState('3')
  // Інфляційні втрати (ст. 625 ЦКУ): суму за індексами Держстату вносить користувач
  const [inflation, setInflation] = useState('')
  const [loadError, setLoadError] = useState<string | null>(null)
  const [place, setPlace] = useState('')
  // Zmiana firmy w nagłówku zamyka kartę poprzedniej firmy
  const { mismatch } = useFollowCompany(recordCompany(inv), '/invoices')

  useEffect(() => {
    api<{ invoice: any }>(`/api/invoicing/invoices/${id}`)
      .then(r => {
        setInv(r.invoice)
        setPlace(r.invoice.place_of_issue || r.invoice.seller?.city || '')
      })
      .catch(e => setLoadError((e as Error).message))
    try {
      const saved = localStorage.getItem(RATE_KEY)
      if (saved) setRate(saved)
    } catch {}
  }, [id])

  const calc = useMemo(() => {
    if (!inv) return null
    const gross = Number(inv.gross_total) || 0
    const paid = Number(inv.paid_amount) || 0
    const debt = Math.max(0, Math.round((gross - paid) * 100) / 100)
    const days = inv.due_date ? daysLate(inv.due_date, date) : 0
    const r = Number(rate.replace(',', '.'))
    const interest = withInterest ? lateInterest(debt, r, days) : 0
    const infl = Math.max(0, Math.round((Number(inflation.replace(/\s/g, '').replace(',', '.')) || 0) * 100) / 100)
    return {
      gross,
      paid,
      debt,
      days,
      interest,
      infl,
      total: Math.round((debt + interest + infl) * 100) / 100,
    }
  }, [inv, date, rate, withInterest, inflation])

  if (mismatch) return <p className="p-6 text-sm text-muted-foreground">Перемикаю компанію…</p>
  if (!inv || !calc) return <RecordLoading error={loadError} backHref="/invoices?tab=sales" />

  const seller = inv.seller ?? {}
  const cur = inv.currency ?? 'UAH'
  const deadline = plusDays(date, deadlineDays)

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 pt-2 pb-8 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="sm" asChild>
            <Link aria-label="Назад" href={`/invoices/sales/${id}`}>
              <ArrowLeft className="h-4 w-4" />
            </Link>
          </Button>
          <h1 className="text-2xl font-bold">Вимога про оплату · {inv.number}</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <PrintPdfButtons target={docRef} fileName={`Vymoha_${safeFilePart(inv.number)}`} />
        </div>
      </div>

      <Card className="print:hidden">
        <CardContent className="grid gap-4 p-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-1">
            <Label>Дата вимоги</Label>
            <Input aria-label="Дата вимоги" type="date" value={date} onChange={e => setDate(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label>Населений пункт</Label>
            <Input aria-label="Населений пункт" value={place} onChange={e => setPlace(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label>Строк оплати (днів)</Label>
            <Input
              aria-label="Строк оплати (днів)"
              type="number"
              min={1}
              max={60}
              value={deadlineDays}
              onChange={e => setDeadlineDays(Math.max(1, Number(e.target.value) || 7))}
            />
          </div>
          <div className="space-y-1">
            <Label className="flex items-center gap-2">
              <Switch checked={withInterest} onCheckedChange={setWithInterest} /> Відсотки (% річних)
            </Label>
            <Input
              inputMode="decimal"
              placeholder="напр. 3"
              value={rate}
              disabled={!withInterest}
              onChange={e => {
                setRate(e.target.value)
                try {
                  localStorage.setItem(RATE_KEY, e.target.value)
                } catch {}
              }}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="inflation">Інфляційні втрати, {cur} (необов’язково)</Label>
            <Input
              id="inflation"
              inputMode="decimal"
              placeholder="напр. 350,00"
              value={inflation}
              onChange={e => setInflation(e.target.value)}
            />
          </div>
          <p className="text-xs text-muted-foreground sm:col-span-2 lg:col-span-4">
            За ст. 625 Цивільного кодексу боржник на вимогу кредитора сплачує борг з урахуванням індексу інфляції та 3%
            річних, якщо договір не встановлює іншого розміру. Інфляційні втрати порахуйте за індексами Держстату і
            впишіть суму. Договірну пеню програма не рахує.
          </p>
        </CardContent>
      </Card>

      <div
        ref={docRef}
        className="invoice-sheet mx-auto max-w-[210mm] bg-white p-10 text-[13px] leading-relaxed text-neutral-900 shadow-sm print:max-w-none print:p-0 print:shadow-none"
      >
        <div className="flex justify-between gap-6">
          <div>
            <div className="font-semibold">{seller.name}</div>
            <div>{seller.address}</div>
            <div>
              {seller.postal_code} {seller.city}
            </div>
            {seller.nip && <div>Код: {seller.nip}</div>}
            {seller.email && <div>{seller.email}</div>}
          </div>
          <div className="text-right">
            {place ? `${place}, ` : ''}
            {pl(date)}
          </div>
        </div>
        <div className="ml-auto mt-8 w-1/2">
          <div className="font-semibold">{inv.buyer_name}</div>
          <div>{inv.buyer_address}</div>
          <div>
            {inv.buyer_postal_code} {inv.buyer_city}
          </div>
          {inv.buyer_nip && <div>Код: {inv.buyer_nip}</div>}
        </div>

        <h2 className="mt-10 text-center text-lg font-bold tracking-wide">ВИМОГА ПРО СПЛАТУ БОРГУ</h2>
        <p className="mt-6">
          {seller.name} вимагає сплатити{' '}
          <b>
            {fmt(calc.total)} {cur}
          </b>{' '}
          до <b>{pl(deadline)}</b>. Борг виник за рахунком № <b>{inv.number}</b> від {pl(inv.issue_date)}
          {inv.due_date ? `, строк оплати якого минув ${pl(inv.due_date)}` : ''}.
        </p>

        <table className="mt-6 w-full border-collapse text-[12px]">
          <tbody>
            <Row label={`Сума рахунку`} value={`${fmt(calc.gross)} ${cur}`} />
            {calc.paid > 0 && <Row label="Сплачено" value={`${fmt(calc.paid)} ${cur}`} />}
            <Row label="Основний борг" value={`${fmt(calc.debt)} ${cur}`} bold />
            {calc.interest > 0 && (
              <Row
                label={`${rate}% річних за прострочення, ${calc.days} дн. до ${pl(date)} (ст. 625 ЦКУ)`}
                value={`${fmt(calc.interest)} ${cur}`}
              />
            )}
            {calc.infl > 0 && <Row label="Інфляційні втрати (ст. 625 ЦКУ)" value={`${fmt(calc.infl)} ${cur}`} />}
            <Row label="Разом до сплати" value={`${fmt(calc.total)} ${cur}`} bold />
          </tbody>
        </table>

        {inv.bank_account && (
          <p className="mt-6">
            Просимо сплатити на рахунок <b>{formatAccount(inv.bank_account)}</b>, у призначенні платежу вкажіть номер
            рахунку {inv.number}.
          </p>
        )}
        <p className="mt-4">
          Відсотки нараховуються до дня оплати. Якщо борг не буде сплачено у вказаний строк, ми звернемося до суду, і це
          може спричинити для вас додаткові витрати. Якщо ви вже сплатили, вважайте цю вимогу такою, що втратила
          актуальність.
        </p>
        <div className="mt-16 flex justify-end">
          <div className="w-64 border-t border-neutral-400 pt-1 text-center text-xs text-neutral-500">підпис</div>
        </div>
      </div>
    </div>
  )
}

function Row({ label, value, bold }: { label: string; value: string; bold?: boolean }) {
  return (
    <tr className={bold ? 'font-semibold' : ''}>
      <td className="border border-neutral-300 px-2 py-1">{label}</td>
      <td className="whitespace-nowrap border border-neutral-300 px-2 py-1 text-right">{value}</td>
    </tr>
  )
}
