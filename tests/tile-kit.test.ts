import { describe, expect, it } from 'vitest'
import { betterTileKit, isTileKit, tileMaxSide } from '@/lib/invoicing/tile-kit'

const kits = [
  { id: 'k30', name: 'Płytki do 30x30 (klej, paca 6 mm)' },
  { id: 'k60', name: 'Płytki 60x60 (klej, paca 8 mm, klipsy)' },
  { id: 'k120', name: 'Płytki 120x60 (klej S1, paca 10 mm, klipsy)' },
  { id: 'cok', name: 'Cokoliki z płytek (h 8–10 cm)' },
]

describe('zestaw do rozmiaru płytki', () => {
  it('czyta wymiar z nazwy', () => {
    expect(tileMaxSide('Posadzki Paradyż Architeq Beige - 59,8x59,8cm')).toBe(59.8)
    expect(tileMaxSide('gres 30 x 10 cm')).toBe(30)
    expect(tileMaxSide('Silikonowanie')).toBeNull()
    expect(isTileKit('Płytki 120x60 (klej S1)')).toBe(true)
    expect(isTileKit('Cokoliki z płytek (h 8–10 cm)')).toBe(false)
  })
  it('płytka prawie 60x60 z zestawem 120x60 → zestaw 60x60', () => {
    expect(betterTileKit('Posadzki Architeq Beige - 59,8x59,8cm', 'k120', kits)?.id).toBe('k60')
  })
  it('płytka 119,8x119,8 z zestawem 120x60 → bez podpowiedzi', () => {
    expect(betterTileKit('Posadzki Architeq Terra - 119,8x119,8cm', 'k120', kits)).toBeNull()
  })
  it('gres 30x30 z zestawem 60x60 → zestaw do 30x30', () => {
    expect(betterTileKit('Posadzki pom. tech - gres techniczny 30x30 cm', 'k60', kits)?.id).toBe('k30')
  })
  it('nie podpowiada przy zestawie niepłytkowym ani bez wymiaru', () => {
    expect(betterTileKit('Cokoliki 59,8x15cm', 'cok', kits)).toBeNull()
    expect(betterTileKit('Posadzki bez wymiaru', 'k120', kits)).toBeNull()
    expect(betterTileKit('Płytki 59,8x59,8', null, kits)).toBeNull()
  })
})
