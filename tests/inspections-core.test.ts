import { describe, expect, it } from 'vitest'
import {
  cleanExtraItems,
  cleanItemState,
  cleanNoticeProposal,
  detectTemplate,
  inspectionItems,
  isInspectionCommand,
  itemStatus,
  monthsIn,
  normText,
  parsePeriod,
  uniqueName,
  zipSafe,
  SOURCE_KEYS,
} from '@/lib/inspections/core'
import { COMMAND_WORDS, ITEMS, PERIOD_WORDS, TEMPLATES } from '@/lib/inspections/texts'

const TODAY = '2026-12-14'
const pp = (t: string) => parsePeriod(t, TODAY, PERIOD_WORDS)

describe('kontrola z urzędu – pozycje', () => {
  it('każdy szablon ma znane pozycje i są oświadczenia', () => {
    for (const t of TEMPLATES) {
      for (const k of t.items) expect(ITEMS[k], `${t.key}: ${k}`).toBeTruthy()
      // eksport danych firmy to kopia bez kontroli – bez oświadczeń dla urzędu
      if (t.key !== 'eksport_danych') expect(t.items.some(k => ITEMS[k].statement)).toBe(true)
    }
  })
  it('eksport danych firmy obejmuje wszystkie źródła programu i nie przejmuje pism o kontroli', () => {
    const t = TEMPLATES.find(x => x.key === 'eksport_danych')!
    const sources = new Set(t.items.flatMap(k => ITEMS[k].sources ?? []))
    for (const k of SOURCE_KEYS) expect(sources.has(k), k).toBe(true)
    expect(t.items.some(k => ITEMS[k].statement)).toBe(false)
    expect(detectTemplate(normText('Zawiadomienie o kontroli podatkowej, eksport towarów'), TEMPLATES)?.key).not.toBe(
      'eksport_danych',
    )
  })
  it('status pozycji', () => {
    expect(itemStatus(undefined, 3)).toBe('ok')
    expect(itemStatus(undefined, 0)).toBe('missing')
    expect(itemStatus({ requested_at: '2026-12-14T10:00:00Z' }, 0)).toBe('requested')
    expect(itemStatus({ na: true }, 5)).toBe('na')
  })
  it('stan z żądania', () => {
    expect(cleanItemState({ na: true, docs: ['x', '4c6a4b62-8a3f-4b65-9c36-1d1a3f0f2b11'], note: ' n ' })).toEqual({
      na: true,
      docs: ['4c6a4b62-8a3f-4b65-9c36-1d1a3f0f2b11'],
      note: 'n',
    })
  })
  it('pozycje z pisma bez dubli', () => {
    const tpl = TEMPLATES.find(t => t.key === 'esv')
    const labels = inspectionItems(tpl, ITEMS, []).map(i => i.label)
    const extra = cleanExtraItems(
      [{ label: ITEMS.payroll.label }, { label: 'Rejestr delegacji' }, { label: 'rejestr  delegacji' }],
      labels,
    )
    expect(extra).toEqual([{ key: 'x1', label: 'Rejestr delegacji', statement: false }])
    expect(inspectionItems(tpl, ITEMS, extra).at(-1)?.label).toBe('Rejestr delegacji')
  })
  it('odpowiedź AI', () => {
    const p = cleanNoticeProposal(
      {
        kind: 'esv',
        period_from: '2025-06-30',
        period_to: '2025-01-01',
        items: ['payroll', 'nope'],
        extra: [],
        deadline: 'x',
      },
      TEMPLATES,
      ITEMS,
      'dps_doc',
    )
    expect(p).toMatchObject({ kind: 'esv', from: '2025-01-01', to: '2025-06-30', items: ['payroll'], deadline: null })
    expect(cleanNoticeProposal({ kind: '??' }, TEMPLATES, ITEMS, 'dps_doc').kind).toBe('dps_doc')
  })
  it('miesiące okresu', () => {
    expect(monthsIn('2025-11-15', '2026-02-01')).toEqual(['2025-11', '2025-12', '2026-01', '2026-02'])
  })
  it('nazwy w paczce', () => {
    expect(zipSafe('FV/1/2026: "A"?')).toBe('FV_1_2026_ _A_')
    const used = new Set<string>()
    expect(uniqueName('a.pdf', used)).toBe('a.pdf')
    expect(uniqueName('a.pdf', used)).toBe('a (2).pdf')
  })
})

describe('перевірка – період із тексту', () => {
  it('pełne daty', () => {
    expect(pp('od 01.01.2025 do 31.12.2025')).toEqual({ from: '2025-01-01', to: '2025-12-31' })
    expect(pp('за період 2025-03-01 – 2025-06-30')).toEqual({ from: '2025-03-01', to: '2025-06-30' })
  })
  it('cały rok', () => {
    expect(pp('буде перевірка ПДВ за 2025 рік')).toEqual({ from: '2025-01-01', to: '2025-12-31' })
    expect(pp('перевірка за 2023-2024 роки')).toEqual({ from: '2023-01-01', to: '2024-12-31' })
  })
  it('miesiące z rokiem', () => {
    expect(pp('підготуй документи з 01.2025 до 06.2025')).toEqual({ from: '2025-01-01', to: '2025-06-30' })
    expect(pp('з січня по червень 2025')).toEqual({ from: '2025-01-01', to: '2025-06-30' })
    expect(pp('за березень 2025')).toEqual({ from: '2025-03-01', to: '2025-03-31' })
  })
  it('kwartał', () => {
    expect(pp('за 2 квартал 2025')).toEqual({ from: '2025-04-01', to: '2025-06-30' })
  })
  it('bez roku = ostatnie takie miesiące przed dziś', () => {
    expect(pp('з січня до березня')).toEqual({ from: '2026-01-01', to: '2026-03-31' })
  })
  it('kwota to nie rok, „majątek” to nie maj, lista to nie listopad', () => {
    expect(pp('відшкодування ПДВ 2000 грн')).toBeNull()
    expect(pp('травма на виробництві')).toBeNull()
  })
  it('brak okresu', () => {
    expect(pp('у мене перевірка ЄСВ')).toBeNull()
  })
})

describe('перевірка – розпізнавання', () => {
  it('rodzaj z tekstu', () => {
    expect(detectTemplate('у мене перевірка ЄСВ', TEMPLATES)?.key).toBe('esv')
    expect(detectTemplate('Повідомлення про проведення документальної планової перевірки', TEMPLATES)?.key).toBe(
      'dps_doc',
    )
    expect(detectTemplate('перевірка щодо бюджетного відшкодування ПДВ', TEMPLATES)?.key).toBe('dps_pdv')
    expect(detectTemplate('Держпраці – інспекційне відвідування', TEMPLATES)?.key).toBe('dpp')
    expect(detectTemplate('підготуй документи', TEMPLATES)).toBeNull()
  })
  it('polecenie dla MiSKI', () => {
    expect(isInspectionCommand('у мене перевірка ЄСВ, підготуй документи з 01.2025 до 06.2025', COMMAND_WORDS)).toBe(
      true,
    )
    expect(isInspectionCommand('буде податкова перевірка за 2025', COMMAND_WORDS)).toBe(true)
    expect(isInspectionCommand('скільки ПДВ сплатити', COMMAND_WORDS)).toBe(false)
    expect(isInspectionCommand('перевірка нумерації рахунків', COMMAND_WORDS)).toBe(false)
  })
})

describe('перевірка – пункти', () => {
  it('każdy szablon ma znane pozycje i są oświadczenia', () => {
    for (const t of TEMPLATES) {
      for (const k of t.items) expect(ITEMS[k], `${t.key}: ${k}`).toBeTruthy()
      // kopia danych firmy nie jest kontrolą, więc nie ma oświadczeń
      if (t.key !== 'eksport_danych') expect(t.items.some(k => ITEMS[k].statement)).toBe(true)
    }
  })
  it('status pozycji', () => {
    expect(itemStatus(undefined, 3)).toBe('ok')
    expect(itemStatus(undefined, 0)).toBe('missing')
    expect(itemStatus({ requested_at: '2026-12-14T10:00:00Z' }, 0)).toBe('requested')
    expect(itemStatus({ na: true }, 5)).toBe('na')
  })
  it('stan z żądania', () => {
    expect(cleanItemState({ na: true, docs: ['x', '4c6a4b62-8a3f-4b65-9c36-1d1a3f0f2b11'], note: ' n ' })).toEqual({
      na: true,
      docs: ['4c6a4b62-8a3f-4b65-9c36-1d1a3f0f2b11'],
      note: 'n',
    })
  })
  it('pozycje z pisma bez dubli', () => {
    const tpl = TEMPLATES.find(t => t.key === 'esv')
    const labels = inspectionItems(tpl, ITEMS, []).map(i => i.label)
    const extra = cleanExtraItems(
      [
        { label: 'Відомості нарахування та виплати зарплати' },
        { label: 'Накази про відрядження' },
        { label: 'накази  про відрядження' },
      ],
      labels,
    )
    expect(extra).toEqual([{ key: 'x1', label: 'Накази про відрядження', statement: false }])
    expect(inspectionItems(tpl, ITEMS, extra).at(-1)?.label).toBe('Накази про відрядження')
  })
  it('odpowiedź AI', () => {
    const p = cleanNoticeProposal(
      {
        kind: 'esv',
        period_from: '2025-06-30',
        period_to: '2025-01-01',
        items: ['payroll', 'nope'],
        extra: [],
        deadline: 'x',
      },
      TEMPLATES,
      ITEMS,
      'dps_doc',
    )
    expect(p).toMatchObject({ kind: 'esv', from: '2025-01-01', to: '2025-06-30', items: ['payroll'], deadline: null })
    expect(cleanNoticeProposal({ kind: '??' }, TEMPLATES, ITEMS, 'dps_doc').kind).toBe('dps_doc')
  })
  it('miesiące okresu', () => {
    expect(monthsIn('2025-11-15', '2026-02-01')).toEqual(['2025-11', '2025-12', '2026-01', '2026-02'])
  })
  it('nazwy w paczce', () => {
    expect(zipSafe('FV/1/2026: "A"?')).toBe('FV_1_2026_ _A_')
    const used = new Set<string>()
    expect(uniqueName('a.pdf', used)).toBe('a.pdf')
    expect(uniqueName('a.pdf', used)).toBe('a (2).pdf')
  })
})
