/**
 * Ile naprawdę kosztuje MiSK jednostka u dostawców – sprawdzone 22.12.2026 w cennikach i na rachunkach.
 * Jedno miejsce na te stawki: korzystają z niego koszt własny, kalkulator kosztów i dopłata za przestrzeń.
 * Źródła:
 * - Vercel, region Frankfurt: vercel.com/docs/pricing/regional-pricing/fra1 (pliki, pobrania),
 * - Supabase Pro: supabase.com/pricing (dysk bazy ponad 8 GB w cenie),
 * - Scaleway Multi-AZ 0,0146 EUR/GB i Hetzner 6,49 EUR/TB: sejf kopii (repo misk-sejf); kopie plików to jego etap 2,
 * - Meta: od 1.10.2026 odpowiedzi w oknie 24 h są płatne jak powiadomienia, 1000 na numer w miesiącu bezpłatnie;
 *   Polska ma własną stawkę od 1.07.2026,
 * - ElevenLabs: elevenlabs.io/pricing/api (model v4 Turbo).
 */
export const UNIT_COSTS = {
  /** 1 GB plików przez miesiąc (Vercel Blob, Frankfurt), USD */
  file_gb_month_usd: 0.025,
  /** Pobranie 1 GB plików: magazyn 0,05 + dwa razy Fast Origin Transfer po 0,06 + Fast Data Transfer 0,15, USD */
  file_gb_download_usd: 0.32,
  /** Jaka część trzymanych plików jest otwierana w miesiącu (grudzień 2026: 9,5 z 94 MB) */
  monthly_download_share: 0.1,
  /** Dwie kopie zapasowe 1 GB przez miesiąc (Scaleway i Hetzner), USD */
  backup_gb_month_usd: 0.0226,
  /** 1 GB w bazie danych ponad pakiet (Supabase), USD */
  db_gb_month_usd: 0.125,
  /** WhatsApp, odbiorca w Polsce: odpowiedź i powiadomienie, USD za dostarczoną wiadomość */
  wa_utility_usd: 0.0122,
  /** WhatsApp, odbiorca w Polsce: wiadomość marketingowa, USD */
  wa_marketing_usd: 0.0366,
  /** Bezpłatne odpowiedzi w oknie 24 h na jeden numer firmowy w miesiącu */
  wa_free_replies: 1000,
  /** Odczyt odpowiedzi MiSKi na głos: 1000 znaków, USD */
  voice_1k_chars_usd: 0.04,
  /** Rozpoznanie pliku przez AI (rodzaj, kwota, strony) – średnia z ai_token_usage, grudzień 2026, USD */
  file_check_usd: 0.00101,
  /** Dokładny odczyt faktury, WZ albo protokołu mocniejszym modelem – średnia z ai_token_usage, grudzień 2026, USD */
  doc_read_usd: 0.01996,
} as const

/** Pełny koszt 1 GB plików przez miesiąc: miejsce, pobrania i dwie kopie zapasowe, USD. */
export const fullGbMonthUsd = () =>
  UNIT_COSTS.file_gb_month_usd +
  UNIT_COSTS.file_gb_download_usd * UNIT_COSTS.monthly_download_share +
  UNIT_COSTS.backup_gb_month_usd

/** Ile odpowiedzi MiSKi w miesiącu Meta nam policzy (jeden numer MiSK: pierwsze 1000 bezpłatnie). */
export const paidReplies = (sent: number) => Math.max(0, sent - UNIT_COSTS.wa_free_replies)

export interface UnitCostRow {
  key: string
  label: string
  /** Koszt jednostki, zł; null = brak pomiaru w ostatnich 30 dniach */
  cost: number | null
  source: string
}

/** Tabela „Ile nas kosztuje jednostka” (Koszty i marże): stawki dostawców × kurs i zmierzony koszt pytania do MiSKi. */
export function unitCostRows(
  usdPln: number,
  miska: { app: { avg_usd: number; count: number } | null; whatsapp: { avg_usd: number; count: number } | null },
): UnitCostRow[] {
  const pln = (usd: number) => Math.round(usd * usdPln * 10000) / 10000
  const asked = (key: string, label: string, m: { avg_usd: number; count: number } | null): UnitCostRow => ({
    key,
    label,
    cost: m ? pln(m.avg_usd) : null,
    source: m ? `średnia z rachunku AI Gateway, 30 dni, pytań: ${m.count}` : 'brak pytań z zapisanym kosztem w 30 dni',
  })
  const u = UNIT_COSTS
  return [
    {
      key: 'gb',
      label: '1 GB plików przez miesiąc',
      cost: pln(fullGbMonthUsd()),
      source: `miejsce ${pln(u.file_gb_month_usd)} zł, pobrania ${pln(u.file_gb_download_usd * u.monthly_download_share)} zł, dwie kopie zapasowe ${pln(u.backup_gb_month_usd)} zł`,
    },
    asked('miska_app', 'Pytanie do MiSKi w aplikacji', miska.app),
    asked('miska_wa', 'Pytanie do MiSKi na WhatsAppie (praca AI)', miska.whatsapp),
    { key: 'wa_in', label: 'WhatsApp: wiadomość odebrana', cost: 0, source: 'Meta nie liczy odebranych' },
    {
      key: 'wa_reply',
      label: 'WhatsApp: odpowiedź w ciągu 24 h',
      cost: pln(u.wa_utility_usd),
      source: `pierwsze ${u.wa_free_replies} w miesiącu na numer bezpłatnie (Meta, od 1.10.2026)`,
    },
    { key: 'wa_notice', label: 'WhatsApp: powiadomienie', cost: pln(u.wa_utility_usd), source: 'cennik Meta, Polska' },
    { key: 'wa_marketing', label: 'WhatsApp: marketing', cost: pln(u.wa_marketing_usd), source: 'cennik Meta, Polska' },
    {
      key: 'document',
      label: 'Dokument: faktura, paragon, protokół',
      cost: pln(u.file_check_usd + u.doc_read_usd),
      source: `rozpoznanie ${pln(u.file_check_usd)} zł i dokładny odczyt ${pln(u.doc_read_usd)} zł (AI)`,
    },
    {
      key: 'photo',
      label: 'Zdjęcie, np. z budowy',
      cost: pln(u.file_check_usd),
      source: 'rozpoznanie przez AI; miejsce liczy się w GB, a odpowiedzi na WhatsAppie osobno',
    },
    {
      key: 'voice',
      label: 'Odczyt odpowiedzi na głos, 1000 znaków',
      cost: pln(u.voice_1k_chars_usd),
      source: 'cennik ElevenLabs',
    },
  ]
}
