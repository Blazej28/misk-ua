import { personModuleBlocked } from '@/lib/auth/company-access'
import {
  handleVehicleHistory,
  userMessageIsVehicleHistory,
  vehicleHistoryModuleOn,
} from '@/lib/vehicle-history/whatsapp'
import { workersByPhone } from '@/lib/vehicle-history/server'
import type { WhatsAppAction } from '../router'

/**
 * Historia pojazdów (detailing, myjnia, oklejanie, konserwacja podwozia) dla osób z kontem w firmie z włączonym modułem:
 * „WX12345 mycie przed” + zdjęcia → wpis w historii auta. Osoba z blokadą modułu w Dostępach może wysyłać,
 * gdy jej numer jest na liście „Pracownicy” modułu (wysyła, ale historii nie ogląda).
 */
export const vehicleHistoryAction: WhatsAppAction = {
  key: 'vehicle_history',
  priority: 31,
  match: async ctx => {
    if (!ctx.user || !ctx.company) return false
    if (!(await vehicleHistoryModuleOn(ctx.company.id))) return false
    const ok = await userMessageIsVehicleHistory({
      companyId: ctx.company.id,
      userId: ctx.user.id,
      text: ctx.text,
      media: ctx.media,
    })
    if (!ok) return false
    if (!(await personModuleBlocked(ctx.company.id, ctx.user.id, 'vehicle_history'))) return true
    const company = ctx.company
    return (await workersByPhone(ctx.phone)).some(w => w.company_id === company.id)
  },
  handle: async ctx => {
    if (!ctx.user || !ctx.company) return null
    return handleVehicleHistory({
      companyId: ctx.company.id,
      companyName: ctx.company.name,
      actor: { id: ctx.user.id, name: ctx.user.name || ctx.user.email },
      who: { userId: ctx.user.id },
      text: ctx.text,
      media: ctx.media,
      messageId: ctx.messageId,
    })
  },
}
