import type { SupabaseClient } from '@supabase/supabase-js'

/** Nieprzeczytane wiadomości i dokumenty czekające na podpis danej osoby w firmie. Brak tabel = zera. */
export async function countUnread(
  supabase: SupabaseClient,
  companyId: string,
  userId: string,
): Promise<{ unread: number; to_sign: number }> {
  const { data: mine, error } = await supabase
    .from('message_thread_members')
    .select('thread_id, last_read_at, message_threads!inner(company_id)')
    .eq('user_id', userId)
    .eq('message_threads.company_id', companyId)
  if (error || !mine?.length) return { unread: 0, to_sign: 0 }
  const ids = mine.map(m => m.thread_id as string)
  const readAt = new Map(mine.map(m => [m.thread_id as string, (m.last_read_at as string | null) ?? null]))

  // Licznik jest odpytywany w tle: wiadomości starsze niż najdawniejsze odczytanie i tak są przeczytane, więc nie czytamy
  // całej historii rozmów. Gdy którejś rozmowy nikt jeszcze nie otworzył, potrzebna jest całość.
  const reads = [...readAt.values()]
  const oldestRead = reads.every(Boolean) ? (reads as string[]).reduce((a, b) => (b < a ? b : a)) : null
  let recent = supabase
    .from('messages')
    .select('thread_id, sender_id, created_at')
    .in('thread_id', ids)
    .neq('sender_id', userId)
  if (oldestRead) recent = recent.gt('created_at', oldestRead)

  const [{ data: msgs }, { data: atts }, { data: sigs }] = await Promise.all([
    recent.order('created_at', { ascending: false }).limit(1000),
    supabase
      .from('message_attachments')
      .select('id, uploaded_by')
      .in('thread_id', ids)
      .eq('needs_signature', true)
      .neq('uploaded_by', userId),
    supabase.from('message_signatures').select('attachment_id').in('thread_id', ids).eq('user_id', userId),
  ])
  const unread = (msgs ?? []).filter(m => {
    const r = readAt.get(m.thread_id as string)
    return !r || (m.created_at as string) > r
  }).length
  const signed = new Set((sigs ?? []).map(s => s.attachment_id))
  const toSign = (atts ?? []).filter(a => !signed.has(a.id)).length
  return { unread, to_sign: toSign }
}
