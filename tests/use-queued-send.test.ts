import { describe, expect, it } from 'vitest'
import { appendQueued } from '@/lib/use-queued-send'

describe('kolejka pytań do MiSKI', () => {
  it('pierwsze pytanie trafia do kolejki', () => expect(appendQueued(null, '  co z VAT? ')).toBe('co z VAT?'))
  it('kolejne dokleja się w nowej linii', () => expect(appendQueued('a', 'b')).toBe('a\nb'))
  it('puste pomija', () => expect(appendQueued('a', '   ')).toBe('a'))
})
