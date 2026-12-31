/**
 * Licznik czasu pracy przy kliencie w przeglądarce (components/office/auto-time-pill.tsx).
 * Bez Reacta i bez okna: pamięć, zegar i wysyłka są podawane z zewnątrz (testy: tests/auto-time-tracker.test.ts).
 *
 * Zasady (audyt Billing Chaos 22.12.2026, CH-T01):
 *  - czas to odcinki „od–do” z UUID; odcinek leży w pamięci przeglądarki, dopóki serwer nie potwierdzi zapisu,
 *  - ponowienie wysyła ten sam UUID, więc serwer niczego nie dolicza drugi raz,
 *  - liczy jedno okno naraz: to, w którym był ostatni ruch (dzierżawa w localStorage). Resztę (dwie przeglądarki)
 *    pilnuje serwer – nachodzące odcinki jednej osoby liczą się raz.
 */
import { AUTO_IDLE_MS, autoTickMs, warsawDate } from './time-core'

/** Po tylu sekundach odcinek jest zamykany i wysyłany. */
export const SEGMENT_CLOSE_SECONDS = 60
/** Dłuższych odcinków serwer nie przyjmuje – dłuższy bufor dzielimy. */
export const SEGMENT_MAX_SECONDS = 180
export const SEGMENTS_PER_REQUEST = 20
/** Tyle dni niewysłany odcinek czeka na połączenie; starszych serwer nie przyjmuje. */
export const SEGMENT_MAX_AGE_DAYS = 7
/** Otwarty odcinek, którego okno nie przedłuża (zamknięte, awaria), wysyła inne okno. */
const ORPHAN_MS = 2 * 60_000
const LEASE_REFRESH_MS = 1_000

export interface StorageLike {
  readonly length: number
  key(i: number): string | null
  getItem(k: string): string | null
  setItem(k: string, v: string): void
  removeItem(k: string): void
}

export interface Segment {
  id: string
  company_id: string
  office: string
  /** Sekundy od 1970 (całe) – sąsiednie odcinki mają wspólną granicę, nic nie ginie przy zaokrągleniu. */
  from: number
  to: number
  /** Okno, które odcinek jeszcze przedłuża; brak = zamknięty, gotowy do wysłania. */
  open?: string
}

export interface SegmentBatch {
  user_id: string
  sent_at: string
  company_id: string
  office: string
  segments: { id: string; company_id: string; office: string; started_at: string; ended_at: string }[]
}

export interface Totals {
  day: string
  seconds: number
  month_seconds: number
}

export interface BatchReply {
  results: { id: string; status: 'saved' | 'rejected'; seconds?: number }[]
  totals?: Totals | null
}

export interface TrackerDeps {
  userId: string
  tab: string
  storage: StorageLike
  now: () => number
  uuid: () => string
  /** Rzuca błąd, gdy serwer nie potwierdził zapisu. */
  send: (batch: SegmentBatch) => Promise<BatchReply>
  /** Wysyłka przy zamykaniu strony (sendBeacon); wynik nieznany, więc odcinki zostają w pamięci. */
  beacon?: (batch: SegmentBatch) => boolean
}

export function memoryStorage(): StorageLike {
  const m = new Map<string, string>()
  return {
    get length() {
      return m.size
    },
    key: i => [...m.keys()][i] ?? null,
    getItem: k => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, v),
    removeItem: k => void m.delete(k),
  }
}

export class AutoTimeTracker {
  private company: string | null = null
  private office = ''
  /** null = jeszcze nie wiadomo (brak odpowiedzi serwera): liczymy, serwer zdecyduje przy zapisie. */
  private track: boolean | null = null
  private open: { id: string; fromMs: number; toMs: number } | null = null
  private lastTick: number
  private lastInput: number
  private totals: Totals | null = null
  private sending = false
  /** To okno miało dzierżawę przy ostatnim sprawdzeniu. */
  private held = false
  /** Ostatni kontakt z serwerem się nie udał – pokazujemy ostatni potwierdzony stan jako nieaktualny. */
  stale = false

  constructor(private d: TrackerDeps) {
    this.lastTick = this.lastInput = d.now()
  }

  private get prefix() {
    return `misk_czas:${this.d.userId}:`
  }
  private get leaseKey() {
    return `misk_czas_okno:${this.d.userId}`
  }

  // --- firma, przy której pracujemy ---

  setContext(company: string | null, office: string) {
    this.closeOpen()
    this.company = company
    this.office = office
    this.track = null
    this.totals = null
    this.stale = false
    this.lastTick = this.lastInput = this.d.now()
  }

  /** Odpowiedź serwera, czy tu się liczy i ile już zapisano. */
  setServerState(track: boolean, totals: Totals | null) {
    this.track = track
    this.stale = false
    if (!track) {
      if (this.open) this.d.storage.removeItem(this.prefix + this.open.id)
      this.open = null
    }
    if (totals) this.applyTotals(totals)
  }

  markStale() {
    this.stale = true
  }

  /** Sumy w obrębie dnia tylko rosną: spóźniona starsza odpowiedź nie cofa licznika. */
  private applyTotals(t: Totals) {
    const p = this.totals
    if (p && p.day > t.day) return
    this.totals =
      p && p.day === t.day
        ? {
            day: t.day,
            seconds: Math.max(p.seconds, t.seconds),
            month_seconds: Math.max(p.month_seconds, t.month_seconds),
          }
        : t
  }

  /** Zapis się udał, ale serwer nie podał sum: do ostatnich znanych dodajemy to, co właśnie potwierdził. */
  private addSaved(sent: Segment[], done: BatchReply['results']) {
    const t = this.totals
    if (!t) return
    for (const r of done) {
      const s = sent.find(x => x.id === r.id)
      if (!s || r.status !== 'saved' || s.company_id !== this.company || s.office !== this.office) continue
      if (warsawDate(new Date(s.from * 1000)) !== t.day) continue
      t.seconds += r.seconds ?? 0
      t.month_seconds += r.seconds ?? 0
    }
  }

  // --- jedno okno naraz ---

  private readLease(): { tab: string; since: number; at: number } | null {
    try {
      const l = JSON.parse(this.d.storage.getItem(this.leaseKey) ?? 'null')
      return l && typeof l.tab === 'string' && Number.isFinite(l.at) && Number.isFinite(l.since) ? l : null
    } catch {
      return null
    }
  }

  private claim(now: number) {
    const l = this.readLease()
    if (l?.tab === this.d.tab) {
      if (now - l.at >= LEASE_REFRESH_MS) this.write(this.leaseKey, { ...l, at: now })
      return
    }
    if (l) {
      // Okno mogło już mieć dzierżawę i oddać ją między sprawdzeniami: jego czas liczy się do chwili oddania
      if (this.held) {
        this.count(Math.min(now, l.since), true)
        this.closeOpen()
      }
      this.lastTick = now
    }
    // Bez poprzednika dzierżawa obejmuje też czas od ostatniego sprawdzenia, inaczej policzyłyby go oba okna
    this.write(this.leaseKey, { tab: this.d.tab, since: this.lastTick, at: now })
    this.held = true
  }

  private release() {
    if (this.readLease()?.tab === this.d.tab) this.d.storage.removeItem(this.leaseKey)
  }

  // --- liczenie ---

  input() {
    const now = this.d.now()
    this.lastInput = now
    if (this.company && this.track !== false) this.claim(now)
  }

  tick(visible: boolean) {
    const now = this.d.now()
    if (this.company && this.track !== false) {
      let until = now
      if (visible) {
        const lease = this.readLease()
        if (lease?.tab === this.d.tab) this.held = true
        else if (!lease || now - lease.at > AUTO_IDLE_MS) {
          this.held = now - this.lastInput < AUTO_IDLE_MS
          if (this.held) this.write(this.leaseKey, { tab: this.d.tab, since: this.lastTick, at: this.lastInput })
        } else {
          until = this.held ? Math.min(now, lease.since) : this.lastTick
          this.held = false
        }
      }
      const end = this.count(until, visible)
      // Przerwa (bezruch, inne okno, uśpienie) kończy odcinek; pełna minuta też
      if (this.open && (end < now || this.open.toMs - this.open.fromMs >= SEGMENT_CLOSE_SECONDS * 1000))
        this.closeOpen()
    }
    this.lastTick = now
  }

  /** Dolicza czas od ostatniego sprawdzenia do `until`; oddaje chwilę, do której naprawdę policzono. */
  private count(until: number, visible: boolean): number {
    const from = this.lastTick
    const ms = until > from ? autoTickMs(from, until, this.lastInput, visible) : 0
    if (ms <= 0) return from
    if (this.open && this.open.toMs === from) this.open.toMs = from + ms
    else {
      this.closeOpen()
      this.open = { id: this.d.uuid(), fromMs: from, toMs: from + ms }
    }
    this.saveOpen()
    return from + ms
  }

  private toSegment(o: { id: string; fromMs: number; toMs: number }): Segment | null {
    const from = Math.floor(o.fromMs / 1000)
    const to = Math.floor(o.toMs / 1000)
    return to > from && this.company ? { id: o.id, company_id: this.company, office: this.office, from, to } : null
  }

  private saveOpen() {
    const s = this.open && this.toSegment(this.open)
    if (s) this.write(this.prefix + s.id, { ...s, open: this.d.tab })
  }

  private closeOpen() {
    const s = this.open && this.toSegment(this.open)
    this.open = null
    if (s) this.enqueue(s)
  }

  /** Zamknięty odcinek do kolejki; dłuższy niż przyjmuje serwer jest dzielony, a nie ucinany. */
  enqueue(s: Segment) {
    let id = s.id
    for (let from = s.from; from < s.to; from += SEGMENT_MAX_SECONDS) {
      const part: Segment = {
        id,
        company_id: s.company_id,
        office: s.office,
        from,
        to: Math.min(s.to, from + SEGMENT_MAX_SECONDS),
      }
      this.write(this.prefix + id, part)
      id = this.d.uuid()
    }
  }

  private write(key: string, value: unknown) {
    try {
      this.d.storage.setItem(key, JSON.stringify(value))
    } catch {
      // Pełna albo zablokowana pamięć przeglądarki: dalej w pamięci karty (to, co już zapisane, wyśle następne wejście)
      this.d.storage = memoryStorage()
      this.d.storage.setItem(key, JSON.stringify(value))
    }
  }

  // --- kolejka ---

  /** Odcinki czekające na potwierdzenie (wszystkich okien tej osoby w tej przeglądarce), od najstarszych. */
  queue(): Segment[] {
    const out: Segment[] = []
    const { storage } = this.d
    const oldest = this.d.now() / 1000 - SEGMENT_MAX_AGE_DAYS * 86_400
    for (let i = storage.length - 1; i >= 0; i--) {
      const key = storage.key(i)
      if (!key?.startsWith(this.prefix)) continue
      let s: Segment | null = null
      try {
        s = JSON.parse(storage.getItem(key) ?? 'null')
      } catch {}
      if (!s?.id || !s.company_id || !(s.to > s.from) || s.from < oldest) storage.removeItem(key)
      else out.push(s)
    }
    return out.sort((a, b) => a.from - b.from)
  }

  private ready(): Segment[] {
    const orphanBefore = (this.d.now() - ORPHAN_MS) / 1000
    return this.queue().filter(s => !s.open || (s.open !== this.d.tab && s.to < orphanBefore))
  }

  private batch(segments: Segment[]): SegmentBatch {
    return {
      user_id: this.d.userId,
      sent_at: new Date(this.d.now()).toISOString(),
      company_id: this.company ?? '',
      office: this.office,
      segments: segments.map(s => ({
        id: s.id,
        company_id: s.company_id,
        office: s.office,
        started_at: new Date(s.from * 1000).toISOString(),
        ended_at: new Date(s.to * 1000).toISOString(),
      })),
    }
  }

  /** Wysyła kolejkę. Z pamięci znika tylko to, co serwer wymienił w odpowiedzi. */
  async flush(): Promise<void> {
    if (this.sending) return
    this.sending = true
    try {
      for (;;) {
        const list = this.ready().slice(0, SEGMENTS_PER_REQUEST)
        if (!list.length) return
        const company = this.company
        const office = this.office
        const reply = await this.d.send(this.batch(list))
        const sent = new Set(list.map(s => s.id))
        const done = (reply.results ?? []).filter(r => sent.has(r.id))
        for (const r of done) this.d.storage.removeItem(this.prefix + r.id)
        if (this.company === company && this.office === office) {
          this.stale = false
          if (reply.totals) this.applyTotals(reply.totals)
          else this.addSaved(list, done)
        }
        if (!done.length) return
      }
    } catch {
      this.stale = true
    } finally {
      this.sending = false
    }
  }

  /** Karta schowana albo zamykana: domyka odcinek, oddaje dzierżawę i próbuje wysłać bez czekania na odpowiedź. */
  leave() {
    this.closeOpen()
    this.release()
    this.held = false
    const list = this.ready().slice(0, SEGMENTS_PER_REQUEST)
    if (list.length) this.d.beacon?.(this.batch(list))
  }

  // --- widok ---

  view() {
    const day = warsawDate(new Date(this.d.now()))
    const mine = this.queue().filter(s => s.company_id === this.company && s.office === this.office)
    const secs = (list: Segment[]) => list.reduce((a, s) => a + s.to - s.from, 0)
    const dayOf = (s: Segment) => warsawDate(new Date(s.from * 1000))
    const t = this.totals
    const pendingToday = secs(mine.filter(s => dayOf(s) === day))
    const pendingMonth = secs(mine.filter(s => dayOf(s).slice(0, 7) === day.slice(0, 7)))
    return {
      track: this.track,
      stale: this.stale,
      /** false = nie znamy jeszcze zapisanego czasu (nie pokazujemy zera jako faktu). */
      known: t !== null,
      pending: secs(mine),
      today: (t?.day === day ? t.seconds : 0) + pendingToday,
      month: (t?.day.slice(0, 7) === day.slice(0, 7) ? t.month_seconds : 0) + pendingMonth,
    }
  }
}
