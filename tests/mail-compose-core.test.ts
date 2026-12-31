import { describe, expect, it } from 'vitest'
import {
  applyTemplate,
  busyMinutes,
  formatRecipients,
  freeSlots,
  parseRecipient,
  parseRecipients,
  slotsText,
  templateName,
} from '@/lib/mail/compose-core'
import { aiDraftPrompt, cleanAiDraft } from '@/lib/mail/ai-draft'

describe('odbiorcy jako kafelki', () => {
  it('rozpoznaje „Imię <adres>” i sam adres', () => {
    expect(parseRecipient('Jan Kowalski <Jan@Firma.pl>')).toEqual({
      address: 'jan@firma.pl',
      name: 'Jan Kowalski',
      valid: true,
    })
    expect(parseRecipient(' ola@b.pl, ')).toEqual({ address: 'ola@b.pl', name: '', valid: true })
    expect(parseRecipient('mailto:x@y.com')?.address).toBe('x@y.com')
    expect(parseRecipient('nie-adres')?.valid).toBe(false)
  })

  it('dzieli wklejoną listę (przecinki, średniki, nowe linie, spacje) bez powtórzeń', () => {
    const r = parseRecipients('"Kowalski, Jan" <jan@a.pl>; ola@b.pl\nola@b.pl, ewa@c.pl tom@d.pl')
    expect(r.map(x => x.address)).toEqual(['jan@a.pl', 'ola@b.pl', 'ewa@c.pl', 'tom@d.pl'])
    expect(r[0].name).toBe('Kowalski, Jan')
  })

  it('format do wysyłki nie zostawia przecinków w nazwie (serwer dzieli po przecinku)', () => {
    const s = formatRecipients(parseRecipients('"Kowalski, Jan" <jan@a.pl>, ola@b.pl'))
    expect(s).toBe('Kowalski Jan <jan@a.pl>, ola@b.pl')
    // kółko: tekst → kafelki → tekst daje to samo
    expect(formatRecipients(parseRecipients(s))).toBe(s)
  })
})

describe('szablony', () => {
  it('nazwa z tematu albo pierwszej linii', () => {
    expect(templateName('Przypomnienie o fakturze', 'x')).toBe('Przypomnienie o fakturze')
    expect(templateName('', 'Dzień dobry,\nproszę o…')).toBe('Dzień dobry,')
    expect(templateName('a'.repeat(60), '').length).toBe(48)
  })

  it('wstawia treść na początek, temat tylko gdy pusty', () => {
    const t = { id: '1', name: 'n', subject: 'Faktura', text: 'Dzień dobry,\nw załączniku faktura.' }
    expect(applyTemplate({ subject: '', text: '' }, t)).toEqual({ subject: 'Faktura', text: t.text })
    expect(applyTemplate({ subject: 'Mój', text: '\n\n-- \nJan' }, t)).toEqual({
      subject: 'Mój',
      text: `${t.text}\n\n-- \nJan`,
    })
  })
})

describe('wolne terminy z kalendarza', () => {
  // 2026-12-21 to poniedziałek, 26–27.12 weekend
  const days = ['2026-12-19', '2026-12-20', '2026-12-21', '2026-12-22']

  it('pomija weekend, omija zajęte godziny, najwyżej 2 propozycje na dzień', () => {
    const busy = busyMinutes([
      { date: '2026-12-21', start: '09:00', endDate: '2026-12-21', end: '10:15' },
      { date: '2026-12-21', start: '12:30', endDate: '2026-12-21', end: '14:00' },
    ])
    const s = freeSlots(days, busy, { minutes: 60 })
    expect(s[0]).toEqual({ date: '2026-12-21', start: '10:30', end: '11:30' })
    // druga propozycja tego dnia: ≥ 2 h później i nie w czasie spotkania 12:30–14:00
    expect(s[1]).toEqual({ date: '2026-12-21', start: '14:00', end: '15:00' })
    expect(s.filter(x => x.date === '2026-12-21')).toHaveLength(2)
    expect(s.some(x => x.date === '2026-12-19' || x.date === '2026-12-20')).toBe(false)
  })

  it('pierwszy dzień nie wcześniej niż „notBefore”, a po 17:00 nic', () => {
    expect(freeSlots(['2026-12-21'], {}, { notBefore: 15 * 60 + 10 })).toEqual([
      { date: '2026-12-21', start: '15:30', end: '16:30' },
    ])
    expect(freeSlots(['2026-12-21'], {}, { notBefore: 17 * 60 })).toEqual([])
  })

  it('wydarzenie przez północ blokuje koniec dnia i początek następnego', () => {
    const b = busyMinutes([{ date: '2026-12-21', start: '16:00', endDate: '2026-12-22', end: '10:00' }])
    expect(b['2026-12-21']).toEqual([{ from: 960, to: 1440 }])
    expect(b['2026-12-22']).toEqual([{ from: 0, to: 600 }])
  })

  it('tekst do maila z nazwą dnia', () => {
    const t = slotsText([{ date: '2026-12-21', start: '10:00', end: '11:00' }], 'pl-PL', 'Proponuję:', 'Koniec')
    expect(t).toBe('Proponuję:\n• poniedziałek, 21 grudnia, 10:00–11:00\nKoniec')
  })
})

describe('Napisz z MiSKą', () => {
  it('wyciąga temat z pierwszej linii i zdejmuje cudzysłowy', () => {
    expect(cleanAiDraft('Temat: Faktura za listopad\n\n„Dzień dobry,\nproszę…”')).toEqual({
      subject: 'Faktura za listopad',
      text: 'Dzień dobry,\nproszę…',
    })
    expect(cleanAiDraft('```\nDzień dobry\n```')).toEqual({ text: 'Dzień dobry' })
  })

  it('polecenie zawiera zadanie, odbiorcę i kontekst odpowiedzi', () => {
    const p = aiDraftPrompt({
      mode: 'shorter',
      instruction: '',
      subject: 'Re: faktura',
      text: 'Długi tekst',
      quote: 'Poprzedni mail',
      to: 'jan@a.pl',
    })
    expect(p).toContain('Skróć tekst')
    expect(p).toContain('Odbiorca: jan@a.pl')
    expect(p).toContain('Poprzedni mail')
  })
})

describe('szablony w bazie', () => {
  it('nazwa z tematu, puste odrzucone, długości przycięte', async () => {
    const { cleanTemplateInput } = await import('@/lib/mail/compose-core')
    expect(cleanTemplateInput({ subject: ' Faktura ', text: 'Dzień dobry\n\n' })).toEqual({
      name: 'Faktura',
      subject: 'Faktura',
      text: 'Dzień dobry',
    })
    expect(cleanTemplateInput({ subject: 'x', text: '   ' })).toBeNull()
    expect(cleanTemplateInput({ name: 'n'.repeat(200), text: 'a' })?.name).toHaveLength(80)
    expect(cleanTemplateInput({ text: 5 })).toBeNull()
  })
})
