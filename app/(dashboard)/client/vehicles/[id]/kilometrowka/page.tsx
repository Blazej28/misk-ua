'use client'

import { APP_LOCALE } from '@/lib/country'
import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { recordCompany, useFollowCompany } from '@/lib/use-follow-company'
import { useParams, useSearchParams } from 'next/navigation'
import { ArrowLeft } from 'lucide-react'
import { RecordLoading } from '@/components/ui/record-loading'
import { Button } from '@/components/ui/button'
import { PrintPdfButtons } from '@/components/invoicing/print-pdf-buttons'
import { safeFilePart } from '@/lib/invoicing/print-name'
import { monthLabel, monthRange, type MonthSummary } from '@/lib/vehicles/mileage'

interface Data {
  month: string
  vehicle: {
    id: string
    registration: string
    make: string | null
    model: string | null
    vin: string | null
    usage_kind?: 'company' | 'private'
    vat26_date?: string | null
    driver_name: string | null
  }
  company: { name: string; nip: string | null; address: string } | null
  rate: number
  summary: MonthSummary
  saved: { odometer_start: number | null; odometer_end: number | null }
}

const pl = (iso: string | null | undefined) => (iso ? iso.split('-').reverse().join('.') : '')
const km = (n: number | null) => (n === null ? '……………' : n.toLocaleString(APP_LOCALE))
const money = (n: number | null) =>
  n === null ? '' : n.toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** Wydruk / PDF: ewidencja przebiegu pojazdu za miesiąc (art. 86a ust. 7 ustawy o VAT) albo kilometrówka auta prywatnego. */
export default function MileagePrintPage() {
  const { id } = useParams<{ id: string }>()
  const month = useSearchParams().get('month') ?? ''
  const [d, setD] = useState<Data | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const docRef = useRef<HTMLDivElement>(null)
  // Zmiana firmy w nagłówku zamyka kartę poprzedniej firmy
  const { mismatch } = useFollowCompany(recordCompany(d?.vehicle), '/client/vehicles')

  useEffect(() => {
    fetch(`/api/vehicles/${id}/trips?month=${month}`)
      .then(async r => {
        const j = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(j.error || 'Nie udało się pobrać ewidencji')
        setD(j)
      })
      .catch(e => setLoadError((e as Error).message))
  }, [id, month])

  if (mismatch) return <p className="p-6 text-sm text-muted-foreground">Przełączam firmę…</p>
  if (!d) return <RecordLoading error={loadError} backHref="/client/vehicles" />

  const v = d.vehicle
  const s = d.summary
  const priv = v.usage_kind === 'private'
  const { from, to } = monthRange(d.month)
  const title = priv ? 'EWIDENCJA PRZEBIEGU POJAZDU (KILOMETRÓWKA)' : 'EWIDENCJA PRZEBIEGU POJAZDU'
  const cell = 'border border-neutral-400 px-1.5 py-1 align-top'

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 pt-2 pb-8 sm:px-6 print:p-0">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="sm" asChild>
            <Link href={`/client/vehicles/${id}#kilometrowka`} aria-label="Wróć do auta">
              <ArrowLeft className="h-4 w-4" />
            </Link>
          </Button>
          <h1 className="text-2xl font-bold">
            Ewidencja przebiegu · <span className="capitalize">{monthLabel(d.month)}</span>
          </h1>
        </div>
        <PrintPdfButtons target={docRef} fileName={`Ewidencja_przebiegu_${safeFilePart(v.registration)}_${d.month}`} />
      </div>

      <div
        ref={docRef}
        className="mx-auto max-w-[210mm] bg-white p-10 text-[11.5px] leading-snug text-neutral-900 shadow-sm print:max-w-none print:p-0 print:shadow-none"
      >
        <div className="text-center">
          <div className="text-lg font-bold tracking-wide">{title}</div>
          <div>
            za okres {pl(from)} – {pl(to)}
          </div>
          {!priv && (
            <div className="text-[10px] text-neutral-600">
              prowadzona zgodnie z art. 86a ust. 6–8 ustawy z 11 marca 2004 r. o podatku od towarów i usług
            </div>
          )}
        </div>

        <div className="mt-5 grid grid-cols-2 gap-6">
          <div>
            <div className="text-[10px] uppercase text-neutral-500">Podatnik</div>
            <div className="font-semibold">{d.company?.name}</div>
            {d.company?.address && <div>{d.company.address}</div>}
            {d.company?.nip && <div>NIP: {d.company.nip}</div>}
          </div>
          <div>
            <div className="text-[10px] uppercase text-neutral-500">Pojazd</div>
            <div className="font-semibold">
              {v.registration} {[v.make, v.model].filter(Boolean).join(' ')}
            </div>
            {v.vin && <div>VIN: {v.vin}</div>}
            {!priv && v.vat26_date && <div>VAT-26 złożony: {pl(v.vat26_date)}</div>}
            {priv && <div>Stawka za 1 km: {money(d.rate)} грн</div>}
          </div>
        </div>

        <table className="mt-5 w-full border-collapse">
          <tbody>
            <tr>
              <td className={cell}>Stan licznika na początek okresu ({pl(from)})</td>
              <td className={`${cell} w-32 text-right font-semibold`}>{km(s.odometerStart)} km</td>
            </tr>
            <tr>
              <td className={cell}>Stan licznika na koniec okresu ({pl(to)})</td>
              <td className={`${cell} text-right font-semibold`}>{km(s.odometerEnd)} km</td>
            </tr>
            <tr>
              <td className={cell}>Liczba kilometrów przejechanych w okresie</td>
              <td className={`${cell} text-right font-semibold`}>{km(s.odometerKm ?? s.totalKm)} km</td>
            </tr>
          </tbody>
        </table>

        <table className="mt-5 w-full border-collapse">
          <thead>
            <tr className="bg-neutral-100">
              <th className={`${cell} w-10`}>Nr wpisu</th>
              <th className={`${cell} w-20`}>Data</th>
              <th className={cell}>Opis trasy (skąd – dokąd)</th>
              <th className={cell}>Cel wyjazdu</th>
              <th className={`${cell} w-16`}>Liczba km</th>
              <th className={cell}>Imię i nazwisko kierującego</th>
              {priv && <th className={`${cell} w-16`}>Stawka</th>}
              {priv && <th className={`${cell} w-20`}>Kwota (грн)</th>}
            </tr>
          </thead>
          <tbody>
            {s.rows.length === 0 && (
              <tr>
                <td className={`${cell} py-4 text-center text-neutral-500`} colSpan={priv ? 8 : 6}>
                  Brak przejazdów w tym okresie
                </td>
              </tr>
            )}
            {s.rows.map(r => (
              <tr key={r.id} className="break-inside-avoid">
                <td className={`${cell} text-center`}>{r.no}</td>
                <td className={`${cell} whitespace-nowrap`}>{pl(r.trip_date)}</td>
                <td className={cell}>
                  {r.route_from} – {r.route_to}
                </td>
                <td className={cell}>{r.purpose}</td>
                <td className={`${cell} text-right`}>{r.km.toLocaleString(APP_LOCALE)}</td>
                <td className={cell}>{r.driver_name ?? ''}</td>
                {priv && (
                  <td className={`${cell} text-right`}>
                    {money(r.rate_per_km === null ? d.rate : Number(r.rate_per_km))}
                  </td>
                )}
                {priv && <td className={`${cell} text-right`}>{money(r.amount)}</td>}
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="font-semibold">
              <td className={`${cell} text-right`} colSpan={4}>
                Razem
              </td>
              <td className={`${cell} text-right`}>{s.totalKm.toLocaleString(APP_LOCALE)}</td>
              <td className={cell} />
              {priv && <td className={cell} />}
              {priv && <td className={`${cell} text-right`}>{money(s.amount)}</td>}
            </tr>
          </tfoot>
        </table>

        {s.difference !== null && Math.abs(s.difference) >= 1 && (
          <p className="mt-2 text-[10.5px] text-neutral-600">
            Uwaga: przebieg z licznika różni się od sumy wpisów o {Math.abs(s.difference).toLocaleString(APP_LOCALE)}{' '}
            km.
          </p>
        )}

        <div className="mt-14 grid grid-cols-2 gap-10 text-center text-[10.5px]">
          <div>
            <div className="border-t border-dotted border-neutral-500 pt-1">
              {priv ? 'Podpis użytkownika pojazdu' : 'Podpis osoby kierującej'}
            </div>
          </div>
          <div>
            <div className="border-t border-dotted border-neutral-500 pt-1">
              {priv ? 'Zatwierdzam do wypłaty (pracodawca)' : 'Potwierdzenie wpisów przez podatnika'}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
