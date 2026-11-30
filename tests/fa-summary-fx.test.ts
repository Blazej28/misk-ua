import { describe, expect, it } from 'vitest'
import { faSummary } from '@/lib/jpk/fa-summary'

const xml = `<Faktura><Fa><KodWaluty>EUR</KodWaluty><P_1>2026-04-15</P_1><P_6>2026-04-15</P_6>
<P_13_10>11396</P_13_10><P_15>11396</P_15><FaWiersz><P_7>Trockenbau</P_7><P_11>11396</P_11><P_12>oo</P_12></FaWiersz></Fa></Faktura>`

describe('faSummary: faktura w EUR bez kursu w XML', () => {
  it('bez kursu nie liczy kwoty (0), z kursem NBP przelicza na PLN', () => {
    expect(faSummary(xml)?.groups['10'].net).toBe(0)
    expect(faSummary(xml, 4.2512)?.groups['10'].net).toBe(48446.68)
  })
})
