import type { SupabaseClient } from '@supabase/supabase-js'
import type { Tool } from 'ai'
import { AT } from '@/lib/si-msk/assistant-actions-texts'
import type { MiskaAssistantAction } from '@/lib/si-msk/assistant-actions-core'
import {
  describeWrite,
  hrefForWrite,
  needsConfirmation,
  PENDING_WRITE_MINUTES,
  resultText,
  WRITE_GUARDS,
} from './pending-writes-core'
import { TARGET_KEY, targetedWrite, type WriteTarget } from './pending-target'

/**
 * Zapisy MiSKi czekające na potwierdzenie człowieka (tabela miska_pending_writes, migracja 331; zasady w pending-writes-core.ts).
 *
 * guardWriteTools podmienia `execute` narzędzi zapisujących: w rozmowie powstaje tylko wiersz „pending” i karta
 * „Zapisz” w okienku (albo prośba o TAK na WhatsAppie). runPendingWrite wykonuje zapisany wcześniej zapis, wywołując
 * ORYGINALNE narzędzie zbudowane od nowa z aktualnymi uprawnieniami osoby – jednorazowo (warunkowa zmiana statusu).
 */

const TABLE = 'miska_pending_writes'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyTool = Tool<any, any>
export type ToolSet = Record<string, AnyTool>

export interface PendingWriteRow {
  id: string
  user_id: string
  company_id: string
  channel: 'app' | 'whatsapp'
  tool: string
  args: Record<string, unknown>
  question: string
  status: string
  expires_at: string
}

/** Narzędzia zapisujące w rozmowie tylko przygotowują zapis. Odczyty (np. „lista”) działają jak dotąd. */
export function guardWriteTools<T extends ToolSet>(
  tools: T,
  ctx: {
    supabase: SupabaseClient
    userId: string
    companyId: string
    channel: 'app' | 'whatsapp'
    actions?: MiskaAssistantAction[]
    /** WhatsApp: zapis przygotowany w tej odpowiedzi; pytanie dopisuje do niej kod, nie model (audyt 360, SEC-10) */
    prepared?: { id: string; question: string }[]
    /** Zmiany w firmie wstrzymane (zawieszone biuro): zapis nie powstaje, odczyty działają */
    writeBlocked?: string | null
  },
): T {
  const out: ToolSet = { ...tools }
  // WhatsApp: jedno TAK = jeden zapis, więc w jednej odpowiedzi czeka najwyżej jeden (też przy równoległych wywołaniach)
  let waBusy = false
  for (const [name, t] of Object.entries(tools)) {
    if (!t?.execute || !(name in WRITE_GUARDS)) continue
    const original = t.execute
    out[name] = {
      ...t,
      execute: async (args: Record<string, unknown>, opts: Parameters<NonNullable<AnyTool['execute']>>[1]) => {
        if (!needsConfirmation(name, args)) return original(args, opts)
        if (ctx.writeBlocked) return { ok: false, blad: ctx.writeBlocked }
        const wa = ctx.channel === 'whatsapp'
        if (wa && waBusy) return { ok: false, blad: AT.pw.onePerReply }
        waBusy = wa
        const free = <R>(r: R): R => {
          waBusy = false
          return r
        }
        // Rekord ustalony przed pytaniem i zapisany razem z nim (SEC-11)
        let question = describeWrite(name, args ?? {})
        let target: WriteTarget | null = null
        const tw = targetedWrite(t)
        if (tw) {
          try {
            const p = await tw.prepare(args ?? {})
            if (p && 'result' in p) return free(p.result)
            if (p) {
              question = p.question
              target = p.target
            }
          } catch (e) {
            free(null)
            throw e
          }
        }
        const { data, error } = await ctx.supabase
          .from(TABLE)
          .insert({
            user_id: ctx.userId,
            company_id: ctx.companyId,
            channel: ctx.channel,
            tool: name,
            args: target ? { ...args, [TARGET_KEY]: target } : (args ?? {}),
            question,
            expires_at: new Date(Date.now() + PENDING_WRITE_MINUTES * 60_000).toISOString(),
          })
          .select('id')
          .single()
        if (error || !data) return free({ ok: false, blad: 'Nie udało się przygotować zapisu – spróbuj za chwilę.' })
        if (ctx.channel === 'whatsapp') {
          // starsze, niepotwierdzone zapisy z WhatsAppa przepadają – TAK dotyczy zawsze ostatniego pytania
          await ctx.supabase
            .from(TABLE)
            .update({ status: 'cancelled', decided_at: new Date().toISOString() })
            .eq('user_id', ctx.userId)
            .eq('channel', 'whatsapp')
            .eq('status', 'pending')
            .neq('id', data.id)
          ctx.prepared?.push({ id: String(data.id), question })
          return { czeka_na_potwierdzenie: true, pytanie: question, uwaga: AT.pw.waitingWhatsApp }
        }
        ctx.actions?.push({
          type: 'confirm',
          op: 'tool-write',
          pendingId: String(data.id),
          question,
          href: hrefForWrite(name),
        })
        return { czeka_na_potwierdzenie: true, pytanie: question, uwaga: AT.pw.waiting }
      },
    } as AnyTool
  }
  return out as T
}

/** Jednorazowe przejęcie zapisu do wykonania (pending → running). null = nie ma, cudzy, już wykonany albo przeterminowany. */
export async function claimPendingWrite(
  db: SupabaseClient,
  by: { id: string; userId: string } | { latestWhatsApp: true; userId: string },
): Promise<PendingWriteRow | null> {
  let id: string
  if ('id' in by) id = by.id
  else {
    const { data } = await db
      .from(TABLE)
      .select('id')
      .eq('user_id', by.userId)
      .eq('channel', 'whatsapp')
      .eq('status', 'pending')
      .gt('expires_at', new Date().toISOString())
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    if (!data) return null
    id = String(data.id)
  }
  const { data } = await db
    .from(TABLE)
    .update({ status: 'running', decided_at: new Date().toISOString() })
    .eq('id', id)
    .eq('user_id', by.userId)
    .eq('status', 'pending')
    .gt('expires_at', new Date().toISOString())
    .select('id, user_id, company_id, channel, tool, args, question, status, expires_at')
    .maybeSingle()
  return (data as PendingWriteRow | null) ?? null
}

/** Czy na WhatsAppie czeka zapis do potwierdzenia (TAK / NIE) – bez przejmowania. */
export async function hasPendingWhatsAppWrite(db: SupabaseClient, userId: string): Promise<boolean> {
  const { count } = await db
    .from(TABLE)
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId)
    .eq('channel', 'whatsapp')
    .eq('status', 'pending')
    .gt('expires_at', new Date().toISOString())
  return (count ?? 0) > 0
}

/** Odrzucenie zapisu (przycisk „Anuluj”, NIE albo inna wiadomość na WhatsAppie). */
export async function cancelPendingWrites(
  db: SupabaseClient,
  userId: string,
  by: { id: string } | { channel: 'whatsapp' },
) {
  let q = db
    .from(TABLE)
    .update({ status: 'cancelled', decided_at: new Date().toISOString() })
    .eq('user_id', userId)
    .eq('status', 'pending')
  q = 'id' in by ? q.eq('id', by.id) : q.eq('channel', by.channel)
  await q
}

/**
 * Wykonuje przejęty zapis: `tools` to narzędzia zbudowane od nowa z AKTUALNYMI uprawnieniami osoby w firmie zapisu
 * (bez guardWriteTools). Brak narzędzia = osoba nie ma już do niego prawa. Argumenty sprawdzane schematem narzędzia.
 */
export async function runPendingWrite(
  db: SupabaseClient,
  row: PendingWriteRow,
  tools: ToolSet,
): Promise<{ ok: boolean; text: string }> {
  const finish = async (status: 'done' | 'failed', text: string) => {
    await db
      .from(TABLE)
      .update({ status, result: text.slice(0, 1000) })
      .eq('id', row.id)
    return { ok: status === 'done', text }
  }
  const t = tools[row.tool]
  if (!t?.execute) return finish('failed', 'Nie masz już uprawnień do tej zmiany.')
  const schema = t.inputSchema as { safeParse?: (v: unknown) => { success: boolean; data?: unknown } } | undefined
  const parsed = schema?.safeParse ? schema.safeParse(row.args) : { success: true, data: row.args }
  if (!parsed.success) return finish('failed', AT.pw.expired)
  try {
    const target = row.args?.[TARGET_KEY] as WriteTarget | undefined
    const tw = target && typeof target === 'object' ? targetedWrite(t) : null
    const result = tw
      ? await tw.runTarget(parsed.data as Record<string, unknown>, target as WriteTarget)
      : await t.execute(parsed.data, { toolCallId: `confirm-${row.id}`, messages: [] })
    const r = resultText(row.tool, result)
    return finish(r.ok ? 'done' : 'failed', r.text)
  } catch (e) {
    console.error('[si-msk/potwierdz]', row.tool, (e as Error).message)
    return finish('failed', AT.confirmFailed('błąd zapisu'))
  }
}
