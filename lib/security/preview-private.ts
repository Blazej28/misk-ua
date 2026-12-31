import { parsePreview } from '@/lib/auth/preview-as'

/**
 * „Widok jako” superadmina nie obejmuje danych prywatnych osoby (konto prywatne i jego pliki, PIT, wyciągi i wydatki prywatne),
 * nie zapisuje za nią zgody na politykę prywatności i nie przepina powiadomień push na urządzenie superadmina
 * (D-M9, przegląd 15.12). Nie zmienia też tożsamości konta tej osoby: numer WhatsApp, prośby o numer, firma domyślna
 * WhatsApp, przyjmowanie zaproszeń i zgłoszenie się z linku (audyt nocny 17.12, A-02). Sprawdza proxy.ts.
 */
const PRIVATE_ANY = [
  /^\/api\/konto-prywatne(\/|$)/,
  /^\/api\/pit-prywatny(\/|$)/,
  /^\/api\/files\/personal(\/|$)/,
  /^\/api\/push\/subscribe(\/|$)/,
]
const PRIVATE_WRITE = [
  /^\/api\/privacy-consent(\/|$)/,
  /^\/api\/me(\/|$)/,
  /^\/api\/join(\/|$)/,
  /^\/api\/join-klient(\/|$)/,
]

/** Ścieżka po odkodowaniu (`%70ersonal` = `personal`), tak jak widzi ją trasa. */
function decoded(pathname: string): string {
  try {
    return decodeURIComponent(pathname)
  } catch {
    return pathname
  }
}

export function previewBlocksPrivate(
  method: string,
  pathname: string,
  session: { uid: string; role: string },
  previewCookie: string | null | undefined,
): boolean {
  if (session.role !== 'super_admin') return false
  const target = parsePreview(previewCookie, { by: session.uid })?.userId
  if (!target || target === session.uid) return false
  const path = decoded(pathname)
  if (PRIVATE_ANY.some(r => r.test(path))) return true
  return method.toUpperCase() !== 'GET' && PRIVATE_WRITE.some(r => r.test(path))
}
