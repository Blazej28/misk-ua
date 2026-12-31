import { fetchKsefForMiska } from '@/lib/ksef/miska-fetch'
import { isKsefFetchCommand } from '@/lib/si-msk/commands-core'
import type { WhatsAppAction } from '../router'

/**
 * „Pobierz / ściągnij faktury z KSeF” przez WhatsApp: to samo co „Pobierz ostatnie” na ekranie KSeF.
 * Odpowiedź od razu, wynik (ile nowych faktur) osobną wiadomością.
 */
export const ksefAction: WhatsAppAction = {
  key: 'ksef_fetch',
  // Przed pytaniami o podatki (42) i dokumentami (10); tylko tekst bez plików
  priority: 43,
  match: ctx => ctx.media.length === 0 && !!ctx.user && !!ctx.company && isKsefFetchCommand(ctx.normalized),
  handle: async ctx => {
    if (!ctx.user || !ctx.company) return null
    if (!ctx.permissions.includes('ksef')) {
      return {
        intent: 'ksef_fetch',
        reply: `Nie masz uprawnień do KSeF w firmie ${ctx.company.name}. Poproś właściciela o dostęp (Firma → Dostępy firmy).`,
      }
    }
    const company = ctx.company
    const user = ctx.user
    return {
      intent: 'ksef_fetch',
      reply: `🔄 Pobieram nowe faktury z KSeF dla firmy ${company.name}. Za chwilę napiszę, ile przyszło.`,
      background: () => fetchKsefForMiska({ companyId: company.id, userId: user.id, timeBudgetMs: 50_000 }),
    }
  },
}
