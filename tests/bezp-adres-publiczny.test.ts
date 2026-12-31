// SSRF: pobieranie plików z adresów spoza aplikacji (przetargi) nie może trafić do sieci wewnętrznej –
// ani przez nazwę z kropką na końcu (`localhost.`), ani przez nazwę, która w DNS wskazuje adres prywatny.
import http from 'node:http'
import type { AddressInfo, LookupFunction } from 'node:net'
import { gzipSync } from 'node:zlib'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

const lookup = vi.fn()
vi.mock('dns/promises', () => ({ lookup: (...a: unknown[]) => lookup(...a) }))

import { isPrivateAddress, normalizeHostname, resolvesToPublic } from '@/lib/security/public-address'
import * as publicFetch from '@/lib/security/public-fetch'

const { fetchPublic } = publicFetch
/** Zamiast prawdziwego połączenia: odpowiedź z podanej funkcji. */
const requests = (answer: (url: string) => publicFetch.PublicResponse) =>
  vi.spyOn(publicFetch, 'fetchPublic').mockImplementation(async url => answer(url))

afterEach(() => {
  lookup.mockReset()
  vi.restoreAllMocks()
})

describe('adresy publiczne i wewnętrzne', () => {
  it('rozpoznaje adresy wewnętrzne i metadane chmury', () => {
    for (const ip of [
      '127.0.0.1',
      '10.1.2.3',
      '172.20.0.1',
      '192.168.1.1',
      '169.254.169.254',
      '100.64.0.1',
      '::1',
      'fd00::1',
      '::ffff:127.0.0.1',
    ])
      expect(isPrivateAddress(ip), ip).toBe(true)
    for (const ip of ['8.8.8.8', '151.101.1.1', '2a00:1450:4001::1']) expect(isPrivateAddress(ip), ip).toBe(false)
  })

  // Audyt 22.12.2026, S02 (R6–R8)
  it('IPv6: zapis szesnastkowy, pełny i z podsieciami specjalnymi', () => {
    for (const ip of [
      '::ffff:7f00:1',
      '::FFFF:A00:1',
      '0:0:0:0:0:ffff:a9fe:a9fe',
      '0:0:0:0:0:0:0:1',
      '::7f00:1',
      '::127.0.0.1',
      'fe80::1',
      'fe80::1%eth0',
      'fe90::1',
      'febf::1',
      'fec0::1',
      'fc00::1',
      'fdff:ffff::1',
      'ff02::1',
      '64:ff9b::7f00:1',
      '64:ff9b::10.0.0.1',
      '64:ff9b:1::1',
      '100::1',
      '2001::1',
      '2001:db8::1',
      '2002:7f00:1::',
      '3fff::1',
      '5f00::1',
      '::',
    ])
      expect(isPrivateAddress(ip), ip).toBe(true)
    for (const ip of [
      '::ffff:808:808',
      '::ffff:8.8.8.8',
      '64:ff9b::808:808',
      '2606:4700:4700::1111',
      '2001:4860:4860::8888',
      '2a01:4f8::1',
    ])
      expect(isPrivateAddress(ip), ip).toBe(false)
  })

  it('IPv4: podsieci dokumentacyjne i testowe też nie są publiczne', () => {
    for (const ip of [
      '192.0.0.8',
      '192.0.2.1',
      '198.18.0.1',
      '198.19.255.1',
      '198.51.100.7',
      '203.0.113.9',
      '255.255.255.255',
    ])
      expect(isPrivateAddress(ip), ip).toBe(true)
    for (const ip of ['192.0.1.1', '198.17.0.1', '198.20.0.1', '172.15.0.1', '172.32.0.1'])
      expect(isPrivateAddress(ip), ip).toBe(false)
  })

  it('kropka na końcu nazwy nie omija listy nazw wewnętrznych', () => {
    expect(normalizeHostname('LocalHost.')).toBe('localhost')
  })

  it('nazwa wskazująca w DNS adres prywatny jest odrzucana', async () => {
    lookup.mockResolvedValue([{ address: '127.0.0.1', family: 4 }])
    expect(await resolvesToPublic('127.0.0.1.nip.io')).toBe(false)
    lookup.mockResolvedValue([
      { address: '93.184.216.34', family: 4 },
      { address: '10.0.0.5', family: 4 },
    ])
    expect(await resolvesToPublic('mieszany.example.com')).toBe(false)
    lookup.mockResolvedValue([{ address: '93.184.216.34', family: 4 }])
    expect(await resolvesToPublic('example.com')).toBe(true)
  })
})

describe('fetchPublic', () => {
  let server: http.Server
  let base = ''
  beforeAll(async () => {
    server = http.createServer((req, res) => {
      if (req.url === '/przekierowanie') return void res.writeHead(302, { location: '/ok' }).end()
      if (req.url === '/gzip') return void res.writeHead(200, { 'content-encoding': 'gzip' }).end(gzipSync('treść'))
      if (req.url === '/bomba')
        return void res.writeHead(200, { 'content-encoding': 'gzip' }).end(gzipSync(Buffer.alloc(100_000)))
      if (req.url === '/strumien') {
        res.write(Buffer.alloc(800))
        return void res.end(Buffer.alloc(800))
      }
      if (req.url === '/cisza') return
      res.writeHead(200, { 'content-type': 'application/pdf' }).end('plik')
    })
    await new Promise<void>(ok => server.listen(0, '127.0.0.1', ok))
    base = `http://test.example.com:${(server.address() as AddressInfo).port}`
  })
  afterAll(() => {
    server.closeAllConnections()
    server.close()
  })
  // Tylko w teście: nazwa prowadzi do lokalnego serwera
  const local: LookupFunction = (_h, opts, cb) =>
    opts.all ? cb(null, [{ address: '127.0.0.1', family: 4 }]) : cb(null, '127.0.0.1', 4)
  const get = (path: string, timeoutMs = 5_000) =>
    fetchPublic(base + path, { timeoutMs, maxBytes: 1_000, lookup: local })

  it('oddaje treść i nagłówki, nie idzie za przekierowaniem, rozpakowuje gzip', async () => {
    const ok = await get('/ok')
    expect(ok.status).toBe(200)
    expect(ok.headers['content-type']).toBe('application/pdf')
    expect(new TextDecoder().decode(ok.bytes)).toBe('plik')
    expect(await get('/przekierowanie')).toMatchObject({ status: 302, headers: { location: '/ok' } })
    expect(new TextDecoder().decode((await get('/gzip')).bytes)).toBe('treść')
  })

  it('przerywa za duży plik (także bez content-length i po rozpakowaniu) i zbyt długie czekanie', async () => {
    await expect(get('/strumien')).rejects.toMatchObject({ code: 'ETOOLARGE' })
    await expect(get('/bomba')).rejects.toMatchObject({ code: 'ETOOLARGE' })
    await expect(get('/cisza', 100)).rejects.toThrow()
  })

  it('domyślnie nie połączy się z serwerem lokalnym', async () => {
    lookup.mockResolvedValue([{ address: '127.0.0.1', family: 4 }])
    await expect(fetchPublic(base + '/ok', { timeoutMs: 5_000, maxBytes: 1_000 })).rejects.toMatchObject({
      code: 'EPRIVATEADDR',
    })
  })
})
