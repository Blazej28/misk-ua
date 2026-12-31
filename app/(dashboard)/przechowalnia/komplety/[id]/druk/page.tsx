'use client'

import { Suspense, use, useEffect, useState } from 'react'
import { recordCompany, useFollowCompany } from '@/lib/use-follow-company'
import { useSearchParams } from 'next/navigation'
import { Loader2, Printer } from 'lucide-react'
import { useApp } from '@/lib/context'
import { Button } from '@/components/ui/button'
import { api } from '@/lib/http/client'
import { T } from '@/lib/przechowalnia/texts'
import { fmtDate, fmtDateTime } from '@/lib/przechowalnia/country'
import type { Condition, Season } from '@/lib/przechowalnia/core'

interface PrintCard {
  set: {
    number: string
    season: Season
    quantity: number
    brand: string | null
    model: string | null
    size: string | null
    dot: string | null
    tread_mm: number[]
    condition: Condition
    damages: string | null
    rims: 'none' | 'steel' | 'alloy'
    rims_info: string | null
    tpms: boolean
    tpms_info: string | null
    storage_until: string | null
    status: string
  }
  customer: { name: string; phone: string | null; email: string | null } | null
  vehicle: { plate: string; make: string | null; model: string | null } | null
  location: { code: string } | null
  stays: {
    received_at: string
    received_by_name: string | null
    released_at: string | null
    released_by_name: string | null
    tread_out: number[] | null
    condition_out: string | null
  }[]
  bookingPath: string | null
}

function useQr(url: string | null, size: number) {
  const [src, setSrc] = useState<string | null>(null)
  useEffect(() => {
    if (!url) return
    import('qrcode')
      .then(m => m.default.toDataURL(url, { margin: 1, width: size, errorCorrectionLevel: 'M' }))
      .then(setSrc)
      .catch(() => setSrc(null))
  }, [url, size])
  return src
}

const treadStr = (t: number[] | null | undefined) =>
  t?.length ? `${t.map(n => String(n).replace('.', ',')).join(' / ')} mm` : '—'

/** Wydruki kompletu: etykieta z kodem QR (na worek / opony), potwierdzenie przyjęcia i wydania dla klienta. */
function PrintView({ id }: { id: string }) {
  const sp = useSearchParams()
  const typ = sp.get('typ') ?? 'etykieta'
  const { activeCompany } = useApp()
  const [failed, setFailed] = useState<string | null>(null)
  const [card, setCard] = useState<PrintCard | null>(null)
  const [origin, setOrigin] = useState<string | null>(null)
  // Zmiana firmy w nagłówku zamyka kartę poprzedniej firmy
  const { mismatch } = useFollowCompany(recordCompany(card?.set), '/przechowalnia/komplety')
  useEffect(() => {
    setOrigin(window.location.origin)
    api<PrintCard>(`/api/przechowalnia/sets/${id}`)
      .then(setCard)
      .catch(e => setFailed((e as Error).message))
  }, [id])
  const labelQr = useQr(origin ? `${origin}/przechowalnia/komplety/${id}` : null, 220)
  const clientQr = useQr(origin && card?.bookingPath ? `${origin}${card.bookingPath}` : null, 140)

  if (mismatch) return <p className="p-6 text-sm text-muted-foreground">Przełączam firmę…</p>
  if (failed) return <p className="p-10 text-center text-sm text-muted-foreground">{failed}</p>
  if (!card) return <Loader2 className="mx-auto mt-10 h-6 w-6 animate-spin text-muted-foreground" />
  const s = card.set
  const stay = card.stays[0]
  const tires = [`${s.quantity} ${T.print.pieces}`, T.season[s.season], s.brand, s.model, s.size]
    .filter(Boolean)
    .join(' · ')

  return (
    <div className="mx-auto max-w-3xl p-6 print:p-0">
      <style>{`@media print { header, nav, aside, .no-print { display: none !important } body { background: #fff } }`}</style>
      <div className="no-print mb-4 flex gap-2">
        <Button onClick={() => window.print()}>
          <Printer className="mr-1.5 h-4 w-4" /> {T.printBtn}
        </Button>
        <Button variant="ghost" onClick={() => history.back()}>
          {T.back}
        </Button>
      </div>

      {typ === 'etykieta' ? (
        <div className="mx-auto flex w-[100mm] flex-col items-center gap-2 border-2 border-black p-4 text-center text-black">
          <p className="text-sm">{activeCompany?.name}</p>
          <p className="font-mono text-3xl font-bold tracking-wider">{s.number}</p>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {labelQr && <img src={labelQr} alt="QR" width={180} height={180} />}
          <p className="text-lg font-semibold">{card.customer?.name}</p>
          <p className="font-mono text-xl">{card.vehicle?.plate}</p>
          <p className="text-sm">{tires}</p>
          {s.rims !== 'none' && (
            <p className="text-sm">
              {T.rims[s.rims]}
              {s.tpms ? ` · ${T.card.tpmsYes}` : ''}
            </p>
          )}
          <p className="font-mono text-2xl font-bold">{card.location?.code}</p>
        </div>
      ) : (
        <div className="space-y-4 bg-white p-8 text-sm text-black">
          <div className="flex items-start justify-between">
            <div>
              <p className="font-semibold">{activeCompany?.name}</p>
              <p className="text-xs">{fmtDate(new Date().toISOString())}</p>
            </div>
            <p className="font-mono text-xl font-bold">{s.number}</p>
          </div>
          <h1 className="text-center text-lg font-bold">
            {typ === 'wydanie' ? T.print.releaseTitle : T.print.receiptTitle}
          </h1>
          <table className="w-full border-collapse [&_td]:border [&_td]:border-black [&_td]:p-1.5">
            <tbody>
              <tr>
                <td className="w-1/3 font-medium">{T.print.customer}</td>
                <td>{[card.customer?.name, card.customer?.phone, card.customer?.email].filter(Boolean).join(', ')}</td>
              </tr>
              <tr>
                <td className="font-medium">{T.sets.vehicle}</td>
                <td>
                  {card.vehicle
                    ? `${card.vehicle.plate} ${[card.vehicle.make, card.vehicle.model].filter(Boolean).join(' ')}`
                    : '—'}
                </td>
              </tr>
              <tr>
                <td className="font-medium">{T.print.set}</td>
                <td>{tires}</td>
              </tr>
              <tr>
                <td className="font-medium">{T.form.dot}</td>
                <td>{s.dot || '—'}</td>
              </tr>
              <tr>
                <td className="font-medium">{T.form.tread}</td>
                <td>{typ === 'wydanie' ? treadStr(stay?.tread_out ?? s.tread_mm) : treadStr(s.tread_mm)}</td>
              </tr>
              <tr>
                <td className="font-medium">{T.form.condition}</td>
                <td>{[T.condition[s.condition], s.damages].filter(Boolean).join(' – ')}</td>
              </tr>
              <tr>
                <td className="font-medium">{T.form.rims}</td>
                <td>{[T.rims[s.rims], s.rims_info].filter(Boolean).join(' – ')}</td>
              </tr>
              <tr>
                <td className="font-medium">{T.form.tpms}</td>
                <td>{s.tpms ? `${T.yes}${s.tpms_info ? ` – ${s.tpms_info}` : ''}` : T.no}</td>
              </tr>
              {typ !== 'wydanie' && (
                <tr>
                  <td className="font-medium">{T.form.storageUntil}</td>
                  <td>{fmtDate(s.storage_until)}</td>
                </tr>
              )}
              <tr>
                <td className="font-medium">{typ === 'wydanie' ? T.card.releasedBy : T.card.storedBy}</td>
                <td>
                  {typ === 'wydanie'
                    ? `${fmtDateTime(stay?.released_at)} ${stay?.released_by_name ?? ''}`
                    : `${fmtDateTime(stay?.received_at)} ${stay?.received_by_name ?? ''}`}
                </td>
              </tr>
            </tbody>
          </table>
          <p className="text-xs">{typ === 'wydanie' ? T.print.clauseOut : T.print.clause}</p>
          <div className="flex items-end justify-between pt-10">
            <div className="w-56 border-t border-black pt-1 text-center text-xs">
              {typ === 'wydanie' ? T.print.signCompanyOut : T.print.signCompany}
            </div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {clientQr && typ !== 'wydanie' && <img src={clientQr} alt="QR" width={100} height={100} />}
            <div className="w-56 border-t border-black pt-1 text-center text-xs">{T.print.signCustomer}</div>
          </div>
        </div>
      )}
    </div>
  )
}

export default function PrintPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  return (
    <Suspense fallback={null}>
      <PrintView id={id} />
    </Suspense>
  )
}
