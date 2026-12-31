'use client'

import { Suspense, use, useEffect, useState } from 'react'
import Link from 'next/link'
import { recordCompany, useFollowCompany } from '@/lib/use-follow-company'
import { useSearchParams } from 'next/navigation'
import { ArrowLeft, Loader2, Printer } from 'lucide-react'
import { api } from '@/lib/http/client'
import { Button } from '@/components/ui/button'
import { UNIT_STATUSES, warrantyUntil, type ProductUnit, type UnitMaterial, type UnitStep } from '@/lib/produkcja/core'
import { todayInCountry } from '@/lib/today'

type Company = {
  name?: string
  nip?: string
  street?: string
  postal_code?: string
  city?: string
  logo?: string | null
}
type Data = {
  unit: ProductUnit & { projects?: { name: string } | null }
  materials: UnitMaterial[]
  steps: UnitStep[]
  company: Company
}

const T = {
  pl: {
    title: 'Karta wyrobu – komplet dokumentów',
    serial: 'Numer seryjny',
    product: 'Wyrób',
    buyer: 'Odbiorca',
    order: 'Zamówienie / zlecenie',
    produced: 'Data produkcji',
    shipped: 'Data wydania',
    warranty: 'Gwarancja do',
    status: 'Status',
    params: 'Parametry techniczne',
    materials: 'Materiały i świadectwa (identyfikowalność)',
    mName: 'Materiał',
    batch: 'Partia / wytop',
    cert: 'Świadectwo',
    supplier: 'Dostawca',
    qty: 'Ilość',
    steps: 'Przebieg wykonania i kontrole',
    stepKind: 'Rodzaj',
    step: 'etap',
    check: 'kontrola',
    name: 'Czynność',
    person: 'Wykonał',
    date: 'Data',
    result: 'Wynik / dokument',
    ok: 'pozytywny',
    notOk: 'negatywny',
    confirm:
      'Potwierdzamy, że wyrób o powyższym numerze seryjnym wykonano z wymienionych materiałów i poddano wymienionym kontrolom.',
    qc: 'Kontrola jakości',
    prod: 'Kierownik produkcji',
    printed: 'Wydrukowano',
    none: 'brak',
    print: 'Drukuj / zapisz PDF',
    back: 'Wróć do karty',
  },
  en: {
    title: 'Product record – documentation package',
    serial: 'Serial number',
    product: 'Product',
    buyer: 'Customer',
    order: 'Order / job',
    produced: 'Production date',
    shipped: 'Delivery date',
    warranty: 'Warranty until',
    status: 'Status',
    params: 'Technical data',
    materials: 'Materials and inspection certificates (traceability)',
    mName: 'Material',
    batch: 'Batch / heat no.',
    cert: 'Certificate',
    supplier: 'Supplier',
    qty: 'Quantity',
    steps: 'Manufacturing steps and inspections',
    stepKind: 'Type',
    step: 'step',
    check: 'inspection',
    name: 'Operation',
    person: 'Performed by',
    date: 'Date',
    result: 'Result / document',
    ok: 'passed',
    notOk: 'failed',
    confirm:
      'We confirm that the product with the above serial number was manufactured from the listed materials and passed the listed inspections.',
    qc: 'Quality control',
    prod: 'Production manager',
    printed: 'Printed',
    none: 'none',
    print: 'Print / save PDF',
    back: 'Back to the record',
  },
}
const STATUS_EN: Record<string, string> = {
  in_production: 'In production',
  quality_check: 'Quality check',
  ready: 'Ready for delivery',
  shipped: 'Delivered',
  in_service: 'In service',
  scrapped: 'Withdrawn',
}
const d = (iso: string | null | undefined) => (iso ? iso.split('-').reverse().join('.') : '–')
const cell = 'border border-neutral-400 px-2 py-1 text-left align-top'

export default function ProductCardPrintPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  return (
    <Suspense fallback={<Loader2 className="m-10 h-6 w-6 animate-spin" />}>
      <PrintView id={id} />
    </Suspense>
  )
}

function PrintView({ id }: { id: string }) {
  const lang = useSearchParams().get('lang') === 'en' ? 'en' : 'pl'
  const t = T[lang]
  const [failed, setFailed] = useState<string | null>(null)
  const [data, setData] = useState<Data | null>(null)
  // Zmiana firmy w nagłówku zamyka kartę poprzedniej firmy
  const { mismatch } = useFollowCompany(recordCompany(data?.unit), '/produkcja/karty')
  useEffect(() => {
    api<Data>(`/api/produkcja/karty/${id}`)
      .then(setData)
      .catch(e => setFailed((e as Error).message))
  }, [id])
  if (mismatch) return <p className="p-6 text-sm text-muted-foreground">Przełączam firmę…</p>
  if (failed) return <p className="p-10 text-center text-sm text-muted-foreground">{failed}</p>
  if (!data) return <Loader2 className="m-10 h-6 w-6 animate-spin" />
  const { unit: u, materials, steps, company: c } = data
  const status = lang === 'en' ? STATUS_EN[u.status] : UNIT_STATUSES.find(s => s.key === u.status)?.label
  const params = Array.isArray(u.parameters) ? u.parameters : []

  return (
    <div className="space-y-4 p-4">
      <style>{`@page { size: A4 portrait; margin: 12mm; } @media print { .sheet { box-shadow: none !important; padding: 0 !important; width: auto !important; } }`}</style>
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Button variant="ghost" asChild>
          <Link href={`/produkcja/karty/${id}`}>
            <ArrowLeft className="mr-2 h-4 w-4" /> {t.back}
          </Link>
        </Button>
        <div className="flex gap-2">
          <Button variant="outline" asChild>
            <Link href={`/produkcja/karty/${id}/druk?lang=${lang === 'pl' ? 'en' : 'pl'}`}>
              {lang === 'pl' ? 'English' : 'Polski'}
            </Link>
          </Button>
          <Button onClick={() => window.print()}>
            <Printer className="mr-2 h-4 w-4" /> {t.print}
          </Button>
        </div>
      </div>

      <div className="sheet mx-auto w-[190mm] bg-white p-[8mm] text-[12px] text-neutral-900 shadow">
        <div className="flex items-start justify-between gap-4 border-b border-neutral-400 pb-3">
          <div>
            <div className="text-base font-semibold">{c.name}</div>
            <div>{[c.street, [c.postal_code, c.city].filter(Boolean).join(' ')].filter(Boolean).join(', ')}</div>
            {c.nip && <div>NIP {c.nip}</div>}
          </div>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {c.logo && <img src={c.logo} alt="" className="max-h-14 max-w-[45mm] object-contain" />}
        </div>
        <h1 className="mt-4 text-lg font-bold">{t.title}</h1>
        <table className="mt-2 w-full border-collapse">
          <tbody>
            {[
              [t.serial, u.serial_number],
              [t.product, u.product_name],
              [t.buyer, u.buyer_name || '–'],
              [t.order, u.order_ref || u.projects?.name || '–'],
              [t.produced, d(u.produced_at)],
              [t.shipped, d(u.shipped_at)],
              [t.warranty, d(warrantyUntil(u))],
              [t.status, status ?? u.status],
            ].map(([k, v]) => (
              <tr key={k}>
                <th className={`${cell} w-[45mm] bg-neutral-100 font-medium`}>{k}</th>
                <td className={cell}>{v}</td>
              </tr>
            ))}
          </tbody>
        </table>

        {params.length > 0 && (
          <>
            <h2 className="mt-4 font-semibold">{t.params}</h2>
            <table className="mt-1 w-full border-collapse">
              <tbody>
                {params.map((p, i) => (
                  <tr key={i}>
                    <th className={`${cell} w-[45mm] bg-neutral-100 font-medium`}>{p.name}</th>
                    <td className={cell}>{p.value}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}

        <h2 className="mt-4 font-semibold">{t.materials}</h2>
        <table className="mt-1 w-full border-collapse">
          <thead>
            <tr className="bg-neutral-100">
              {[t.mName, t.batch, t.cert, t.supplier, t.qty].map(h => (
                <th key={h} className={cell}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {materials.length ? (
              materials.map((m, i) => (
                <tr key={i}>
                  <td className={cell}>{m.name}</td>
                  <td className={cell}>{m.batch_number || '–'}</td>
                  <td className={cell}>{m.certificate || '–'}</td>
                  <td className={cell}>{m.supplier_name || '–'}</td>
                  <td className={cell}>{m.quantity || '–'}</td>
                </tr>
              ))
            ) : (
              <tr>
                <td className={cell} colSpan={5}>
                  {t.none}
                </td>
              </tr>
            )}
          </tbody>
        </table>

        <h2 className="mt-4 font-semibold">{t.steps}</h2>
        <table className="mt-1 w-full border-collapse">
          <thead>
            <tr className="bg-neutral-100">
              {[t.stepKind, t.name, t.person, t.date, t.result].map(h => (
                <th key={h} className={cell}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {steps.map((s, i) => (
              <tr key={i}>
                <td className={cell}>{s.kind === 'check' ? t.check : t.step}</td>
                <td className={cell}>{s.name}</td>
                <td className={cell}>{s.person || '–'}</td>
                <td className={cell}>{d(s.done_on)}</td>
                <td className={cell}>
                  {[s.result === 'ok' ? t.ok : s.result === 'not_ok' ? t.notOk : null, s.document_ref]
                    .filter(Boolean)
                    .join(' · ') || '–'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        <p className="mt-5">{t.confirm}</p>
        <div className="mt-12 grid grid-cols-2 gap-10 text-center">
          <div className="border-t border-neutral-500 pt-1">{t.qc}</div>
          <div className="border-t border-neutral-500 pt-1">{t.prod}</div>
        </div>
        <div className="mt-6 text-right text-[10px] text-neutral-500">
          {t.printed}: {d(todayInCountry())}
        </div>
      </div>
    </div>
  )
}
