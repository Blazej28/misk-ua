import { describe, expect, it } from 'vitest'
import { existsSync } from 'fs'
import { join } from 'path'
import { DEMO_DATA } from '@/lib/demo/data'
import {
  DEMO_PHOTO_PREFIX,
  demoPhotoUrl,
  describeFromText,
  dueState,
  findPlate,
  kindFromText,
  matchesQuery,
  mileageFromText,
  normPlate,
  stageFromText,
} from '@/lib/vehicle-history/core'
import { moduleForPath } from '@/lib/modules'

describe('Historia pojazdów: numer rejestracyjny z wiadomości', () => {
  it('polskie tablice razem i ze spacją', () => {
    expect(findPlate('WX12345 mycie przed')).toBe('WX12345')
    expect(findPlate('mycie wx 12345 po')).toBe('WX12345')
    expect(findPlate('KR 1AB23 konserwacja podwozia')).toBe('KR1AB23')
    expect(findPlate('oklejanie PO 5ABC1')).toBe('PO5ABC1')
    expect(findPlate('oklejanie po5abc1')).toBe('PO5ABC1')
    expect(findPlate('Zielona Góra FZ-12345')).toBe('FZ12345')
  })

  it('nie myli słów, kwot i modeli z tablicą', () => {
    expect(findPlate('mycie po 2h')).toBeNull()
    expect(findPlate('zapłacił 1200 zł')).toBeNull()
    expect(findPlate('folia PPF 2024 na maskę')).toBeNull()
    expect(findPlate('BMW 320D powłoka')).toBeNull()
    expect(findPlate('GLC300 mycie')).toBeNull()
    expect(findPlate('przed')).toBeNull()
  })

  it('najpierw numery aut zapisanych w firmie (także obce i indywidualne)', () => {
    expect(findPlate('mycie W0 KASIA przed', ['W0KASIA'])).toBe('W0KASIA')
    expect(findPlate('d 123 abc mycie', ['D123ABC'])).toBe('D123ABC')
  })

  it('normPlate', () => {
    expect(normPlate(' wx 123-ab ')).toBe('WX123AB')
  })
})

describe('Historia pojazdów: rodzaj usługi, etap zdjęcia, przebieg', () => {
  it('rodzaj usługi', () => {
    expect(kindFromText('WX12345 mycie przed')).toBe('wash')
    expect(kindFromText('pranie tapicerki i odkurzanie')).toBe('interior')
    expect(kindFromText('konserwacja podwozia')).toBe('underbody')
    expect(kindFromText('wygłuszenie drzwi')).toBe('soundproof')
    expect(kindFromText('folia PPF na maskę')).toBe('wrap')
    expect(kindFromText('powłoka ceramiczna')).toBe('coating')
    expect(kindFromText('montaż kamery cofania')).toBe('install')
    expect(kindFromText('naprawa lusterka')).toBe('repair')
    expect(kindFromText('przed')).toBeNull()
  })

  it('etap zdjęcia', () => {
    expect(stageFromText('WX12345 przed')).toBe('before')
    expect(stageFromText('po')).toBe('after')
    expect(stageFromText('efekt końcowy')).toBe('after')
    expect(stageFromText('uszkodzenia przy przyjęciu')).toBe('damage')
    expect(stageFromText('faktura za folię')).toBe('document')
    expect(stageFromText('mycie')).toBeNull()
  })

  it('przebieg', () => {
    expect(mileageFromText('przebieg 123 456')).toBe(123456)
    expect(mileageFromText('123456 km')).toBe(123456)
    expect(mileageFromText('przebieg 123 tys km')).toBe(123000)
    expect(mileageFromText('mycie przed')).toBeNull()
  })

  it('opis bez numeru i słowa etapu', () => {
    expect(describeFromText('WX 12345 mycie przed', 'WX12345')).toBe('mycie')
    expect(describeFromText('przed', null)).toBeNull()
  })
})

describe('Historia pojazdów: lista i terminy', () => {
  it('wyszukiwanie po numerze bez spacji i po telefonie', () => {
    expect(matchesQuery(['WX12345', 'Jan Kowalski', '600123456'], 'wx 123')).toBe(true)
    expect(matchesQuery(['WX12345', 'Jan Kowalski', '600 123 456'], '600123')).toBe(true)
    expect(matchesQuery(['WX12345', 'Jan Kowalski'], 'nowak')).toBe(false)
  })

  it('terminy', () => {
    expect(dueState('2026-12-01', '2026-12-20')).toBe('overdue')
    expect(dueState('2027-01-05', '2026-12-20')).toBe('soon')
    expect(dueState('2027-06-01', '2026-12-20')).toBeNull()
    expect(dueState(null, '2026-12-20')).toBeNull()
  })

  it('ekrany należą do modułu', () => {
    expect(moduleForPath('/historia-pojazdow')).toBe('vehicle_history')
    expect(moduleForPath('/historia-pojazdow/pracownicy')).toBe('vehicle_history')
  })
})

describe('Historia pojazdów w demie myjni', () => {
  const ds = DEMO_DATA.auto
  const workers = ds.vehicleHistoryWorkers ?? []

  it('demo myjni ma auta z wpisami, a inne dema nie', () => {
    expect(ds.vehicleHistory?.length).toBeGreaterThanOrEqual(5)
    for (const [kind, d] of Object.entries(DEMO_DATA))
      if (kind !== 'auto') expect(d.vehicleHistory ?? []).toHaveLength(0)
  })

  it('numery aut są unikalne i zapisane jak w module (bez spacji)', () => {
    const plates = ds.vehicleHistory!.map(v => v.plate)
    expect(new Set(plates).size).toBe(plates.length)
    for (const p of plates) expect(normPlate(p)).toBe(p)
  })

  it('pracownicy mają fikcyjne numery +48 000…, a wpisy wskazują istniejących pracowników', () => {
    for (const w of workers) expect(w.phone).toMatch(/^\+48000\d{6}$/)
    for (const v of ds.vehicleHistory!)
      for (const e of v.entries) if (e.worker !== undefined) expect(workers[e.worker]).toBeDefined()
  })

  it('każde zdjęcie demo istnieje w public/demo i ma bezpieczny adres', () => {
    for (const v of ds.vehicleHistory!)
      for (const e of v.entries)
        for (const f of e.photos ?? []) {
          expect(existsSync(join(process.cwd(), 'public', 'demo', f.file))).toBe(true)
          expect(demoPhotoUrl(DEMO_PHOTO_PREFIX + f.file)).toBe(`/demo/${f.file}`)
        }
  })

  it('zwykła ścieżka z magazynu i próby wyjścia poza public/demo nie są plikiem demo', () => {
    expect(demoPhotoUrl('firma-1/abc/zdjecie.jpg')).toBeNull()
    expect(demoPhotoUrl('demo:../secret.svg')).toBeNull()
    expect(demoPhotoUrl('demo:https://example.com/x.svg')).toBeNull()
    expect(demoPhotoUrl('demo:inne.svg')).toBeNull()
  })
})
