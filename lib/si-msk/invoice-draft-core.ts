import { toProtocolReading, type ProtocolReading } from '@/lib/invoicing/protocol-ai'

export { isInvoiceRequest } from '@/lib/si-msk/invoice-request'

export interface InvoiceDraftInput {
  nabywca_nazwa: string
  nabywca_nip?: string | null
  nabywca_adres?: string | null
  pozycje: {
    nazwa: string
    ilosc?: number | null
    jednostka?: string | null
    cena_netto?: number | null
    wartosc_netto?: number | null
  }[]
  stawka_vat?: number | null
  termin_dni?: number | null
  data_wystawienia?: string | null
  data_sprzedazy?: string | null
  numer_umowy?: string | null
  inwestycja?: string | null
  uwagi?: string | null
}

const isoDate = (s: string | null | undefined) =>
  s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) ? s : null

/** Dane z prośby → ten sam format, co odczyt protokołu (szkic powstaje tą samą drogą i tak samo czeka na „TAK”). */
export function readingFromRequest(input: InvoiceDraftInput, ourNip?: string | null): ProtocolReading {
  return {
    ...toProtocolReading(
      {
        is_protocol: true,
        buyer_name: input.nabywca_nazwa,
        buyer_nip: input.nabywca_nip ?? null,
        buyer_address: input.nabywca_adres ?? null,
        contract_number: input.numer_umowy ?? null,
        site: input.inwestycja ?? null,
        site_address: null,
        protocol_date: null,
        period_from: null,
        period_to: null,
        items: input.pozycje.map(p => ({
          name: p.nazwa,
          unit: p.jednostka ?? null,
          quantity: p.ilosc ?? null,
          unit_price: p.cena_netto ?? null,
          net: p.wartosc_netto ?? null,
        })),
        net_total: null,
        vat_rate: input.stawka_vat ?? null,
        confidence: 1,
        note: null,
      },
      ourNip,
    ),
    period_to: isoDate(input.data_sprzedazy),
  }
}

/** Termin płatności w dniach: od daty wystawienia (domyślnie dziś), 0–365. */
export function dueDaysFrom(input: Pick<InvoiceDraftInput, 'termin_dni'>): number | null {
  const d = input.termin_dni
  return typeof d === 'number' && Number.isFinite(d) && d >= 0 && d <= 365 ? Math.round(d) : null
}

export { isoDate as requestDate }
