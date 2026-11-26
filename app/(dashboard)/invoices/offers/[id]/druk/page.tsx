'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useParams } from 'next/navigation'
import { ArrowLeft, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { api } from '@/components/invoicing/api'
import { PrintPdfButtons } from '@/components/invoicing/print-pdf-buttons'
import { invoiceFileName } from '@/lib/invoicing/print-name'
import { amountInWords, calcInvoice, formatMoney } from '@/lib/invoicing/calc'
import { getVatRate } from '@/lib/invoicing/vat'
import type { Offer } from '@/lib/invoicing/offers'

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
const qty = (v: string) => Number(v).toLocaleString('pl-PL', { maximumFractionDigits: 3 })

export default function OfferPrintPage() {
  const { id } = useParams<{ id: string }>()
  const [data, setData] = useState<{ offer: Offer; seller: Seller; seller_logo: string | null } | null>(null)

  const docRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    api<{ offer: Offer; seller: Seller; seller_logo: string | null }>(`/api/invoicing/offers/${id}`)
      .then(setData)
      .catch(e => toast.error((e as Error).message))
  }, [id])

  if (!data)
    return (
      <div className="flex justify-center p-10">
        <Loader2 className="h-6 w-6 animate-spin" />
      </div>
    )

  const { offer: o, seller, seller_logo } = data
  const calc = calcInvoice(o.items, 'net')
  const cur = o.currency || 'PLN'
  const anyDiscount = o.items.some(i => Number(i.discount_pct) > 0)

  return (
    <div className="offer-print mx-auto max-w-5xl space-y-6 px-4 py-8 sm:px-6 print:p-0">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="sm" asChild>
            <Link href={`/invoices/offers/${id}`} aria-label="Wróć do oferty">
              <ArrowLeft className="h-4 w-4" />
            </Link>
          </Button>
          <h1 className="text-2xl font-bold">Oferta {o.number}</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <PrintPdfButtons target={docRef} fileName={`Oferta_${invoiceFileName(o.number, o.buyer_name)}`} />
        </div>
      </div>

      <div ref={docRef} className="mx-auto max-w-[210mm] bg-white p-10 text-[12.5px] leading-relaxed text-neutral-900 shadow-sm print:max-w-none print:p-0 print:shadow-none">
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
            {seller.email && <div>{seller.email}</div>}
          </div>
          <div className="text-right">
            <div className="text-xl font-bold tracking-wide">OFERTA</div>
            <div className="font-semibold">nr {o.number}</div>
            <div className="mt-2">Data: {pl(o.issue_date)}</div>
            {o.valid_until && <div>Ważna do: {pl(o.valid_until)}</div>}
          </div>
        </div>

        {(o.buyer_name || o.buyer_address) && (
          <div className="mt-8">
            <div className="text-xs uppercase text-neutral-500">Dla</div>
            <div className="font-semibold">{o.buyer_name}</div>
            {o.buyer_address && <div>{o.buyer_address}</div>}
            {(o.buyer_postal_code || o.buyer_city) && (
              <div>
                {o.buyer_postal_code} {o.buyer_city}
              </div>
            )}
            {o.buyer_nip && <div>NIP: {o.buyer_nip}</div>}
            {o.buyer_phone && <div>tel. {o.buyer_phone}</div>}
            {o.buyer_email && <div>{o.buyer_email}</div>}
          </div>
        )}

        {o.vehicle && (o.vehicle.registration || o.vehicle.vin) && (
          <div className="mt-6 rounded border border-neutral-300 px-3 py-2">
            <div className="text-xs uppercase text-neutral-500">Auto</div>
            <div className="grid grid-cols-2 gap-x-6 sm:grid-cols-4">
              {(o.vehicle.make || o.vehicle.model) && (
                <div>
                  <span className="text-neutral-500">Marka i model: </span>
                  {[o.vehicle.make, o.vehicle.model].filter(Boolean).join(' ')}
                </div>
              )}
              {o.vehicle.registration && (
                <div>
                  <span className="text-neutral-500">Nr rej.: </span>
                  <b>{o.vehicle.registration}</b>
                </div>
              )}
              {o.vehicle.vin && (
                <div className="col-span-2">
                  <span className="text-neutral-500">VIN: </span>
                  <span className="font-mono">{o.vehicle.vin}</span>
                </div>
              )}
              {o.vehicle.year && (
                <div>
                  <span className="text-neutral-500">Rok: </span>
                  {o.vehicle.year}
                </div>
              )}
              {o.vehicle.color && (
                <div>
                  <span className="text-neutral-500">Kolor: </span>
                  {o.vehicle.color}
                </div>
              )}
              {o.vehicle.mileage && (
                <div>
                  <span className="text-neutral-500">Przebieg: </span>
                  {o.vehicle.mileage.toLocaleString('pl-PL')} km
                </div>
              )}
            </div>
          </div>
        )}

        {o.title && <h2 className="mt-8 text-base font-semibold">Dotyczy: {o.title}</h2>}

        <table className="mt-4 w-full border-collapse text-[11.5px]">
          <thead>
            <tr className="bg-neutral-100">
              <th className="border border-neutral-300 px-1.5 py-1 text-left">Lp.</th>
              <th className="border border-neutral-300 px-1.5 py-1 text-left">Nazwa</th>
              <th className="border border-neutral-300 px-1.5 py-1 text-right">Ilość</th>
              <th className="border border-neutral-300 px-1.5 py-1">J.m.</th>
              <th className="border border-neutral-300 px-1.5 py-1 text-right">Cena netto</th>
              {anyDiscount && <th className="border border-neutral-300 px-1.5 py-1 text-right">Rabat</th>}
              <th className="border border-neutral-300 px-1.5 py-1 text-right">Wartość netto</th>
              <th className="border border-neutral-300 px-1.5 py-1">VAT</th>
              <th className="border border-neutral-300 px-1.5 py-1 text-right">Wartość brutto</th>
            </tr>
          </thead>
          <tbody>
            {o.items.map((it, i) => (
              <tr key={i} className="break-inside-avoid">
                <td className="border border-neutral-300 px-1.5 py-1 align-top">{i + 1}</td>
                <td className="border border-neutral-300 px-1.5 py-1 align-top">
                  {it.name}
                  {it.description && <div className="text-[10.5px] text-neutral-500">{it.description}</div>}
                </td>
                <td className="whitespace-nowrap border border-neutral-300 px-1.5 py-1 text-right align-top">{qty(it.quantity)}</td>
                <td className="border border-neutral-300 px-1.5 py-1 text-center align-top">{it.unit}</td>
                <td className="whitespace-nowrap border border-neutral-300 px-1.5 py-1 text-right align-top">{formatMoney(Number(it.unit_price), cur)}</td>
                {anyDiscount && (
                  <td className="whitespace-nowrap border border-neutral-300 px-1.5 py-1 text-right align-top">
                    {Number(it.discount_pct) > 0 ? `${it.discount_pct}%` : ''}
                  </td>
                )}
                <td className="whitespace-nowrap border border-neutral-300 px-1.5 py-1 text-right align-top">{formatMoney(calc.items[i]?.net ?? 0, cur)}</td>
                <td className="border border-neutral-300 px-1.5 py-1 text-center align-top">{getVatRate(it.vat_rate).label}</td>
                <td className="whitespace-nowrap border border-neutral-300 px-1.5 py-1 text-right align-top">{formatMoney(calc.items[i]?.gross ?? 0, cur)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="ml-auto mt-4 w-full max-w-xs space-y-0.5">
          {calc.breakdown.map(b => (
            <div key={b.rate} className="flex justify-between text-neutral-600">
              <span>VAT {getVatRate(b.rate).label} od {formatMoney(b.net, cur)}</span>
              <span>{formatMoney(b.vat, cur)}</span>
            </div>
          ))}
          <div className="flex justify-between border-t pt-1">
            <span>Razem netto</span>
            <span>{formatMoney(calc.net_total, cur)}</span>
          </div>
          <div className="flex justify-between">
            <span>VAT</span>
            <span>{formatMoney(calc.vat_total, cur)}</span>
          </div>
          <div className="flex justify-between text-base font-bold">
            <span>Razem brutto</span>
            <span>{formatMoney(calc.gross_total, cur)}</span>
          </div>
        </div>
        <p className="mt-2 text-right text-neutral-600">Słownie: {amountInWords(calc.gross_total, cur)}</p>

        {o.notes && (
          <div className="mt-8">
            <div className="font-semibold">Uwagi</div>
            <p className="whitespace-pre-line">{o.notes}</p>
          </div>
        )}

        <div className="mt-16 flex justify-between gap-8">
          <div className="w-56 border-t border-neutral-400 pt-1 text-center text-xs text-neutral-500">akceptacja klienta</div>
          <div className="w-56 border-t border-neutral-400 pt-1 text-center text-xs text-neutral-500">wystawił(a)</div>
        </div>
      </div>
    </div>
  )
}
