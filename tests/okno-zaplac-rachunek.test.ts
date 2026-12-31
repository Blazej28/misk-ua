/** SEC-33: okno „Zapłać” ostrzega o rachunku spoza historii, a nieudane sprawdzenie nie wygląda jak „bez zmian”. */
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { ChaosDb } from './helpers/chaos-supabase'

let db: ChaosDb
let allowed = true
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => db }))
vi.mock('@/lib/session', () => ({ getRequestUser: async () => ({ id: 'U' }) }))
vi.mock('@/lib/auth/company-access', () => ({ canAccessCompany: async () => allowed }))

import { GET } from '@/app/api/ksef/inbox/[id]/account-check/route'
import { AccountChangeNotice, AccountNotCheckedNotice } from '@/components/invoicing/account-change-notice'

const OLD = '61109010140000071219812874'
const NEW = '27114020040000300201355387'
const xml = (acc: string) =>
  `<Faktura><Podmiot1><DaneIdentyfikacyjne><NIP>5260250995</NIP><Nazwa>Hurtownia</Nazwa></DaneIdentyfikacyjne></Podmiot1><Fa><P_2>FV/1</P_2><Platnosc><RachunekBankowy><NrRB>${acc}</NrRB></RachunekBankowy></Platnosc></Fa></Faktura>`
const check = async () => {
  const r = await GET(new NextRequest('https://x.test/api/ksef/inbox/N/account-check'), {
    params: Promise.resolve({ id: 'N' }),
  })
  return { status: r.status, body: await r.json() }
}

beforeEach(() => {
  db = new ChaosDb()
  allowed = true
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const inv = (id: string, acc: string) => ({ id, company_id: 'F', seller_nip: '5260250995', xml_content: xml(acc) })
  db.rows('ksef_imported_invoices').push(inv('N', NEW), inv('S', OLD))
  db.rows('purchase_invoice_payments').push({
    id: 'p',
    company_id: 'F',
    ksef_invoice_id: 'S',
    bank_transaction_id: 'T',
  })
  db.rows('bank_transactions').push({ id: 'T', company_id: 'F', counterparty_account: OLD })
})

describe('sprawdzenie rachunku w oknie „Zapłać”', () => {
  it('rachunek spoza historii → ostrzeżenie z końcówkami numerów', async () => {
    expect((await check()).body).toEqual({
      checked: true,
      changed: [{ account: '…0135 5387', previous: ['…1981 2874'] }],
    })
  })
  it('znany rachunek → bez ostrzeżenia', async () => {
    db.rows('ksef_imported_invoices')[0].xml_content = xml(OLD)
    expect((await check()).body).toEqual({ checked: true, changed: [] })
  })
  it('błąd odczytu historii → „nie sprawdzono”, a nie „bez zmian”', async () => {
    db.failWhen(o => o.table === 'bank_transactions')
    expect((await check()).body).toEqual({ checked: false, changed: [] })
  })
  it('bez dostępu do firmy → 403', async () => {
    allowed = false
    expect((await check()).status).toBe(403)
  })
  it('ramki mówią, co zrobić', () => {
    const html = renderToStaticMarkup(createElement(AccountChangeNotice, { account: '…1', previous: ['…2', '…3'] }))
    expect(html).toContain('Inny numer konta niż dotychczas')
    expect(html).toContain('…2, …3')
    expect(renderToStaticMarkup(createElement(AccountNotCheckedNotice))).toContain('Nie udało się sprawdzić')
  })
})
