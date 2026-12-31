import { describe, expect, it } from 'vitest'
import { canBulkGenerate, clientState, stateCounts, upoFileName, type JpkFileRow } from '@/lib/jpk-klientow/core'

const file = (over: Partial<JpkFileRow>): JpkFileRow => ({
  id: 'f1',
  company_id: 'c1',
  variant: 'M',
  purpose: 1,
  has_declaration: true,
  to_pay: 100,
  excess: 0,
  sales_count: 3,
  purchase_count: 2,
  created_at: '2026-12-10T10:00:00Z',
  ...over,
})
const sub = (source_id: string, status: string, env = 'prod', created_at = '2026-12-11T10:00:00Z') => ({
  id: `s-${source_id}-${status}-${env}`,
  source_id,
  env,
  status,
  created_at,
})

describe('JPK i UPO klientów', () => {
  it('stan: brak pliku, plik, wysłany, UPO, nie dotyczy', () => {
    expect(clientState(true, [], []).state).toBe('missing')
    expect(clientState(false, [], []).state).toBe('na')
    expect(clientState(true, [file({})], []).state).toBe('file')
    expect(clientState(true, [file({})], [sub('f1', 'sent')]).state).toBe('sent')
    expect(clientState(true, [file({})], [sub('f1', 'rejected'), sub('f1', 'done')]).state).toBe('upo')
  })

  it('wysyłka testowa nie liczy się jako złożona', () => {
    const s = clientState(true, [file({})], [sub('f1', 'done', 'test')])
    expect(s.state).toBe('file')
    expect(s.test_only).toBe(true)
  })

  it('UPO starszego pliku wygrywa z nowszym niewysłanym plikiem', () => {
    const s = clientState(
      true,
      [file({ id: 'old' }), file({ id: 'new', created_at: '2026-12-12T10:00:00Z' })],
      [sub('old', 'done')],
    )
    expect(s.state).toBe('upo')
    expect(s.file?.id).toBe('old')
  })

  it('masowe generowanie tylko bez wysłanej deklaracji', () => {
    expect(canBulkGenerate('missing')).toBe(true)
    expect(canBulkGenerate('file')).toBe(true)
    expect(canBulkGenerate('rejected')).toBe(true)
    expect(canBulkGenerate('sent')).toBe(false)
    expect(canBulkGenerate('upo')).toBe(false)
  })

  it('nazwa UPO i liczniki', () => {
    expect(upoFileName('Firma Łódź', '1234567890', 'M', '2026-11')).toBe('UPO_1234567890_JPK_V7M_2026-11.xml')
    expect(upoFileName('Żółta Łąka sp. z o.o.', null, 'K', '2026-12')).toBe(
      'UPO_Zolta_Laka_sp_z_o_o_JPK_V7K_2026-12.xml',
    )
    expect(stateCounts([{ state: 'upo' }, { state: 'upo' }, { state: 'missing' }])).toMatchObject({
      upo: 2,
      missing: 1,
    })
  })
})
