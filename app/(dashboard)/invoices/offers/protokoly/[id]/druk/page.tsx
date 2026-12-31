'use client'

import { APP_LOCALE } from '@/lib/country'
import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { recordCompany, useFollowCompany } from '@/lib/use-follow-company'
import { useParams } from 'next/navigation'
import { ArrowLeft, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { api } from '@/lib/http/client'
import { PrintPdfButtons } from '@/components/invoicing/print-pdf-buttons'
import { safeFilePart } from '@/lib/invoicing/print-name'
import { PHOTO_STAGE_LABEL, type WorkProtocol } from '@/lib/invoicing/work-protocols'

interface Seller {
  name: string
  nip: string | null
  address: string
  postal_code: string
  city: string
  email: string | null
  phone: string | null
}

const pl = (iso: string | null) => (iso ? iso.split('-').reverse().join('.') : '')

export default function ProtocolPrintPage() {
  const { id } = useParams<{ id: string }>()
  const [failed, setFailed] = useState<string | null>(null)
  const [data, setData] = useState<{
    protocol: WorkProtocol
    seller: Seller
    seller_logo: string | null
    offer: { number: string } | null
  } | null>(null)

  const docRef = useRef<HTMLDivElement>(null)
  // Zmiana firmy w nagłówku zamyka kartę poprzedniej firmy
  const { mismatch } = useFollowCompany(recordCompany(data?.protocol), '/invoices/offers/protokoly')

  useEffect(() => {
    api<{ protocol: WorkProtocol; seller: Seller; seller_logo: string | null; offer: { number: string } | null }>(
      `/api/invoicing/work-protocols/${id}`,
    )
      .then(setData)
      .catch(e => setFailed((e as Error).message))
  }, [id])

  if (mismatch) return <p className="p-6 text-sm text-muted-foreground">Przełączam firmę…</p>
  if (failed) return <p className="p-10 text-center text-sm text-muted-foreground">{failed}</p>
  if (!data)
    return (
      <div className="flex justify-center p-10">
        <Loader2 className="h-6 w-6 animate-spin" />
      </div>
    )

  const { protocol: p, seller, seller_logo, offer } = data
  const v = p.vehicle

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 pt-2 pb-8 sm:px-6 print:p-0">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="sm" asChild>
            <Link href={`/invoices/offers/protokoly/${id}`} aria-label="Wróć do protokołu">
              <ArrowLeft className="h-4 w-4" />
            </Link>
          </Button>
          <h1 className="text-2xl font-bold">Protokół {p.number}</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <PrintPdfButtons target={docRef} fileName={`Protokol_${safeFilePart(p.number)}`} />
        </div>
      </div>

      <div
        ref={docRef}
        className="mx-auto max-w-[210mm] bg-white p-10 text-[12.5px] leading-relaxed text-neutral-900 shadow-sm print:max-w-none print:p-0 print:shadow-none"
      >
        <div className="flex items-start justify-between gap-6">
          <div>
            {seller_logo && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={seller_logo} alt="" className="mb-3 max-h-16 max-w-[180px] object-contain" />
            )}
            <div className="font-semibold">{seller.name}</div>
            <div>{seller.address}</div>
            <div>
              {seller.postal_code} {seller.city}
            </div>
            {seller.nip && <div>NIP: {seller.nip}</div>}
            {seller.phone && <div>tel. {seller.phone}</div>}
          </div>
          <div className="text-right">
            <div className="text-xl font-bold tracking-wide">PROTOKÓŁ ODBIORU AUTA</div>
            <div className="font-semibold">nr {p.number}</div>
            <div className="mt-2">Data: {pl(p.work_date)}</div>
            {offer && <div>Do oferty: {offer.number}</div>}
          </div>
        </div>

        <div className="mt-8 grid grid-cols-2 gap-6">
          <div>
            <div className="text-xs uppercase text-neutral-500">Klient</div>
            <div className="font-semibold">{p.buyer_name}</div>
            {p.buyer_phone && <div>tel. {p.buyer_phone}</div>}
            {p.buyer_email && <div>{p.buyer_email}</div>}
          </div>
          {v && (
            <div>
              <div className="text-xs uppercase text-neutral-500">Auto</div>
              <div className="font-semibold">{[v.make, v.model].filter(Boolean).join(' ') || '—'}</div>
              {v.registration && <div>Nr rej.: {v.registration}</div>}
              {v.vin && (
                <div>
                  VIN: <span className="font-mono">{v.vin}</span>
                </div>
              )}
              {(v.year || v.color) && <div>{[v.year, v.color].filter(Boolean).join(', ')}</div>}
              {v.mileage && <div>Przebieg: {v.mileage.toLocaleString(APP_LOCALE)} km</div>}
            </div>
          )}
        </div>

        <table className="mt-6 w-full border-collapse text-[11.5px]">
          <thead>
            <tr className="bg-neutral-100">
              <th className="border border-neutral-300 px-1.5 py-1 text-left">Lp.</th>
              <th className="border border-neutral-300 px-1.5 py-1 text-left">Wykonana praca</th>
              <th className="border border-neutral-300 px-1.5 py-1 text-left">Uwagi</th>
              <th className="border border-neutral-300 px-1.5 py-1">Wykonano</th>
            </tr>
          </thead>
          <tbody>
            {p.works.map((w, i) => (
              <tr key={i} className="break-inside-avoid">
                <td className="border border-neutral-300 px-1.5 py-1 align-top">{i + 1}</td>
                <td className="border border-neutral-300 px-1.5 py-1 align-top">{w.name}</td>
                <td className="border border-neutral-300 px-1.5 py-1 align-top">{w.note}</td>
                <td className="border border-neutral-300 px-1.5 py-1 text-center align-top">
                  {w.done ? 'TAK' : 'NIE'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        {(['before', 'after'] as const).map(stage => {
          const list = p.photos.filter(ph => ph.stage === stage)
          if (!list.length) return null
          return (
            <div key={stage} className="mt-6 break-inside-avoid">
              <div className="mb-2 font-semibold">Zdjęcia: {PHOTO_STAGE_LABEL[stage].toLowerCase()}</div>
              <div className="grid grid-cols-3 gap-3">
                {list.map((ph, i) => (
                  <figure key={i} className="break-inside-avoid">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={ph.url}
                      alt={ph.label ?? ''}
                      className="aspect-[4/3] w-full rounded border border-neutral-300 object-cover"
                    />
                    {ph.label && <figcaption className="mt-0.5 text-[10.5px] text-neutral-600">{ph.label}</figcaption>}
                  </figure>
                ))}
              </div>
            </div>
          )
        })}

        {p.notes && (
          <div className="mt-6">
            <div className="font-semibold">Uwagi</div>
            <p className="whitespace-pre-line">{p.notes}</p>
          </div>
        )}

        <p className="mt-6 text-[11.5px] text-neutral-600">
          Klient potwierdza odbiór auta i wykonanie prac wymienionych w protokole. Zastrzeżenia co do jakości prac
          należy zgłosić przy odbiorze.
        </p>

        <div className="mt-16 flex justify-between gap-8">
          <div className="w-56 border-t border-neutral-400 pt-1 text-center text-xs text-neutral-500">
            wydał(a) w imieniu {seller.name}
          </div>
          <div className="w-56 border-t border-neutral-400 pt-1 text-center text-xs text-neutral-500">
            odebrał(a){p.handed_over_to ? `: ${p.handed_over_to}` : ''}
          </div>
        </div>
      </div>
    </div>
  )
}
