/**
 * Adres „next” po zalogowaniu: tylko ścieżka w tej samej aplikacji.
 * Odrzuca //host, /\host (przeglądarka traktuje „\” jak „/” → obca strona), znaki sterujące i spacje.
 */
export function safeNextPath(raw: string | null | undefined): string | null {
  if (!raw || raw.length > 2000) return null
  if (!raw.startsWith('/') || raw.startsWith('//')) return null
  if (/[\\\s\u0000-\u001f\u007f]/.test(raw)) return null
  try {
    const u = new URL(raw, 'https://misk.invalid')
    if (u.origin !== 'https://misk.invalid') return null
  } catch {
    return null
  }
  return raw
}
