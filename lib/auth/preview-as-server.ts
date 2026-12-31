import { cookies } from 'next/headers'
import { PREVIEW_COOKIE, parsePreview, type PreviewTarget } from '@/lib/auth/preview-as'

/** Odczyt wyboru „Podgląd jako” superadmina `by` z ciasteczka bieżącego żądania (poza żądaniem, np. w testach: null). */
export async function readPreviewTarget(by: string): Promise<PreviewTarget | null> {
  try {
    const store = await cookies()
    return parsePreview(store.get(PREVIEW_COOKIE)?.value, { by })
  } catch {
    return null
  }
}
