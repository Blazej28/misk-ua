import { getCompanyModules } from '@/lib/modules/server'
import { findOpenByPhone, handleAppointmentReply, handleOfferReply } from './server'

/**
 * Wiadomość od klienta na numer firmy (SMS/WhatsApp) – hook dla warstwy komunikacji firm z klientami
 * (lib/client-comm/inbound-hooks.ts). Rozpoznaje odpowiedzi na propozycje terminów i na przypomnienia.
 * handled = false → wiadomość nie dotyczy wizyt (obsługuje ją ktoś inny albo trafia do historii rozmów).
 * Odpowiedź (reply) wysyła warstwa komunikacji tym samym kanałem i numerem firmy.
 */
export async function onCustomerInboundMessage(ctx: {
  companyId: string
  fromPhone: string
  channel: string
  text: string
  messageId?: string
  contractorKey?: string | null
}): Promise<{ handled: boolean; reply?: string }> {
  if (!ctx.text?.trim() || !ctx.fromPhone) return { handled: false }
  const modules = await getCompanyModules(ctx.companyId)
  if (!modules.bookings) return { handled: false }
  const { offer, appointment } = await findOpenByPhone(ctx.companyId, ctx.fromPhone)
  if (offer) {
    const r = await handleOfferReply(offer, ctx.text, { channel: ctx.channel, send: false })
    return { handled: true, reply: r.reply }
  }
  if (appointment) {
    const r = await handleAppointmentReply(appointment, ctx.text, ctx.channel)
    return r ? { handled: true, reply: r.reply } : { handled: false }
  }
  return { handled: false }
}
