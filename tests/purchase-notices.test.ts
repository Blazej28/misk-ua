import { describe, expect, it } from 'vitest'
import { normalizeText } from '@/lib/whatsapp/router'
import {
  evaluatePair,
  itemMatches,
  parseNoticeAnswer,
  planMatches,
  planSplit,
  sanitizeDraft,
  sellerMatches,
} from '@/lib/purchases/notice-core'
import { isPurchaseNoticeText, spokenAmounts } from '@/lib/whatsapp/actions/purchase-notice'
import { detectVoiceIntent, isWriteIntent } from '@/lib/voice/voice-core'
import { VOICE_LOCALE } from '@/lib/voice/voice-locale'

const n = (t: string) => normalizeText(t)

describe('розпізнавання повідомлення про закупівлю (UA)', () => {
  it('голосове після виходу з магазину', () => {
    const t = n("Був в Епіцентрі, покупки на 3 684,90 грн на об'єкт Коваленка, проєкт ванна")
    expect(isPurchaseNoticeText(t)).toBe(true)
    expect(spokenAmounts({ normalized: t })).toEqual([3684.9])
    const t2 = n("Щойно купив у Новій Лінії матеріали на 3684 грн 90 копійок для об'єкта Коваленка.")
    expect(isPurchaseNoticeText(t2)).toBe(true)
    expect(spokenAmounts({ normalized: t2 })).toEqual([3684.9])
    expect(isPurchaseNoticeText(n('був в Епіцентрі по дюбелі'))).toBe(false)
  })
  it('питання і витрата проєкту – не повідомлення', () => {
    expect(isPurchaseNoticeText(n('Скільки я витратив в Епіцентрі? 300 грн?'))).toBe(false)
    expect(isPurchaseNoticeText(n('Додай витрату 450 грн до проєкту Ремонт за фарбу'))).toBe(false)
  })
  it('голосове із сумою потребує підтвердження', () => {
    const t = n('Був в Епіцентрі, покупки на 3 684,90 грн')
    const intent = detectVoiceIntent(t, VOICE_LOCALE, {
      accountant: false,
      invoice: false,
      tax: false,
      purchaseNotice: isPurchaseNoticeText(t),
    })
    expect(intent).toBe('purchase_notice')
    expect(isWriteIntent(intent)).toBe(true)
  })
})

describe('sprzedawca i pozycje', () => {
  it('odmiana nazwy sklepu', () => {
    expect(sellerMatches('Bricomanie', 'BRICOMAN POLSKA SP. Z O.O.')).toBe(true)
    expect(sellerMatches('Castoramie', 'Castorama Polska Sp. z o.o.')).toBe(true)
    expect(sellerMatches('Leroy Merlin', 'LEROY MERLIN POLSKA SP Z O O')).toBe(true)
    expect(sellerMatches('Епіцентрі', 'ТОВ «Епіцентр К»')).toBe(true)
    expect(sellerMatches('Hornbachu', 'HORNBACH Baumarkt SK spol. s r.o.')).toBe(true)
    expect(sellerMatches('Bricoman', 'PSB Mrówka')).toBe(false)
    expect(sellerMatches('OBI', 'OBIEKT Sp. z o.o.')).toBe(false)
  })
  it('rzecz z zapowiedzi w pozycji faktury', () => {
    expect(itemMatches('kołki', 'KOŁEK ROZPOROWY 8X40 OP. 100 SZT')).toBe(true)
    expect(itemMatches('дюбелі', 'Дюбель розпірний 8х40, 100 шт')).toBe(true)
    expect(itemMatches('kołki', 'Wkręty do drewna 4x40')).toBe(false)
  })
})

const notice = (o: Partial<{ id: string; seller: string; gross: number; date: string }> = {}) => ({
  id: o.id ?? 'n1',
  seller: o.seller ?? 'Bricoman',
  gross_amount: o.gross ?? 368.49,
  currency: 'PLN',
  purchase_date: o.date ?? '2026-12-11',
})
const invoice = (o: Partial<{ id: string; seller: string; gross: number; date: string }> = {}) => ({
  id: o.id ?? 'i1',
  seller_name: o.seller ?? 'BRICOMAN POLSKA SP. Z O.O.',
  gross_amount: o.gross ?? 368.49,
  currency: 'PLN',
  issue_date: o.date ?? '2026-12-11',
})

describe('dopasowanie zapowiedzi do faktury', () => {
  it('sprzedawca + kwota co do grosza + data → pewne', () => {
    expect(planMatches([notice()], [invoice()], 'PLN')).toEqual([
      { noticeId: 'n1', invoiceId: 'i1', kind: 'sure', doubts: [] },
    ])
  })
  it('faktura z KSeF kilka dni później nadal pewna, po tygodniu już podpowiedź', () => {
    expect(evaluatePair(notice(), invoice({ date: '2026-12-14' }), 'PLN').sure).toBe(true)
    const late = evaluatePair(notice(), invoice({ date: '2026-12-20' }), 'PLN')
    expect(late.sure).toBe(false)
    expect(late.likely).toBe(true)
    expect(late.doubts).toContain('date')
  })
  it('kwota różni się o grosze → podpowiedź', () => {
    const m = planMatches([notice()], [invoice({ gross: 368.5 })], 'PLN')
    expect(m[0].kind).toBe('suggest')
    expect(m[0].doubts).toContain('amount')
  })
  it('dwie zapowiedzi z tą samą kwotą → tylko podpowiedź', () => {
    const m = planMatches([notice(), notice({ id: 'n2' })], [invoice()], 'PLN')
    expect(m).toHaveLength(1)
    expect(m[0].kind).toBe('suggest')
    expect(m[0].doubts).toContain('many')
  })
  it('inna kwota i inny sklep → nic', () => {
    expect(planMatches([notice()], [invoice({ seller: 'Orlen', gross: 250 })], 'PLN')).toEqual([])
  })
  it('odrzucona faktura nie wraca', () => {
    expect(planMatches([{ ...notice(), rejected_invoice_ids: ['i1'] }], [invoice()], 'PLN')).toEqual([])
  })
})

describe('podział pozycji na inny projekt', () => {
  const lines = [
    { line_no: 1, name: 'Klej do płytek 25 kg', gross_amount: 180.5 },
    { line_no: 2, name: 'KOŁEK ROZPOROWY 8X40 OP. 100', gross_amount: 94.99 },
    { line_no: 3, name: 'Fuga szara', gross_amount: 93 },
  ]
  it('kołki ok. 95 zł na budowę Nowaka, reszta na Kowalskiego', () => {
    const p = planSplit(
      lines,
      [{ item: 'kołki', amount: 95, project_id: 'nowak', project_text: 'budowa Nowaka' }],
      'kowalski',
    )
    expect(p.sure).toBe(true)
    expect(p.split).toBe(true)
    expect(p.projects.get(2)).toBe('nowak')
    expect(p.projects.get(1)).toBe('kowalski')
    expect(p.projects.get(3)).toBe('kowalski')
  })
  it('brak pozycji o tej nazwie → niepewne', () => {
    const p = planSplit(lines, [{ item: 'wiertła', amount: 95, project_id: 'nowak', project_text: null }], 'kowalski')
    expect(p.sure).toBe(false)
  })
  it('bez podziału – jeden projekt', () => {
    const p = planSplit(lines, [], 'kowalski')
    expect(p.split).toBe(false)
    expect(p.sure).toBe(true)
  })
})

describe('odpowiedź AI', () => {
  it('tylko projekty firmy, kwota z wypowiedzi', () => {
    const d = parseNoticeAnswer(
      '{"seller":"Bricoman","gross":368.49,"date":"2026-12-11","project":"p1","project_text":"Kowalski","splits":[{"item":"kołki","amount":95,"project":"obcy","project_text":"Nowak"}]}',
      new Set(['p1']),
      '2026-12-11',
    )!
    expect(d.project_id).toBe('p1')
    expect(d.splits[0].project_id).toBeNull()
    expect(sanitizeDraft({ ...d, gross: 999 }, [368.49, 95]).gross).toBe(368.49)
  })
  it('data z przyszłości → dzisiaj', () => {
    expect(
      parseNoticeAnswer('{"seller":"X","gross":10,"date":"2027-01-01","splits":[]}', new Set(), '2026-12-11')!.date,
    ).toBe('2026-12-11')
  })
})
