import { isDemoCompany, isDemoRequest } from './guard'

/**
 * Jedno pytanie przed każdą wysyłką na zewnątrz (e-mail, SMS, WhatsApp, KSeF, kurier…), przegląd architektury I-05:
 * czy to sesja demo albo firma demo. Moduły wysyłki (lista w tests/demo-outbound.test.ts) sprawdzają je same,
 * więc nowa trasa, która z nich korzysta, nie wyśle niczego z demo, nawet gdy nie trafi na listę lib/demo/api-block.ts.
 */
export async function demoOutboundBlocked(companyId?: string | null): Promise<boolean> {
  if (await isDemoRequest()) return true
  return companyId ? isDemoCompany(companyId) : false
}
