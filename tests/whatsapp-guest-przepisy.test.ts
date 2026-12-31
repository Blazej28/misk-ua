import { IS_UA } from '@/lib/country'
import { describe, expect, it } from 'vitest'
import { formatGuestLawAnswer, GUEST_LAW_PER_DAY, GUEST_T, isLawQuestion } from '@/lib/whatsapp/guest-core'
import { groupGuestLeads, guestItemKind, leadDigits, leadWaHref } from '@/lib/whatsapp/guest-leads-core'
import { buildVisitorPrompt } from '@/lib/visitor-chat/core'

describe('WhatsApp MiSKi bez konta: pytania o przepisy z kompendium', () => {
  it.skipIf(IS_UA)('pytanie o przepisy idzie do kompendium, pytanie o program – nie', () => {
    expect(isLawQuestion('Kiedy mogę odliczyć VAT z faktury za paliwo?')).toBe(true)
    expect(isLawQuestion('Jaka jest składka zdrowotna na ryczałcie w 2027?')).toBe(true)
    expect(isLawQuestion('ile dni urlopu przysługuje po 10 latach pracy')).toBe(true)
    expect(isLawQuestion('Czy samochód firmowy w leasingu to koszt uzyskania przychodu?')).toBe(true)
    expect(isLawQuestion('Czy MiSKa liczy VAT i ZUS?')).toBe(false)
    expect(isLawQuestion('Ile kosztuje program dla biura?')).toBe(false)
    expect(isLawQuestion('Jak założyć konto?')).toBe(false)
    expect(isLawQuestion('Dzień dobry')).toBe(false)
    expect(isLawQuestion('Dzień dobry MiSKa! 👋 #ABCD2345')).toBe(false)
  })

  it.skipIf(IS_UA)('odpowiedź na WhatsApp: źródła z linkami (bez powtórek, najwyżej 3) i licznik pytań', () => {
    const t = formatGuestLawAnswer(
      'Odliczysz **50%** VAT.',
      [
        { act: 'ustawa o VAT', unit: 'art. 86a', url: 'https://eli/1' },
        { act: 'ustawa o VAT', unit: 'art. 86a', url: 'https://eli/1' },
        { act: 'ustawa o VAT', unit: 'art. 86', url: 'https://eli/2' },
        { act: 'ustawa o PIT', unit: 'art. 23', url: null },
        { act: 'ustawa o CIT', unit: 'art. 16', url: 'https://eli/4' },
      ],
      GUEST_T.lawFooter(2, 'https://x/r'),
    )
    expect(t).toContain('Odliczysz *50%* VAT.')
    expect(t.match(/^- /gm)).toHaveLength(3)
    expect(t).toContain('- ustawa o VAT, art. 86a: https://eli/1')
    expect(t).toContain('- ustawa o PIT, art. 23')
    expect(t).not.toContain('ustawa o CIT')
    expect(t).toContain('Zostało Ci 2 pytania o przepisy na dziś.')
    expect(GUEST_T.lawFooter(1, 'L')).toContain('1 pytanie')
    expect(GUEST_T.lawFooter(0, 'https://x/r')).toContain('https://x/r')
    expect(GUEST_T.lawLimit('https://x/r')).toContain(`${GUEST_LAW_PER_DAY} darmowe pytania`)
  })

  it.skipIf(IS_UA)('powitanie mówi o 3 pytaniach o przepisy i o zapisie rozmowy', () => {
    const w = GUEST_T.welcome('https://x/p/A', false)
    expect(w).toContain('3 pytania dziennie o przepisy')
    expect(w).toContain('polityka-prywatnosci')
  })

  it.skipIf(IS_UA)('prompt rozmowy o programie na WhatsAppie zna limit pytań o przepisy', () => {
    const p = buildVisitorPrompt('21 grudnia 2026', false, { registerLink: 'https://x/r' })
    expect(p).toContain('3 takie pytania dziennie')
    expect(p).toContain('kompendium-przepisow')
  })

  it.skipIf(IS_UA)('panel superadmina: osoby bez konta zgrupowane po numerze', () => {
    const leads = groupGuestLeads(
      [
        {
          created_at: '2026-12-21T10:00:00Z',
          phone: '+48600123456',
          question: 'VAT?',
          answer: 'a',
          intent: 'wa_guest_law',
        },
        {
          created_at: '2026-12-21T09:00:00Z',
          phone: '48600123456',
          question: 'Hej',
          answer: 'b',
          intent: 'wa_guest_welcome',
        },
        {
          created_at: '2026-12-20T09:00:00Z',
          phone: '600999888',
          question: 'Ile kosztuje?',
          answer: null,
          intent: 'wa_guest_answer',
        },
        { created_at: '2026-12-20T09:00:00Z', phone: null, question: 'x', answer: null, intent: null },
      ],
      new Map([['48600123456', 'Ania']]),
      new Set(['48600999888']),
    )
    expect(leads).toHaveLength(2)
    expect(leads[0]).toMatchObject({
      phone: '+48600123456',
      name: 'Ania',
      messages: 2,
      law_questions: 1,
      hasAccount: false,
    })
    expect(leads[0].items.map(i => i.question)).toEqual(['Hej', 'VAT?'])
    expect(leads[1]).toMatchObject({ phone: '+48600999888', hasAccount: true, law_questions: 0 })
    expect(leadDigits('600 999 888')).toBe('48600999888')
    expect(leadWaHref('+48 600 123 456')).toBe('https://wa.me/48600123456')
    expect(guestItemKind('wa_guest_law_limit')).toBe('limit')
  })
})
