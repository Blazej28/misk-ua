import { resolveMx } from 'dns/promises'
import { MAIL_PRESETS, type MailPreset } from './presets'

export interface MailDetection {
  /** microsoft = logowanie przez Microsoft; imap = gotowe ustawienia serwera; unknown = ręcznie. */
  kind: 'microsoft' | 'imap' | 'unknown'
  preset: MailPreset | null
  mx: string[]
}

/** Gdzie jest poczta adresu: po domenie (publiczne skrzynki) albo po rekordach MX domeny firmy. */
export async function detectMailProvider(email: string): Promise<MailDetection> {
  const domain = email.split('@')[1]?.trim().toLowerCase() ?? ''
  if (!domain) return { kind: 'unknown', preset: null, mx: [] }
  if (['outlook.com', 'hotmail.com', 'live.com', 'msn.com', 'outlook.pl', 'hotmail.pl'].includes(domain))
    return { kind: 'microsoft', preset: null, mx: [] }
  const byDomain = MAIL_PRESETS.find(p => p.domains?.includes(domain))
  if (byDomain) return { kind: 'imap', preset: byDomain, mx: [] }
  let mx: string[] = []
  try {
    mx = (await resolveMx(domain)).sort((a, b) => a.priority - b.priority).map(r => r.exchange.toLowerCase())
  } catch {
    mx = []
  }
  if (
    mx.some(
      h =>
        h.endsWith('.protection.outlook.com') ||
        h.endsWith('.mail.protection.outlook.com') ||
        h.includes('outlook.com'),
    )
  ) {
    return { kind: 'microsoft', preset: null, mx }
  }
  const preset = MAIL_PRESETS.find(p => p.mx?.some(m => mx.some(h => h === m || h.endsWith(`.${m}`))))
  return { kind: preset ? 'imap' : 'unknown', preset: preset ?? null, mx }
}
