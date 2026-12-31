import { describe, it, expect, vi } from 'vitest'

vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => ({}) }))
vi.mock('@vercel/blob', () => ({ put: vi.fn() }))
vi.mock('ai', () => ({ generateText: vi.fn() }))

import {
  normalizeText,
  registerWhatsAppAction,
  routeWhatsApp,
  registeredActions,
  type WaContext,
} from '@/lib/whatsapp/router'
import { documentTypeFor } from '@/lib/documents/ingest'
import { stripMessagePrefix } from '@/lib/whatsapp/actions/message'
import { ensureWhatsAppActions } from '@/lib/whatsapp/actions'

const ctx = (text: string, extra: Partial<WaContext> = {}): WaContext => ({
  text,
  normalized: normalizeText(text),
  media: [],
  phone: '+48600123456',
  messageId: null,
  user: { id: 'u1', name: 'Jan', email: 'j@x.pl' },
  company: { id: 'c1', name: 'Firma', nip: null },
  role: 'company_owner',
  permissions: ['documents', 'finance'],
  companies: [{ id: 'c1', name: 'Firma' }],
  ...extra,
})

describe('normalizeText', () => {
  it('usuwa polskie znaki i nadmiarowe spacje', () => {
    expect(normalizeText('  Do Księgowej:   Łódź  ')).toBe('do ksiegowej: lodz')
  })
})

describe('wiadomość do księgowej', () => {
  it('wycina prefiks z oryginalnego tekstu', () => {
    const t = 'Do księgowej: czy mogę odliczyć laptop?'
    expect(stripMessagePrefix(t, normalizeText(t))).toBe('czy mogę odliczyć laptop?')
    expect(stripMessagePrefix('ile VAT?', 'ile vat?')).toBeNull()
  })
})

describe('rodzaj dokumentu', () => {
  it('faktura: koszt albo sprzedaż wg roli firmy', () => {
    expect(documentTypeFor({ kind: 'invoice', companyRole: 'buyer' }, '')).toBe('cost_invoice')
    expect(documentTypeFor({ kind: 'invoice', companyRole: 'seller' }, '')).toBe('sales_invoice')
    expect(documentTypeFor({ kind: 'policy', companyRole: 'policyholder' }, '')).toBe('policy')
    expect(documentTypeFor(null, '')).toBe('other')
  })
  it('podpowiedź w treści wiadomości ma pierwszeństwo', () => {
    expect(documentTypeFor({ kind: 'other', companyRole: 'unclear' }, 'polisa oc auta')).toBe('policy')
    expect(documentTypeFor({ kind: 'other', companyRole: 'unclear' }, 'faktura za paliwo')).toBe('cost_invoice')
    expect(documentTypeFor({ kind: 'receipt', companyRole: 'unclear' }, 'paragon')).toBe('receipt')
  })
})

describe('router', () => {
  it('pomoc ma najwyższy priorytet, a moduł może się dopisać', async () => {
    ensureWhatsAppActions()
    expect(registeredActions().map(a => a.key)).toEqual([
      'help',
      'protocol_reply',
      'forward_file',
      'message',
      'absence',
      'purchase_notice',
      'hr_contract',
      'offer',
      'project_team',
      'project_cost',
      'project_diary',
      'project_budget',
      'tax',
      'posting_scan',
      'hr_contract_scan',
      'hr_document',
      'protocol',
      'tires',
      'vehicle_history',
      'fuel',
      'document',
    ])
    const r = await routeWhatsApp(ctx('pomoc'))
    expect(r?.intent).toBe('help')

    registerWhatsAppAction({
      key: 'fuel',
      priority: 30,
      match: c => /tankowanie|paliwo/.test(c.normalized),
      handle: async () => ({ intent: 'fuel', reply: 'ok' }),
    })
    expect(registeredActions().map(a => a.key)).toEqual([
      'help',
      'protocol_reply',
      'forward_file',
      'message',
      'absence',
      'purchase_notice',
      'hr_contract',
      'offer',
      'project_team',
      'project_cost',
      'project_diary',
      'project_budget',
      'tax',
      'posting_scan',
      'hr_contract_scan',
      'hr_document',
      'protocol',
      'tires',
      'vehicle_history',
      'fuel',
      'document',
    ])
    expect((await routeWhatsApp(ctx('Tankowanie 40 l')))?.intent).toBe('fuel')
    // Pytanie o VAT trafia do modułu „tax” (nie do dopisanego „fuel”). Atrapa bazy ({}) nie ma from(), więc odczyt
    // rozliczeń pada – moduł odpowiada „spróbuj ponownie” (tax_no_data), zamiast oddać pytanie innym modułom.
    expect((await routeWhatsApp(ctx('ile mam VAT do zapłaty')))?.intent).toBe('tax_no_data')
  })
  it('plik bez uprawnień do dokumentów: odmowa bez zapisu', async () => {
    ensureWhatsAppActions()
    const r = await routeWhatsApp(
      ctx('', {
        permissions: [],
        media: [{ bytes: new Uint8Array([1]), contentType: 'image/jpeg', fileName: 'a.jpg', storedUrl: 'x' }],
      }),
    )
    expect(r?.intent).toBe('document')
    expect(r?.reply).toMatch(/права/)
    expect(r?.background).toBeUndefined()
  })
  it('błąd akcji nie psuje routingu', async () => {
    registerWhatsAppAction({
      key: 'boom',
      priority: 200,
      match: () => true,
      handle: async () => {
        throw new Error('x')
      },
    })
    expect((await routeWhatsApp(ctx('pomoc')))?.intent).toBe('help')
  })
})
