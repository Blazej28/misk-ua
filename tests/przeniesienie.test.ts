import { describe, expect, it } from 'vitest'
import {
  itemState,
  itemsFor,
  isDone,
  nextQuestions,
  progress,
  requestText,
  ITEM_BY_KEY,
  type ItemState,
  type MigrationProfile,
} from '@/lib/przeniesienie/checklist'
import { IS_UA } from '@/lib/country'
import { fileTaxpayerNip, recognizeFile } from '@/lib/przeniesienie/recognize'
import { parseAiAnswer } from '@/lib/przeniesienie/ai'

const jdg: MigrationProfile = {
  known: true,
  jdg: true,
  kpir: true,
  ryczalt: false,
  pelna: false,
  cit: false,
  pit: true,
  vat: true,
}
const zoo: MigrationProfile = {
  known: true,
  jdg: false,
  kpir: false,
  ryczalt: false,
  pelna: true,
  cit: true,
  pit: false,
  vat: true,
}

describe('Panel Bomba – checklista', () => {
  it('ФОП: ЄСВ, PIT, KPiR, remanent; bez ZOiS i sprawozdania', () => {
    const keys = itemsFor(jdg).map(i => i.key)
    expect(keys).toEqual(
      expect.arrayContaining([
        'dane_jdg',
        'zus_ulgi',
        'pit_rok',
        'kpir',
        'remanent',
        'srodki_trwale',
        'polisy',
        'umowy_stale',
      ]),
    )
    expect(keys).not.toContain('zois_bo')
    expect(keys).not.toContain('sprawozdanie')
    expect(keys).not.toContain('cit_rok')
  })
  it('spółka (księgi rachunkowe): ZOiS jako BO, sprawozdanie, plan kont, CIT; bez KPiR i ZUS właściciela', () => {
    const keys = itemsFor(zoo).map(i => i.key)
    expect(keys).toEqual(expect.arrayContaining(['zois_bo', 'sprawozdanie', 'plan_kont', 'cit_rok', 'dane_spolki']))
    expect(keys).not.toContain('kpir')
    expect(keys).not.toContain('zus_ulgi')
  })
  it('ryczałt bez remanentu', () => {
    expect(itemsFor({ ...jdg, ryczalt: true }).map(i => i.key)).not.toContain('remanent')
  })
  it('wgrany plik daje „mam”, ręczne „nie dotyczy” zostaje', () => {
    expect(itemState('kpir', undefined, 2).status).toBe('have')
    expect(itemState('kpir', { status: 'na' }, 2).status).toBe('na')
    expect(itemState('kpir', { status: 'zły' }, 0).status).toBe('todo')
  })
  it('sprawozdanie robi stara księgowa = zamknięte; postęp i pytania', () => {
    const items = itemsFor(zoo)
    const states: Record<string, ItemState> = {}
    for (const i of items) states[i.key] = itemState(i.key, undefined, 0)
    states.sprawozdanie = itemState('sprawozdanie', { status: 'asked', who: 'old_office' }, 0)
    expect(isDone(ITEM_BY_KEY.sprawozdanie, states.sprawozdanie)).toBe(true)
    expect(progress(items, states).done).toBe(1)
    expect(nextQuestions(items, states, 2).map(i => i.key)).toEqual(['protokol', 'pelnomocnictwa'])
    states.plan_kont = itemState('plan_kont', { status: 'asked' }, 0)
    const t = requestText(items, states, 'ТОВ Тест')
    expect(t).toContain('ТОВ Тест')
    expect(t).toContain('план рахунків')
  })
})

describe('Panel Bomba – rozpoznawanie plików', () => {
  it('звітність ДПС за кодом форми', () => {
    const xml = (doc: string, sub: string) =>
      recognizeFile({
        name: 'plik.xml',
        head: `<?xml version="1.0"?><DECLAR><DECLARHEAD><TIN>12345678</TIN><C_DOC>${doc}</C_DOC><C_DOC_SUB>${sub}</C_DOC_SUB>`,
      }).itemKey
    expect(xml('J02', '001')).toBe('jpk_v7')
    expect(xml('J12', '010')).toBe('jpk_v7')
    expect(xml('F05', '001')).toBe('listy_plac')
    expect(xml('J01', '001')).toBe('cit_rok')
    expect(xml('F01', '033')).toBe('pit_rok')
    expect(fileTaxpayerNip('<DECLAR><DECLARHEAD><TIN>12345678</TIN>')).toBe('12345678')
    expect(fileTaxpayerNip('<Invoice><TIN>12345678</TIN>')).toBeNull()
  })
  it('wyciąg MT940 po treści', () => {
    const r = recognizeFile({
      name: 'export.txt',
      head: ':20:STARTUMS\n:25:/PL61109010140000071219812874\n:28C:00001\n:60F:C261201PLN1000,00\n',
    })
    expect(r.itemKey).toBe('bank')
  })
  it('tabele po nagłówkach', () => {
    expect(
      recognizeFile({ name: 'dane.csv', head: 'Konto;Nazwa konta;BO Wn;BO Ma;Obroty Wn;Obroty Ma;Saldo Wn;Saldo Ma' })
        .itemKey,
    ).toBe('zois_bo')
    expect(recognizeFile({ name: 'dane.csv', head: 'Nazwa;NIP;Ulica;Kod pocztowy;Miasto' }).itemKey).toBe('kontrahenci')
    expect(recognizeFile({ name: 'dane.csv', head: 'Nr faktury;Data;Kontrahent;Netto;VAT;Brutto' }).itemKey).toBe(
      'faktury',
    )
    expect(
      recognizeFile({ name: 'st.csv', head: 'Nazwa;KŚT;Wartość początkowa;Stawka amortyzacji;Umorzenie' }).itemKey,
    ).toBe('srodki_trwale')
  })
  it('таблиці з українськими заголовками', () => {
    const t = (head: string) => recognizeFile({ name: 'dane.csv', head }).itemKey
    expect(t('Дата операції;Сума;Призначення платежу;Контрагент')).toBe('bank')
    expect(t('Рахунок;Сальдо Дт;Сальдо Кт;Оборот Дт;Оборот Кт')).toBe('zois_bo')
    expect(t('Назва;ЄДРПОУ;Адреса;Телефон')).toBe('kontrahenci')
    expect(t('Номер рахунку;Дата;Контрагент;Сума;ПДВ')).toBe('faktury')
    expect(t('ПІБ;Посада;РНОКПП')).toBe('pracownicy')
    expect(t('Назва;Первісна вартість;Знос')).toBe('srodki_trwale')
  })
  it('PDF po nazwie; nieznany PDF – niepewny (idzie do AI)', () => {
    expect(recognizeFile({ name: 'Поліс ОСЦПВ 2026.pdf' }).itemKey).toBe('polisy')
    expect(recognizeFile({ name: 'Договір оренди офісу.pdf' }).itemKey).toBe('umowy_stale')
    expect(recognizeFile({ name: 'Фінансова звітність 2025.pdf' }).itemKey).toBe('sprawozdanie')
    expect(recognizeFile({ name: 'Довіреність.pdf' }).itemKey).toBe('pelnomocnictwa')
    expect(recognizeFile({ name: 'ОСВ 31.12.2025.pdf' }).itemKey).toBe('zois_bo')
    expect(recognizeFile({ name: 'Декларація з ПДВ листопад.pdf' }).itemKey).toBe('jpk_v7')
    expect(recognizeFile({ name: 'виписка приват.pdf' }).itemKey).toBe('bank')
    const x = recognizeFile({ name: 'skan0001.pdf' })
    expect(x.itemKey).toBeNull()
    expect(x.confident).toBe(false)
  })
})

describe('Panel Bomba – odpowiedź AI', () => {
  it('przyjmuje tylko znane pozycje', () => {
    expect(parseAiAnswer('{"item":"polisy","label":"Polisa OC","confidence":0.9}')).toEqual({
      item: 'polisy',
      label: 'Polisa OC',
      confidence: 0.9,
    })
    expect(parseAiAnswer('ok {"item":"hakowanie","label":"Coś","confidence":2}')).toEqual({
      item: null,
      label: 'Coś',
      confidence: 1,
    })
    expect(parseAiAnswer('brak')).toBeNull()
  })
})

import { extractNips, invitePhoneText, smsDigits } from '@/lib/przeniesienie/client-core'
import { canInviteOwner } from '@/lib/przeniesienie/client-server'

describe('Panel Bomba – nowy klient', () => {
  it.skipIf(IS_UA)('NIP z dokumentu: najczęstszy, z pominięciem NIP-u biura', () => {
    const jpk = '<Podmiot1><NIP>5260250274</NIP></Podmiot1><Faktura><P_5B>7740001454</P_5B></Faktura>'
    expect(extractNips(jpk)[0]).toBe('5260250274')
    expect(extractNips(jpk, ['5260250274'])).toEqual(['7740001454'])
    expect(extractNips('NIP: 526-025-02-74, tel. 600 100 200')).toEqual(['5260250274'])
  })
  it.skipIf(IS_UA)('telefon do zaproszenia', () => {
    expect(smsDigits('600 100 200')).toBe('48600100200')
    expect(smsDigits('+48 600-100-200')).toBe('48600100200')
    expect(smsDigits('12')).toBeNull()
  })
  it('zaproszenie na WhatsApp: link, firma i osoba, polskie znaki zostają', () => {
    const t = invitePhoneText({ person: 'Łucja Żak', company: 'Pączek sp. z o.o.', link: 'https://x/y' })
    expect(t).toContain('Łucja Żak')
    expect(t).toContain('Pączek sp. z o.o.')
    expect(t).toContain('https://x/y')
  })
  it('kto zaprasza właściciela', () => {
    expect(canInviteOwner('accountant', ['accountant'], false)).toBe(true)
    expect(canInviteOwner('company_owner', ['company_owner', 'accountant'], false)).toBe(true)
    expect(canInviteOwner('invoicer', ['invoicer'], false)).toBe(false)
    expect(canInviteOwner(null, [], true)).toBe(true)
  })
})
