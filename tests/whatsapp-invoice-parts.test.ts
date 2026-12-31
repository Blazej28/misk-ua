import { describe, it, expect } from 'vitest'
import { normalizeText } from '@/lib/whatsapp/router'
import { invoiceIssuerCompany } from '@/lib/whatsapp/invoice-issuer'
import { isInvoiceRequest } from '@/lib/si-msk/invoice-request'
import {
  findSimilarInvoice,
  formatDraftForWhatsApp,
  nameScore,
  parseProtocolReply,
  type DraftSummary,
} from '@/lib/invoicing/protocol-core'
import { IW_KSEF, IW_T } from '@/lib/invoicing/invoice-wa-texts'
import {
  buyerIdFields,
  cleanBuyerId,
  isValidBuyerId,
  lookupBuyerRegistry,
  sendIssuedInvoice,
} from '@/lib/invoicing/invoice-wa-country'

const companies = [
  { id: 'a', name: 'ТОВ Майстри' },
  { id: 'g', name: 'Goldfish' },
  { id: 'r', name: 'ТОВ Ромашка' },
]
const issuer = (t: string) => invoiceIssuerCompany(normalizeText(t), companies, 'Іван Петренко')?.id ?? null

describe('UA – компанія-продавець із прохання', () => {
  it('прохання українською', () => {
    expect(
      isInvoiceRequest(
        normalizeText('Виставити від Goldfish рахунок для ТОВ Х за консультації, 5000 нетто, термін оплати 14 днів'),
      ),
    ).toBe(true)
  })
  it.each([
    ['Виставити від Goldfish рахунок для ТОВ Х за консультації, 5000 нетто', 'g'],
    ['вистав рахунок з Майстрів для Будімекс 1000', 'a'],
    // покупець – теж компанія користувача: продавець – після «від»
    ['Виставити від Майстрів рахунок для ТОВ Ромашка на 2000', 'a'],
  ])('%s → %s', (t, id) => expect(issuer(t)).toBe(id))
  it('покупець (компанія користувача) не стає продавцем', () => {
    expect(issuer('вистав рахунок для Ромашки на 5000')).toBeNull()
  })
})

describe('UA – код покупця', () => {
  it('ЄДРПОУ / РНОКПП як інший ідентифікатор (не польський NIP)', () => {
    expect(cleanBuyerId('31 333 534')).toBe('31333534')
    expect(isValidBuyerId('31333534')).toBe(true)
    expect(isValidBuyerId('1234567')).toBe(false)
    expect(buyerIdFields('31333534')).toEqual({ buyer_id_type: 'OTHER', buyer_nip: null, buyer_tax_id: '31333534' })
    expect(parseProtocolReply(normalizeText('ЄДРПОУ 31333534'))).toEqual({ kind: 'buyer_id', id: '31333534' })
  })
  it('без Білого списку ПДВ і без KSeF', async () => {
    expect(IW_KSEF).toBe(false)
    expect(await lookupBuyerRegistry('31333534')).toEqual({ status: 'unavailable' })
    expect(await sendIssuedInvoice('c', 'i', null)).toBe('')
    expect(parseProtocolReply('так')).toEqual({ kind: 'issue', ksef: false })
  })
})

describe('UA – можливий дубль і кирилиця', () => {
  it('за назвою (код не в колонці NIP)', () => {
    const rows = [
      {
        id: '1',
        number: 'ФВ/1/12/2026',
        status: 'issued',
        buyer_name: 'ТОВ «Ромашка»',
        buyer_nip: null,
        net_total: 5000,
        gross_total: 6150,
        issue_date: '2026-12-05',
        created_at: '2026-12-05T10:00:00Z',
      },
    ]
    expect(findSimilarInvoice(rows, { nip: null, name: 'Ромашка' }, 5000)?.id).toBe('1')
    expect(nameScore('ТОВ Ромашка', 'Ромашка')).toBe(1)
    expect(IW_T.duplicate('ФВ/1/12/2026', '05.12.2026', '6 000,00 грн')).toContain('Можливий дубль')
  })
})

describe('UA – підсумок чернетки', () => {
  const s: DraftSummary = {
    invoiceId: 'x',
    companyName: 'Goldfish',
    buyerName: 'ТОВ Ромашка',
    buyerNip: null,
    items: [{ name: 'Консультації', unit: 'посл.', quantity: 1, unit_price: 5000, net: 5000, vat_rate: '20' }],
    net: 5000,
    vat: 1150,
    gross: 6150,
    currency: 'UAH',
    saleDate: '2026-12-08',
    dueDate: '2026-12-22',
    dueDays: 14,
    splitPayment: false,
    projectName: null,
    projectHow: null,
    projectOptions: [],
    nextNumber: null,
    warnings: [],
    link: 'https://example.test/x',
  }
  it('українською, без KSeF, з проханням про код', () => {
    const t = formatDraftForWhatsApp(s, { title: IW_T.draftTitle })
    expect(t).toContain('*Чернетка рахунку* – Goldfish')
    expect(t).toContain('(14 дн.)')
    expect(t).toContain('*КОД 12345678*')
    expect(t).toContain('*ТАК*')
    expect(t).not.toMatch(/KSeF|Odpisz|Nabywca|TAK BEZ/)
  })
})
