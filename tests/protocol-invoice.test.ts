import { describe, it, expect } from 'vitest'
import {
  formatDraftForWhatsApp,
  nameScore,
  normContract,
  parseProtocolReply,
  protocolDateIssue,
  PROTOCOL_DATE_WARNING,
  projectNameFromProtocol,
  splitAddress,
  vatRateFromAmounts,
  type DraftSummary,
} from '@/lib/invoicing/protocol-core'
import { toProtocolReading } from '@/lib/invoicing/protocol-ai'
import { looksLikeProtocolHint } from '@/lib/whatsapp/actions/protocol'
import { invoiceNumberFromText } from '@/lib/invoicing/protocol-draft'
import { normalizeText } from '@/lib/whatsapp/router'

describe('faktura z protokołu – dopasowanie nabywcy i budowy', () => {
  it('rozpoznaje nabywcę z protokołu po nazwie z historii KSeF', () => {
    expect(nameScore('Przykład Usługi Budowlane Jan Kowalski', '"Przykład" Usługi Budowlane Jan Kowalski')).toBe(1)
    expect(nameScore('PRZYKŁAD', '"Przykład" Usługi Budowlane Jan Kowalski')).toBe(1)
    expect(nameScore('Przykład Usługi Budowlane', 'Budimex SA')).toBe(0)
  })
  it('dopasowuje budowę do projektu', () => {
    expect(nameScore('Budowa Central Park', 'Central Park')).toBe(1)
    expect(nameScore('Central Park', 'Leśna')).toBe(0)
  })
  it('porównuje numery umów bez słowa „umowa” i separatorów', () => {
    expect(normContract('Umowa nr: 07/12/2025')).toBe(normContract('07/12/2025'))
  })
})

describe('stawka VAT z historii', () => {
  it('liczy stawkę z kwot', () => {
    expect(vatRateFromAmounts(27000, 1890)).toBe(7)
    expect(vatRateFromAmounts(1000, 200)).toBe(20)
    expect(vatRateFromAmounts(1000, 230)).toBeNull()
    expect(vatRateFromAmounts(0, 0)).toBeNull()
    expect(vatRateFromAmounts(1000, 111)).toBeNull()
  })
})

describe('odczyt protokołu', () => {
  it('porządkuje pozycje i sumę (protokół Przykład)', () => {
    const r = toProtocolReading(
      {
        is_protocol: true,
        buyer_name: 'Przykład Usługi Budowlane Jan Kowalski',
        buyer_nip: '7712600740', // nasz NIP – nie może zostać nabywcą
        buyer_address: null,
        contract_number: '07/12/2025',
        site: 'Central Park',
        site_address: null,
        protocol_date: '2026-11-19',
        period_from: '2026-10-02',
        period_to: '2026-11-19',
        items: [
          {
            name: 'Wykonanie prac wykończeniowych na kond. -1, -2',
            unit: 'kpl',
            quantity: null,
            unit_price: null,
            net: 42650,
          },
        ],
        net_total: 42650,
        vat_rate: null,
        confidence: 0.9,
        note: null,
      },
      '7712600740',
    )
    expect(r.buyer_nip).toBeNull()
    expect(r.items).toEqual([
      {
        name: 'Wykonanie prac wykończeniowych na kond. -1, -2',
        unit: 'kpl',
        quantity: 1,
        unit_price: 42650,
        net: 42650,
      },
    ])
    expect(r.net_total).toBe(42650)
  })
  it('liczy cenę jednostkową z ilości i wartości', () => {
    const r = toProtocolReading({
      is_protocol: true,
      items: [
        { name: 'Gładzie', unit: 'm2', quantity: 120.5, unit_price: 25, net: 3012.5 },
        { name: 'Pozycja zerowa', unit: 'kpl', quantity: 1, unit_price: 0, net: 0 },
        { name: 'Malowanie', unit: 'm2', quantity: 100, unit_price: null, net: 1500 },
      ],
      confidence: 1,
    } as Parameters<typeof toProtocolReading>[0])
    expect(r.items.map(i => [i.name, i.quantity, i.unit_price, i.net])).toEqual([
      ['Gładzie', 120.5, 25, 3012.5],
      ['Malowanie', 100, 15, 1500],
    ])
    expect(r.net_total).toBe(4512.5)
  })
})

describe('odpowiedzi na WhatsAppie', () => {
  const p = (t: string) => parseProtocolReply(normalizeText(t))
  it('TAK wystawia i wysyła do KSeF, TAK BEZ KSEF tylko wystawia', () => {
    expect(p('TAK')).toEqual({ kind: 'issue', ksef: false })
    expect(p('Tak!')).toEqual({ kind: 'issue', ksef: false })
    expect(p('wystaw')).toEqual({ kind: 'issue', ksef: false })
    // UA: KSeF тільки в PL – „ТАК” лише виставляє
    expect(p('tak bez KSeF')).toBeNull()
    expect(p('Так')).toEqual({ kind: 'issue', ksef: false })
    expect(p('ні')).toEqual({ kind: 'cancel' })
    expect(p('ПДВ 20')).toEqual({ kind: 'vat', rate: '20' })
    expect(p('термін 30 днів')).toEqual({ kind: 'due', days: 30 })
    expect(p('КОД 31 333 534')).toEqual({ kind: 'buyer_id', id: '31333534' })
  })
  it('NIE usuwa szkic', () => {
    expect(p('Nie')).toEqual({ kind: 'cancel' })
    expect(p('anuluj')).toEqual({ kind: 'cancel' })
  })
  it('poprawki stawki i terminu', () => {
    expect(p('ПДВ 14')).toEqual({ kind: 'vat', rate: '14' })
    expect(p('vat 20%')).toEqual({ kind: 'vat', rate: '20' })
    expect(p('vat 23%')).toBeNull()
    expect(p('termin 30 dni')).toEqual({ kind: 'due', days: 30 })
  })
  it('zmiana projektu', () => {
    expect(p('projekt Central Park')).toEqual({ kind: 'project', name: 'central park', create: false })
    expect(p('PROJEKT NOWY Central Park')).toEqual({ kind: 'project', name: 'central park', create: true })
    expect(p('projekt brak')).toEqual({ kind: 'project', name: null, create: false })
  })
  it('zwykłe wiadomości nie są odpowiedzią na szkic', () => {
    expect(p('tak, a ile mam VAT do zapłaty?')).toBeNull()
    expect(p('nie wiem')).toBeNull()
    expect(p('do księgowej: tak')).toBeNull()
  })
  it('dopisek przy pliku kieruje do faktury z protokołu', () => {
    // samo „faktura” zwykle oznacza fakturę kosztową – nie ruszamy
    expect(looksLikeProtocolHint(normalizeText('faktura'))).toBe(false)
    expect(looksLikeProtocolHint(normalizeText('protokół Przykład'))).toBe(true)
    expect(looksLikeProtocolHint(normalizeText('wystaw fakturę z tego'))).toBe(true)
    expect(looksLikeProtocolHint(normalizeText('faktura kosztowa za paliwo'))).toBe(false)
    expect(looksLikeProtocolHint(normalizeText(''))).toBe(false)
  })
})

describe('podsumowanie szkicu', () => {
  it('zawiera kwoty, termin, numer i instrukcję potwierdzenia', () => {
    const s: DraftSummary = {
      invoiceId: 'x',
      companyName: 'Dopieszczanie Wnętrz',
      buyerName: '"Przykład" Usługi Budowlane Jan Kowalski',
      buyerNip: '5881835539',
      items: [{ name: 'Prace wykończeniowe', unit: 'kpl', quantity: 1, unit_price: 42650, net: 42650, vat_rate: '7' }],
      net: 42650,
      vat: 3412,
      gross: 46062,
      currency: 'UAH',
      saleDate: '2026-11-19',
      dueDate: '2026-12-08',
      dueDays: 14,
      splitPayment: true,
      projectName: null,
      projectHow: null,
      projectOptions: ['Leśna'],
      nextNumber: 'FMPP/96/11/2026',
      warnings: ['Stawka VAT 7% jak na poprzednich fakturach dla tego nabywcy.'],
      link: 'https://example.test/invoices/sales/x',
    }
    const t = formatDraftForWhatsApp(s)
    expect(t).toContain('42 650,00 грн')
    expect(t).toContain('*Брутто 46 062,00 грн*')
    expect(t).toContain('ПДВ 7%')
    expect(t).toContain('19.11.2026')
    expect(t).not.toContain(' · MPP')
    expect(t).not.toContain('KSeF')
    expect(t).toContain('FMPP/96/11/2026')
    expect(t).toContain('*ТАК*')
    expect(t).toContain('*НІ*')
    expect(t).toContain('не розпізнала – ваші проєкти: Leśna')
    expect(t).toContain('*ПРОЄКТ НОВИЙ назва*')
    expect(
      formatDraftForWhatsApp({ ...s, projectName: 'Central Park', projectHow: 'за номером договору 07/12/2025' }),
    ).toContain('Проєкт: *Central Park* (розпізнано за номером договору 07/12/2025)')
  })
  it('proponuje założenie projektu z budowy z protokołu', () => {
    const s: DraftSummary = {
      invoiceId: 'x',
      companyName: 'F',
      buyerName: 'B',
      buyerNip: null,
      items: [{ name: 'Tynki', unit: 'm2', quantity: 10, unit_price: 50, net: 500, vat_rate: '7' }],
      net: 500,
      vat: 40,
      gross: 540,
      currency: 'PLN',
      saleDate: null,
      dueDate: null,
      dueDays: null,
      splitPayment: false,
      projectName: null,
      projectHow: null,
      projectOptions: ['Leśna'],
      projectSuggestion: 'Osiedle Zielone Wzgórze',
      nextNumber: null,
      warnings: [
        'Не знайшла проєкт «Osiedle Zielone Wzgórze» у списку проєктів – можна створити його одним кліком і призначити йому цей рахунок.',
      ],
      link: 'https://example.test/x',
    }
    const t = formatDraftForWhatsApp(s)
    expect(t).toContain('*ПРОЄКТ НОВИЙ Osiedle Zielone Wzgórze*')
    expect(t).not.toContain('⚠️ Не знайшла проєкт')
  })
  it('nazwa nowego projektu: budowa, potem adres, potem umowa', () => {
    expect(projectNameFromProtocol({ site: 'Budowa: „Central Park”', site_address: 'ul. Prosta 1' })).toBe(
      'Central Park',
    )
    expect(projectNameFromProtocol({ site: null, site_address: 'ul. Leśna 5, Gdańsk' })).toBe('ul. Leśna 5, Gdańsk')
    expect(projectNameFromProtocol({ site: ' ', contract_number: '07/12/2025' })).toBe('Договір 07/12/2025')
    expect(projectNameFromProtocol({})).toBeNull()
  })
  it('rozbija adres z Białej Listy', () => {
    expect(splitAddress('UL. PROSTA 1, 00-001 WARSZAWA')).toEqual({
      address: 'UL. PROSTA 1',
      postal_code: '00-001',
      city: 'WARSZAWA',
    })
  })
})

describe('protokół do wystawionej faktury', () => {
  it('wyciąga numer faktury z dopisku', () => {
    expect(invoiceNumberFromText('protokół do faktury FMPP/95/10/2026')).toBe('FMPP/95/10/2026')
    expect(invoiceNumberFromText('do faktury nr 12/11/2026.')).toBe('12/11/2026')
    expect(invoiceNumberFromText('wystaw fakturę z tego')).toBeNull()
    expect(looksLikeProtocolHint(normalizeText('do faktury FMPP/95/10/2026'))).toBe(true)
  })
})

describe('sprawdzanie daty protokołu', () => {
  const today = '2026-12-01'
  it('kilka dni wstecz jest w porządku', () => {
    expect(protocolDateIssue({ protocol_date: '2026-11-28' }, today)).toBeNull()
    expect(protocolDateIssue({ protocol_date: '2026-11-21' }, today)).toBeNull()
    expect(protocolDateIssue({ protocol_date: '2026-12-01', period_to: '2026-11-30' }, today)).toBeNull()
    expect(protocolDateIssue({}, today)).toBeNull()
  })
  it('pyta, gdy protokół jest sprzed miesiąca (pomyłka przy kopiowaniu)', () => {
    const w = protocolDateIssue({ protocol_date: '2026-10-28' }, today)!
    expect(w.startsWith(PROTOCOL_DATE_WARNING)).toBe(true)
    expect(w).toContain('28.10.2026')
    expect(w).toContain('приблизно місяць тому')
    expect(w).toContain('точно правильна')
    expect(protocolDateIssue({ protocol_date: '2026-11-15' }, today)).toContain('16 днів тому')
    expect(protocolDateIssue({ protocol_date: '2025-11-28' }, today)).toContain('приблизно 12 місяців тому')
    expect(protocolDateIssue({ protocol_date: '2026-09-28' }, today)).toContain('приблизно 2 місяці тому')
  })
  it('bez daty protokołu sprawdza koniec okresu prac', () => {
    expect(protocolDateIssue({ period_to: '2026-10-31' }, today)).toContain(
      'Період робіт в акті закінчується 31.10.2026',
    )
  })
  it('pyta o datę z przyszłości i o okres kończący się po dacie protokołu', () => {
    expect(protocolDateIssue({ protocol_date: '2026-12-28' }, today)).toContain('в майбутньому')
    expect(protocolDateIssue({ protocol_date: '2026-12-02' }, today)).toBeNull()
    expect(protocolDateIssue({ protocol_date: '2026-11-25', period_to: '2026-11-30' }, today)).toContain(
      'закінчується пізніше',
    )
  })
  it('odpowiedź DATA poprawia datę', () => {
    const p = (t: string) => parseProtocolReply(normalizeText(t), today)
    expect(p('DATA 28.11.2026')).toEqual({ kind: 'date', date: '2026-11-28' })
    expect(p('data: 2026-11-28')).toEqual({ kind: 'date', date: '2026-11-28' })
    expect(p('Data 28.11')).toEqual({ kind: 'date', date: '2026-11-28' })
    expect(p('data 28.11.26')).toEqual({ kind: 'date', date: '2026-11-28' })
    expect(p('data dzisiaj')).toEqual({ kind: 'date', date: today })
    expect(p('ДАТА 28.11.2026')).toEqual({ kind: 'date', date: '2026-11-28' })
    expect(p('дата сьогодні')).toEqual({ kind: 'date', date: today })
    expect(p('data 31.02.2026')).toBeNull()
    expect(p('data jutro')).toBeNull()
  })
  it('na WhatsAppie pytanie o datę jest na górze szkicu', () => {
    const w = protocolDateIssue({ protocol_date: '2026-10-28' }, today)!
    const s: DraftSummary = {
      invoiceId: 'x',
      companyName: 'F',
      buyerName: 'B',
      buyerNip: null,
      items: [{ name: 'Tynki', unit: 'm2', quantity: 10, unit_price: 50, net: 500, vat_rate: '7' }],
      net: 500,
      vat: 40,
      gross: 540,
      currency: 'PLN',
      saleDate: '2026-10-28',
      dueDate: null,
      dueDays: null,
      splitPayment: false,
      projectName: 'Leśna',
      projectHow: null,
      projectOptions: [],
      nextNumber: null,
      warnings: [w, 'Stawka VAT 7% jak na poprzednich fakturach dla tego nabywcy.'],
      link: 'https://example.test/x',
    }
    const t = formatDraftForWhatsApp(s)
    const lines = t.split('\n')
    expect(lines[1]).toContain('❓ *Перевірте дату акту*: Акт має дату 28.10.2026')
    expect(t).toContain('*ДАТА дд.мм.рррр*')
    expect(t).toContain('*ТАК* – дата правильна')
    expect(t).not.toContain('⚠️ Перевірте дату')
    expect(formatDraftForWhatsApp({ ...s, warnings: [] })).not.toContain('ДАТА дд.мм')
  })
})
