import { describe, expect, it } from 'vitest'
import { matchProjects, packDocDescription, packPrompt, packReply, toPackAnalysis } from '@/lib/projects/file-pack-core'
import { parsePackAi } from '@/lib/projects/file-pack-schema'
import { chatFileTarget, wantsProjectPack } from '@/components/si-msk/miska-chat-file'
import { projectCountryOf } from '@/lib/invoicing/project-kinds'
import { projectFields } from '@/lib/invoicing/projects'
import { normalizeSearchText } from '@/lib/search-text'

const files = [
  { name: 'Preisanfrage_Rohbau.pdf', mime: 'application/pdf', size: 5_900_000 },
  { name: 'image001.png', mime: 'image/png', size: 121_000 },
  { name: 'Bauzeitenplan.pdf', mime: 'application/pdf', size: 92_000 },
]
const ai = parsePackAi(`Oto wynik:
\`\`\`json
{"summary":"MTC prosi o ofertę na stan surowy marketu REWE w Berlinie.","sender":"Maik Rethmann, MTC GmbH",
 "project":{"name":"REWE Wildhüterweg – stan surowy","kind":"site","buyer_name":"MTC Bau- und Projektmanagement GmbH",
 "investor":"REWE Markt GmbH","site_address":"Wildhüterweg 44, 12353 Berlin","country":"Niemcy",
 "start_date":"2027-03-01","end_date":"2027-04-19","offer_due_date":null,"reference":"PA2600186","contact":"Maik Rethmann"},
 "files":[{"index":1,"kind":"inquiry","title":"Zapytanie ofertowe","description":"Ślepy kosztorys stanu surowego."},
          {"index":2,"kind":"footer","title":"Logo"},
          {"index":3,"kind":"schedule","title":"Harmonogram","description":"15.02–19.04.2027"}],
 "next_step":"Przygotuj ofertę z kosztorysu."}
\`\`\``)!

describe('Projekt z maila – odczyt i propozycja', () => {
  it('czyta JSON modelu i ustawia projekt (kraj, rodzaj, terminy) oraz pliki', () => {
    const a = toPackAnalysis(ai, files, { fallbackName: 'Angebot' })
    expect(a.project).toMatchObject({
      name: 'REWE Wildhüterweg – stan surowy',
      kind: 'site',
      country: 'DE',
      start_date: '2027-03-01',
      contract_number: 'PA2600186',
    })
    expect(a.project.notes).toContain('Inwestor: REWE Markt GmbH')
    expect(a.files.map(f => [f.kind, f.include])).toEqual([
      ['inquiry', true],
      ['footer', false],
      ['schedule', true],
    ])
  })

  it('bez odpowiedzi modelu: nazwa z tematu, pliki „inny dokument”', () => {
    const a = toPackAnalysis({ summary: null, sender: null, project: null, files: [], next_step: null }, files, {
      fallbackName: 'Angebot REWE',
    })
    expect(a.project.name).toBe('Angebot REWE')
    expect(a.files.every(f => f.kind === 'other')).toBe(true)
  })

  it('podpowiada istniejący projekt po nazwie i adresie', () => {
    const m = matchProjects(
      [
        { id: 'a', name: 'Well Fitness - Kielce' },
        { id: 'b', name: 'REWE Berlin', site_address: 'Wildhüterweg 44, Berlin' },
      ],
      { name: 'REWE Wildhüterweg – stan surowy', site_address: 'Wildhüterweg 44, 12353 Berlin', buyer_name: null },
    )
    expect(m[0]?.id).toBe('b')
    expect(m.some(x => x.id === 'a')).toBe(false)
  })

  it('odpowiedź MiSKi mówi, co jest w środku, i pyta o projekt', () => {
    const a = { ...toPackAnalysis(ai, files, { fallbackName: 'x' }), matches: [], projects: [] }
    const r = packReply(a)
    expect(r).toContain('файлів: 3')
    expect(r).toContain('графік робіт')
    expect(r).toContain('(Niemcy)')
    expect(r).toContain('Створити новий об’єкт «REWE Wildhüterweg – stan surowy»')
    expect(r).toContain('(не зберігатиму)')
    const withMatch = packReply({ ...a, matches: [{ id: 'b', name: 'REWE Berlin', kind: 'site', score: 0.8 }] })
    expect(withMatch).toContain('Схоже на проєкт «REWE Berlin»')
  })

  it('opis dokumentu i prompt', () => {
    expect(packDocDescription({ kind: 'drawing', title: 'Rzut parteru', description: 'Skala 1:50' }, 'Maik')).toBe(
      'Креслення / план: Rzut parteru\nSkala 1:50\nЗ листа: Maik',
    )
    const p = packPrompt({ companyName: 'Picobello', emailText: 'Temat: Angebot', files, userNote: '' })
    expect(p).toContain('1. Preisanfrage_Rohbau.pdf')
    expect(p).toContain('3. Bauzeitenplan.pdf')
  })
})

describe('Projekt z maila – czat i kraj projektu', () => {
  it('winmail.dat i „załóż projekt” idą do projektu; „przygotuj ofertę” nadal do oferty', () => {
    expect(chatFileTarget('', true, 'winmail.dat')).toBe('project')
    expect(chatFileTarget('', false, 'winmail.dat')).toBe('project')
    expect(chatFileTarget('załóż projekt z tego maila', true, 'zapytanie.eml')).toBe('project')
    expect(chatFileTarget('dopisz do projektu REWE', false, 'rzut.pdf')).toBe('project')
    expect(chatFileTarget('przygotuj ofertę', true, 'winmail.dat')).toBe('offer')
    expect(chatFileTarget('', true, 'zapytanie.eml')).toBe('offer')
    expect(chatFileTarget('', true, 'faktura.pdf')).toBe('document')
    expect(wantsProjectPack(normalizeSearchText('ile mam projektów'))).toBe(false)
  })

  it('kraj realizacji: kod, nazwa po polsku i niemiecku; Polska = brak', () => {
    expect(projectCountryOf('Niemcy')).toBe('DE')
    expect(projectCountryOf('Deutschland')).toBe('DE')
    expect(projectCountryOf('de')).toBe('DE')
    expect(projectCountryOf('Polska')).toBe(null)
    expect(projectFields({ name: 'X', country: 'DE' }).country).toBe('DE')
    expect('country' in projectFields({ name: 'X' })).toBe(false)
  })
})
