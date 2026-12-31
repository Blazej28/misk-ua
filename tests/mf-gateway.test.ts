import { afterEach, describe, it, expect, vi } from 'vitest'
import crypto from 'node:crypto'
import { unzipSync } from 'fflate'
import { authDataXml, MfNoResponseError, prepareUpload, readFormCode, sendUpload, statusKind } from '@/lib/mf/gateway'

const xml =
  '<?xml version="1.0" encoding="UTF-8"?><JPK xmlns="http://crd.gov.pl/wzor/2021/12/27/11148/"><Naglowek><KodFormularza kodSystemowy="JPK_V7M (2)" wersjaSchemy="1-0E">JPK_VAT</KodFormularza></Naglowek></JPK>'

describe('zamknięcie sesji wysyłki (audyt SEC-14)', () => {
  afterEach(() => vi.unstubAllGlobals())
  it.each([
    [502, true],
    [504, true],
    [408, true],
    [400, false],
  ])('FinishUpload %i → wynik nieznany: %s', async (status, unknown) => {
    vi.stubGlobal('fetch', async (url: string) =>
      String(url).includes('Finish')
        ? new Response('<html>błąd</html>', { status })
        : new Response(JSON.stringify({ ReferenceNumber: 'REF', RequestToUploadFileList: [] })),
    )
    const e = await sendUpload('test', '<InitUpload/>', []).catch(x => x)
    expect(e).toMatchObject({ code: status })
    expect(e instanceof MfNoResponseError).toBe(unknown)
  })
})

describe('bramka MF', () => {
  it('czyta KodFormularza', () => {
    expect(readFormCode(xml)).toEqual({ code: 'JPK_VAT', systemCode: 'JPK_V7M (2)', schemaVersion: '1-0E' })
    expect(() => readFormCode('<a/>')).toThrow()
  })

  it('szyfruje ZIP kluczem AES i deklaruje skróty w InitUpload', () => {
    const key = crypto.randomBytes(32)
    const iv = crypto.randomBytes(16)
    const p = prepareUpload(xml, { fileName: 'JPK_V7M-2026-11.xml', env: 'test', key, iv })
    expect(p.parts).toHaveLength(1)
    const d = crypto.createDecipheriv('aes-256-cbc', key, iv)
    const zip = Buffer.concat([d.update(p.parts[0].data), d.final()])
    expect(Buffer.from(unzipSync(new Uint8Array(zip))['JPK_V7M-2026-11.xml']).toString('utf8')).toBe(xml)
    expect(p.initUpload).toContain('<FormCode systemCode="JPK_V7M (2)" schemaVersion="1-0E">JPK_VAT</FormCode>')
    expect(p.initUpload).toContain(`<IV bytes="16" encoding="Base64">${iv.toString('base64')}</IV>`)
    expect(p.initUpload).toContain(
      `<HashValue algorithm="MD5" encoding="Base64">${crypto.createHash('md5').update(p.parts[0].data).digest('base64')}</HashValue>`,
    )
    expect(p.initUpload).toContain(`<ContentLength>${Buffer.byteLength(xml)}</ContentLength>`)
    expect(p.initUpload).not.toContain('<AuthData>')
  })

  it('dokleja zaszyfrowane dane autoryzujące', () => {
    const key = crypto.randomBytes(32)
    const iv = crypto.randomBytes(16)
    const auth = {
      nip: '526-025-02-74',
      firstName: 'Jan',
      lastName: 'Kowalski',
      birthDate: '1980-01-02',
      amount: 12345.6,
    }
    const p = prepareUpload(xml, { fileName: 'JPK_V7M-2026-11.xml', env: 'prod', auth, key, iv })
    const enc = p.initUpload.match(/<AuthData>([^<]+)<\/AuthData>/)![1]
    const d = crypto.createDecipheriv('aes-256-cbc', key, iv)
    expect(Buffer.concat([d.update(Buffer.from(enc, 'base64')), d.final()]).toString('utf8')).toBe(authDataXml(auth))
    expect(authDataXml(auth)).toContain('<podp:NIP>5260250274</podp:NIP><podp:ImiePierwsze>JAN</podp:ImiePierwsze>')
    expect(authDataXml(auth)).toContain('<podp:Kwota>12345.60</podp:Kwota>')
  })

  it('rozpoznaje statusy', () => {
    expect(statusKind(200)).toBe('done')
    expect(statusKind(120)).toBe('pending')
    expect(statusKind(401)).toBe('rejected')
  })
})
