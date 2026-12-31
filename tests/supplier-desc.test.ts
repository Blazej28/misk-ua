import { describe, expect, it } from 'vitest'
import { supplierDescription } from '@/lib/ksef/supplier-desc'

describe('supplierDescription', () => {
  it('bierze opis z faktury', () => {
    expect(supplierDescription({ notes: 'Fuga elastyczna szara 2 kg\nUwaga' })).toBe('Fuga elastyczna szara 2 kg')
  })
  it('pomija techniczną notatkę z arkusza i bierze opis AI', () => {
    expect(
      supplierDescription({
        notes: 'Z arkusza Koszty Kupcy. Kupił: MARCIN',
        ai_description: 'Wałki malarskie\nUwaga z odczytu: x',
      }),
    ).toBe('Wałki malarskie')
  })
  it('bez opisu zwraca null', () => {
    expect(supplierDescription({ notes: 'Z arkusza Koszty Kupcy.' })).toBeNull()
  })
  it('bierze nazwy pozycji z XML', () => {
    const xml = `<Faktura><Fa><FaWiersz><NrWierszaFa>1</NrWierszaFa><P_7>Klej do płytek</P_7></FaWiersz><FaWiersz><NrWierszaFa>2</NrWierszaFa><P_7>Fuga</P_7></FaWiersz></Fa></Faktura>`
    expect(supplierDescription({ xml_content: xml })).toBe('Klej do płytek, Fuga')
  })
})
