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
import { compensationEur, compensationRateDate, daysLate, lateInterest } from '@/lib/invoicing/late-interest'
import { todayInCountry } from '@/lib/today'

/* eslint-disable @typescript-eslint/no-explicit-any */

const RATE_KEY = 'sk-late-interest-rate'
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
  const [rate, setRate] = useState('')
  const [withComp, setWithComp] = useState(true)
  const [eurRate, setEurRate] = useState<number | null>(null)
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

  useEffect(() => {
    if (!inv?.due_date) return
    api<{ rate: number }>(`/api/invoicing/exchange-rate?currency=EUR&date=${compensationRateDate(inv.due_date)}`)
      .then(r => setEurRate(r.rate))
      .catch(() => setEurRate(null))
  }, [inv?.due_date])

  const calc = useMemo(() => {
    if (!inv) return null
    const gross = Number(inv.gross_total) || 0
    const paid = Number(inv.paid_amount) || 0
    const debt = Math.max(0, Math.round((gross - paid) * 100) / 100)
    const days = inv.due_date ? daysLate(inv.due_date, date) : 0
    const r = Number(rate.replace(',', '.'))
    const interest = withInterest ? lateInterest(debt, r, days) : 0
    const b2b = !!inv.buyer_nip
    const grossPln = inv.currency === 'UAH' ? gross : gross * (Number(inv.exchange_rate) || 0)
    const eur = compensationEur(grossPln)
    const comp = withComp && b2b && eurRate ? Math.round(eur * eurRate * 100) / 100 : 0
    return {
      gross,
      paid,
      debt,
      days,
      interest,
      eur,
      comp,
      b2b,
      total: Math.round((debt + interest + comp) * 100) / 100,
    }
  }, [inv, date, rate, withInterest, withComp, eurRate])

  if (mismatch) return <p className="p-6 text-sm text-muted-foreground">Przełączam firmę…</p>
  if (!inv || !calc) return <RecordLoading error={loadError} backHref="/invoices?tab=sales" />

  const seller = inv.seller ?? {}
  const cur = inv.currency ?? 'UAH'
  const deadline = plusDays(date, deadlineDays)

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 pt-2 pb-8 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="sm" asChild>
            <Link aria-label="Wstecz" href={`/invoices/sales/${id}`}>
              <ArrowLeft className="h-4 w-4" />
            </Link>
          </Button>
          <h1 className="text-2xl font-bold">Wezwanie do zapłaty · {inv.number}</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <PrintPdfButtons target={docRef} fileName={`Wezwanie_${safeFilePart(inv.number)}`} />
        </div>
      </div>

      <Card className="print:hidden">
        <CardContent className="grid gap-4 p-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-1">
            <Label>Data wezwania</Label>
            <Input aria-label="Data wezwania" type="date" value={date} onChange={e => setDate(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label>Miejscowość</Label>
            <Input aria-label="Miejscowość" value={place} onChange={e => setPlace(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label>Termin zapłaty (dni)</Label>
            <Input
              aria-label="Termin zapłaty (dni)"
              type="number"
              min={1}
              max={60}
              value={deadlineDays}
              onChange={e => setDeadlineDays(Math.max(1, Number(e.target.value) || 7))}
            />
          </div>
          <div className="space-y-1">
            <Label className="flex items-center gap-2">
              <Switch checked={withInterest} onCheckedChange={setWithInterest} /> Odsetki (% rocznie)
            </Label>
            <Input
              inputMode="decimal"
              placeholder="np. 14,00"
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
          <p className="text-xs text-muted-foreground sm:col-span-2 lg:col-span-4">
            Odsetki ustawowe za opóźnienie w transakcjach handlowych to stopa referencyjna NBP + 10 pkt proc. (gdy
            dłużnik jest podmiotem publicznym: + 8 pkt). Wpisz aktualną stopę, aplikacja ją zapamięta.
          </p>
          <label className="flex items-center gap-2 text-sm sm:col-span-2 lg:col-span-4">
            <Switch checked={withComp && calc.b2b} disabled={!calc.b2b} onCheckedChange={setWithComp} />
            Rekompensata za koszty odzyskiwania należności ({calc.eur} EUR
            {eurRate ? ` × ${eurRate.toFixed(4)} = ${fmt(calc.eur * eurRate)} грн` : ', brak kursu NBP'})
            {!calc.b2b && <span className="text-muted-foreground">: tylko gdy nabywca jest firmą</span>}
          </label>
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
            {seller.nip && <div>NIP: {seller.nip}</div>}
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
          {inv.buyer_nip && <div>NIP: {inv.buyer_nip}</div>}
        </div>

        <h2 className="mt-10 text-center text-lg font-bold tracking-wide">WEZWANIE DO ZAPŁATY</h2>
        <p className="mt-6">
          Działając w imieniu {seller.name}, wzywam do zapłaty kwoty{' '}
          <b>
            {fmt(calc.total)} {cur}
          </b>{' '}
          w terminie do dnia <b>{pl(deadline)}</b> z tytułu nieuregulowanej należności wynikającej z faktury nr{' '}
          <b>{inv.number}</b> z dnia {pl(inv.issue_date)}, której termin płatności upłynął{' '}
          {inv.due_date ? pl(inv.due_date) : ''}.
        </p>

        <table className="mt-6 w-full border-collapse text-[12px]">
          <tbody>
            <Row label={`Wartość faktury brutto`} value={`${fmt(calc.gross)} ${cur}`} />
            {calc.paid > 0 && <Row label="Wpłacono" value={`${fmt(calc.paid)} ${cur}`} />}
            <Row label="Należność główna do zapłaty" value={`${fmt(calc.debt)} ${cur}`} bold />
            {calc.interest > 0 && (
              <Row
                label={`Odsetki za opóźnienie (${rate}% rocznie, ${calc.days} dni do ${pl(date)})`}
                value={`${fmt(calc.interest)} ${cur}`}
              />
            )}
            {calc.comp > 0 && (
              <Row
                label={`Rekompensata za koszty odzyskiwania należności (${calc.eur} EUR, art. 10 ustawy o przeciwdziałaniu nadmiernym opóźnieniom)`}
                value={`${fmt(calc.comp)} грн`}
              />
            )}
            <Row label="Razem do zapłaty" value={`${fmt(calc.total)} ${cur}`} bold />
          </tbody>
        </table>

        {inv.bank_account && (
          <p className="mt-6">
            Wpłaty prosimy kierować na rachunek: <b>{formatAccount(inv.bank_account)}</b>, w tytule podając numer
            faktury {inv.number}.
          </p>
        )}
        <p className="mt-4">
          Odsetki naliczane są do dnia zapłaty. Brak zapłaty w wyznaczonym terminie spowoduje skierowanie sprawy na
          drogę postępowania sądowego, co narazi Państwa na dodatkowe koszty. Jeżeli należność została już uregulowana,
          prosimy uznać niniejsze wezwanie za bezprzedmiotowe.
        </p>
        <div className="mt-16 flex justify-end">
          <div className="w-64 border-t border-neutral-400 pt-1 text-center text-xs text-neutral-500">podpis</div>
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
