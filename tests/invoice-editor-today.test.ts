import { afterEach, describe, expect, it, vi } from 'vitest'
import { today } from '@/components/invoicing/editor/invoice-editor-model'

afterEach(() => vi.useRealTimers())

describe('data podpowiadana w edytorze faktury i korekty', () => {
  it.each([
    ['zima, 00:30 w Polsce', '2026-12-29T23:30:00Z', '2026-12-30'],
    ['lato, 01:30 w Polsce', '2026-07-14T23:30:00Z', '2026-07-15'],
    ['w dzień', '2026-12-30T11:00:00Z', '2026-12-30'],
    ['tuż przed północą', '2026-12-30T21:59:00Z', '2026-12-30'],
  ])('%s', (_name, now, expected) => {
    vi.useFakeTimers({ now: new Date(now) })
    expect(today()).toBe(expected)
  })
})
