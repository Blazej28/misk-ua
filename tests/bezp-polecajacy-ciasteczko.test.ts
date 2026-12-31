// Program poleceń: wejście na /p/KOD z cudzej strony nie podmienia polecającego zapamiętanego wcześniej.
import { describe, expect, it } from 'vitest'
import { NextRequest } from 'next/server'
import { GET } from '@/app/p/[code]/route'
import { REF_COOKIE } from '@/lib/referral-program/server'

async function visit(headers: Record<string, string>) {
  const res = await GET(new NextRequest('https://mojasuperksiegowa.pl/p/NOWYKOD9', { headers }), {
    params: Promise.resolve({ code: 'NOWYKOD9' }),
  })
  return res.cookies.get(REF_COOKIE)?.value
}

describe('ciasteczko polecającego', () => {
  it('pierwsze wejście zapamiętuje kod', async () => {
    expect(await visit({ 'sec-fetch-site': 'cross-site' })).toBe('NOWYKOD9')
  })
  it('cudza strona nie nadpisuje wcześniejszego kodu', async () => {
    expect(await visit({ 'sec-fetch-site': 'cross-site', cookie: `${REF_COOKIE}=STARYKOD` })).toBeUndefined()
  })
  it('link otwarty z WhatsAppa, maila albo wpisany ręcznie podmienia kod', async () => {
    expect(await visit({ 'sec-fetch-site': 'none', cookie: `${REF_COOKIE}=STARYKOD` })).toBe('NOWYKOD9')
  })
})
