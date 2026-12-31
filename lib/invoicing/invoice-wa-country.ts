import { detectUaTaxId } from '@/lib/country/ua/ids'

/**
 * Faktury z WhatsAppa i czatu – część serwerowa zależna od kraju (wersja UA):
 * kod покупця ЄДРПОУ (8 cyfr) / РНОКПП (10) / ІПН (12) jako „inny identyfikator” (OTHER) – nie polski NIP.
 * Bez rejestru (brak darmowego API ЄДР bez klucza) i bez KSeF (tylko PL): po „ТАК” faktura jest tylko wystawiana.
 * Wersje PL i SK różnią się tylko tym plikiem i invoice-wa-texts.ts.
 */

export type RegistryResult =
  | { status: 'found'; name: string | null; address: string | null; postal_code: string | null; city: string | null }
  | { status: 'not_found' }
  | { status: 'unavailable' }

export const cleanBuyerId = (v: string | null | undefined): string | null => String(v ?? '').replace(/\D/g, '') || null

export const isValidBuyerId = (v: string | null | undefined): boolean => !!detectUaTaxId(String(v ?? ''))?.valid

/** Kod UA → buyer_tax_id (OTHER); szukanie historii i dubli – po nazwie. */
export function buyerIdFields(id: string | null): {
  buyer_id_type: 'NIP' | 'OTHER' | 'NONE'
  buyer_nip: string | null
  buyer_tax_id?: string | null
  buyer_ico?: string | null
} {
  return id ? { buyer_id_type: 'OTHER', buyer_nip: null, buyer_tax_id: id } : { buyer_id_type: 'NONE', buyer_nip: null }
}

export function buyerIdWarning(_id: string): string | null {
  return null
}

/** Brak publicznego rejestru bez klucza API – dane покупця z historii albo z wiadomości. */
export async function lookupBuyerRegistry(_id: string): Promise<RegistryResult> {
  return { status: 'unavailable' }
}

/** KSeF tylko w PL – nic do wysłania. */
export async function sendIssuedInvoice(
  _companyId: string,
  _invoiceId: string,
  _userId: string | null,
): Promise<string> {
  return ''
}
