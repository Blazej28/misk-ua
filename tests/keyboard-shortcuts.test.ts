import { describe, expect, it } from 'vitest'
import { neighbourCompany, shortcutAction } from '@/lib/keyboard-shortcuts'

const k = (key: string, mods: Partial<Record<'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey', boolean>> = {}) => ({
  key,
  altKey: false,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  ...mods,
})

describe('Skróty klawiszowe', () => {
  it('rozpoznaje skróty', () => {
    expect(shortcutAction(k('?', { shiftKey: true }))).toBe('help')
    expect(shortcutAction(k('ArrowDown', { altKey: true }))).toBe('next-company')
    expect(shortcutAction(k('ArrowUp', { altKey: true }))).toBe('prev-company')
    expect(shortcutAction(k('ArrowDown'))).toBeNull()
    expect(shortcutAction(k('ArrowDown', { altKey: true, ctrlKey: true }))).toBeNull()
  })
  it('przechodzi po firmach alfabetycznie z zawinięciem', () => {
    const cs = [
      { id: 'b', name: 'Żabka sp. z o.o.' },
      { id: 'a', name: 'Alfa' },
      { id: 'c', name: 'Łąka' },
    ]
    expect(neighbourCompany(cs, 'a', 1)?.id).toBe('c')
    expect(neighbourCompany(cs, 'c', 1)?.id).toBe('b')
    expect(neighbourCompany(cs, 'b', 1)?.id).toBe('a')
    expect(neighbourCompany(cs, 'a', -1)?.id).toBe('b')
    expect(neighbourCompany([cs[0]], 'b', 1)).toBeNull()
  })
})
