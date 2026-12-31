import { appBaseUrl } from '@/lib/email/signature'
import { withCompany } from '@/lib/company-link'
import { getCompanyModules } from '@/lib/modules/server'
import { personModuleBlocked } from '@/lib/auth/company-access'
import { createDraftFromPhotos } from '@/lib/przechowalnia/drafts'
import { describeReading } from '@/lib/przechowalnia/reading'
import { RECOGNIZE_MAX_PHOTOS, RECOGNIZE_TYPES } from '@/lib/przechowalnia/recognize'
import { T } from '@/lib/przechowalnia/texts'
import type { WhatsAppAction } from '../router'

/**
 * Przechowalnia opon w WhatsAppie (firmy z włączonym modułem): zdjęcie opon z podpisem o oponach
 * („opony Kowalski WX12345”, „zimówki do przechowalni”) → MiSKa odczytuje producenta, model, rozmiar, DOT,
 * sezon i stan, dopasowuje klienta (rejestracja, telefon, nazwisko) i zostawia szkic przyjęcia w Panelu.
 * Zdjęcie bez słowa o oponach idzie dalej jak zwykły dokument.
 */
export const tiresAction: WhatsAppAction = {
  key: 'tires',
  priority: 32,
  match: async ctx => {
    if (!ctx.user || !ctx.company) return false
    if (!ctx.media.some(m => m.bytes && RECOGNIZE_TYPES.includes(m.contentType))) return false
    if (!T.photo.waHint.test(ctx.text)) return false
    return (
      (await getCompanyModules(ctx.company.id)).tire_storage &&
      !(await personModuleBlocked(ctx.company.id, ctx.user.id, 'tire_storage'))
    )
  },
  handle: async ctx => {
    if (!ctx.user || !ctx.company) return null
    const company = ctx.company
    const user = ctx.user
    if (!ctx.permissions.includes('invoices')) return { intent: 'tires', reply: T.photo.waNoPermission(company.name) }
    const images = ctx.media
      .filter(m => m.bytes && RECOGNIZE_TYPES.includes(m.contentType))
      .slice(0, RECOGNIZE_MAX_PHOTOS)
      .map(m => ({ bytes: m.bytes!, mime: m.contentType }))
    return {
      intent: 'tires',
      reply: T.photo.waReading,
      background: async () => {
        const r = await createDraftFromPhotos({
          companyId: company.id,
          images,
          caption: ctx.text || null,
          phone: ctx.phone,
          actor: { id: user.id, name: user.name || user.email },
        })
        if ('error' in r) {
          console.error('[whatsapp/tires]', r.error)
          return T.photo.failed
        }
        if (!r.draft || !r.reading.is_tire) return T.photo.waNotTires
        const link = withCompany(`${appBaseUrl()}/przechowalnia/komplety/nowy?szkic=${r.draft.id}`, company.id)
        return T.photo.waDraft({
          desc: describeReading(r.reading),
          customer: r.customerName,
          plate: r.draft.plate,
          link,
        })
      },
    }
  },
}
