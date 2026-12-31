import type { WhatsAppAction } from '../router'
import { answerTaxQuestion, taxIntentOf } from '@/lib/si-msk/tax-answer'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { insertAiAnswer } from '@/lib/si-msk/answer-quality'
import { qualityFields } from '@/lib/si-msk/answer-quality-core'

/**
 * Pytania o podatki i składki („ZUS”, „Ile mam VAT?”, „Ile ZUS we wszystkich moich firmach?”):
 * zestawienie z rozliczeń od księgowej (tax_obligations), bez modelu AI – bez powitania zamiast odpowiedzi
 * i bez przekazywania księgowej, gdy dane są. Gdy danych brak, podpowiada „do księgowej: …”.
 */
export const taxAction: WhatsAppAction = {
  key: 'tax',
  whenSuspended: 'read',
  priority: 42,
  match: ctx => ctx.media.length === 0 && !!ctx.user && !!taxIntentOf(ctx.text),
  handle: async ctx => {
    if (!ctx.user) return null
    const res = await answerTaxQuestion({
      question: ctx.text,
      channel: 'whatsapp',
      companies: ctx.companies.map(c => ({
        id: c.id,
        name: c.name,
        role: c.role ?? 'viewer',
        permissions: c.permissions ?? [],
      })),
      currentCompanyId: ctx.company?.id ?? null,
      senderName: ctx.user.name,
    })
    if (!res) return null
    // Rejestr odpowiedzi MiSKi (statystyki skuteczności i weryfikacja księgowej) – błąd zapisu nie psuje odpowiedzi
    if (ctx.company) {
      await insertAiAnswer(
        createServiceRoleClient(),
        {
          company_id: ctx.company.id,
          user_id: ctx.user.id,
          role: ctx.role,
          question: ctx.text.slice(0, 4000),
          answer: res.text,
          flag_reason: null,
          flagged: false,
          channel: 'whatsapp',
          phone: ctx.phone,
          topic: 'ksiegowa',
        },
        qualityFields({ question: ctx.text, source: 'code', forwarded: false, taxIntent: true }),
      ).catch(() => undefined)
    }
    return { intent: res.missing ? 'tax_no_data' : 'tax', reply: res.text }
  },
}
