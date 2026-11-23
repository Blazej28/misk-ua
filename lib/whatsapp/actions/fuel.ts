import { putPrivateFile } from '@/lib/storage/private-blob'
import { looksLikeFuelMessage, normalizeRegistration } from '@/lib/vehicles/core'
import { VEHICLE_IMAGE_TYPES } from '@/lib/vehicles/ai'
import { assignVehicleByReply, companyHasVehicles, recordRefuel, type FuelFile } from '@/lib/vehicles/service'
import type { WaContext, WhatsAppAction } from '../router'
import { documentAction } from './document'

/**
 * Moduł Pojazdy w WhatsAppie (tylko w firmach, które mają auta w kartotece):
 * - zdjęcie licznika i/lub paragonu za paliwo → tankowanie (AI: przebieg, litry, kwota, auto, faktura z KSeF, spalanie);
 *   zdjęcia wysłane osobno w ciągu 30 minut łączą się w jedno tankowanie,
 * - zdjęcie, które nie dotyczy paliwa, idzie dalej jak zwykły dokument (akcja „document”),
 * - odpowiedź samym numerem rejestracyjnym przypina ostatnie tankowanie bez auta.
 */

async function storeForCompany(ctx: WaContext, files: WaContext['media']): Promise<FuelFile[]> {
  const companyId = ctx.company!.id
  const ym = new Date().toISOString().slice(0, 7).replace('-', '/')
  const out: FuelFile[] = []
  for (let i = 0; i < files.length; i++) {
    const m = files[i]
    const ext = m.contentType.split('/')[1] || 'jpg'
    const name = `whatsapp-${Date.now()}-${i}.${ext}`
    const blob = await putPrivateFile(`documents/${companyId}/vehicles/${ym}/${name}`, Buffer.from(m.bytes!), m.contentType)
    out.push({ bytes: m.bytes!, mime: m.contentType, name, url: blob.url, role: 'auto' })
  }
  return out
}

const looksLikeRegistration = (text: string) => {
  const n = normalizeRegistration(text)
  return text.trim().length <= 12 && n.length >= 4 && n.length <= 9 && /[A-Z]/.test(n) && /\d/.test(n)
}

export const fuelAction: WhatsAppAction = {
  key: 'fuel',
  priority: 30,
  match: async ctx => {
    if (!ctx.user || !ctx.company) return false
    const images = ctx.media.some(m => m.bytes && VEHICLE_IMAGE_TYPES.includes(m.contentType))
    if (!images && !(ctx.media.length === 0 && looksLikeRegistration(ctx.text))) return false
    return companyHasVehicles(ctx.company.id).catch(() => false)
  },
  handle: async ctx => {
    if (!ctx.user || !ctx.company) return null
    const company = ctx.company
    const user = ctx.user

    // Odpowiedź numerem rejestracyjnym
    if (ctx.media.length === 0) {
      const msg = await assignVehicleByReply(company.id, ctx.phone, ctx.text)
      return msg ? { intent: 'fuel_assign', reply: msg } : null
    }

    if (!ctx.permissions.includes('documents')) {
      return { intent: 'fuel', reply: `Nie masz uprawnień do dodawania dokumentów w firmie ${company.name}. Poproś właściciela o dostęp.` }
    }
    const images = ctx.media.filter(m => m.bytes && VEHICLE_IMAGE_TYPES.includes(m.contentType)).slice(0, 4)
    const hint = looksLikeFuelMessage(ctx.text)
    // Zdjęcie bez podpowiedzi może być zwykłym dokumentem: gdy AI nie zobaczy licznika ani paragonu za paliwo,
    // przekazujemy je dalej do akcji dokumentów (z jej odpowiedzią).
    const fallback = hint ? null : await documentAction.handle(ctx)
    return {
      intent: 'fuel',
      reply: hint ? '⛽ Odczytuję tankowanie, za chwilę odpiszę z wynikiem.' : (fallback?.reply ?? '📄 Odczytuję zdjęcie, za chwilę odpiszę.'),
      background: async () => {
        const files = await storeForCompany(ctx, images)
        const r = await recordRefuel({ companyId: company.id, userId: user.id, source: 'whatsapp', phone: ctx.phone, forced: hint, files })
        if (r.handled) return `⛽ ${r.message}`
        return fallback?.background ? fallback.background() : null
      },
    }
  },
}
