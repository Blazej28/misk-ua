/**
 * Centrum dowodzenia superadmina (MISK Universe Control Center 360, etap 1).
 *
 * Ekran główny panelu odpowiada w kilka sekund: czy platforma działa, czy zarabia, czy klienci mają problemy
 * i co wymaga decyzji. Zasady:
 * - tylko dane platformy (control plane): liczniki i stany, bez treści dokumentów, faktur, wiadomości klientów,
 * - każda karta ma źródło, czas aktualizacji i stan danych; brak danych to „niedostępne”, nigdy 0,
 * - każda karta prowadzi do istniejącego ekranu operacyjnego panelu.
 * Ten plik nie ma zależności serwerowych (testy jednostkowe, komponent ekranu).
 */
import { leftToPay } from '@/lib/invoicing/due'
import { cronState, type CronHeartbeat } from '@/lib/cron/heartbeat-core'
import { round2 } from '@/lib/utils'

/** Kopia co 6 h: po 8 h bez nowej ostrzegamy, po 26 h to awaria (jak alarm sejfu). */
export function backupCardState(
  last: { finished_at: string; tier: string; size_bytes: number; copies: number } | null,
  vaultEnabled: boolean,
  now: number,
): Pick<McCard, 'value' | 'detail' | 'status'> {
  if (!last)
    return {
      value: 'Brak',
      detail: vaultEnabled
        ? 'Sejf jest włączony, ale żadna kopia jeszcze się nie zameldowała.'
        : 'Niezależny sejf kopii nie jest uruchomiony. Działają tylko kopie dzienne Supabase. Kroki uruchomienia: README w repozytorium misk-sejf.',
      status: 'alert',
    }
  const hours = Math.max(0, (now - Date.parse(last.finished_at)) / 3_600_000)
  const size = `${(last.size_bytes / 1024 ** 2).toFixed(0)} MB`
  return {
    value: hours < 48 ? `${Math.floor(hours)} h temu` : `${Math.floor(hours / 24)} dni temu`,
    detail: `Ostatnia kopia: ${last.tier}, ${size}, w ${last.copies} sejfach.${hours > 8 ? ' Nowej nie ma dłużej niż 8 godzin – sprawdź zadanie w sejfie.' : ''}`,
    status: hours > 26 ? 'alert' : hours > 8 ? 'warn' : 'ok',
  }
}

/** Stan karty: ok – nic do zrobienia, warn – warto spojrzeć, alert – wymaga działania, unavailable – brak danych. */
export type McStatus = 'ok' | 'warn' | 'alert' | 'unavailable'
/** Świeżość danych: live – odczyt teraz, delayed – dane z ostatniego zapisu źródła (np. raz na dobę). */
export type McFreshness = 'live' | 'delayed' | 'unavailable'
export type McArea = 'operacje' | 'finanse' | 'klienci' | 'bezpieczenstwo' | 'ai' | 'wdrozenia'

export interface McCard {
  key: string
  area: McArea
  title: string
  /** Główna wartość do pokazania; null = brak danych (nie zero). */
  value: string | null
  /** Jedno zdanie: co oznacza wartość / co zrobić. */
  detail: string
  status: McStatus
  freshness: McFreshness
  /** Skąd liczba (tabela / zestawienie). */
  source: string
  /** Kiedy źródło ostatnio się zmieniło (ISO) – null, gdy nieznane. */
  updatedAt: string | null
  /** Ekran operacyjny panelu (nigdy dokumenty klienta); null = karta bez przejścia (brak ekranu dla tej roli). */
  href: string | null
  /** Karta krytyczna: zawsze na górze, nie da się jej ukryć. */
  critical?: boolean
}

export const MC_AREA_LABEL: Record<McArea, string> = {
  operacje: 'Operacje',
  finanse: 'Finanse MiSK',
  klienci: 'Klienci (metadane)',
  bezpieczenstwo: 'Bezpieczeństwo',
  ai: 'AI i koszty',
  wdrozenia: 'Wdrożenia',
}

export const MC_STATUS_LABEL: Record<McStatus, string> = {
  ok: 'W porządku',
  warn: 'Do sprawdzenia',
  alert: 'Wymaga działania',
  unavailable: 'Brak danych',
}

export const MC_FRESHNESS_LABEL: Record<McFreshness, string> = {
  live: 'na żywo',
  delayed: 'z ostatniego zapisu',
  unavailable: 'niedostępne',
}

/**
 * Centrum dowodzenia w firmie MiSK (profil „Administrator MiSK”: obsługa programu bez wglądu w dane firm i bez
 * narzędzi superadmina). Zostają karty o programie i pieniądzach MiSK; przejścia prowadzą do ekranów /misk/…,
 * a karty bez takiego ekranu są bez linku. Bez kart bezpieczeństwa (logowania, wejścia administracji do firm).
 */
const MISK_ADMIN_HREF: Record<string, string | null> = {
  crony: null,
  bledy: null,
  naleznosci: '/misk/obsluga?tab=packages',
  koszty: '/misk/obsluga?tab=margins',
  firmy: '/misk/zuzycie-firm',
  onboarding: '/misk/obsluga',
  migracje: null,
}

export const isMiskAdminCard = (key: string) => key in MISK_ADMIN_HREF

export function forMiskAdmin(cards: McCard[]): McCard[] {
  return cards.filter(c => c.key in MISK_ADMIN_HREF).map(c => ({ ...c, href: MISK_ADMIN_HREF[c.key] }))
}

const STATUS_RANK: Record<McStatus, number> = { alert: 0, warn: 1, unavailable: 2, ok: 3 }

/** Kolejność kart: najpierw wymagające działania, potem do sprawdzenia, brak danych, na końcu w porządku. */
export function sortCards(cards: McCard[]): McCard[] {
  return [...cards].sort((a, b) => STATUS_RANK[a.status] - STATUS_RANK[b.status] || a.title.localeCompare(b.title))
}

/** Ogólny stan platformy = najgorszy stan kart (bez „brak danych”, który jest osobno wyliczony). */
export function overallStatus(cards: McCard[]): McStatus {
  if (cards.some(c => c.status === 'alert')) return 'alert'
  if (cards.some(c => c.status === 'warn')) return 'warn'
  if (cards.length && cards.every(c => c.status === 'unavailable')) return 'unavailable'
  return 'ok'
}

/** Karta „brak danych”: źródło nie odpowiedziało albo nie istnieje – bez udawanego zera. */
export function unavailableCard(
  base: Omit<McCard, 'value' | 'status' | 'freshness' | 'updatedAt' | 'detail'>,
  why: string,
): McCard {
  return { ...base, value: null, status: 'unavailable', freshness: 'unavailable', updatedAt: null, detail: why }
}

// ───────────────────────── Zadania automatyczne (crony) ─────────────────────────

const MIN = 60_000
const HOUR = 60 * MIN
const DAY = 24 * HOUR

/**
 * Odstęp między uruchomieniami z wyrażenia crona Vercel (tylko formy używane w vercel.json):
 * „*\/N * * * *” = N min, „M * * * *” = 1 h, „M *\/N * * *” = N h, „M H * * *” = doba,
 * „M H1,H2 * * *” = najdłuższa przerwa między podanymi godzinami. Inne = null.
 */
export function cronIntervalMs(schedule: string): number | null {
  const parts = schedule.trim().split(/\s+/)
  if (parts.length !== 5) return null
  const [m, h, dom, mon, dow] = parts
  if (dom !== '*' || mon !== '*' || dow !== '*') return null
  const step = /^\*\/(\d+)$/
  if (step.test(m) && h === '*') return Number(m.match(step)![1]) * MIN
  if (!/^\d+$/.test(m)) return null
  if (h === '*') return HOUR
  if (step.test(h)) return Number(h.match(step)![1]) * HOUR
  if (/^\d+$/.test(h)) return DAY
  if (/^\d+(,\d+)+$/.test(h)) {
    const hours = [...new Set(h.split(',').map(Number))].sort((a, b) => a - b)
    const gaps = hours.map((x, i) => (i ? x - hours[i - 1] : x + 24 - hours[hours.length - 1]))
    return Math.max(...gaps) * HOUR
  }
  return null
}

/** Nazwa zadania z trasy crona: „/api/cron/ksef-xml?trigger=hourly” → „ksef-xml”. */
export function cronJobFromPath(path: string): string | null {
  const m = path.match(/^\/api\/cron\/([a-z0-9-]+)/i)
  return m ? m[1] : null
}

/** Harmonogram z vercel.json: zadanie → odstęp między przebiegami. */
export function cronSchedule(crons: { path: string; schedule: string }[]): Map<string, number> {
  const out = new Map<string, number>()
  for (const c of crons) {
    const job = cronJobFromPath(c.path)
    const every = cronIntervalMs(c.schedule)
    if (job && every) out.set(job, Math.min(out.get(job) ?? Infinity, every))
  }
  return out
}

export interface CronSummary {
  total: number
  failing: string[]
  interrupted: string[]
  /** Zadania z harmonogramu, które od 2 odstępów (+15 min) nie skończyły się poprawnie. */
  stale: string[]
  /** Zadania z harmonogramu bez żadnego zapisu przebiegu – nie wiemy, czy działają. */
  neverSeen: string[]
  lastFinishedAt: string | null
}

export function summarizeCrons(rows: CronHeartbeat[], schedule: Map<string, number>, now = Date.now()): CronSummary {
  const failing: string[] = []
  const interrupted: string[] = []
  const stale: string[] = []
  const seenBase = new Set<string>()
  const lastOkByBase = new Map<string, number>()
  let lastFinished = 0
  for (const r of rows) {
    const base = r.job.split(':')[0]
    seenBase.add(base)
    const st = cronState(r, now)
    if (st === 'error') failing.push(r.job)
    if (st === 'interrupted') interrupted.push(r.job)
    const ok = r.last_ok_at ? Date.parse(r.last_ok_at) : 0
    if (ok > (lastOkByBase.get(base) ?? 0)) lastOkByBase.set(base, ok)
    const fin = r.last_finished_at ? Date.parse(r.last_finished_at) : 0
    if (fin > lastFinished) lastFinished = fin
  }
  const neverSeen: string[] = []
  for (const [job, every] of schedule) {
    if (!seenBase.has(job)) {
      neverSeen.push(job)
      continue
    }
    const ok = lastOkByBase.get(job) ?? 0
    if (now - ok > 2 * every + 15 * MIN) stale.push(job)
  }
  return {
    total: rows.length,
    failing: failing.sort(),
    interrupted: interrupted.sort(),
    stale: stale.sort(),
    neverSeen: neverSeen.sort(),
    lastFinishedAt: lastFinished ? new Date(lastFinished).toISOString() : null,
  }
}

export function cronCardStatus(s: CronSummary): McStatus {
  // Zadanie, które od 2 odstępów nie skończyło się poprawnie (także takie, które w ogóle nie wystartowało),
  // wymaga działania tak samo jak błąd – audyt architektury 20.12.2026 (AR4-N01)
  if (s.failing.length || s.interrupted.length || s.stale.length) return 'alert'
  return 'ok'
}

// ───────────────────────── Należności MiSK (faktury za usługę SaaS) ─────────────────────────

export interface ReceivableRow {
  status: string | null
  payment_status: string | null
  due_date: string | null
  gross_total: number | string | null
  paid_amount: number | string | null
  currency: string | null
}

export interface ReceivablesSummary {
  /** Wystawione, niezapłacone w całości. */
  openCount: number
  /** Po terminie płatności. */
  overdueCount: number
  /** Kwoty do zapłaty wg waluty (brutto minus wpłaty) – bez przeliczania walut. */
  openByCurrency: Record<string, number>
  overdueByCurrency: Record<string, number>
  /** Szkice czekające na wystawienie (nie są należnością). */
  drafts: number
}

const num = (v: number | string | null | undefined) => {
  const n = typeof v === 'string' ? Number(v) : (v ?? 0)
  return Number.isFinite(n) ? n : 0
}

/**
 * Należności = faktury MiSK wystawione (status „issued”), niezapłacone albo zapłacone częściowo.
 * Anulowane i szkice nie są należnością; kwota = brutto minus wpłacone, nie mniej niż 0; waluty osobno.
 */
export function summarizeReceivables(rows: ReceivableRow[], today: string): ReceivablesSummary {
  const out: ReceivablesSummary = {
    openCount: 0,
    overdueCount: 0,
    openByCurrency: {},
    overdueByCurrency: {},
    drafts: 0,
  }
  for (const r of rows) {
    if (r.status === 'draft') {
      out.drafts++
      continue
    }
    if (r.status !== 'issued' || r.payment_status === 'paid') continue
    const left = Math.max(0, leftToPay(r))
    if (left <= 0) continue
    const cur = (r.currency || 'UAH').toUpperCase()
    out.openCount++
    out.openByCurrency[cur] = round2((out.openByCurrency[cur] ?? 0) + left)
    if (r.due_date && r.due_date < today) {
      out.overdueCount++
      out.overdueByCurrency[cur] = round2((out.overdueByCurrency[cur] ?? 0) + left)
    }
  }
  return out
}

/** „1 234,50 PLN · 10,00 EUR” – kwoty w każdej walucie osobno. */
export function formatMoneyByCurrency(m: Record<string, number>): string {
  const keys = Object.keys(m).sort()
  if (!keys.length) return '0,00 PLN'
  return keys.map(k => `${formatAmount(m[k])} ${k}`).join(' · ')
}

/** „1 234,50” – grupy tysięcy spacją także dla 4 cyfr (Intl pl-PL ich nie grupuje), przecinek dziesiętny. */
export function formatAmount(n: number): string {
  const [int, dec] = Math.abs(n).toFixed(2).split('.')
  return `${n < 0 ? '-' : ''}${int.replace(/\B(?=(\d{3})+(?!\d))/g, ' ')},${dec}`
}

// ───────────────────────── Koszty infrastruktury ─────────────────────────

export interface InfraCostRow {
  day: string
  provider: string
  amount_usd: number | string | null
  updated_at: string | null
}

/** Suma kosztów (USD) z dzienników dostawców w miesiącu + najnowszy zapis (świeżość) + liczba dostawców. */
export function summarizeInfraCosts(rows: InfraCostRow[]): {
  totalUsd: number
  providers: number
  lastUpdated: string | null
  lastDay: string | null
} {
  let total = 0
  let last = 0
  let lastDay: string | null = null
  const providers = new Set<string>()
  for (const r of rows) {
    total += num(r.amount_usd)
    providers.add(r.provider)
    const u = r.updated_at ? Date.parse(r.updated_at) : 0
    if (u > last) last = u
    if (!lastDay || r.day > lastDay) lastDay = r.day
  }
  return {
    totalUsd: round2(total),
    providers: providers.size,
    lastUpdated: last ? new Date(last).toISOString() : null,
    lastDay,
  }
}

/** Dane z ostatniego zapisu starsze niż 36 h (zestawienie dzienne) = „do sprawdzenia”. */
export function isStale(updatedAt: string | null, maxAgeMs: number, now = Date.now()): boolean {
  if (!updatedAt) return true
  return now - Date.parse(updatedAt) > maxAgeMs
}

/** Prog liczbowy: ≥ alertAt → alert, ≥ warnAt → warn. */
export function thresholdStatus(n: number, warnAt: number, alertAt: number): McStatus {
  if (n >= alertAt) return 'alert'
  if (n >= warnAt) return 'warn'
  return 'ok'
}
