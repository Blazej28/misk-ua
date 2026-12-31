import { findAmounts, parseAmount } from '@/lib/voice/voice-core'
import { VOICE_LOCALE } from '@/lib/voice/voice-locale'
import { looksLikePurchaseNotice } from '@/lib/purchases/notice-core'
import { NOTICE_LOCALE, NOTICE_TEXTS } from '@/lib/purchases/notice-texts'
import type { WaContext, WhatsAppAction } from '../router'

/** Kwoty z wypowiedzi: z walutą („368,49 zł”), a bez waluty – liczby z groszami albo po „za” („za 368,49”). */
export function spokenAmounts(ctx: Pick<WaContext, 'normalized'>): number[] {
  const cents: number[] = []
  for (const m of ctx.normalized.matchAll(new RegExp(NOTICE_LOCALE.cents.source, 'gu'))) {
    const v = parseAmount(`${m[1]},${m[2].padStart(2, '0')}`)
    if (v !== null && !cents.includes(v)) cents.push(v)
  }
  const withCurrency = [
    ...cents,
    ...findAmounts(ctx.normalized, VOICE_LOCALE)
      .map(a => a.value)
      .filter(v => !cents.some(c => Math.floor(c) === v)),
  ]
  if (withCurrency.length) return withCurrency
  const out: number[] = []
  for (const m of ctx.normalized.matchAll(
    /(?:^|\s)(?:za\s+|na\s+|за\s+)?(\d{1,3}(?:[  ]\d{3})*[.,]\d{2}|\d+[.,]\d{2})(?=\s|$|[.,!])/gu,
  )) {
    const v = parseAmount(m[1])
    if (v !== null && !out.includes(v)) out.push(v)
  }
  for (const m of ctx.normalized.matchAll(/(?:^|\s)(?:za|за)\s+(\d+)(?=\s|$|[.,!])/gu)) {
    const v = parseAmount(m[1])
    if (v !== null && !out.includes(v)) out.push(v)
  }
  return out
}

/** Czy wiadomość (po normalizacji routera) to zapowiedź zakupu z kwotą – też do potwierdzenia głosówki. */
export function isPurchaseNoticeText(normalized: string): boolean {
  return (
    !VOICE_LOCALE.intents.projectCost.test(normalized) &&
    !VOICE_LOCALE.intents.invoice.test(normalized) &&
    looksLikePurchaseNotice(normalized, NOTICE_LOCALE) &&
    spokenAmounts({ normalized }).length > 0
  )
}

/**
 * Zapowiedź zakupu (tekstem albo głosem, po wyjściu ze sklepu): „byłem w Bricomanie, zakupy za 368,49 zł na budowę Kowalskiego,
 * kołki za ok. 95 zł na budowę Nowaka”. Zapisuje purchase_notices – NIE koszt projektu (koszt przyjdzie z faktury).
 * Głosówka z kwotą przechodzi wcześniej przez potwierdzenie (TAK), więc tu zapisujemy od razu.
 */
export const purchaseNoticeAction: WhatsAppAction = {
  key: 'purchase_notice',
  priority: 48,
  match: ctx => ctx.media.length === 0 && !!ctx.user && isPurchaseNoticeText(ctx.normalized),
  handle: async ctx => {
    if (!ctx.user) return null
    if (!ctx.company) return { intent: 'purchase_notice', reply: NOTICE_TEXTS.noCompany }
    const { saveNotice } = await import('@/lib/purchases/notices')
    const r = await saveNotice({
      companyId: ctx.company.id,
      user: { id: ctx.user.id, name: ctx.user.name || ctx.user.email },
      channel: ctx.channel === 'app' ? 'app' : 'whatsapp',
      text: ctx.text,
      voiceIds: ctx.voice?.ids,
      spokenAmounts: spokenAmounts(ctx),
    })
    return { intent: 'purchase_notice', reply: 'error' in r ? r.error : r.reply }
  },
}
