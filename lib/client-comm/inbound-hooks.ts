import { onCustomerInboundMessage } from '@/lib/bookings/inbound'
import type { CommChannel } from './core'

/**
 * Rejestr modułów, które chcą obsłużyć wiadomość klienta przychodzącą na numer FIRMY (nie MiSKI),
 * np. umawianie wizyt (odpowiedź „1”, „2” na propozycję terminu). Wywoływane po zapisie w historii klienta.
 * Pierwszy hook, który zwróci handled: true, kończy obsługę; reply wysyłamy tym samym kanałem i numerem firmy.
 */
export interface InboundContext {
  companyId: string
  fromPhone: string
  channel: CommChannel
  text: string
  messageId: string
  contractorKey: string | null
}
export type InboundHook = (ctx: InboundContext) => Promise<{ handled: boolean; reply?: string }>

export const INBOUND_HOOKS: InboundHook[] = [
  // Umawianie wizyt (28D): odpowiedzi na propozycje terminów i przypomnienia
  onCustomerInboundMessage,
]
