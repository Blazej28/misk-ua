import { describe, expect, it } from 'vitest'
import { effectiveMime, mimeFromName } from '@/lib/files/mime'

const ALLOWED = ['application/pdf', 'image/jpeg', 'text/csv']

describe('typ pliku przy przeciąganiu (Safari)', () => {
  it('pusty typ uzupełnia z rozszerzenia', () => {
    expect(effectiveMime({ name: 'Faktura 12.PDF', type: '' }, ALLOWED)).toBe('application/pdf')
  })
  it('ogólny typ octet-stream też', () => {
    expect(effectiveMime({ name: 'skan.jpeg', type: 'application/octet-stream' }, ALLOWED)).toBe('image/jpeg')
  })
  it('poprawny typ zostawia', () => {
    expect(effectiveMime({ name: 'x.bin', type: 'application/pdf' }, ALLOWED)).toBe('application/pdf')
  })
  it('nie przepuszcza nieznanego rozszerzenia', () => {
    expect(effectiveMime({ name: 'program.exe', type: '' }, ALLOWED)).toBe('')
  })
  it('CSV z typem spoza listy (Safari: application/vnd.ms-excel) dostaje text/csv', () => {
    expect(effectiveMime({ name: 'wyciag.csv', type: 'application/vnd.ms-excel' }, ALLOWED)).toBe('text/csv')
  })
  it('mimeFromName', () => {
    expect(mimeFromName('a.docx')).toContain('wordprocessingml')
    expect(mimeFromName('bez-rozszerzenia')).toBeNull()
  })
})
