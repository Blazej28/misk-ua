import {
  createOfferFromInquiry,
  inquiryDraftSummary,
  inquiryMime,
  loadCatalog,
  looksLikeOfferRequest,
  readInquiry,
} from '@/lib/invoicing/offer-ai'
import { moduleDisabledMessage } from '@/lib/modules/server'
import { personModuleBlocked } from '@/lib/auth/company-access'
import { createServiceRoleClient } from '@/lib/supabase/server'
import type { WhatsAppAction } from '../router'

/**
 * Oferta z zapytania przez WhatsApp: przekazany e-mail (tekst) i/lub plik z zapytaniem
 * z dopiskiem „przygotuj ofertę” / „wycena” → AI tworzy SZKIC oferty z pozycjami z cennika
 * i odsyła podsumowanie z linkiem. Do klienta nic nie wychodzi.
 */
export const offerAction: WhatsAppAction = {
  key: 'offer',
  // Przed protokołem (40) i dokumentami (10): „przygotuj ofertę” przesądza sprawę
  priority: 45,
  match: ctx => !!ctx.user && !!ctx.company && looksLikeOfferRequest(ctx.normalized),
  handle: async ctx => {
    if (!ctx.user || !ctx.company) return null
    if (!ctx.permissions.includes('invoices')) {
      return {
        intent: 'offer',
        reply: `У вас немає прав на пропозиції та рахунки в компанії ${ctx.company.name}. Попросіть власника надати доступ.`,
      }
    }
    const off =
      (await moduleDisabledMessage(ctx.company.id, 'offers')) ??
      (await personModuleBlocked(ctx.company.id, ctx.user.id, 'offers'))
    if (off) return { intent: 'offer', reply: off }
    const media = ctx.media.find(m => m.bytes && inquiryMime(m.contentType, m.fileName))
    if (!media && ctx.text.length < 60) {
      return {
        intent: 'offer',
        reply:
          'Надішліть запит клієнта: вставте текст листа або додайте файл (PDF, фото, Word, Excel, лист .msg) з припискою «підготуй пропозицію». Підготую чернетку пропозиції з вашого прайсу.',
      }
    }
    const company = ctx.company
    const user = ctx.user
    return {
      intent: 'offer',
      reply: `📝 Маю запит для компанії ${company.name}. Готую чернетку пропозиції з прайсу, за мить надішлю посилання.`,
      background: async () => {
        try {
          const supabase = createServiceRoleClient()
          const catalog = await loadCatalog(company.id)
          const files = ctx.media
            .filter(m => m.bytes && inquiryMime(m.contentType, m.fileName))
            .slice(0, 10)
            .map(m => ({ bytes: m.bytes!, mime: inquiryMime(m.contentType, m.fileName)!, name: m.fileName }))
          const reading = await readInquiry({ text: ctx.text, files, company, companyId: company.id, catalog })
          if ('error' in reading)
            return `❌ ${reading.error}. Можна також підготувати пропозицію в застосунку: Пропозиції → «Пропозиція із запиту (AI)».`
          if (!reading.items.length) return '❓ Не знайшла в запиті робіт для оцінки. Перевірте текст або вкладення.'
          const draft = await createOfferFromInquiry({ companyId: company.id, userId: user.id, reading })
          if ('error' in draft) return `❌ Не вдалося зберегти чернетку пропозиції: ${draft.error}`
          if (ctx.messageId) {
            await supabase
              .from('whatsapp_messages')
              .update({ processed: true, processed_at: new Date().toISOString() })
              .eq('id', ctx.messageId)
          }
          return (
            inquiryDraftSummary(draft) +
            (catalog.length
              ? ''
              : '\n\nℹ️ Прайс послуг порожній, тож усі позиції треба оцінити. Заповніть його в застосунку.')
          )
        } catch (e) {
          console.error('[whatsapp/offer]', (e as Error).message)
          return '❌ Не вдалося підготувати пропозицію. Спробуйте ще раз або скористайтеся застосунком (Пропозиції → «Пропозиція із запиту (AI)»).'
        }
      },
    }
  },
}
