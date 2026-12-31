import { describe, expect, it } from 'vitest'
import { expandTnefFiles, isTnef, looksLikeTnefName, parseTnef } from '@/lib/files/tnef'
import { pickAttachments } from '@/lib/email/inbound-core'
import { expandEmailFile, TNEF_MIME } from '@/lib/invoicing/inquiry-email'
import { inquiryMime } from '@/lib/invoicing/offer-ai'

// Mały winmail.dat budowany w teście (format TNEF: atrybuty poziom/id/długość/dane/suma kontrolna)
const u16 = (n: number) => [n & 0xff, (n >> 8) & 0xff]
const u32 = (n: number) => [n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, (n >>> 24) & 0xff]
const pad4 = (b: number[]) => [...b, ...Array((4 - (b.length % 4)) % 4).fill(0)]
const ascii = (s: string) => [...new TextEncoder().encode(s), 0]
const utf16 = (s: string) => {
  const out: number[] = []
  for (const ch of s) out.push(...u16(ch.charCodeAt(0)))
  return [...out, 0, 0]
}
function attr(level: number, id: number, data: number[]) {
  const sum = data.reduce((a, b) => (a + b) & 0xffff, 0)
  return [level, ...u32(id), ...u32(data.length), ...data, ...u16(sum)]
}
/** Właściwości MAPI: [typ, id, wartość] – string8/unicode/binary jako tablica bajtów, long jako liczba */
function props(list: [number, number, number[] | number][]) {
  const out = [...u32(list.length)]
  for (const [type, id, v] of list) {
    out.push(...u16(type), ...u16(id))
    if (typeof v === 'number') out.push(...u32(v))
    else out.push(...u32(1), ...u32(v.length), ...pad4(v))
  }
  return out
}
function attachment(title: string, data: number[], long?: string, extra: [number, number, number[] | number][] = []) {
  return [
    ...attr(2, 0x00069002, Array(14).fill(0)),
    ...attr(2, 0x00018010, ascii(title)),
    ...attr(2, 0x0006800f, data),
    ...attr(
      2,
      0x00069005,
      props([...(long ? [[0x001f, 0x3707, utf16(long)] as [number, number, number[]]] : []), ...extra]),
    ),
  ]
}
const PDF = [...new TextEncoder().encode('%PDF-1.4\n%test\n')]
function winmail() {
  return new Uint8Array([
    ...u32(0x223e9f78),
    ...u16(0x1234),
    ...attr(1, 0x00069007, [...u32(65001), ...u32(0)]),
    ...attr(
      1,
      0x00069003,
      props([
        [0x001f, 0x0037, utf16('Angebot Rohbau')],
        [0x001f, 0x1000, utf16('Dear Pawel, documents for your offer.')],
      ]),
    ),
    ...attachment('ZAPYT~1.PDF', PDF, 'Preisanfrage Rohbau – Wildhüterweg.pdf'),
    ...attachment('image001.png', [0x89, 0x50, 0x4e, 0x47], undefined, [[0x001f, 0x3712, utf16('image001.png@01')]]),
    ...attachment('PLAN.PDF', PDF),
  ])
}

describe('winmail.dat (TNEF)', () => {
  it('rozpoznaje plik po podpisie i nazwie', () => {
    expect(isTnef(winmail())).toBe(true)
    expect(isTnef(new Uint8Array(PDF))).toBe(false)
    expect(looksLikeTnefName('winmail.dat')).toBe(true)
    expect(looksLikeTnefName('ATT00001.dat')).toBe(true)
    expect(looksLikeTnefName('plik.bin', 'application/ms-tnef')).toBe(true)
    expect(looksLikeTnefName('dane.dat')).toBe(false)
  })

  it('wyciąga temat, treść i załączniki z długimi nazwami; logo ze stopki jest „inline”', () => {
    const t = parseTnef(winmail())!
    expect(t.subject).toBe('Angebot Rohbau')
    expect(t.body).toContain('Dear Pawel')
    expect(t.files.map(f => f.name)).toEqual(['Preisanfrage Rohbau – Wildhüterweg.pdf', 'image001.png', 'PLAN.PDF'])
    expect(t.files.map(f => f.inline)).toEqual([false, true, false])
    expect(new TextDecoder().decode(t.files[0].bytes)).toContain('%PDF')
  })

  it('uszkodzony plik nie rzuca – zwraca to, co dało się odczytać', () => {
    const bad = winmail().slice(0, 120)
    expect(() => parseTnef(bad)).not.toThrow()
  })

  it('mail na adres firmy: winmail.dat nie jest już pomijany (także ponad 15 MB)', () => {
    const big = 20 * 1024 * 1024
    expect(
      pickAttachments([{ id: '1', filename: 'winmail.dat', content_type: 'application/ms-tnef', size: big }]),
    ).toHaveLength(1)
    expect(
      pickAttachments([{ id: '2', filename: 'winmail.dat', content_type: 'application/octet-stream', size: 1000 }]),
    ).toHaveLength(1)
  })

  it('oferta z zapytania i „Projekt z maila”: winmail.dat rozpakowuje się jak e-mail', async () => {
    expect(inquiryMime('', 'winmail.dat')).toBe(TNEF_MIME)
    const e = await expandEmailFile({ bytes: winmail(), mime: TNEF_MIME, name: 'winmail.dat' }, (m, n) =>
      /\.pdf$/i.test(n) ? 'application/pdf' : (m ?? null),
    )
    expect(e.text).toContain('Angebot Rohbau')
    expect(e.attachments.map(a => a.name)).toEqual(['Preisanfrage Rohbau – Wildhüterweg.pdf', 'PLAN.PDF'])
  })

  it('Moje dokumenty: winmail.dat zamienia się na pliki ze środka', async () => {
    const r = await expandTnefFiles([
      new File([winmail() as BlobPart], 'winmail.dat'),
      new File(['x'], 'faktura.pdf', { type: 'application/pdf' }),
    ])
    expect(r.unpacked).toBe(2)
    expect(r.files.map(f => f.name)).toEqual(['Preisanfrage Rohbau – Wildhüterweg.pdf', 'PLAN.PDF', 'faktura.pdf'])
    expect(r.files[0].type).toBe('application/pdf')
  })
})
