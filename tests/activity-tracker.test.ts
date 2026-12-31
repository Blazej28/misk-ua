import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type Listener = (e?: unknown) => void
const winL: Record<string, Listener[]> = {}
const docL: Record<string, Listener[]> = {}
const sent: { rows: { path: string; tab: string; visits: number; seconds: number }[] }[] = []
const state = { visible: true, focus: true }

function fire(target: Record<string, Listener[]>, type: string) {
  ;(target[type] ?? []).forEach(l => l({ target: null }))
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-11-26T08:00:00Z'))
  Object.keys(winL).forEach(k => delete winL[k])
  Object.keys(docL).forEach(k => delete docL[k])
  sent.length = 0
  state.visible = true
  state.focus = true
  const add = (m: Record<string, Listener[]>) => (t: string, l: Listener) => (m[t] ??= []).push(l)
  vi.stubGlobal('window', {
    addEventListener: add(winL),
    removeEventListener: () => {},
    setInterval: (f: () => void, ms: number) => setInterval(f, ms),
    clearInterval: (id: number) => clearInterval(id),
  })
  vi.stubGlobal('document', {
    get visibilityState() {
      return state.visible ? 'visible' : 'hidden'
    },
    hasFocus: () => state.focus,
    addEventListener: add(docL),
    removeEventListener: () => {},
  })
  vi.stubGlobal('navigator', {})
  vi.stubGlobal('fetch', (_u: string, init: { body: string }) => {
    sent.push(JSON.parse(init.body))
    return Promise.resolve()
  })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.resetModules()
})

const seconds = () => sent.flatMap(b => b.rows).reduce((s, r) => s + r.seconds, 0)

describe('licznik aktywności: tylko faktyczna praca', () => {
  it('otwarta strona bez kliknięć nie nabija czasu', async () => {
    const t = await import('@/lib/activity/tracker')
    const stop = t.startActivityTracking()
    t.setActivityPage('/invoices', 'c1')
    vi.advanceTimersByTime(60_000) // pierwsza minuta po wejściu (logowanie/kliknięcie)
    sent.length = 0
    vi.advanceTimersByTime(10 * 60_000)
    t.flushActivity()
    expect(seconds()).toBe(0)
    stop()
  })

  it('każde kliknięcie daje najwyżej 60 s', async () => {
    const t = await import('@/lib/activity/tracker')
    const stop = t.startActivityTracking()
    t.setActivityPage('/invoices', 'c1')
    vi.advanceTimersByTime(5 * 60_000)
    t.flushActivity()
    sent.length = 0
    fire(winL, 'pointerdown')
    vi.advanceTimersByTime(5 * 60_000)
    t.flushActivity()
    expect(seconds()).toBe(60)
    stop()
  })

  it('okno w tle (bez fokusu) nie liczy czasu mimo kliknięcia', async () => {
    const t = await import('@/lib/activity/tracker')
    const stop = t.startActivityTracking()
    t.setActivityPage('/client', 'c1')
    vi.advanceTimersByTime(2 * 60_000)
    t.flushActivity()
    sent.length = 0
    fire(winL, 'keydown')
    vi.advanceTimersByTime(20_000)
    state.focus = false
    fire(winL, 'blur')
    vi.advanceTimersByTime(5 * 60_000)
    t.flushActivity()
    expect(seconds()).toBe(20)
    stop()
  })

  it('pisanie co 30 s przez 3 minuty liczy się w całości', async () => {
    const t = await import('@/lib/activity/tracker')
    const stop = t.startActivityTracking()
    t.setActivityPage('/hr', 'c1')
    vi.advanceTimersByTime(2 * 60_000)
    t.flushActivity()
    sent.length = 0
    for (let i = 0; i < 6; i++) {
      fire(winL, 'keydown')
      vi.advanceTimersByTime(30_000)
    }
    t.flushActivity()
    expect(seconds()).toBe(180)
    stop()
  })
})

describe('licznik aktywności: przejścia między panelami', () => {
  type Body = { moves?: { company_id: string | null; from: string; to: string; via: string; moves: number }[] }
  const moves = () => (sent as unknown as Body[]).flatMap(b => b.moves ?? [])

  it('zapisuje wejście, przejścia i przypisuje je do firmy wczytanej po chwili', async () => {
    const t = await import('@/lib/activity/tracker')
    const stop = t.startActivityTracking()
    t.setActivityPage('/', null)
    t.setActivityPage('/', 'c1') // firma wczytała się po wejściu
    t.setActivityPage('/invoices', 'c1')
    t.setActivityPage('/', 'c1')
    t.setActivityPage('/invoices', 'c1')
    t.flushActivity()
    const m = moves()
    expect(m).toContainEqual({ company_id: 'c1', from: '(start)', to: '/', via: 'inne', moves: 1 })
    expect(m).toContainEqual({ company_id: 'c1', from: '/', to: '/invoices', via: 'inne', moves: 2 })
    expect(m.some(x => x.company_id === null)).toBe(false)
    stop()
  })

  it('„wstecz” przeglądarki oznacza przejście jako wstecz', async () => {
    const t = await import('@/lib/activity/tracker')
    const stop = t.startActivityTracking()
    t.setActivityPage('/a', 'c1')
    t.setActivityPage('/b', 'c1')
    fire(winL, 'popstate')
    t.setActivityPage('/a', 'c1')
    t.flushActivity()
    expect(moves()).toContainEqual({ company_id: 'c1', from: '/b', to: '/a', via: 'wstecz', moves: 1 })
    stop()
  })
})
