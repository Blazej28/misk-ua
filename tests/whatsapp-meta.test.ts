import crypto from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  fromMetaWaId,
  isAllowedMetaMediaUrl,
  isValidMetaSignature,
  parseMetaWebhook,
  toMetaRecipient,
  verifyMetaChallenge,
} from '@/lib/whatsapp/meta'

const sign = (body: string, secret: string) =>
  'sha256=' + crypto.createHmac('sha256', secret).update(body).digest('hex')

describe('Meta WhatsApp – podpis webhooka', () => {
  const body = JSON.stringify({ object: 'whatsapp_business_account', entry: [] })
  it('przyjmuje poprawny podpis', () => {
    expect(isValidMetaSignature(body, sign(body, 's3cret'), 's3cret')).toBe(true)
  })
  it('odrzuca zły sekret, zmienione body, brak nagłówka i brak sekretu', () => {
    expect(isValidMetaSignature(body, sign(body, 'inny'), 's3cret')).toBe(false)
    expect(isValidMetaSignature(body + ' ', sign(body, 's3cret'), 's3cret')).toBe(false)
    expect(isValidMetaSignature(body, null, 's3cret')).toBe(false)
    expect(isValidMetaSignature(body, sign(body, 's3cret'), '')).toBe(false)
    expect(isValidMetaSignature(body, 'sha256=zz', 's3cret')).toBe(false)
  })
})

describe('Meta WhatsApp – weryfikacja adresu', () => {
  it('zwraca challenge tylko przy zgodnym tokenie', () => {
    const ok = new URLSearchParams({ 'hub.mode': 'subscribe', 'hub.verify_token': 'abc', 'hub.challenge': '123' })
    expect(verifyMetaChallenge(ok, 'abc')).toBe('123')
    expect(verifyMetaChallenge(ok, 'xyz')).toBeNull()
    expect(verifyMetaChallenge(ok, '')).toBeNull()
  })
})

describe('Meta WhatsApp – parsowanie', () => {
  const payload = {
    object: 'whatsapp_business_account',
    entry: [
      {
        id: 'WABA',
        changes: [
          {
            field: 'messages',
            value: {
              messaging_product: 'whatsapp',
              metadata: { display_phone_number: '15551713451', phone_number_id: '1435419876328012' },
              contacts: [{ profile: { name: 'Jan' }, wa_id: '48600100200' }],
              messages: [
                { from: '48600100200', id: 'wamid.A', timestamp: '1', type: 'text', text: { body: 'ile VAT?' } },
                {
                  from: '48600100200',
                  id: 'wamid.B',
                  timestamp: '2',
                  type: 'document',
                  document: { id: '999', mime_type: 'application/pdf', filename: 'fv.pdf', caption: 'faktura' },
                },
                {
                  from: '48600100200',
                  id: 'wamid.C',
                  timestamp: '3',
                  type: 'image',
                  image: { id: '1000', mime_type: 'image/jpeg' },
                },
              ],
              statuses: [
                { id: 'wamid.OUT', status: 'delivered', recipient_id: '48600100200' },
                {
                  id: 'wamid.T',
                  status: 'sent',
                  recipient_id: '48600100200',
                  pricing: { billable: true, pricing_model: 'PMP', category: 'utility', type: 'regular' },
                },
              ],
            },
          },
        ],
      },
    ],
  }
  it('wyciąga tekst, załączniki, nadawcę i statusy', () => {
    const { messages, statuses } = parseMetaWebhook(payload)
    expect(messages).toHaveLength(3)
    expect(messages[0]).toMatchObject({
      id: 'wamid.A',
      text: 'ile VAT?',
      contactName: 'Jan',
      displayNumber: '15551713451',
      media: [],
    })
    expect(messages[1].text).toBe('faktura')
    expect(messages[1].media).toEqual([{ id: '999', mimeType: 'application/pdf', fileName: 'fv.pdf' }])
    expect(messages[2].media[0]).toMatchObject({ id: '1000', mimeType: 'image/jpeg', fileName: null })
    expect(statuses).toEqual([
      { id: 'wamid.OUT', status: 'delivered', recipient: '48600100200', errors: null, pricing: null },
      {
        id: 'wamid.T',
        status: 'sent',
        recipient: '48600100200',
        errors: null,
        pricing: { billable: true, category: 'utility', type: 'regular' },
      },
    ])
  })
  it('ignoruje obce obiekty i śmieci', () => {
    expect(parseMetaWebhook({ object: 'page' }).messages).toHaveLength(0)
    expect(parseMetaWebhook(null).messages).toHaveLength(0)
    expect(parseMetaWebhook({ object: 'whatsapp_business_account', entry: 'x' }).messages).toHaveLength(0)
  })
})

describe('Meta WhatsApp – numery i adresy', () => {
  it('przelicza formaty numerów', () => {
    expect(fromMetaWaId('48600100200')).toBe('whatsapp:+48600100200')
    expect(toMetaRecipient('whatsapp:+48 600 100 200')).toBe('48600100200')
  })
  it('token wysyła tylko do hostów Meta', () => {
    expect(isAllowedMetaMediaUrl('https://lookaside.fbsbx.com/whatsapp_business/attachments/?mid=1')).toBe(true)
    expect(isAllowedMetaMediaUrl('http://lookaside.fbsbx.com/x')).toBe(false)
    expect(isAllowedMetaMediaUrl('https://evil.com/lookaside.fbsbx.com')).toBe(false)
    expect(isAllowedMetaMediaUrl('https://fbsbx.com.evil.com/x')).toBe(false)
  })
})
