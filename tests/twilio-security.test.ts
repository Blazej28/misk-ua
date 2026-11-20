import { describe, it, expect, beforeAll } from 'vitest'
import crypto from 'crypto'
import {
  isAllowedTwilioMediaUrl,
  isValidTwilioSignature,
  mediaProxyPathToUrl,
  webhookUrlCandidates,
} from '@/lib/whatsapp/twilio-security'

const SID = 'AC' + 'a'.repeat(32)
const TOKEN = 'test-auth-token-123'
const hex = (c: string) => c.repeat(32)

// Podpis wg dokumentacji Twilio: HMAC-SHA1(url + posortowane klucze z wartościami), base64
function sign(url: string, params: Record<string, string>, token = TOKEN) {
  const data = Object.keys(params)
    .sort()
    .reduce((acc, k) => acc + k + params[k], url)
  return crypto.createHmac('sha1', token).update(Buffer.from(data, 'utf-8')).digest('base64')
}

beforeAll(() => {
  process.env.TWILIO_ACCOUNT_SID = SID
})

describe('podpis webhooka Twilio', () => {
  const url = 'https://twojasuperksiegowa.pl/api/whatsapp/webhook'
  const params = { From: 'whatsapp:+48600100200', Body: 'ZUS', MessageSid: 'SM' + hex('1') }

  it('przyjmuje poprawny podpis', () => {
    expect(isValidTwilioSignature(sign(url, params), [url], params, TOKEN)).toBe(true)
  })
  it('odrzuca brak podpisu (podszycie się pod numer klienta)', () => {
    expect(isValidTwilioSignature(null, [url], params, TOKEN)).toBe(false)
  })
  it('odrzuca podpis po zmianie numeru nadawcy', () => {
    const sig = sign(url, params)
    expect(isValidTwilioSignature(sig, [url], { ...params, From: 'whatsapp:+48999999999' }, TOKEN)).toBe(false)
  })
  it('odrzuca podpis innym kluczem', () => {
    expect(isValidTwilioSignature(sign(url, params, 'zly'), [url], params, TOKEN)).toBe(false)
  })
  it('bez TWILIO_AUTH_TOKEN zawsze odrzuca', () => {
    expect(isValidTwilioSignature(sign(url, params), [url], params, '')).toBe(false)
  })
  it('składa publiczny adres z nagłówków proxy Vercel', () => {
    const h = new Headers({ 'x-forwarded-host': 'twojasuperksiegowa.pl', 'x-forwarded-proto': 'https' })
    expect(webhookUrlCandidates('http://localhost:3000/api/whatsapp/webhook', h)).toContain(url)
  })
})

describe('adresy załączników Twilio (ochrona klucza konta)', () => {
  const good = `https://api.twilio.com/2010-04-01/Accounts/${SID}/Messages/MM${hex('b')}/Media/ME${hex('c')}`
  it('przyjmuje plik z naszego konta', () => {
    expect(isAllowedTwilioMediaUrl(good)).toBe(true)
  })
  it.each([
    ['obcy serwer', `https://evil.example/2010-04-01/Accounts/${SID}/Messages/MM${hex('b')}/Media/ME${hex('c')}`],
    ['http', good.replace('https', 'http')],
    ['inne konto', good.replace(SID, 'AC' + 'f'.repeat(32))],
    ['podszycie w subdomenie', good.replace('api.twilio.com', 'api.twilio.com.evil.example')],
    ['dane logowania w URL', good.replace('https://', 'https://user:pass@')],
    ['inne API Twilio', `https://api.twilio.com/2010-04-01/Accounts/${SID}/Messages.json`],
    ['port', good.replace('api.twilio.com', 'api.twilio.com:8443')],
    ['śmieci', 'not a url'],
  ])('odrzuca: %s', (_n, u) => {
    expect(isAllowedTwilioMediaUrl(u)).toBe(false)
  })
  it('proxy /api/media przyjmuje tylko ścieżkę pliku', () => {
    expect(mediaProxyPathToUrl(['2010-04-01', 'Accounts', SID, 'Messages', 'MM' + hex('b'), 'Media', 'ME' + hex('c')])).toBe(good)
    expect(mediaProxyPathToUrl(['2010-04-01', 'Accounts', `${SID}.json`])).toBeNull()
    expect(mediaProxyPathToUrl(['2010-04-01', 'Accounts', SID, 'Messages.json'])).toBeNull()
    expect(mediaProxyPathToUrl(['..', 'evil'])).toBeNull()
  })
})
