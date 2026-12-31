import type { SupabaseClient } from '@supabase/supabase-js'
import { isHiddenTopic } from '@/lib/si-msk/accountant-core'

/**
 * Centrum AI: jedna rozmowa na numer WhatsApp i firmę (unikalne contact_phone + company_id, migracja 147).
 * Nowe wiadomości (bez conversation_id) dopisujemy do rozmowy przy każdym otwarciu listy:
 * rozmowa jest zakładana, gdy jej nie ma, a podgląd, czas i liczba nieprzeczytanych liczą się
 * tylko z wiadomości widocznych dla księgowej (bez pytań o program, pogaduszek i treści nieprzyzwoitych).
 *
 * Tekst do MiSKi czeka na rozpoznanie tematu – wiadomość bez tematu dopisujemy dopiero po 3 minutach,
 * żeby pytanie o program nie mignęło księgowej, zanim MiSKa je oceni.
 */
const TOPIC_WAIT_MS = 3 * 60_000

interface Msg {
  id: string
  direction: string | null
  from_number: string | null
  to_number: string | null
  company_id: string | null
  user_name: string | null
  body: string | null
  num_media: number | null
  created_at: string
  topic: string | null
}

export function contactPhone(m: Pick<Msg, 'direction' | 'from_number' | 'to_number'>): string | null {
  const p = m.direction === 'incoming' ? m.from_number : m.to_number
  return p && p.startsWith('whatsapp:') ? p : null
}

/** Czy wiadomość czeka jeszcze na temat od MiSKi (świeży tekst bez tematu). */
export function waitsForTopic(m: Pick<Msg, 'topic' | 'created_at' | 'body' | 'num_media'>, now = Date.now()): boolean {
  if (m.topic) return false
  if ((m.num_media ?? 0) > 0 || !m.body?.trim()) return false
  return now - new Date(m.created_at).getTime() < TOPIC_WAIT_MS
}

export async function syncConversations(supabase: SupabaseClient): Promise<void> {
  try {
    const { data, error } = await supabase
      .from('whatsapp_messages')
      .select('id, direction, from_number, to_number, company_id, user_name, body, num_media, created_at, topic')
      .is('conversation_id', null)
      .order('created_at', { ascending: true })
      .limit(1000)
    if (error || !data?.length) return
    const now = Date.now()
    const groups = new Map<string, { phone: string; companyId: string | null; msgs: Msg[] }>()
    for (const m of data as Msg[]) {
      const phone = contactPhone(m)
      if (!phone || waitsForTopic(m, now)) continue
      const key = `${phone}|${m.company_id ?? ''}`
      const g = groups.get(key) ?? { phone, companyId: m.company_id, msgs: [] }
      g.msgs.push(m)
      groups.set(key, g)
    }
    for (const g of groups.values()) {
      const name = g.msgs.find(m => m.user_name)?.user_name ?? null
      await supabase.from('conversations').upsert(
        {
          contact_phone: g.phone,
          company_id: g.companyId,
          contact_name: name,
          last_message_at: null,
          unread_count: 0,
          status: 'active',
        },
        { onConflict: 'contact_phone,company_id', ignoreDuplicates: true },
      )
      let cq = supabase
        .from('conversations')
        .select('id, last_message_at, unread_count, contact_name')
        .eq('contact_phone', g.phone)
      cq = g.companyId ? cq.eq('company_id', g.companyId) : cq.is('company_id', null)
      const { data: conv } = await cq.maybeSingle()
      if (!conv) continue
      // Tylko wiadomości, które naprawdę przejęliśmy (dwa równoległe odświeżenia nie policzą ich podwójnie)
      const { data: claimed } = await supabase
        .from('whatsapp_messages')
        .update({ conversation_id: conv.id })
        .in(
          'id',
          g.msgs.map(m => m.id),
        )
        .is('conversation_id', null)
        .select('id')
      const ids = new Set((claimed ?? []).map(r => r.id as string))
      const visible = g.msgs.filter(m => ids.has(m.id) && !isHiddenTopic(m.topic))
      if (!visible.length) continue
      const last = visible[visible.length - 1]
      const newer = !conv.last_message_at || new Date(last.created_at) > new Date(conv.last_message_at as string)
      await supabase
        .from('conversations')
        .update({
          ...(newer
            ? {
                last_message_at: last.created_at,
                last_message_preview: (
                  last.body?.trim() || (last.direction === 'incoming' ? 'Załącznik' : 'Wysłano wiadomość')
                ).slice(0, 100),
              }
            : {}),
          unread_count: (conv.unread_count ?? 0) + visible.filter(m => m.direction === 'incoming').length,
          ...(!conv.contact_name && name ? { contact_name: name } : {}),
          updated_at: new Date().toISOString(),
        })
        .eq('id', conv.id)
    }
  } catch (e) {
    console.error('[ai-center/sync]', (e as Error).message)
  }
}
