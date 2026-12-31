import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ogImage, ogImageBiuro } from '@/lib/marketing/og-image'

const file = (url: string) => join(process.cwd(), 'public', new URL(url).pathname)

describe('obrazek podglądu linku', () => {
  it('www.misk.work (biura) i mojasuperksiegowa.pl (firmy) mają różne karty PL', () => {
    const biuro = ogImageBiuro()
    const firma = ogImage('pl')
    expect(biuro.url).toMatch(/misk-pl-biuro\.jpg$/)
    expect(biuro.alt).toBe('MiSK – mniej gonienia klientów')
    expect(firma.url).toMatch(/misk-pl-firma\.jpg$/)
    expect(firma.alt).toBe('MiSK – Twój portfel biznesowy')
  })

  it('w UA domyślna karta jest ukraińska', () => {
    expect(ogImage().url).toMatch(/misk-ua\.jpg$/)
    expect(ogImage().alt).toBe('MiSK – ваш бізнес-портфель')
  })

  it('każdy obrazek istnieje w public/images/og', () => {
    for (const img of [ogImageBiuro(), ogImage(), ogImage('sk'), ogImage('ua'), ogImage('ru'), ogImage('en')]) {
      expect(existsSync(file(img.url)), img.url).toBe(true)
    }
  })
})
