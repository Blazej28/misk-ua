import { describe, expect, it, vi } from 'vitest'
import { isPublicTaxAccount } from '@/lib/tax/import'
import { ibanCheckDigits } from '@/lib/country/pl/identifiers'
import { EMAIL_SOURCE_DOUBT, MISSING_BUYER_NIP_DOUBT, purchaseSourceDoubts } from '@/lib/documents/late-period-core'

/** Rachunek z poprawną sumą kontrolną dla podanych 24 cyfr (bank + numer). */
const nrb = (bban: string) => ibanCheckDigits('PL', bban) + bban

describe('S-01: rachunek z informacji podatkowej', () => {
  it('przyjmuje mikrorachunek podatkowy i rachunek urzędu w NBP', () => {
    expect(isPublicTaxAccount(nrb('101000712221234567890123'))).toBe(true)
    expect(isPublicTaxAccount(`PL${nrb('101012345678901234567890')}`)).toBe(true)
  })
  it('przyjmuje indywidualny rachunek składkowy ZUS', () => {
    expect(isPublicTaxAccount(nrb('600000020260123456789012'))).toBe(true)
  })
  it('odrzuca rachunek zwykłego banku i błędną sumę kontrolną', () => {
    expect(isPublicTaxAccount(nrb('102010260000042270201111'))).toBe(false)
    const good = nrb('101000712221234567890123')
    const bad = (good[0] === '9' ? '1' : String(Number(good[0]) + 1)) + good.slice(1)
    expect(isPublicTaxAccount(bad)).toBe(false)
    expect(isPublicTaxAccount(null)).toBe(false)
  })
})

describe('S-02: faktura z maila i obcy NIP nabywcy', () => {
  it('plik z maila zawsze ma wątpliwość', () => {
    expect(purchaseSourceDoubts({ fromEmail: true })).toEqual([EMAIL_SOURCE_DOUBT])
  })
  it('inny NIP nabywcy albo jego brak na fakturze to wątpliwość, ten sam nie', () => {
    expect(purchaseSourceDoubts({ buyerNip: '5260250274', companyNip: '1234563218' })).toHaveLength(1)
    expect(purchaseSourceDoubts({ buyerNip: '526-025-02-74', companyNip: '5260250274' })).toEqual([])
    expect(purchaseSourceDoubts({ buyerNip: null, companyNip: '5260250274' })).toEqual([MISSING_BUYER_NIP_DOUBT])
    for (const o of [{ kind: 'receipt' as const }, { kind: 'invoice' as const, foreign: true }])
      expect(purchaseSourceDoubts({ buyerNip: null, companyNip: '5260250274', ...o })).toEqual([])
  })
})

describe('H-06: zakres panelu biura wg uprawnień w firmie', async () => {
  const { panelRowsAllow } = await import('@/lib/auth/company-access')
  it('księgowa z domyślnymi uprawnieniami ma Kadry i Finanse', () => {
    const rows = [{ role: 'accountant', permissions: null }]
    expect(panelRowsAllow(rows, { permission: 'hr', module: 'hr' })).toBe(true)
    expect(panelRowsAllow(rows, { permission: 'finance', write: true })).toBe(true)
  })
  it('odebrane Kadry albo moduł „Brak” wyłączają firmę z zakresu', () => {
    expect(panelRowsAllow([{ role: 'accountant', permissions: ['finance'] }], { permission: 'hr', module: 'hr' })).toBe(
      false,
    )
    expect(
      panelRowsAllow([{ role: 'accountant', permissions: ['invoices', 'module:warehouse:none'] }], {
        module: 'warehouse',
      }),
    ).toBe(false)
  })
  it('„Tylko podgląd” nie zapisuje', () => {
    expect(panelRowsAllow([{ role: 'viewer', permissions: null }], { write: true })).toBe(false)
    expect(
      panelRowsAllow([{ role: 'accountant', permissions: ['invoices', 'module:warehouse:view'] }], {
        module: 'warehouse',
        write: true,
      }),
    ).toBe(false)
  })
})

describe('S2-N01 / S5-N01: zmiany w panelu obsługi programu w dzienniku', async () => {
  const { superadminActionRow } = await import('@/lib/auth/superadmin-action-log')
  const row = (role: string, pathname: string, method = 'PUT') =>
    superadminActionRow({ method, pathname, session: { uid: 'op1', role }, cookie: () => null })
  it('zmiana stawek przez osobę z obsługi trafia do dziennika', () => {
    expect(row('company_owner', '/api/billing/pricing')?.actor_id).toBe('op1')
    expect(row('accountant', '/api/obsluga/klienci/abc/pakiet', 'POST')?.path).toBe('/api/obsluga/klienci/abc/pakiet')
    expect(row('company_owner', '/api/nimda/prowizja-biur', 'PATCH')).not.toBeNull()
  })
  it('zwykłe zmiany i odczyty innych osób nie', () => {
    expect(row('company_owner', '/api/invoices')).toBeNull()
    expect(row('company_owner', '/api/billing/pricing', 'GET')).toBeNull()
  })
})

describe('B-05: nadawanie uprawnień, których się nie ma', async () => {
  const { grantError } = await import('@/lib/team-guard')
  const access = (role: string, permissions: string[] | null) =>
    ({
      user: { id: 'u1' },
      company: { id: 'c1', name: 'X', nip: null },
      membership: { id: 'm1', role, permissions },
      isSuperAdmin: false,
      canManage: true,
      chiefOnly: false,
    }) as never
  it('fakturzystka z „team” nie nada „Rachunki bankowe”', () => {
    const inv = access('invoicer', ['invoices', 'ksef', 'team'])
    expect(grantError(inv, 'invoicer', ['invoices', 'bank'])).toMatch(/które sam masz/)
    expect(grantError(inv, 'invoicer', ['invoices'])).toBeNull()
  })
  it('administrator i właściciel nadają wszystko', () => {
    expect(grantError(access('company_admin', null), 'hr', ['hr', 'bank'])).toBeNull()
  })
})

describe('H-10: historia działań wg uprawnień', async () => {
  const { hiddenHistoryTables } = await import('@/lib/activity-log/core')
  it('Administrator bez „Rachunki bankowe” nie widzi zmian w banku', () => {
    const hidden = hiddenHistoryTables(['invoices', 'documents', 'hr'])
    expect(hidden.length).toBeGreaterThan(0)
    // Odpowiedzi o firmach powiązanych mogą zdradzać drugą firmę właściciela: Administrator nie widzi ich nigdy
    expect(hiddenHistoryTables(['invoices', 'documents', 'hr', 'bank', 'finance'])).toEqual(['related_party_checks'])
  })
})

describe('S1-N02 / S1-N03 / K1-15: KSeF i faktury', async () => {
  const { invoiceEditable } = await import('@/lib/invoicing/invoice-lock')
  const { IW_BARE_YES } = await import('@/lib/invoicing/invoice-wa-texts')
  it('faktura udostępniona linkiem nie otwiera się po wysłaniu do akceptacji', () => {
    const base = { status: 'issued', ksef_status: 'not_sent', approval_status: 'pending' }
    expect(invoiceEditable(base)).toBe(true)
    expect(invoiceEditable({ ...base, share_token: 'abc' })).toBe(false)
    expect(invoiceEditable({ ...base, shared: true })).toBe(false)
  })
  it('błąd serwera KSeF (5xx) to wynik nieznany, 4xx – zwykły błąd', async () => {
    vi.resetModules()
    const { isUnknownSendOutcome } = await import('@/lib/ksef/send-invoices')
    expect(isUnknownSendOutcome({ isAxiosError: true, response: { status: 502 } })).toBe(true)
    expect(isUnknownSendOutcome({ isAxiosError: true })).toBe(true)
    expect(isUnknownSendOutcome({ isAxiosError: true, response: { status: 400 } })).toBe(false)
  })
  it('samo „ok” to krótkie potwierdzenie, „wystaw” – wyraźne', () => {
    expect(IW_BARE_YES.test('ok')).toBe(true)
    expect(IW_BARE_YES.test('wystaw')).toBe(false)
  })
})

describe('E-09: podpis umowy sprawdzany po budowie, nie po samym słowie', async () => {
  const { validSignatures, extendsSignedPdf, countSignatures } = await import('@/lib/hr/contracts/esign')
  const enc = (s: string) => new TextEncoder().encode(s)
  const fakePdf = '%PDF-1.7\n<</Type /Sig /ByteRange [0 10 20 30]>>'
  it('atrapa z samym /ByteRange nie liczy się jako podpis', () => {
    expect(countSignatures(enc(fakePdf)).count).toBe(1)
    expect(validSignatures(enc(fakePdf)).count).toBe(0)
  })
  it('PDF z miejscem na podpis CMS w zakresie ByteRange liczy się', () => {
    const head = '%PDF-1.7\n1 0 obj<</Type /Sig /ByteRange [0 BBBBBBBBBB CCCCCCCCCC DDDDDDDDDD] /Contents '
    const sig = `<30${'82'.repeat(800)}${'0'.repeat(200)}>`
    const tail = ' >>endobj\n%%EOF\n'
    const b = head.length
    const c = b + sig.length
    const d = tail.length
    const pad = (n: number) => String(n).padStart(10, ' ')
    const pdf =
      head.replace('BBBBBBBBBB', pad(b)).replace('CCCCCCCCCC', pad(c)).replace('DDDDDDDDDD', pad(d)) + sig + tail
    expect(validSignatures(enc(pdf))).toEqual({ format: 'pdf', count: 1 })
  })
  it('XML: podpis wymaga wartości podpisu i certyfikatu', () => {
    const b64 = 'A'.repeat(200)
    const ok = `<?xml version="1.0"?><ds:Signature><ds:SignatureValue>${b64}</ds:SignatureValue><ds:X509Certificate>${b64}</ds:X509Certificate></ds:Signature>`
    expect(validSignatures(enc(ok)).count).toBe(1)
    expect(validSignatures(enc('<?xml version="1.0"?><ds:Signature><ds:SignatureValue/></ds:Signature>')).count).toBe(0)
  })
  it('plik z drugim podpisem musi zaczynać się od pliku z podpisem firmy', () => {
    expect(extendsSignedPdf(enc('%PDF-abc'), enc('%PDF-abc+podpis'))).toBe(true)
    expect(extendsSignedPdf(enc('%PDF-abc'), enc('%PDF-xyz+podpis'))).toBe(false)
  })
})

describe('S2-N02: zapis przez lib/ też wymaga write: true', () => {
  it('wystawienie faktury i import wyciągu blokują podgląd i zawieszone biuro', async () => {
    const { readFileSync } = await import('node:fs')
    for (const f of ['app/api/invoicing/invoices/[id]/issue/route.ts', 'app/api/invoicing/bank/import/route.ts'])
      expect(readFileSync(f, 'utf8'), f).toMatch(/guardCompany\([^)]*,\s*true\)/)
  })
})
