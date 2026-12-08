import { describe, expect, it } from 'vitest'
import {
  canManage,
  canSendAs,
  contractorKey,
  decideRoute,
  estimateCost,
  eventDedupeKey,
  isContractorKey,
  manualLink,
  mergeStatus,
  normalizeCustomerPhone,
  providerStatus,
  renderTemplate,
  senderViolation,
  templateVarsUsed,
  waWindowOpen,
  type ChannelConfig,
} from '@/lib/client-comm/core'
import { isValidTwilioSignature, twilioSignature } from '@/lib/client-comm/providers'
import { CC_COUNTRY } from '@/lib/client-comm/country'
import { CC_T } from '@/lib/client-comm/texts'
import { EVENTS } from '@/lib/client-comm/core'

const reserved = { phoneNumberIds: ['111'], numbers: ['+15551713451'] }
const wa = (o: Partial<ChannelConfig> = {}): ChannelConfig => ({
  company_id: 'A',
  channel: 'whatsapp',
  mode: 'own',
  provider: 'meta',
  status: 'active',
  sender_number: '+48500100200',
  sender_name: 'Myjnia',
  provider_ref: '222',
  ...o,
})

describe('nadawca firmy – izolacja od MiSKI i innych firm', () => {
  it('blokuje nadawcę innej firmy', () => {
    expect(senderViolation('B', wa(), reserved)).toBe('wrong_company')
  })
  it('blokuje numer MiSKI (identyfikator i numer)', () => {
    expect(senderViolation('A', wa({ provider_ref: '111' }), reserved)).toBe('reserved')
    expect(senderViolation('A', wa({ provider_ref: '999', sender_number: '+1 555 171 3451' }), reserved)).toBe('reserved')
  })
  it('nieaktywny lub ręczny nadawca nie wysyła przez API', () => {
    expect(senderViolation('A', wa({ status: 'pending' }), reserved)).toBe('inactive')
    expect(senderViolation('A', wa({ mode: 'manual', provider: 'manual' }), reserved)).toBe('manual')
    expect(senderViolation('A', null, reserved)).toBe('no_sender')
  })
  it('poprawny nadawca firmy przechodzi', () => {
    expect(senderViolation('A', wa(), reserved)).toBeNull()
  })
})

describe('trasa wysyłki i okno 24 h WhatsApp', () => {
  const now = new Date('2026-12-08T12:00:00Z')
  it('okno 24 h', () => {
    expect(waWindowOpen('2026-12-08T00:00:00Z', now)).toBe(true)
    expect(waWindowOpen('2026-12-07T12:00:00Z', now)).toBe(false)
    expect(waWindowOpen(null, now)).toBe(false)
  })
  it('w oknie: tekst przez API', () => {
    expect(decideRoute({ channel: 'whatsapp', cfg: wa(), companyId: 'A', reserved, windowOpen: true })).toEqual({ kind: 'api' })
  })
  it('poza oknem: zatwierdzony szablon albo ręcznie', () => {
    expect(decideRoute({ channel: 'whatsapp', cfg: wa(), companyId: 'A', reserved, windowOpen: false, waTemplate: 'tpl' })).toEqual({ kind: 'api_template', template: 'tpl' })
    expect(decideRoute({ channel: 'whatsapp', cfg: wa(), companyId: 'A', reserved, windowOpen: false })).toEqual({ kind: 'manual', reason: 'window' })
  })
  it('cudzy nadawca = ręcznie, nigdy API', () => {
    expect(decideRoute({ channel: 'whatsapp', cfg: wa(), companyId: 'B', reserved, windowOpen: true }).kind).toBe('manual')
  })
  it('tryb ręczny i SMS', () => {
    expect(decideRoute({ channel: 'sms', cfg: wa({ channel: 'sms', mode: 'manual', provider: 'manual' }), companyId: 'A', reserved, windowOpen: false })).toEqual({ kind: 'manual', reason: 'mode' })
    expect(decideRoute({ channel: 'sms', cfg: wa({ channel: 'sms', provider: 'smsapi', provider_ref: null, sender_number: null }), companyId: 'A', reserved, windowOpen: false })).toEqual({ kind: 'api' })
    expect(decideRoute({ channel: 'email', cfg: null, companyId: 'A', reserved, windowOpen: false })).toEqual({ kind: 'api' })
  })
})

describe('szablony i dedupe', () => {
  it('wstawia zmienne i zgłasza brakujące', () => {
    const r = renderTemplate('Dzień dobry {{name}}, {{vehicle}} gotowy. {{company}}', { name: 'Jan', company: 'Myjnia' })
    expect(r.text).toBe('Dzień dobry Jan, gotowy. Myjnia')
    expect(r.missing).toEqual(['vehicle'])
  })
  it('nie rusza nieznanych zmiennych', () => {
    expect(renderTemplate('{{foo}} {{name}}', { name: 'A' }).text).toBe('{{foo}} A')
    expect(templateVarsUsed('{{name}} {{link}} {{name}}')).toEqual(['name', 'link'])
  })
  it('to samo zdarzenie = ten sam klucz, inne zlecenie = inny', () => {
    const a = eventDedupeKey({ event: 'ready_for_pickup', contractorKey: 'nip:1', refType: 'order', refLabel: 'Z/1' })
    expect(a).toBe(eventDedupeKey({ event: 'ready_for_pickup', contractorKey: 'nip:1', refType: 'order', refLabel: ' z/1 ' }))
    expect(a).not.toBe(eventDedupeKey({ event: 'ready_for_pickup', contractorKey: 'nip:1', refType: 'order', refLabel: 'Z/2' }))
    expect(a).not.toBe(eventDedupeKey({ event: 'work_started', contractorKey: 'nip:1', refType: 'order', refLabel: 'Z/1' }))
  })
  it('każde zdarzenie ma etykietę i domyślną treść', () => {
    for (const e of EVENTS) {
      expect(CC_T.events[e]).toBeTruthy()
      expect(CC_T.defaultTemplates[e]).toContain('{{')
    }
  })
})

describe('statusy', () => {
  it('nie cofa „przeczytano”', () => {
    expect(mergeStatus('read', 'delivered')).toBe('read')
    expect(mergeStatus('sent', 'delivered')).toBe('delivered')
    expect(mergeStatus('delivered', 'failed')).toBe('delivered')
    expect(mergeStatus('sent', 'failed')).toBe('failed')
  })
  it('ręczna wysyłka nigdy nie jest „dostarczona”', () => {
    expect(mergeStatus('manual_ready', 'manual_confirmed')).toBe('manual_confirmed')
    expect(providerStatus('undelivered')).toBe('failed')
    expect(providerStatus('read')).toBe('read')
  })
})

describe('uprawnienia', () => {
  it('księgowa domyślnie nie pisze do klientów firmy', () => {
    expect(canSendAs('accountant', null)).toBe(false)
    expect(canSendAs('invoicer', null)).toBe(true)
    expect(canSendAs('company_owner', [])).toBe(true)
    expect(canSendAs('accountant', ['accountant'])).toBe(true)
  })
  it('superadmin nigdy nie wysyła w imieniu firmy', () => {
    expect(canSendAs('company_owner', null, true)).toBe(false)
  })
  it('ustawienia tylko właściciel/administrator', () => {
    expect(canManage('company_admin')).toBe(true)
    expect(canManage('invoicer')).toBe(false)
  })
})

describe('telefony, linki, klucze', () => {
  it('numer krajowy dostaje kierunkowy wersji', () => {
    const local = '5'.repeat(CC_COUNTRY.phoneLocalDigits)
    expect(normalizeCustomerPhone(local)).toBe(`+${CC_COUNTRY.phoneCc}${local}`)
    expect(normalizeCustomerPhone('+48 600 100 200')).toBe('+48600100200')
    expect(normalizeCustomerPhone('0048600100200')).toBe('+48600100200')
    expect(normalizeCustomerPhone('abc')).toBeNull()
  })
  it('linki do ręcznej wysyłki', () => {
    expect(manualLink('whatsapp', '+48600100200', 'Hej ą')).toBe('https://wa.me/48600100200?text=Hej%20%C4%85')
    expect(manualLink('sms', '+48600100200', 'A B')).toBe('sms:+48600100200?&body=A%20B')
    expect(manualLink('email', 'x@y.pl', 'T', 'S')).toBe('mailto:x@y.pl?subject=S&body=T')
  })
  it('klucz kontrahenta jak na liście Kontrahenci', () => {
    expect(contractorKey({ nip: '123-456-78-90' })).toBe('nip:1234567890')
    expect(contractorKey({ name: '  Jan   Kowalski ' })).toBe('name:jan kowalski')
    expect(isContractorKey('nip:1')).toBe(true)
    expect(isContractorKey('drop table')).toBe(false)
  })
  it('koszt: ręcznie i e-mail = 0', () => {
    const p = { price_sms: 0.16, price_wa: 0.05, price_wa_template: 0.2 }
    expect(estimateCost('sms', 'manual', p)).toBe(0)
    expect(estimateCost('email', 'api', p)).toBe(0)
    expect(estimateCost('sms', 'api', p)).toBe(0.16)
    expect(estimateCost('whatsapp', 'api_template', p)).toBe(0.2)
  })
})

describe('podpis Twilio', () => {
  it('przyjmuje poprawny i odrzuca zmieniony', () => {
    const url = 'https://app.example/api/client-comm/twilio'
    const params = { Body: 'Tak', From: '+48600100200', To: '+48500100200', MessageSid: 'SM1' }
    const sig = twilioSignature('secret-token', url, params)
    expect(isValidTwilioSignature('secret-token', url, params, sig)).toBe(true)
    expect(isValidTwilioSignature('secret-token', url, { ...params, To: '+48999' }, sig)).toBe(false)
    expect(isValidTwilioSignature('other', url, params, sig)).toBe(false)
  })
})
