import { afterEach, describe, expect, it, vi } from 'vitest'

// Prosta atrapa sessionStorage (środowisko testów: node)
function fakeWindow(throwing = false) {
  const store = new Map<string, string>()
  const sessionStorage = {
    getItem: (k: string) => {
      if (throwing) throw new Error('blocked')
      return store.get(k) ?? null
    },
    setItem: (k: string, v: string) => {
      if (throwing) throw new Error('blocked')
      store.set(k, v)
    },
  }
  vi.stubGlobal('window', { sessionStorage })
  return store
}

async function load() {
  vi.resetModules()
  return import('@/lib/work-month')
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('wspólny miesiąc pracy', () => {
  it('bez zapisu zwraca null', async () => {
    fakeWindow()
    const { readWorkMonth } = await load()
    expect(readWorkMonth()).toBeNull()
  })

  it('zapamiętuje miesiąc RRRR-MM', async () => {
    const store = fakeWindow()
    const { readWorkMonth, saveWorkMonth } = await load()
    saveWorkMonth('2026-11')
    expect(readWorkMonth()).toBe('2026-11')
    expect(store.get('misk_work_month')).toBe('2026-11')
  })

  it('pomija „Wszystkie miesiące” i złe wartości', async () => {
    fakeWindow()
    const { readWorkMonth, saveWorkMonth } = await load()
    saveWorkMonth('2026-10')
    saveWorkMonth('all')
    saveWorkMonth('2026-13')
    saveWorkMonth('')
    expect(readWorkMonth()).toBe('2026-10')
  })

  it('ignoruje zepsutą wartość w przeglądarce', async () => {
    const store = fakeWindow()
    store.set('misk_work_month', '<script>')
    const { readWorkMonth } = await load()
    expect(readWorkMonth()).toBeNull()
  })

  it('działa, gdy przeglądarka blokuje zapis (pamięć do odświeżenia)', async () => {
    fakeWindow(true)
    const { readWorkMonth, saveWorkMonth } = await load()
    saveWorkMonth('2026-09')
    expect(readWorkMonth()).toBe('2026-09')
  })

  it('na serwerze nic nie czyta', async () => {
    const { readWorkMonth, isWorkMonth } = await load()
    expect(readWorkMonth()).toBeNull()
    expect(isWorkMonth('2027-01')).toBe(true)
    expect(isWorkMonth('2027-1')).toBe(false)
  })
})
