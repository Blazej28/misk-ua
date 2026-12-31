import type { Attachment } from './send'
import { db } from './server'

/** Załączniki z przeglądarki: tylko tokeny plików TEJ firmy (inne są odrzucane). */
export async function ownAttachments(companyId: string, input: unknown): Promise<Attachment[]> {
  const tokens = Array.isArray(input)
    ? input
        .map(a => (a && typeof a === 'object' ? String((a as { token?: unknown }).token ?? '') : String(a)))
        .filter(t => /^[0-9a-f]{48}$/.test(t))
        .slice(0, 10)
    : []
  if (!tokens.length) return []
  const { data } = await db()
    .from('customer_shared_files')
    .select('token, file_name, mime_type')
    .eq('company_id', companyId)
    .in('token', tokens)
  return (data ?? []).map(f => ({ token: String(f.token), name: String(f.file_name), mime: String(f.mime_type) }))
}
