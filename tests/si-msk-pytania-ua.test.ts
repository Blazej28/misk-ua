import { describe, expect, it } from 'vitest'
import { findGuideSections } from '@/lib/si-msk/app-guide-sections'
import { groupsFor } from '@/lib/si-msk/tool-groups'

/** Opis aplikacji jest w większości po polsku; pytanie po ukraińsku musi trafić we właściwą sekcję i grupę narzędzi. */
describe('MiSKa: pytania po ukraińsku', () => {
  it.each([
    ['Де знайти банківські виписки?', /Wyciągi|bank/i],
    ['як зробити видаткову накладну', /Видаткова накладна/],
    ['як запросити бухгалтера', /ksi[eę]gow|Бухгалтер/i],
    ['Як виставити рахунок у валюті?', /Рахунк|Faktur/i],
  ])('%s → sekcja opisu', (q, title) => {
    expect(
      findGuideSections(q, 3)
        .map(s => s.title)
        .join('\n'),
    ).toMatch(title)
  })
  it.each([
    ['нагадай мені завтра про зустріч', 'kalendarz'],
    ['надішли рахунок клієнту на пошту', 'wysylka_i_platnosci'],
    ['відпустка Івана в липні', 'kadry'],
    ['увімкни модуль склад', 'firma'],
    ['як платити менше податків', 'podatki'],
    ['скасуй останнє, що ти зробила', 'asystentka'],
  ])('%s → grupa %s', (q, group) => {
    expect(groupsFor(q)).toContain(group)
  })
  it('„Так” zatwierdza poprzednią wiadomość MiSKi', () => {
    expect(groupsFor('Так', [{ role: 'assistant', content: 'Додати зустріч до календаря?' }])).toContain('kalendarz')
  })
})
