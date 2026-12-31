import { APP_TIME_ZONE } from '@/lib/country'

/** Przypomnienia o wygasającym tokenie KSeF – część bez bazy (terminy i teksty). */

/** Dzisiejsza data w Polsce (YYYY-MM-DD). */
export function todayInPoland(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: APP_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now)
}

export const KSEF_TOKEN_REMINDER_TYPE = 'ksef_token_expiry'
export type TokenReminderStage = '14' | '3' | 'expired'

export const DAY_MS = 86_400_000

/** Liczba dni od dziś (YYYY-MM-DD, Polska) do dnia wygaśnięcia (w strefie Polski). */
export function daysUntil(validUntil: string, today: string): number {
  const end = todayInPoland(new Date(validUntil))
  return Math.round((Date.parse(end + 'T12:00:00Z') - Date.parse(today + 'T12:00:00Z')) / DAY_MS)
}

/** Które przypomnienie należy się dziś (null = żadne). `sent` – etapy już wysłane dla tego tokena. */
export function dueTokenReminder(days: number, sent: Set<string>): TokenReminderStage | null {
  if (days < 0) return days >= -7 && !sent.has('expired') ? 'expired' : null
  if (days <= 3) return sent.has('3') ? null : '3'
  if (days <= 14) return sent.has('14') || sent.has('3') ? null : '14'
  return null
}

const plDate = (iso: string) => todayInPoland(new Date(iso)).split('-').reverse().join('.')

export function tokenReminderText(
  stage: TokenReminderStage,
  o: { companyName: string; validUntil: string; own: boolean; days: number; cert?: boolean },
): { title: string; body: string } {
  const what = o.cert ? 'certyfikat' : 'token'
  const whose = o.own ? `Twój ${what} KSeF` : `${o.cert ? 'Certyfikat' : 'Token'} KSeF firmy`
  const date = plDate(o.validUntil)
  const how = o.cert
    ? `Wygeneruj nowy certyfikat w KSeF (Moduł Certyfikatów i Uprawnień), a potem w Ustawienia → Integracje → KSeF kliknij ${
        o.own ? '„Mój token KSeF”' : '„Połącz z KSeF”'
      } → „Certyfikat KSeF” i wgraj nowe pliki.`
    : o.own
      ? 'Wejdź w Ustawienia → Integracje → KSeF → „Mój token KSeF” → „Utwórz przez Profil Zaufany” albo wklej nowy token.'
      : 'Wejdź w Ustawienia → Integracje → KSeF i kliknij „Połącz z KSeF” (Profil Zaufany, token albo certyfikat) – aplikacja sama utworzy nowy token.'
  const tip = o.cert
    ? ''
    : ' Wskazówka: zamiast tokena możesz wygenerować w KSeF certyfikat (ważny do 2 lat) i wgrać go w „Połącz z KSeF” → „Certyfikat KSeF” – wtedy nie trzeba odnawiać tokena.'
  if (stage === 'expired') {
    return {
      title: `${whose} wygasł – ${o.companyName}`,
      body: `${whose} (${o.companyName}) wygasł ${date}. Faktury ${o.own ? 'wysyłane przez Ciebie' : 'z KSeF'} nie ${
        o.own ? 'pójdą' : 'pobiorą się'
      } do czasu połączenia na nowo. ${how}${tip}`,
    }
  }
  const when = o.days === 0 ? 'dziś' : o.days === 1 ? 'jutro' : `za ${o.days} dni`
  return {
    title: `${whose} wygasa ${when} – ${o.companyName}`,
    body: `${whose} (${o.companyName}) jest ważny do ${date} (${when}). Po tej dacie ${
      o.own ? 'nie wyślesz faktur do KSeF' : 'faktury przestaną się pobierać i wysyłać'
    }. ${how}${tip}`,
  }
}
