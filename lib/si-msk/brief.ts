import { tool } from 'ai'
import { generateTextTracked } from '@/lib/ai/tracked'
import { z } from 'zod'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { sendPushToUser } from '@/lib/push/send'
import { sendWhatsAppText, sessionOpen } from '@/lib/whatsapp/send'
import { effectivePermissions } from '@/lib/team'
import { canUseSiMsk, siSectionsFor } from '@/lib/si-msk/scope'
import { AT, BRIEF_PROMPT, REMINDER_TZ } from '@/lib/si-msk/assistant-actions-texts'
import type { MiskaAssistantAction } from '@/lib/si-msk/assistant-actions-core'
import { agendaText } from '@/lib/si-msk/assistant-agenda'
import { anomaliesText, detectAnomalies } from '@/lib/si-msk/anomalies'
import { cashForecastLine } from '@/lib/si-msk/cash-forecast'
import { localParts } from '@/lib/si-msk/reminders-core'
import { AI_MODELS } from '@/lib/ai/models'

/**
 * Etap 5 MiSKi: poranny brief. Osoba włącza go głosem („włącz poranny brief o 7”) – zapis w miska_user_prefs,
 * w czacie „Cofnij”. W dni robocze o wybranej godzinie (czas kraju) cron układa 3–5 linijek z planu dnia
 * i nietypowych rzeczy, wysyła push (+ WhatsApp, gdy rozmowa z MiSKą jest otwarta) i zostawia w okienku MiSKi.
 * Plik identyczny w PL, SK i UA.
 */

const BRIEF_MODELS = [process.env.MISKA_BRIEF_MODEL, AI_MODELS.fast, AI_MODELS.smart].filter(Boolean) as string[]

export interface BriefPrefs {
  enabled: boolean
  hour: number
  companyId: string | null
}

export async function getBriefPrefs(db: SupabaseClient, userId: string): Promise<BriefPrefs> {
  const { data } = await db
    .from('miska_user_prefs')
    .select('brief_enabled, brief_hour, brief_company_id')
    .eq('user_id', userId)
    .maybeSingle()
  return {
    enabled: !!data?.brief_enabled,
    hour: Number(data?.brief_hour ?? 8),
    companyId: (data?.brief_company_id as string | null) ?? null,
  }
}

export async function setBriefPrefs(db: SupabaseClient, userId: string, p: BriefPrefs): Promise<void> {
  const hour = Math.min(12, Math.max(5, Math.round(p.hour || 8)))
  const { error } = await db.from('miska_user_prefs').upsert({
    user_id: userId,
    brief_enabled: p.enabled,
    brief_hour: hour,
    brief_company_id: p.companyId,
    updated_at: new Date().toISOString(),
  })
  if (error) throw new Error(error.message)
}

/** Zapis stanu do „Cofnij”: „1:8:firma” / „0:8:”. */
export const encodeBrief = (p: BriefPrefs) => `${p.enabled ? 1 : 0}:${p.hour}:${p.companyId ?? ''}`
export function decodeBrief(s: string): BriefPrefs | null {
  const m = /^([01]):(\d{1,2}):([\w-]{0,64})$/.exec(s)
  return m ? { enabled: m[1] === '1', hour: Number(m[2]), companyId: m[3] || null } : null
}

/** Treść briefu: plan dnia + nietypowe rzeczy, ułożone krótko przez model w języku wersji (zapas: surowy skrót). */
/** Brief nie zmieścił się w czasie przebiegu crona – nie wysyłamy zapasowej treści, osoba dostanie go w kolejnym. */
export class BriefDeadlineError extends Error {
  constructor() {
    super('brief: koniec czasu przebiegu')
  }
}

export async function briefText(
  db: SupabaseClient,
  o: { companyId: string; userId: string; sections: readonly string[]; role?: string | null },
  now = new Date(),
  deadline?: number,
): Promise<string> {
  const [agenda, anomalies, cash] = await Promise.all([
    agendaText(db, { ...o, days: 7 }, now).catch(e => `plan: brak danych (${(e as Error).message})`),
    detectAnomalies(db, o, now)
      .then(anomaliesText)
      .catch(() => ''),
    o.sections.includes('taxes') ? cashForecastLine(db, o, now).catch(() => '') : Promise.resolve(''),
  ])
  const { data: c } = await db.from('companies').select('name').eq('id', o.companyId).maybeSingle()
  const input = `Firma: ${c?.name ?? ''}\n\n${agenda}\n\n## Nietypowe rzeczy\n${anomalies}${cash ? `\n\n## Prognoza gotówki (szacunek)\n${cash}` : ''}`
  for (const model of BRIEF_MODELS) {
    const left = deadline === undefined ? 25_000 : Math.min(25_000, deadline - Date.now())
    if (left < 3_000) break
    try {
      const { text } = await generateTextTracked(
        { source: 'miska_brief', companyId: o.companyId },
        {
          model,
          system: BRIEF_PROMPT,
          prompt: input,
          maxOutputTokens: 400,
          abortSignal: AbortSignal.timeout(left),
        },
      )
      const t = text.trim()
      if (t) return t.slice(0, 900)
    } catch {
      /* następny model */
    }
  }
  if (deadline !== undefined && deadline - Date.now() < 3_000) throw new BriefDeadlineError()
  return AT.briefFallback(String(c?.name ?? ''))
}

/**
 * Cron (co godzinę): briefy osób, którym właśnie wybiła ich godzina w dzień roboczy.
 * `deadline`: po nim nie zaczynamy kolejnej partii ani wywołania modelu – trasa ma limit 60 s,
 * a przerwana funkcja zostawiała briefy „wysłane” bez treści. Dzień oznaczamy jako wysłany dopiero po ułożeniu
 * treści; niewysłane osoby (koniec czasu, błąd) dostaną brief w kolejnym przebiegu (okno 3 h).
 */
export async function deliverBriefs(
  now = new Date(),
  deadline = Date.now() + 45_000,
): Promise<{ sent: number; skipped: number; failed: number; deferred: number }> {
  const db = createServiceRoleClient()
  const local = localParts(now, REMINDER_TZ)
  const res = { sent: 0, skipped: 0, failed: 0, deferred: 0 }
  if (local.weekday === 0 || local.weekday === 6) return res
  const { data, error } = await db
    .from('miska_user_prefs')
    .select('user_id, brief_company_id')
    .eq('brief_enabled', true)
    .lte('brief_hour', local.hour)
    .gte('brief_hour', local.hour - 3) // spóźniony cron nadrabia do 3 h, ale włączenie po południu nie wysyła od razu
    .or(`brief_last_sent_on.is.null,brief_last_sent_on.lt.${local.date}`)
    .limit(40)
  if (error) {
    if (/miska_user_prefs/.test(error.message)) return res // przed migracją
    throw new Error(error.message)
  }
  // Zajęcie dnia: tylko jeden przebieg wysyła brief (równoległy przebieg najwyżej ułoży treść na próżno)
  const claim = async (userId: string) => {
    const { data: claimed } = await db
      .from('miska_user_prefs')
      .update({ brief_last_sent_on: local.date })
      .eq('user_id', userId)
      .or(`brief_last_sent_on.is.null,brief_last_sent_on.lt.${local.date}`)
      .select('user_id')
    return !!claimed?.length
  }
  const one = async (row: { user_id: string; brief_company_id: string | null }) => {
    const companyId = row.brief_company_id
    // bez firmy albo bez dostępu: oznaczamy dzień, żeby nie sprawdzać tej osoby co godzinę
    if (!companyId) return void ((await claim(row.user_id)) && res.skipped++)
    // dostęp sprawdzany za każdym razem: osoba mogła stracić dostęp do firmy albo uprawnienia
    const { data: m } = await db
      .from('company_users')
      .select('role, permissions, companies!inner(deleted_at)')
      .eq('company_id', companyId)
      .eq('user_id', row.user_id)
      .is('companies.deleted_at', null)
      .limit(1)
      .maybeSingle()
    if (!m || !canUseSiMsk(m.role as string, false)) return void ((await claim(row.user_id)) && res.skipped++)
    const sections = siSectionsFor(
      m.role as string,
      effectivePermissions(m.role as string, (m.permissions as string[] | null) ?? null),
      false,
    )
    try {
      const text = await briefText(
        db,
        { companyId, userId: row.user_id, sections, role: m.role as string },
        now,
        deadline,
      )
      if (!(await claim(row.user_id))) return
      await db.from('miska_reminders').insert({
        user_id: row.user_id,
        company_id: companyId,
        kind: 'brief',
        text,
        remind_at: now.toISOString(),
        status: 'sent',
        sent_at: now.toISOString(),
      })
      const devices = await sendPushToUser(row.user_id, {
        title: AT.briefPushTitle,
        body: text.slice(0, 220),
        url: '/',
        companyId,
        tag: `miska-brief-${local.date}`,
        urgent: true,
      }).catch(() => 0)
      const { data: u } = await db.from('users').select('phone').eq('id', row.user_id).maybeSingle()
      const phone = (u?.phone as string | null) ?? null
      let wa = false
      if (phone && (await sessionOpen(phone).catch(() => false))) {
        wa = (
          await sendWhatsAppText({
            to: phone,
            body: `☀️ ${AT.briefPushTitle}\n${text}`,
            companyId,
            action: 'miska_brief',
          }).catch(() => ({ ok: false }))
        ).ok
      }
      res.sent++
      if (!devices && !wa) console.info('[miska-brief] tylko w okienku MiSKi', row.user_id)
    } catch (e) {
      if (e instanceof BriefDeadlineError) return void res.deferred++
      res.failed++
      console.error('[miska-brief]', (e as Error).message)
    }
  }
  const rows = (data ?? []) as { user_id: string; brief_company_id: string | null }[]
  for (let i = 0; i < rows.length; i += 5) {
    // partia może trwać do ~25 s (model): nie zaczynamy jej, gdy czasu zostało mniej
    if (deadline - Date.now() < 25_000) {
      res.deferred += rows.length - i
      break
    }
    await Promise.all(rows.slice(i, i + 5).map(one))
  }
  return res
}

export function briefTool(o: {
  supabase: SupabaseClient
  companyId: string
  userId: string
  sections: readonly string[]
  actions: MiskaAssistantAction[]
  role?: string | null
}) {
  return tool({
    description:
      'Poranny brief MiSKi dla tej osoby: w dni robocze o wybranej godzinie krótkie podsumowanie (terminy, zaległości, zakupy do zapłaty, nietypowe rzeczy) jako powiadomienie i w okienku MiSKi. ' +
      'akcja „wlacz” (opcjonalnie godzina 5–12, domyślnie 8; brief dotyczy TEJ firmy), „wylacz”, „stan”, „teraz” = pokaż brief od razu. Włączenie/wyłączenie osoba potwierdza przyciskiem „Zapisz” w czacie.',
    inputSchema: z.object({
      akcja: z.enum(['wlacz', 'wylacz', 'stan', 'teraz']),
      godzina: z.number().int().min(5).max(12).optional().nullable(),
    }),
    execute: async ({ akcja, godzina }) => {
      if (akcja === 'teraz') return briefText(o.supabase, o)
      const prev = await getBriefPrefs(o.supabase, o.userId)
      if (akcja === 'stan')
        return prev.enabled
          ? { wlaczony: true, godzina: prev.hour, firma_ta_sama: prev.companyId === o.companyId }
          : { wlaczony: false }
      const next: BriefPrefs =
        akcja === 'wlacz'
          ? { enabled: true, hour: godzina ?? prev.hour ?? 8, companyId: o.companyId }
          : { ...prev, enabled: false }
      await setBriefPrefs(o.supabase, o.userId, next)
      o.actions.push({
        type: 'undoable',
        op: 'brief',
        arg: encodeBrief(prev),
        companyId: o.companyId,
        label: next.enabled ? AT.briefOn(next.hour) : AT.briefOff,
      })
      return {
        ok: true,
        wlaczony: next.enabled,
        godzina: next.hour,
        uwaga: 'Weekendy bez briefu. W czacie jest „Cofnij”.',
      }
    },
  })
}
