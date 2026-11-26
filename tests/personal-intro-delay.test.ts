import { describe, expect, it } from 'vitest'
import { introDue } from '@/lib/personal/notice'

const now = Date.parse('2026-11-26T12:00:00Z')
describe('introDue', () => {
  it('demo od razu', () => expect(introDue({ created_at: '2026-11-26T11:00:00Z', is_demo: true }, now)).toBe(true))
  it('nowe konto firmowe czeka tydzień', () => {
    expect(introDue({ created_at: '2026-11-22T12:00:00Z', is_demo: false }, now)).toBe(false)
    expect(introDue({ created_at: '2026-11-19T12:00:00Z', is_demo: false }, now)).toBe(true)
  })
})
