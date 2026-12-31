/**
 * Środowisko KSeF wdrożenia – jedno miejsce odczytu.
 *
 * KSEF_ENV = 'production' (domyślnie) | 'test' | 'demo'. Wszystkie połączenia z API KSeF, linki weryfikacyjne
 * (kod QR) i pole `environment` klienta KSeF biorą wartość stąd, więc np. podgląd albo wdrożenie testowe
 * można przełączyć na środowisko testowe MF bez zmian w kodzie. Bez zmiennej – produkcja (jak dotąd).
 */

export type KsefEnv = 'test' | 'demo' | 'production'

export function ksefEnvironment(env: string | undefined = process.env.KSEF_ENV): KsefEnv {
  const v = (env ?? '').trim().toLowerCase()
  return v === 'test' || v === 'demo' ? v : 'production'
}

const HOST_SUFFIX: Record<KsefEnv, string> = { production: '', test: '-test', demo: '-demo' }

/** Adres API KSeF 2.0, np. https://api.ksef.mf.gov.pl/v2 (test: https://api-test.ksef.mf.gov.pl/v2). */
export function ksefApiBase(env: KsefEnv = ksefEnvironment()): string {
  return `https://api${HOST_SUFFIX[env]}.ksef.mf.gov.pl/v2`
}

/** Adres weryfikacji faktury (kod QR), np. https://qr.ksef.mf.gov.pl (test: https://qr-test.ksef.mf.gov.pl). */
export function ksefQrBase(env: KsefEnv = ksefEnvironment()): string {
  return `https://qr${HOST_SUFFIX[env]}.ksef.mf.gov.pl`
}
