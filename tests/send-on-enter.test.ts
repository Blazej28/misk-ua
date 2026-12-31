import { describe, it, expect } from 'vitest'
import { isSendEnter } from '@/lib/send-on-enter'

const k = (
  o: Partial<{
    key: string
    shiftKey: boolean
    altKey: boolean
    ctrlKey: boolean
    metaKey: boolean
    composing: boolean
  }>,
) => ({
  key: o.key ?? 'Enter',
  shiftKey: !!o.shiftKey,
  altKey: !!o.altKey,
  ctrlKey: !!o.ctrlKey,
  metaKey: !!o.metaKey,
  nativeEvent: { isComposing: !!o.composing },
})

describe('Enter wysyła wiadomość', () => {
  it('Enter na komputerze wysyła', () => expect(isSendEnter(k({}), false)).toBe(true))
  it('Shift+Enter to nowa linia', () => expect(isSendEnter(k({ shiftKey: true }), false)).toBe(false))
  it('Ctrl/Cmd+Enter też wysyła', () => {
    expect(isSendEnter(k({ ctrlKey: true }), false)).toBe(true)
    expect(isSendEnter(k({ metaKey: true }), true)).toBe(true)
  })
  it('na telefonie Enter zostaje nową linią', () => expect(isSendEnter(k({}), true)).toBe(false))
  it('nie w trakcie składania znaków (IME) i nie dla innych klawiszy', () => {
    expect(isSendEnter(k({ composing: true }), false)).toBe(false)
    expect(isSendEnter(k({ key: 'a' }), false)).toBe(false)
  })
})
