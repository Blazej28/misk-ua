import { describe, expect, it } from 'vitest'
import { loadVerifiedAccountingKnowledge, verifiedKnowledgeBlock } from '@/lib/decisions/knowledge-rag'
import type { KnowledgeItem } from '@/lib/decisions/knowledge-core'

const k = (o: Partial<KnowledgeItem>): KnowledgeItem => ({
  id: Math.random().toString(36).slice(2),
  area: 'ryczalt',
  kind: 'przepis',
  company_id: null,
  title: 'Tytuł',
  statement: 'Treść',
  level: 'zatwierdzona_specjalista',
  ...o,
})

describe('wiedza dla MiSKi – tylko zweryfikowana i bez wycieku między firmami', () => {
  const items = [
    k({ title: 'Próg najmu 100 000 zł', statement: 'Nadwyżka ponad próg 12,5%' }),
    k({
      title: 'Reguła firmy A',
      statement: 'Firma A liczy najem osobno',
      company_id: 'A',
      level: 'regula_firmy',
      kind: 'decyzja_ksiegowej',
    }),
    k({
      title: 'Reguła firmy B',
      statement: 'TAJNE-B',
      company_id: 'B',
      level: 'regula_firmy',
      kind: 'decyzja_ksiegowej',
    }),
    k({
      title: 'Interpretacja B',
      statement: 'TAJNE-B2',
      company_id: 'B',
      level: 'regula_firmy',
      kind: 'interpretacja_indywidualna',
    }),
    k({ title: 'Propozycja ogólna', statement: 'NIEZWERYFIKOWANE', level: 'propozycja_ogolna' }),
    k({ title: 'Robocza AI', statement: 'ROBOCZE', kind: 'robocza_interpretacja_ai', level: 'do_ustalenia' }),
    k({ title: 'Wycofana', statement: 'WYCOFANE', level: 'wycofana' }),
    k({ title: 'Stara', statement: 'NIEAKTUALNE', valid_to: '2020-12-31' }),
  ]

  it('firma A widzi regułę wspólną i swoją, nigdy firmy B ani niezweryfikowanych', () => {
    const block = verifiedKnowledgeBlock(items, [], { companyId: 'A', onDate: '2027-02-01' })
    expect(block).toContain('Próg najmu')
    expect(block).toContain('Firma A liczy najem osobno')
    expect(block).toContain('reguła tej firmy')
    for (const secret of ['TAJNE-B', 'TAJNE-B2', 'NIEZWERYFIKOWANE', 'ROBOCZE', 'WYCOFANE', 'NIEAKTUALNE'])
      expect(block).not.toContain(secret)
  })

  it('firma B nie widzi reguły firmy A', () => {
    const block = verifiedKnowledgeBlock(items, [], { companyId: 'B', onDate: '2027-02-01' })
    expect(block).toContain('TAJNE-B')
    expect(block).not.toContain('Firma A liczy najem osobno')
  })

  it('instrukcje aktywne trafiają na początek; dopasowanie do pytania układa wpisy', () => {
    const more = [...items, k({ area: 'vat', title: 'Odliczenie VAT paliwo', statement: 'Pięćdziesiąt procent' })]
    const block = verifiedKnowledgeBlock(more, [{ area: 'vat', version: 3, text: 'Zawsze pytaj o rodzaj pojazdu.' }], {
      companyId: 'A',
      onDate: '2027-02-01',
      question: 'czy odliczę VAT od paliwa?',
    })
    expect(block.startsWith('Instrukcja księgowa – VAT (wersja 3)')).toBe(true)
    expect(block.indexOf('Odliczenie VAT paliwo')).toBeLessThan(block.indexOf('Próg najmu'))
  })
})

describe('loadVerifiedAccountingKnowledge – reguły firmy tylko z dostępem do podatków (audyt 16.12, A3-01)', () => {
  const run = async (opts?: { companyRules?: boolean }) => {
    const calls: { op: string; args: unknown[] }[] = []
    const q: Record<string, unknown> = {}
    for (const op of ['select', 'in', 'or', 'is', 'order', 'limit', 'eq'])
      q[op] = (...args: unknown[]) => (calls.push({ op, args }), q)
    q.then = (res: (v: unknown) => void) => res({ data: [], error: null })
    const sb = { from: () => q } as unknown as Parameters<typeof loadVerifiedAccountingKnowledge>[0]
    await loadVerifiedAccountingKnowledge(sb, 'firma-A', 'pytanie', opts)
    return calls
  }
  it('z dostępem do podatków: wiedza ogólna i reguły tej firmy', async () => {
    const calls = await run({ companyRules: true })
    expect(calls.find(c => c.op === 'or')?.args[0]).toBe('company_id.is.null,company_id.eq.firma-A')
  })
  it('bez dostępu do podatków albo bez jawnej zgody wywołującego: tylko wiedza ogólna', async () => {
    for (const opts of [{ companyRules: false }, undefined]) {
      const calls = await run(opts)
      expect(calls.find(c => c.op === 'or')).toBeUndefined()
      expect(calls.find(c => c.op === 'is')?.args).toEqual(['company_id', null])
    }
  })
  it('obie trasy MiSKi (czat i WhatsApp/ask) przekazują dostęp do podatków', async () => {
    const { readFileSync } = await import('fs')
    for (const f of ['app/api/si-msk/chat/route.ts', 'lib/si-msk/ask.ts'])
      expect(readFileSync(f, 'utf8')).toMatch(
        /loadVerifiedAccountingKnowledge\([^)]*\{\s*companyRules: sections\.includes\('taxes'\)/,
      )
  })
})
