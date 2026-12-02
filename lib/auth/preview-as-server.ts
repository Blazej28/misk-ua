import { cookies } from 'next/headers'
import { createServiceRoleClient } from '@/lib/supabase/server'
import type { SessionUser } from '@/lib/session'
import { PREVIEW_COOKIE, parsePreview, type PreviewTarget } from '@/lib/auth/preview-as'

/** Odczyt wyboru „Podgląd jako” z ciasteczka bieżącego żądania (poza żądaniem, np. w testach: null). */
export async function readPreviewTarget(): Promise<PreviewTarget | null> {
  try {
    const store = await cookies()
    return parsePreview(store.get(PREVIEW_COOKIE)?.value)
  } catch {
    return null
  }
}

/** Konto podglądanej osoby (bez hasha hasła). */
export async function loadPreviewUser(userId: string): Promise<SessionUser | null> {
  const { data } = await createServiceRoleClient().from('users').select('id, email, name, role').eq('id', userId).maybeSingle()
  if (!data) return null
  const u = data as Record<string, unknown>
  return { id: String(u.id), email: String(u.email ?? ''), name: String(u.name ?? ''), role: String(u.role ?? '') }
}
