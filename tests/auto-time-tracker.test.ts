import { describe, expect, it } from 'vitest'
import {
  AutoTimeTracker,
  memoryStorage,
  type BatchReply,
  type SegmentBatch,
  type StorageLike,
} from '@/lib/office/auto-time-tracker'

// Billing Chaos 22.12.2026, CH-T01: przypadki T05, T10–T13 i dwa okna po stronie przeglądarki.
const T0 = Date.parse('2026-12-22T10:00:00Z')

/** Serwer w pamięci: ten sam UUID nie dolicza się drugi raz (jak office_time_segments_add). */
function server() {
  const saved = new Map<string, number>()
  const s = {
    saved,
    mode: 'ok' as 'ok' | 'fail' | 'lost-ack',
    batches: [] as SegmentBatch[],
    total: () => [...saved.values()].reduce((a, b) => a + b, 0),
    send: async (b: SegmentBatch): Promise<BatchReply> => {
      s.batches.push(b)
      if (s.mode === 'fail') throw new Error('HTTP 500')
      for (const x of b.segments)
        if (!saved.has(x.id)) saved.set(x.id, (Date.parse(x.ended_at) - Date.parse(x.started_at)) / 1000)
      if (s.mode === 'lost-ack') throw new Error('timeout')
      return { results: b.segments.map(x => ({ id: x.id, status: 'saved' as const, seconds: saved.get(x.id) })) }
    },
  }
  return s
}

let ids = 0
function world(over: { storage?: StorageLike; beacon?: (b: SegmentBatch) => boolean } = {}) {
  const clock = { now: T0 }
  const srv = server()
  const storage = over.storage ?? memoryStorage()
  const open = (tab: string, userId = 'ilona') => {
    const t = new AutoTimeTracker({
      userId,
      tab,
      storage,
      now: () => clock.now,
      uuid: () => `id-${++ids}`,
      send: srv.send,
      beacon: over.beacon,
    })
    t.setContext('klient', 'biuro')
    t.setServerState(true, { day: '2026-12-22', seconds: 0, month_seconds: 0 })
    return t
  }
  /** Praca przez `secs` sekund: ruch myszy i sprawdzenie co 5 s w każdym podanym oknie. */
  const work = (secs: number, tabs: AutoTimeTracker[], active: AutoTimeTracker[] = tabs) => {
    for (let i = 0; i < secs; i += 5) {
      clock.now += 5000
      active.forEach(t => t.input())
      tabs.forEach(t => t.tick(true))
    }
  }
  return { clock, srv, storage, open, work }
}

describe('licznik czasu: nic nie ginie i nic się nie dubluje', () => {
  it('T10: HTTP 500 – odcinek zostaje i dochodzi po powrocie serwera', async () => {
    const w = world()
    const t = w.open('A')
    w.work(60, [t])
    w.srv.mode = 'fail'
    await t.flush()
    expect(t.view()).toMatchObject({ pending: 60, today: 60, stale: true })
    w.srv.mode = 'ok'
    await t.flush()
    expect(w.srv.total()).toBe(60)
    expect(t.view()).toMatchObject({ pending: 0, today: 60, stale: false })
  })

  it('T05/T11: zapis się udał, odpowiedź zginęła – ponowienie z tym samym UUID nie dolicza', async () => {
    const w = world()
    const t = w.open('A')
    w.work(60, [t])
    w.srv.mode = 'lost-ack'
    await t.flush()
    await t.flush()
    w.srv.mode = 'ok'
    await t.flush()
    expect(w.srv.batches).toHaveLength(3)
    expect(new Set(w.srv.batches.map(b => b.segments[0].id)).size).toBe(1)
    expect(w.srv.total()).toBe(60)
    expect(t.queue()).toEqual([])
  })

  it('T11: bez sieci i po zamknięciu karty czas czeka w przeglądarce na następne wejście', async () => {
    const w = world()
    const t = w.open('A')
    w.srv.mode = 'fail'
    w.work(125, [t])
    await t.flush()
    t.leave()
    w.clock.now += 3 * 3_600_000
    w.srv.mode = 'ok'
    await w.open('B').flush()
    expect(w.srv.total()).toBe(125)
  })

  it('T12: sendBeacon=false albo wysłany bez potwierdzenia – odcinek zostaje w kolejce', async () => {
    for (const ok of [false, true]) {
      const sent: SegmentBatch[] = []
      const w = world({ beacon: b => (sent.push(b), ok) })
      const t = w.open('A')
      w.work(30, [t])
      t.leave()
      expect(sent).toHaveLength(1)
      expect(t.view().pending).toBe(30)
      await t.flush()
      expect(w.srv.total()).toBe(30)
      expect(w.srv.batches[0].segments[0].id).toBe(sent[0].segments[0].id)
    }
  })

  it('T13: bufor 240 s dzieli się na odcinki do 180 s, nic nie jest ucięte', async () => {
    const w = world()
    const t = w.open('A')
    const from = T0 / 1000
    t.enqueue({ id: 'duzy', company_id: 'klient', office: 'biuro', from, to: from + 240 })
    expect(t.queue().map(s => s.to - s.from)).toEqual([180, 60])
    await t.flush()
    expect(w.srv.total()).toBe(240)
  })

  it('awaria karty: niedomknięty odcinek wysyła inne okno, ale dopiero gdy nikt go nie przedłuża', async () => {
    const w = world()
    const crashed = w.open('A')
    w.work(40, [crashed])
    const other = w.open('B')
    await other.flush()
    expect(w.srv.total()).toBe(0)
    w.clock.now += 3 * 60_000
    await other.flush()
    expect(w.srv.total()).toBe(40)
  })

  it('odrzucony odcinek znika z kolejki i nie blokuje następnych', async () => {
    const w = world()
    const t = w.open('A')
    w.work(60, [t])
    t.leave()
    const t2 = new AutoTimeTracker({
      userId: 'ilona',
      tab: 'C',
      storage: w.storage,
      now: () => w.clock.now,
      uuid: () => `id-${++ids}`,
      send: async b => ({ results: b.segments.map(s => ({ id: s.id, status: 'rejected' as const })) }),
    })
    await t2.flush()
    expect(t2.queue()).toEqual([])
  })

  it('odcinki innej osoby na tym samym komputerze nie idą na konto zalogowanej', async () => {
    const w = world()
    const ola = w.open('A', 'ola')
    w.work(60, [ola])
    ola.leave()
    const ilona = w.open('B', 'ilona')
    await ilona.flush()
    expect(w.srv.batches).toEqual([])
    expect(ola.queue()).toHaveLength(1)
  })
})

describe('licznik czasu: dwa okna i przerwy', () => {
  it('dwa widoczne okna, ruch w jednym: 60 s to 60 s', async () => {
    const w = world()
    const [a, b] = [w.open('A'), w.open('B')]
    w.work(60, [a, b], [a])
    a.leave()
    b.leave()
    await a.flush()
    expect(w.srv.total()).toBe(60)
  })

  it('przejście z okna do okna: suma dalej się zgadza', async () => {
    const w = world()
    const [a, b] = [w.open('A'), w.open('B')]
    w.work(60, [a, b], [a])
    w.work(60, [a, b], [b])
    w.work(60, [a, b], [a])
    a.leave()
    b.leave()
    await a.flush()
    expect(w.srv.total()).toBe(180)
  })

  it('szybkie przeskakiwanie między oknami (częściej niż sprawdzenie co 5 s) nie gubi czasu', async () => {
    const w = world()
    const [a, b] = [w.open('A'), w.open('B')]
    for (let i = 1; i <= 240; i++) {
      w.clock.now += 250
      ;(i % 2 ? a : b).input()
      if (i % 20 === 0) [a, b].forEach(t => t.tick(true))
    }
    a.leave()
    b.leave()
    await a.flush()
    expect(w.srv.total()).toBe(60)
  })

  it('po zamknięciu aktywnego okna drugie przejmuje liczenie', async () => {
    const w = world()
    const [a, b] = [w.open('A'), w.open('B')]
    w.work(30, [a, b], [a])
    a.leave()
    w.work(30, [b])
    b.leave()
    await b.flush()
    expect(w.srv.total()).toBe(60)
  })

  it('staje po 5 minutach bez ruchu i po uśpieniu komputera', async () => {
    const w = world()
    const t = w.open('A')
    w.work(10, [t])
    w.work(600, [t], [])
    t.leave()
    await t.flush()
    expect(w.srv.total()).toBe(310)
    w.clock.now += 8 * 3_600_000
    t.input()
    t.tick(true)
    t.leave()
    await t.flush()
    expect(w.srv.total()).toBeLessThanOrEqual(340)
  })

  it('zmiana firmy: czas poprzedniej zostaje przy poprzedniej', async () => {
    const w = world()
    const t = w.open('A')
    w.work(35, [t])
    t.setContext('klient-2', 'biuro')
    t.setServerState(true, null)
    w.work(20, [t])
    t.leave()
    await t.flush()
    expect(w.srv.batches[0].segments.map(s => s.company_id)).toEqual(['klient', 'klient-2'])
    expect(w.srv.total()).toBe(55)
  })

  it('sekundy nie giną na granicach odcinków (zegar z ułamkami sekund)', async () => {
    const w = world()
    w.clock.now = T0 + 730
    const t = w.open('A')
    for (let i = 0; i < 120; i++) {
      w.clock.now += 5007
      t.input()
      t.tick(true)
    }
    t.leave()
    await t.flush()
    expect(w.srv.total()).toBe(Math.floor((T0 + 730 + 120 * 5007) / 1000) - T0 / 1000)
  })

  it('T07 w przeglądarce: błąd odczytu nie zeruje znanego czasu, a nieznany nie udaje zera', () => {
    const w = world()
    const t = w.open('A')
    t.setServerState(true, { day: '2026-12-22', seconds: 3600, month_seconds: 7200 })
    t.markStale()
    expect(t.view()).toMatchObject({ today: 3600, month: 7200, known: true, stale: true })
    t.setContext('klient-3', 'biuro')
    t.markStale()
    expect(t.view().known).toBe(false)
  })
})
