import { siteFonts } from '@/components/public-site/fonts'

/**
 * Czcionki ze strony „O nas” dla ekranów logowania i rejestracji:
 * tekst w IBM Plex Sans, nagłówki w Bricolage Grotesque.
 */
export function AuthFonts({ children }: { children: React.ReactNode }) {
  return (
    <div
      className={`${siteFonts} font-[family-name:var(--font-plex)] [&_h1]:font-[family-name:var(--font-bricolage)] [&_h2]:font-[family-name:var(--font-bricolage)] [&_h1]:tracking-[-0.02em] [&_h2]:tracking-[-0.02em]`}
    >
      {children}
    </div>
  )
}
