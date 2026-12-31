import {
  handleContractChat,
  handleContractScan,
  mayBeContractChat,
  type ChatUser,
} from '@/lib/hr/contracts/register-chat'
import { isScanCaption } from '@/lib/hr/contracts/register'
import { recentSignReminder } from '@/lib/hr/contracts/sign-reminders'
import { RT, SR } from '@/lib/hr/contracts/register-texts'
import type { WaContext, WhatsAppAction } from '../router'
import { saveWhatsAppDocument } from './document'

const chatUser = (ctx: WaContext): ChatUser => ({
  companyId: ctx.company!.id,
  userId: ctx.user!.id,
  canHr: ctx.permissions.includes('hr'),
  source: ctx.channel === 'app' ? 'miska' : 'whatsapp',
})

/**
 * Umowy pracownicze przez WhatsApp (i czat MiSKi): „przygotuj umowę o pracę dla Jana Kowalskiego…”,
 * odpowiedzi z brakującymi danymi, „aneks dla …”. Projekt trafia do Kadry → Umowy do zatwierdzenia.
 */
export const hrContractAction: WhatsAppAction = {
  key: 'hr_contract',
  priority: 46,
  match: ctx => ctx.media.length === 0 && !!ctx.user && !!ctx.company && mayBeContractChat(ctx.normalized),
  handle: async ctx => {
    if (!ctx.user || !ctx.company) return null
    const reply = await handleContractChat(chatUser(ctx), ctx.text)
    return reply ? { intent: 'hr_contract', reply } : null
  },
}

/** Zdjęcie bez opisu po przypomnieniu o brakującej umowie („możesz przesłać zdjęcie lub skan tutaj”). */
const replyToReminder = async (ctx: WaContext) => !ctx.normalized.trim() && (await recentSignReminder(ctx.company!.id))

/**
 * Zdjęcie / PDF z dopiskiem „podpisana umowa” (albo „umowa o pracę …”, „aneks …”): skan trafia do dokumentów
 * właściwej osoby i firmy, a umowa w rejestrze dostaje status „podpisana”. Nierozpoznany plik idzie do „Moje dokumenty”.
 */
export const hrContractScanAction: WhatsAppAction = {
  key: 'hr_contract_scan',
  priority: 41,
  match: async ctx =>
    ctx.media.length > 0 &&
    !!ctx.user &&
    !!ctx.company &&
    ctx.permissions.includes('hr') &&
    (isScanCaption(ctx.normalized) || (await replyToReminder(ctx))),
  handle: async ctx => {
    if (!ctx.user || !ctx.company) return null
    const files = ctx.media.filter(m => m.bytes).slice(0, 5)
    if (!files.length) return null
    // bez opisu: odpowiedź na przypomnienie – nie-umowy idą dalej jak zwykły dokument
    const onlyContracts = !isScanCaption(ctx.normalized)
    return {
      intent: 'hr_contract_scan',
      reply: onlyContracts ? SR.photoReading : RT.chat.scanReading,
      background: async () => {
        const lines: string[] = []
        for (let i = 0; i < files.length; i++) {
          const m = files[i]
          try {
            const r = await handleContractScan(
              chatUser(ctx),
              { bytes: m.bytes!, contentType: m.contentType, name: m.originalName || m.fileName },
              ctx.text,
              { onlyContracts },
            )
            if (r) lines.push(r)
            else if (onlyContracts && ctx.permissions.includes('documents')) {
              const outcome: { quiet?: boolean } = {}
              const line = await saveWhatsAppDocument(ctx, m, i, { outcome })
              if (ctx.channel === 'app' || !outcome.quiet) lines.push(line)
            } else if (ctx.permissions.includes('documents'))
              lines.push(`${await saveWhatsAppDocument(ctx, m, i)}\n${RT.chat.scanUnknown}`)
            else lines.push(RT.chat.scanUnknown)
          } catch (e) {
            console.error('[whatsapp/hr-contract-scan]', (e as Error).message)
            lines.push(RT.chat.error)
          }
        }
        return lines.length ? lines.join('\n\n') : null
      },
    }
  },
}
