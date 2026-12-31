import { tool, type ToolSet } from 'ai'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { buildSystemParts, miskaSystem, type SystemPromptInput } from '@/lib/si-msk/scope'
import { groupedTools, groupsFor, MORE_TOOLS, TOOL_GROUPS } from '@/lib/si-msk/tool-groups'

const base: SystemPromptInput = {
  companyName: 'Firma A',
  role: 'company_owner',
  isSuperAdmin: false,
  sections: ['sales', 'costs', 'taxes', 'hr', 'messages'],
  dataBlock: 'DANE-A',
  today: '22 grudnia 2026',
  purchaseTool: true,
  docSearchTool: true,
  modules: ['polisy'],
  canInvoice: true,
  assistant: true,
  userName: 'Jan Kowalski',
  addressForm: 'Pan',
}

describe('stała część promptu wspólna w cache', () => {
  it('nie zależy od firmy, osoby, dnia ani pytania', () => {
    const a = miskaSystem(buildSystemParts(base), 'opis A')
    const b = miskaSystem(
      buildSystemParts({
        ...base,
        companyName: 'Firma B',
        dataBlock: 'DANE-B',
        today: '23 grudnia 2026',
        userName: 'Anna Nowak',
        addressForm: 'Pani',
        invoiceTool: true,
        voice: true,
        askFeedback: true,
        knowledge: 'K',
        accountingKnowledge: 'R',
      }),
      'opis B',
    )
    expect(a[0]).toEqual(b[0])
    for (const s of ['Firma A', 'DANE-A', '22 grudnia', 'Kowalski', 'opis A']) {
      expect(a[0].content).not.toContain(s)
      expect(a[1].content).toContain(s)
    }
  })
  it('zmienna część ma prośbę o szkic faktury, tryb głosowy i długość na końcu', () => {
    const { context } = buildSystemParts({ ...base, invoiceTool: true, voice: true })
    expect(context).toContain('utworz_szkic_faktury')
    expect(context).toContain('TRYB ROZMOWY GŁOSOWEJ')
    expect(context.trimEnd().split('\n').at(-1)).toMatch(/^DŁUGOŚĆ I TON/)
  })
})

const fake = (names: string[]): ToolSet =>
  Object.fromEntries(names.map(n => [n, tool({ description: n, inputSchema: z.object({}), execute: async () => n })]))
const ALL = fake(['suma_zakupow', ...Object.values(TOOL_GROUPS).flatMap(g => g.tools), 'nowe_narzedzie'])

const me = (content: string) => ({ role: 'user' as const, content })
const ai = (content: string) => ({ role: 'assistant' as const, content })

describe('narzędzia w grupach', () => {
  it('słowa z odpowiedzi MiSKi nie zmieniają zestawu narzędzi (cache promptu zostaje)', () => {
    const first = groupedTools(ALL, 'jak się koduje').activeTools
    const answer = ai('Chodzi o kody GTU? Przekazałam to pytanie administracji – odpowiedź przyjdzie e-mailem.')
    expect(groupedTools(ALL, 'a stawka VAT na książki', [me('jak się koduje'), answer]).activeTools).toEqual(first)
  })

  it('grupa włączona zgodą „tak” zostaje do końca rozmowy', () => {
    const h = [
      me('jutro o tym pomyślę'),
      ai('Czy oznaczyć fakturę jako zapłaconą?'),
      me('tak, zapisz'),
      ai('Zapisane.'),
    ]
    expect(groupsFor('ile mam VAT', h)).toContain('wysylka_i_platnosci')
  })

  it('zwykłe pytanie: tylko podstawowe i wiecej_narzedzi; nowe narzędzie jest podstawowe', () => {
    const t = groupedTools(ALL, 'ile wydaliśmy na paliwo w marcu')
    expect(t.activeTools).toEqual(['suma_zakupow', 'nowe_narzedzie', MORE_TOOLS])
  })

  it.each([
    ['Dodaj mi do kalendarza dzisiaj spotkanie na 23:00', 'przypomnienie'],
    ['przypomnij mi w piątek zadzwonić', 'przypomnienie'],
    ['deleguj Jana do Niemiec', 'deleguj_pracownika'],
    ['nie ma mnie od 21.12', 'dodaj_nieobecnosc'],
    ['napisz maila do jan@firma.pl', 'napisz_maila'],
    ['oznacz 12/2026 jako zapłaconą', 'oznacz_zaplacona'],
    ['kto mi zalega?', 'windykacja'],
    ['wyzeruj mi wszystkie braki płatności, zaczynam od nowa', 'wyzeruj_zalegle'],
    ['skopiuj numer konta firmy', 'kopiuj_do_schowka'],
    ['włącz moduł magazyn', 'moduly'],
    ['czy coś się nie zgadza?', 'anomalie'],
    ['ile będę mieć pieniędzy za miesiąc?', 'prognoza_gotowki'],
    ['czy możesz sprawdzić w KRD podwykonawcę TECTOR', 'sprawdz_kontrahenta'],
    ['cofnij ostatnie', 'dziennik'],
    ['Jak mogę płacić mniej podatków?', 'jak_placic_mniej'],
    ['jak obniżyć ZUS?', 'jak_placic_mniej'],
    ['co jeszcze mogę wrzucić w koszty?', 'jak_placic_mniej'],
    ['czy księgować więcej paragonów', 'jak_placic_mniej'],
    ['zapamiętaj, że wolę kwoty brutto', 'pamiec'],
    ['fajnie by było mieć ciemne wykresy', 'zapisz_sugestie'],
  ])('„%s” ma od razu %s', (q, name) => {
    expect(groupedTools(ALL, q).activeTools).toContain(name)
  })

  it('„tak” po propozycji MiSKi widzi grupę z poprzedniej wiadomości', () => {
    expect(groupsFor('tak', [ai('Czy mam dodać spotkanie do kalendarza?')])).toContain('kalendarz')
  })

  it('zestaw narzędzi nie maleje w trakcie rozmowy (inaczej cache promptu przepada)', () => {
    const h = [me('Dodaj spotkanie do kalendarza'), ai('Dodane.'), me('ile wydaliśmy na paliwo'), ai('1200 zł')]
    const now = groupedTools(ALL, 'a w kwietniu', h).activeTools
    expect(now).toEqual(groupedTools(ALL, 'ile wydaliśmy na paliwo', h.slice(0, 2)).activeTools)
    expect(now).toContain('dodaj_spotkanie')
  })

  it('model sam włącza grupę; dostaje na to dodatkowy krok', async () => {
    const t = groupedTools(ALL, 'ile wydaliśmy na paliwo')
    expect(t.prepareStep().activeTools).not.toContain('delegacje')
    expect(t.stopWhen({ steps: Array(4) })).toBe(true)
    const run = t.tools[MORE_TOOLS].execute as (i: unknown, o: unknown) => Promise<{ ok: boolean }>
    expect((await run({ grupy: ['zmyslona'] }, {})).ok).toBe(false)
    expect((await run({ grupy: ['kadry'] }, {})).ok).toBe(true)
    expect(t.prepareStep().activeTools).toContain('delegacje')
    expect(t.stopWhen({ steps: Array(4) })).toBe(false)
    expect(t.stopWhen({ steps: Array(5) })).toBe(true)
  })

  it('grupa bez uprawnień osoby nie istnieje (nic nie dochodzi ponad zbudowane narzędzia)', async () => {
    const t = groupedTools(fake(['suma_zakupow', 'przypomnienie']), 'deleguj Jana i przypomnij mi')
    expect(Object.keys(t.tools)).toEqual(['suma_zakupow', MORE_TOOLS, 'przypomnienie'])
    expect(t.tools[MORE_TOOLS].description).not.toContain('kadry')
    expect(Object.keys(groupedTools(fake(['suma_zakupow']), 'x').tools)).toEqual(['suma_zakupow'])
  })
})
