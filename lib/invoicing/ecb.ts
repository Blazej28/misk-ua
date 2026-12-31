/**
 * Kursy referencyjne EBC do procedury OSS (art. 130c ust. 5 / 130d ustawy o VAT, art. 366 dyrektywy):
 * kwoty w deklaracji VIU-DO przelicza się na euro kursem EBC z ostatniego dnia okresu rozliczeniowego,
 * a gdy w tym dniu kursu nie opublikowano — kursem z następnego dnia publikacji.
 * Wywoływać po stronie serwera.
 */

export interface EcbRate {
  currency: string
  /** Jednostki waluty za 1 EUR */
  rate: number
  /** Dzień kursu */
  date: string
}

function addDays(iso: string, n: number): string {
  const d = new Date(iso + 'T12:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

/** Parsuje odpowiedź SDMX „csvdata” EBC: pierwszy (najwcześniejszy) kurs. */
export function parseEcbCsv(csv: string): { date: string; rate: number } | null {
  const lines = csv.trim().split(/\r?\n/)
  if (lines.length < 2) return null
  const head = lines[0].split(',')
  const iDate = head.indexOf('TIME_PERIOD')
  const iVal = head.indexOf('OBS_VALUE')
  if (iDate < 0 || iVal < 0) return null
  const rows = lines
    .slice(1)
    .map(l => l.split(','))
    .map(c => ({ date: c[iDate], rate: Number(c[iVal]) }))
    .filter(r => /^\d{4}-\d{2}-\d{2}$/.test(r.date) && r.rate > 0)
    .sort((a, b) => a.date.localeCompare(b.date))
  return rows[0] ?? null
}

export async function getEcbRateOnOrAfter(currency: string, date: string): Promise<EcbRate> {
  const code = currency.toUpperCase()
  if (!/^[A-Z]{3}$/.test(code)) throw new Error('Nieprawidłowy kod waluty')
  if (code === 'EUR') return { currency: 'EUR', rate: 1, date }
  const url = `https://data-api.ecb.europa.eu/service/data/EXR/D.${code}.EUR.SP00.A?startPeriod=${date}&endPeriod=${addDays(date, 10)}&format=csvdata`
  const res = await fetch(url, {
    headers: { Accept: 'text/csv' },
    cache: 'no-store',
    signal: AbortSignal.timeout(10000),
  })
  if (!res.ok) throw new Error(`EBC nie podał kursu ${code} (HTTP ${res.status})`)
  const r = parseEcbCsv(await res.text())
  if (!r) throw new Error(`EBC nie ma jeszcze kursu ${code} z ${date}`)
  return { currency: code, rate: r.rate, date: r.date }
}
