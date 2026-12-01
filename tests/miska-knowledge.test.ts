import { describe, expect, it } from 'vitest'
import { knowledgeBlock, KNOWLEDGE_LIMITS } from '@/lib/si-msk/knowledge'
import { cleanKnowledge } from '@/lib/si-msk/knowledge-core'
import { buildSystemPrompt } from '@/lib/si-msk/scope'

describe('wiedza MiSKI', () => {
  it('wpisy firmy przed ogólnymi, bez znaczników HTML', () => {
    const b = knowledgeBlock([
      { question: 'Jak zrobić ofertę?', answer: 'Pole <Status>', company_id: null },
      { question: 'Nasz NIP?', answer: '123', company_id: 'c1' },
    ])
    expect(b.indexOf('Nasz NIP?')).toBeLessThan(b.indexOf('Jak zrobić ofertę?'))
    expect(b).not.toContain('<')
    expect(b).toContain('O: Pole Status')
  })
  it('trzyma limit znaków', () => {
    const many = Array.from({ length: 50 }, (_, i) => ({ question: `P${i}`, answer: 'x'.repeat(3000), company_id: null }))
    expect(knowledgeBlock(many).length).toBeLessThanOrEqual(KNOWLEDGE_LIMITS.chars)
  })
  it('walidacja wpisu', () => {
    expect(cleanKnowledge({ question: 'a', answer: 'abc' })).toEqual({ error: 'Wpisz pytanie' })
    expect(cleanKnowledge({ question: 'Pytanie', answer: '' })).toEqual({ error: 'Wpisz odpowiedź' })
    expect(cleanKnowledge({ question: ' Pytanie ', answer: ' Odp ', company_id: 'abc-1' })).toEqual({ question: 'Pytanie', answer: 'Odp', company_id: 'abc-1', source_answer_id: null })
  })
  it('prompt zawiera blok wiedzy tylko, gdy jest', () => {
    const base = { companyName: 'X', role: 'owner', isSuperAdmin: false, sections: [], dataBlock: '', today: '1 grudnia 2026' }
    expect(buildSystemPrompt(base)).not.toContain('<wiedza_od_administracji>')
    expect(buildSystemPrompt({ ...base, knowledge: 'P: a\nO: b' })).toContain('<wiedza_od_administracji>')
  })
})
