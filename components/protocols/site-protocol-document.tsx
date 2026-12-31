'use client'

import { fmtMoney, fmtQty, plDateShort, type SiteProtocolItem } from '@/lib/invoicing/site-protocols'

/** Dane potrzebne do wydruku (protokół w firmie, u protokolanta i w linku dla odbiorcy). */
export interface SiteProtocolDoc {
  number: string
  protocol_date: string
  site: string | null
  contract_number: string | null
  period_from: string | null
  period_to: string | null
  client_name: string | null
  client_nip: string | null
  client_address: string | null
  client_representative: string | null
  contractor_name: string | null
  contractor_nip: string | null
  contractor_representative: string | null
  items: SiteProtocolItem[]
  net_total: number
  notes: string | null
  submitted_at?: string | null
  approved_at?: string | null
}

const dots = (v: string | null | undefined) => v || '……………………'

/** Stopka wydruku: w jakim programie sporządzono protokół (tekst wersji kraju). */
export const PROTOCOL_PROGRAM_FOOTER = 'Sporządzony w programie MiSK · ua.misk.work'

/**
 * Protokół odbioru robót w układzie jak papierowy wzór: nagłówek zleceniodawcy, budowa i umowa,
 * strony, okres, tabela prac (obmiar: jednostka, ilość, stawka, wartość), wartość netto i miejsca na podpisy.
 */
export function SiteProtocolDocument({ p, className }: { p: SiteProtocolDoc; className?: string }) {
  const header = (p.client_name ?? '').split(/\s+/).slice(0, 1).join(' ').toUpperCase()
  return (
    <div
      // Kartka A4 (210 × 297 mm): podpisy i stopka programu z logo MiSK na dole strony
      className={`mx-auto flex w-full max-w-[210mm] flex-col bg-white p-6 text-[13px] leading-snug text-black shadow-sm sm:min-h-[297mm] sm:p-[15mm] print:min-h-[267mm] print:max-w-none print:p-0 print:shadow-none ${className ?? ''}`}
    >
      {header && <div className="text-center text-2xl font-bold tracking-wide">{header}</div>}
      <div className="mt-1 text-center">
        {p.site && (
          <div>
            Budowa: <span className="font-semibold">{p.site}</span>
          </div>
        )}
      </div>
      {p.contract_number && <div className="mt-3">Umowa nr: {p.contract_number}</div>}
      <h1 className="mt-5 text-center text-lg font-bold">PROTOKÓŁ ODBIORU ROBÓT nr {p.number}</h1>
      <p className="mt-2">Sporządzony dnia {plDateShort(p.protocol_date)} r. przy udziale przedstawicieli:</p>
      <div className="mt-3 space-y-1">
        <div>
          <span className="font-semibold">ZLECENIODAWCA:</span> {dots(p.client_name)}
          {p.client_nip && <span> · NIP: {p.client_nip}</span>}
          {p.client_address && <div className="text-[12px] text-neutral-700">{p.client_address}</div>}
        </div>
        <div>Przedstawiciel Zleceniodawcy – {dots(p.client_representative)}</div>
        <div className="pt-2">
          <span className="font-semibold">WYKONAWCA:</span> {dots(p.contractor_name)}
        </div>
        {p.contractor_nip && <div>NIP: {p.contractor_nip}</div>}
        <div>w imieniu której działa – {dots(p.contractor_representative)}</div>
      </div>
      <p className="mt-4">
        Komisja w w/w składzie stwierdza, że w okresie od{' '}
        <span className="font-semibold">{dots(plDateShort(p.period_from))}</span> r. do{' '}
        <span className="font-semibold">{dots(plDateShort(p.period_to))}</span> r. zostały wykonane niżej wymienione
        prace:
      </p>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[520px] border-collapse text-[12px]">
          <thead>
            <tr>
              <th rowSpan={2} className="w-10 border border-black p-1">
                LP.
              </th>
              <th rowSpan={2} className="border border-black p-1">
                Nazwa elementu, robót, obiektu
              </th>
              <th rowSpan={2} className="w-20 border border-black p-1">
                Jednostka obmiaru
              </th>
              <th colSpan={3} className="border border-black p-1">
                Wartość robót wykonanych w okresie rozliczeniowym
              </th>
            </tr>
            <tr>
              <th className="w-20 border border-black p-1">ilość</th>
              <th className="w-20 border border-black p-1">stawka</th>
              <th className="w-28 border border-black p-1">wartość</th>
            </tr>
          </thead>
          <tbody>
            {p.items.map((it, i) => (
              <tr key={i}>
                <td className="border border-black p-1 text-center">{i + 1}</td>
                <td className="border border-black p-1">{it.name}</td>
                <td className="border border-black p-1 text-center">{it.unit}</td>
                <td className="border border-black p-1 text-right tabular-nums">{fmtQty(it.quantity)}</td>
                <td className="border border-black p-1 text-right tabular-nums">{fmtMoney(it.unit_price)}</td>
                <td className="border border-black p-1 text-right tabular-nums">{fmtMoney(it.net)}</td>
              </tr>
            ))}
            {!p.items.length && (
              <tr>
                <td colSpan={6} className="border border-black p-3 text-center text-neutral-500">
                  Brak pozycji
                </td>
              </tr>
            )}
            <tr>
              <td colSpan={5} className="border border-black p-1 text-right font-semibold">
                Wartość netto
              </td>
              <td className="border border-black p-1 text-right font-bold tabular-nums">{fmtMoney(p.net_total)} грн</td>
            </tr>
          </tbody>
        </table>
      </div>
      {p.notes && <p className="mt-4 whitespace-pre-wrap">Uwagi: {p.notes}</p>}
      {/* Miejsce na pieczątkę i podpis każdej strony (ok. 4 cm) */}
      <div className="mt-auto grid grid-cols-2 gap-10 pt-12 text-center text-[12px] break-inside-avoid">
        {[
          ['ZLECENIODAWCA', p.client_representative],
          ['WYKONAWCA', p.contractor_representative],
        ].map(([who, rep]) => (
          <div key={who}>
            <div className="mx-auto h-[22mm] w-full max-w-[70mm] border-b border-dotted border-black" />
            <div className="mt-1 font-semibold">{who}</div>
            {rep && <div className="text-[11px]">{rep}</div>}
          </div>
        ))}
      </div>
      {/* Stopka jak na fakturach: logo MiSK i adres programu */}
      <div className="mt-8 flex flex-wrap items-center justify-center gap-2 border-t border-neutral-200 pt-2.5 text-[9.5px] text-neutral-500">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/images/misk-napis.png" alt="MiSK" width={52} height={21} className="h-[21px] w-auto" />
        <span>
          {PROTOCOL_PROGRAM_FOOTER}
          {p.submitted_at && <>, {plDateShort(p.submitted_at)}</>}
          {p.approved_at && <> · zatwierdzony {plDateShort(p.approved_at)}</>}
        </span>
      </div>
    </div>
  )
}
