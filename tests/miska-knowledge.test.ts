import { describe, expect, it } from 'vitest'
import { knowledgeBlock, KNOWLEDGE_LIMITS } from '@/lib/si-msk/knowledge'
import { cleanKnowledge } from '@/lib/si-msk/knowledge-core'
import { buildSystemPrompt } from '@/lib/si-msk/scope'

describe('wiedza MiSKi', () => {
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
    const many = Array.from({ length: 50 }, (_, i) => ({
      question: `P${i}`,
      answer: 'x'.repeat(3000),
      company_id: null,
    }))
    expect(knowledgeBlock(many).length).toBeLessThanOrEqual(KNOWLEDGE_LIMITS.chars)
  })
  it('walidacja wpisu', () => {
    expect(cleanKnowledge({ question: 'a', answer: 'abc' })).toEqual({ error: 'Wpisz pytanie' })
    expect(cleanKnowledge({ question: 'Pytanie', answer: '' })).toEqual({ error: 'Wpisz odpowiedź' })
    expect(cleanKnowledge({ question: ' Pytanie ', answer: ' Odp ', company_id: 'abc-1' })).toEqual({
      question: 'Pytanie',
      answer: 'Odp',
      company_id: 'abc-1',
      source_answer_id: null,
    })
  })
  it('prompt zawiera blok wiedzy tylko, gdy jest', () => {
    const base = {
      companyName: 'X',
      role: 'owner',
      isSuperAdmin: false,
      sections: [],
      dataBlock: '',
      today: '1 grudnia 2026',
    }
    expect(buildSystemPrompt(base)).not.toContain('<wiedza_od_administracji>')
    expect(buildSystemPrompt({ ...base, knowledge: 'P: a\nO: b' })).toContain('<wiedza_od_administracji>')
  })
})

// MISK Brain 360 (pkt 5, 8): wiedza dopasowana do pytania, tylko obowiązująca i opublikowana.
describe('wiedza MiSKi – dopasowanie i okres obowiązywania', () => {
  it('wpis pasujący do pytania idzie przed nowszymi, niepasującymi', async () => {
    const { rankKnowledge } = await import('@/lib/si-msk/knowledge')
    const list = [
      { question: 'Jak zmienić kolor menu?', answer: 'Ustawienia → Motyw', company_id: null },
      { question: 'Jak dodać kolejną firmę?', answer: 'Menu konta → Moje firmy', company_id: null },
    ]
    expect(rankKnowledge(list, 'jak dodać firmę')[0].question).toBe('Jak dodać kolejną firmę?')
    expect(rankKnowledge(list, '')[0].question).toBe('Jak zmienić kolor menu?')
  })

  it('tylko opublikowane i obowiązujące w danym dniu', async () => {
    const { knowledgeInForce } = await import('@/lib/si-msk/knowledge')
    const base = { question: 'P', answer: 'O', company_id: null }
    expect(knowledgeInForce({ ...base, status: 'proposed' }, '2026-12-17')).toBe(false)
    expect(knowledgeInForce({ ...base, status: 'published', valid_to: '2026-12-31' }, '2026-12-17')).toBe(true)
    expect(knowledgeInForce({ ...base, valid_to: '2026-12-31' }, '2027-01-01')).toBe(false)
    expect(knowledgeInForce({ ...base, valid_from: '2027-01-01' }, '2026-12-17')).toBe(false)
    expect(knowledgeInForce(base, '2026-12-17')).toBe(true)
  })

  it('blok pokazuje źródło i termin ważności', () => {
    const b = knowledgeBlock([
      {
        question: 'Limit?',
        answer: '200 tys.',
        company_id: null,
        source: 'art. 113 ustawy o VAT',
        valid_to: '2026-12-31',
      },
    ])
    expect(b).toContain('Źródło: art. 113 ustawy o VAT · Ważne do: 2026-12-31')
  })

  it('walidacja okresu i źródła', async () => {
    const { cleanValidity } = await import('@/lib/si-msk/knowledge-core')
    expect(cleanValidity({ valid_from: '2027-01-01', valid_to: '2026-01-01' })).toHaveProperty('error')
    expect(cleanValidity({ valid_to: '31.12.2026' })).toHaveProperty('error')
    expect(cleanValidity({ valid_to: '', source: ' art. 113 ' })).toEqual({ valid_to: null, source: 'art. 113' })
    expect(cleanValidity({ question: 'x' })).toEqual({})
  })
})
