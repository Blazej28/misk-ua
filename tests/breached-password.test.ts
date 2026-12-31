import { afterEach, describe, expect, it, vi } from 'vitest'
import { createHash } from 'crypto'
import { isBreachedPassword } from '@/lib/auth/weak-password'

const ENV = process.env.MISK_PWNED_CHECK

afterEach(() => {
  vi.unstubAllGlobals()
  process.env.MISK_PWNED_CHECK = ENV
})

describe('isBreachedPassword (k-anonimowość)', () => {
  it('wysyła tylko 5 znaków skrótu i rozpoznaje hasło z wycieku', async () => {
    process.env.MISK_PWNED_CHECK = '1'
    const sha = createHash('sha1').update('Tajne-Haslo-1').digest('hex').toUpperCase()
    const fetchMock = vi.fn(
      async (url: string) => new Response(`0000000000000000000000000000000000A:0\r\n${sha.slice(5)}:42\r\n`),
    )
    vi.stubGlobal('fetch', fetchMock)
    expect(await isBreachedPassword('Tajne-Haslo-1')).toBe(true)
    const url = String(fetchMock.mock.calls[0][0])
    expect(url.endsWith('/range/' + sha.slice(0, 5))).toBe(true)
    expect(url).not.toContain('Tajne')
  })
  it('wpis z licznikiem 0 (wypełnienie) i brak odpowiedzi nie blokują', async () => {
    process.env.MISK_PWNED_CHECK = '1'
    const sha = createHash('sha1').update('inne').digest('hex').toUpperCase()
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(`${sha.slice(5)}:0\n`)),
    )
    expect(await isBreachedPassword('inne')).toBe(false)
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('offline')
      }),
    )
    expect(await isBreachedPassword('inne')).toBe(false)
  })
})
