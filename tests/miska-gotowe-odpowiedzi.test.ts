import { describe, expect, it } from 'vitest'
import { APP_GUIDE } from '@/lib/si-msk/app-guide'
import { questionKey, READY_ANSWERS, readyAnswer, whereAnswer } from '@/lib/si-msk/ready-answers'
import { knowledgeCovers } from '@/lib/si-msk/knowledge'
import { smallTalkReply } from '@/lib/whatsapp/small-talk'

const APP = 'https://app.test'
const id = (q: string) => readyAnswer(q, APP)?.id ?? null

describe('gotowe odpowiedzi MiSKi (bez modelu)', () => {
  it('każda nazwa w „…” i każdy adres z odpowiedzi jest w opisie aplikacji', () => {
    for (const a of READY_ANSWERS) {
      for (const [, name] of a.answer.matchAll(/„([^”…]+)”/g)) expect(APP_GUIDE, `${a.id}: ${name}`).toContain(name)
      for (const [, path] of a.answer.matchAll(/\{APP\}([^)]+)\)/g))
        expect(APP_GUIDE, `${a.id}: ${path}`).toContain(path)
    }
  })

  it('wzory nie kłócą się między sobą', () => {
    const seen = new Map<string, string>()
    for (const a of READY_ANSWERS)
      for (const q of a.ask) {
        const k = questionKey(q)
        expect(seen.get(k) ?? a.id, q).toBe(a.id)
        seen.set(k, a.id)
      }
  })

  it('rozpoznaje to samo pytanie w innej kolejności, bez polskich znaków i z grzecznościami', () => {
    expect(id('Jak zmienić hasło?')).toBe('haslo')
    expect(id('hej, jak mogę zmienic haslo')).toBe('haslo')
    expect(id('jak mogę dodać kolejną swoją firmę?')).toBe('druga-firma')
    // UA: brak KSeF i cennika w hrywnach, więc nie ma gotowych odpowiedzi
    expect(id('gdzie jest integracja ksef')).toBeNull()
    expect(id('Ile kosztuje MiSK?')).toBeNull()
  })

  it('każde dodatkowe znaczące słowo kieruje pytanie do modelu', () => {
    for (const q of [
      'jak zmienić hasło pracownikowi',
      'nie mogę zmienić hasła',
      'jak zmienić kolor swojej poczty',
      'jak dodać numer konta kontrahenta',
      'nie działa połączenie z ksef',
      'dlaczego nie mogę połączyć z ksef',
      'ile mam VAT',
      '',
    ])
      expect(id(q), q).toBeNull()
  })
})

describe('„gdzie jest …” z menu osoby', () => {
  const screens = [
    { title: 'Rachunki firmy', href: '/invoices/bank/accounts', group: 'Pieniądze' },
    { title: 'Poczta', href: '/poczta' },
    { title: 'Faktury', href: '/invoices' },
  ]
  it('podaje ścieżkę i link tylko do ekranu z listy osoby', () => {
    expect(whereAnswer('Gdzie są rachunki firmowe?', screens, APP)).toBe(
      `W menu: Pieniądze → „Rachunki firmy”. Link: [Rachunki firmy](${APP}/invoices/bank/accounts).`,
    )
    expect(whereAnswer('podaj link do poczty', screens, APP)).toContain('/poczta')
    expect(whereAnswer('gdzie jest magazyn', screens, APP)).toBeNull()
    expect(whereAnswer('gdzie jest poczta', [], APP)).toBeNull()
  })
  it('pytania o konkretny dokument idą do modelu', () => {
    for (const q of [
      'gdzie jest faktura',
      'gdzie jest faktura z Bricomarche',
      'gdzie są faktury Kowalskiego',
      'gdzie mam zapłacić',
      'gdzie jest poczta i jak ją podłączyć',
    ])
      expect(whereAnswer(q, screens, APP), q).toBeNull()
  })
})

describe('powitania bez modelu', () => {
  it('samo powitanie, „jesteś?” i kilka potwierdzeń', () => {
    expect(smallTalkReply('Hej')).toMatch(/Чим можу допомогти/)
    expect(smallTalkReply('Dzień dobry MiSKa!')).toMatch(/^Добрий день/)
    expect(smallTalkReply('Halo jesteś?')).toMatch(/я тут/)
    expect(smallTalkReply('Dobrze, dobrze. Okej. Dobra.')).toBe('👍')
  })
  it('kilka powitań naraz, forma „pani” i powitanie po pytaniu MiSKi', () => {
    const asked = [{ role: 'assistant' as const, content: 'Czy mam założyć projekt?' }]
    expect(smallTalkReply('Dzień dobry pani.', asked)).toMatch(/^Добрий день/)
    expect(smallTalkReply('Pani jesteś? Halo? Słucham. Dzień dobry.', asked)).toMatch(/я тут/)
    expect(smallTalkReply('ok', asked)).toBeNull()
    expect(smallTalkReply('pani')).toBeNull()
    expect(smallTalkReply('dzień dobry, pani Aniu')).toBeNull()
  })
  it('powitanie z pytaniem idzie do modelu', () => {
    expect(smallTalkReply('hej, ile mam VAT')).toBeNull()
    expect(smallTalkReply('dobrze zapisz')).toBeNull()
  })
})

it('odpowiedź administracji na to samo pytanie ma pierwszeństwo', () => {
  const e = [{ question: 'Jak zmienić hasło do programu?', answer: 'x', company_id: null }]
  expect(knowledgeCovers(e, 'jak zmienić hasło')).toBe(true)
  expect(knowledgeCovers(e, 'jak zmienić język')).toBe(false)
  expect(knowledgeCovers([], 'jak zmienić hasło')).toBe(false)
})
