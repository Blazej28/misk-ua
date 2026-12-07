import type { WhatsAppAction } from '../router'
import { answerTaxQuestion, taxIntentOf } from '@/lib/si-msk/tax-answer'

/**
 * Pytania o podatki i składki („ZUS”, „Ile mam VAT?”, „Ile ZUS we wszystkich moich firmach?”):
 * zestawienie z rozliczeń od księgowej (tax_obligations), bez modelu AI – bez powitania zamiast odpowiedzi
 * i bez przekazywania księgowej, gdy dane są. Gdy danych brak, podpowiada „do księgowej: …”.
 */
export const taxAction: WhatsAppAction = {
  key: 'tax',
  priority: 42,
  match: ctx => ctx.media.length === 0 && !!ctx.user && !!taxIntentOf(ctx.text),
  handle: async ctx => {
    if (!ctx.user) return null
    const res = await answerTaxQuestion({
      question: ctx.text,
      channel: 'whatsapp',
      companies: ctx.companies.map(c => ({ id: c.id, name: c.name, role: c.role ?? 'viewer', permissions: c.permissions ?? [] })),
      currentCompanyId: ctx.company?.id ?? null,
      senderName: ctx.user.name,
    })
    if (!res) return null
    return { intent: res.missing ? 'tax_no_data' : 'tax', reply: res.text }
  },
}
