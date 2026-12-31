import { describe, expect, it } from 'vitest'
import { addMemory, memoryRule, removeMemory, MEMORY_MAX } from '@/lib/si-msk/user-memory'
import { isUndo, logEntriesFor, logText, undoForConfirm } from '@/lib/si-msk/action-log-core'

describe('MiSKa – pamięć preferencji', () => {
  it('bez dubli i z limitem', () => {
    let l: string[] = []
    for (let i = 0; i < MEMORY_MAX + 3; i++) l = addMemory(l, `rzecz ${i}`)
    expect(l).toHaveLength(MEMORY_MAX)
    expect(addMemory(['Woli brutto'], 'woli BRUTTO')).toEqual(['woli BRUTTO'])
  })
  it('usuwa po numerze i po fragmencie', () => {
    expect(removeMemory(['a1', 'Woli kwoty brutto'], '2').removed).toBe('Woli kwoty brutto')
    expect(removeMemory(['a1', 'Woli kwoty brutto'], 'brutto').items).toEqual(['a1'])
    expect(removeMemory(['a1'], 'xyz').removed).toBeNull()
  })
  it('reguła promptu', () => {
    expect(memoryRule({ items: [], askFirst: false })).toBe('')
    expect(memoryRule({ items: ['Woli brutto'], askFirst: true })).toContain('13e.')
  })
})

describe('MiSKa – dziennik działań', () => {
  it('odwrotność zapłaty i planu, mail bez cofania', () => {
    const paid = {
      type: 'confirm',
      op: 'invoice-paid',
      invoiceId: 'i',
      number: '1/2026',
      paid: true,
      href: '/',
    } as const
    expect(undoForConfirm(paid)).toEqual({ kind: 'confirm', action: { ...paid, paid: false } })
    expect(
      undoForConfirm({
        type: 'confirm',
        op: 'invoice-email',
        invoiceId: 'i',
        number: '1',
        kind: 'invoice',
        to: 'a@b.pl',
        href: '/',
      }),
    ).toBeNull()
  })
  it('wpisy z akcji serwera', () => {
    const e = logEntriesFor(
      [
        { type: 'reminder', id: 'r1', text: 'zadzwoń', when: 'pt 10:00' },
        { type: 'undoable', op: 'brief', arg: 'x', companyId: 'c', label: 'Brief włączony' },
        { type: 'navigate', href: '/', title: 'x' },
      ],
      { reminder: (t, w) => `${w} ${t}`, switched: n => n },
    )
    expect(e).toHaveLength(2)
    expect(e[0].undo).toEqual({ kind: 'reminder', id: 'r1' })
    expect(isUndo(e[1].undo)).toBe(true)
    expect(isUndo({ kind: 'confirm', action: 'x' })).toBe(false)
  })
  it('lista tekstowa', () => {
    expect(logText([], 'Europe/Warsaw')).toContain('pusty')
    expect(
      logText(
        [{ id: '1', label: 'Mail', undo: null, undone_at: null, created_at: '2026-12-11T10:00:00Z', company_id: null }],
        'Europe/Warsaw',
      ),
    ).toContain('nie da się cofnąć')
  })
})
