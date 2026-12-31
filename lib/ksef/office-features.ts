/**
 * Wyłączniki trzech funkcji KSeF dla biur (od 17.12.2026). Superadmin włącza i wyłącza je w
 * /nimda/funkcje-ksef (system_settings.ksef_office_features, JSON). Domyślnie wszystkie są włączone.
 *
 *  - status:     „Stan KSeF klientów” – kto ma połączenie z KSeF i komu wygasa token (Panel biura),
 *  - askClient:  „Nie znam tej faktury → zapytaj klienta” przy fakturze zakupowej z KSeF,
 *  - unbooked:   wspólna lista niezaksięgowanych faktur zakupowych z KSeF wszystkich klientów.
 */
export const KSEF_OFFICE_FEATURES_KEY = 'ksef_office_features'

export interface KsefOfficeFeatures {
  status: boolean
  askClient: boolean
  unbooked: boolean
}

export const KSEF_OFFICE_FEATURES_DEFAULT: KsefOfficeFeatures = { status: true, askClient: true, unbooked: true }

export const KSEF_OFFICE_FEATURE_LABELS: Record<keyof KsefOfficeFeatures, { label: string; desc: string }> = {
  status: {
    label: 'Stan KSeF klientów',
    desc: 'Panel biura → „KSeF klientów” → zakładka „Połączenia”: kto ma połączenie z KSeF, komu wygasa token, gdzie pobieranie się nie udało.',
  },
  askClient: {
    label: 'Nie znam tej faktury → zapytaj klienta',
    desc: 'Przy fakturze zakupowej z KSeF księgowa pyta klienta, co to za faktura. Klient widzi czerwony komunikat na Panelu klienta i wiadomość w Wiadomościach.',
  },
  unbooked: {
    label: 'Niezaksięgowane faktury wszystkich klientów',
    desc: 'Panel biura → „KSeF klientów” → zakładka „Do zaksięgowania”: jedna lista faktur zakupowych z KSeF ze wszystkich firm, zaznaczenie i księgowanie według pamięci dostawcy.',
  },
}

/** Ustawienie z bazy (tekst JSON albo nic) → wyłączniki; brak albo błąd = wszystko włączone. */
export function parseKsefOfficeFeatures(raw: unknown): KsefOfficeFeatures {
  let v: unknown = raw
  if (typeof raw === 'string') {
    try {
      v = JSON.parse(raw)
    } catch {
      v = null
    }
  }
  const o = v && typeof v === 'object' ? (v as Record<string, unknown>) : {}
  const pick = (k: keyof KsefOfficeFeatures) => (typeof o[k] === 'boolean' ? (o[k] as boolean) : true)
  return { status: pick('status'), askClient: pick('askClient'), unbooked: pick('unbooked') }
}

/** Funkcja działa, gdy jest włączona i dla wszystkich (superadmin), i u tej księgowej (jej „Ustawienia”). */
export function combineKsefOfficeFeatures(global: KsefOfficeFeatures, mine: KsefOfficeFeatures): KsefOfficeFeatures {
  return {
    status: global.status && mine.status,
    askClient: global.askClient && mine.askClient,
    unbooked: global.unbooked && mine.unbooked,
  }
}
