import { createOfferFromInquiry, inquiryDraftSummary, inquiryMime, loadCatalog, looksLikeOfferRequest, readInquiry } from '@/lib/invoicing/offer-ai'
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
      return { intent: 'offer', reply: `Nie masz uprawnień do ofert i faktur w firmie ${ctx.company.name}. Poproś właściciela o dostęp.` }
    }
    const off = (await moduleDisabledMessage(ctx.company.id, 'offers')) ?? (await personModuleBlocked(ctx.company.id, ctx.user.id, 'offers'))
    if (off) return { intent: 'offer', reply: off }
    const media = ctx.media.find(m => m.bytes && inquiryMime(m.contentType, m.fileName))
    if (!media && ctx.text.length < 60) {
      return {
        intent: 'offer',
        reply:
          'Wyślij zapytanie klienta: wklej treść e-maila albo dołącz plik (PDF, zdjęcie, Word, Excel, e-mail .msg) z dopiskiem „przygotuj ofertę”. Przygotuję szkic oferty z Twojego cennika.',
      }
    }
    const company = ctx.company
    const user = ctx.user
    return {
      intent: 'offer',
      reply: `📝 Mam zapytanie dla firmy ${company.name}. Przygotowuję szkic oferty z cennika, za chwilę wyślę link.`,
      background: async () => {
        try {
          const supabase = createServiceRoleClient()
          const catalog = await loadCatalog(company.id)
          const files = ctx.media
            .filter(m => m.bytes && inquiryMime(m.contentType, m.fileName))
            .slice(0, 10)
            .map(m => ({ bytes: m.bytes!, mime: inquiryMime(m.contentType, m.fileName)!, name: m.fileName }))
          const reading = await readInquiry({ text: ctx.text, files, company, companyId: company.id, catalog })
          if ('error' in reading) return `❌ ${reading.error}. Możesz też przygotować ofertę w aplikacji: Oferty → „Oferta z zapytania (AI)”.`
          if (!reading.items.length) return '❓ Nie znalazłem w zapytaniu prac do wyceny. Sprawdź treść albo załącznik.'
          const draft = await createOfferFromInquiry({ companyId: company.id, userId: user.id, reading })
          if ('error' in draft) return `❌ Nie udało się zapisać szkicu oferty: ${draft.error}`
          if (ctx.messageId) {
            await supabase.from('whatsapp_messages').update({ processed: true, processed_at: new Date().toISOString() }).eq('id', ctx.messageId)
          }
          return inquiryDraftSummary(draft) + (catalog.length ? '' : '\n\nℹ️ Cennik usług jest pusty, więc wszystkie pozycje są do wyceny. Uzupełnij go w aplikacji.')
        } catch (e) {
          console.error('[whatsapp/offer]', (e as Error).message)
          return '❌ Nie udało się przygotować oferty. Spróbuj ponownie albo użyj aplikacji (Oferty → „Oferta z zapytania (AI)”).'
        }
      },
    }
  },
}
