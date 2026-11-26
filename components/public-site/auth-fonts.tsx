import { siteFonts } from '@/components/public-site/fonts'

/**
 * Czcionki ze strony „O nas” dla ekranów logowania i rejestracji:
 * tekst w IBM Plex Sans, nagłówki i przyciski w Bricolage Grotesque (grube, ciasne jak na „O nas”).
 * Klasy zapisane w całości, bo Tailwind wykrywa tylko pełne nazwy klas.
 */
export function AuthFonts({ children }: { children: React.ReactNode }) {
  return (
    <div
      className={[
        siteFonts,
        'font-[family-name:var(--font-plex)]',
        '[&_h1]:font-[family-name:var(--font-bricolage)] [&_h1]:!font-extrabold [&_h1]:tracking-[-0.03em]',
        '[&_h2]:font-[family-name:var(--font-bricolage)] [&_h2]:!font-extrabold [&_h2]:tracking-[-0.03em]',
        '[&_button]:font-[family-name:var(--font-bricolage)]',
      ].join(' ')}
    >
      {children}
    </div>
  )
}
