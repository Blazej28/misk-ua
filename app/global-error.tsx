'use client'

/**
 * Ostatnia linia: błąd w głównym układzie (layout) – bez stylów aplikacji, więc proste style w linii.
 * Po polsku, z kodem zdarzenia do zgłoszenia.
 */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="pl">
      <body
        style={{
          margin: 0,
          minHeight: '100dvh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
          background: '#f8fafc',
          color: '#0f172a',
          padding: 16,
        }}
      >
        <main style={{ maxWidth: 440, textAlign: 'center' }}>
          <p style={{ color: '#0f766e', fontWeight: 700, letterSpacing: 2, fontSize: 14 }}>MiSK</p>
          <h1 style={{ fontSize: 26, margin: '8px 0' }}>Coś poszło nie tak</h1>
          <p style={{ color: '#475569', lineHeight: 1.5 }}>
            Aplikacja nie wczytała się poprawnie. Twoje dane są bezpieczne. Spróbuj ponownie za chwilę.
          </p>
          <button
            type="button"
            onClick={reset}
            style={{
              marginTop: 20,
              background: '#0f766e',
              color: '#fff',
              border: 0,
              borderRadius: 8,
              padding: '10px 20px',
              fontSize: 15,
              cursor: 'pointer',
            }}
          >
            Spróbuj ponownie
          </button>
          <p style={{ color: '#475569', fontSize: 14, marginTop: 24 }}>
            Pomoc: kontakt@mojasuperksiegowa.pl
            {error.digest ? ` (kod zdarzenia ${error.digest})` : ''}
          </p>
        </main>
      </body>
    </html>
  )
}
