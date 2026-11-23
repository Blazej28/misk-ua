/**
 * Paczka przelewów w formacie Elixir-O (import w bankowości firmowej: PKO, Pekao, mBank, ING, Santander…).
 * Jeden przelew w wierszu, pola rozdzielone przecinkiem, teksty w cudzysłowie, linie po 35 znaków łączone „|”,
 * kodowanie Windows-1250, koniec wiersza CRLF. Bez importów serwerowych.
 */

export interface ElixirTransfer {
  date: string // YYYY-MM-DD
  amount: number // PLN
  fromAccount: string // 26 cyfr
  fromName: string
  toAccount: string // 26 cyfr
  toName: string
  title: string
}

const digits = (s: string) => (s ?? '').replace(/\D/g, '')
const clean = (s: string) => (s ?? '').replace(/["\r\n|]/g, ' ').replace(/\s+/g, ' ').trim()

/** Dzieli tekst na maks. `lines` wierszy po 35 znaków, łączy „|”. */
export function split35(s: string, lines = 4): string {
  const words = clean(s).split(' ')
  const out: string[] = ['']
  for (const w of words) {
    const cur = out[out.length - 1]
    if ((cur ? cur.length + 1 : 0) + w.length <= 35) out[out.length - 1] = cur ? `${cur} ${w}` : w
    else if (out.length < lines) out.push(w.slice(0, 35))
    else break
  }
  return out.filter(Boolean).join('|')
}

export function validateTransfer(t: ElixirTransfer): string | null {
  if (digits(t.fromAccount).length !== 26) return 'Rachunek nadawcy musi mieć 26 cyfr'
  if (digits(t.toAccount).length !== 26) return `Brak poprawnego rachunku odbiorcy (${t.toName})`
  if (!(t.amount > 0)) return `Kwota musi być dodatnia (${t.toName})`
  if (!clean(t.toName)) return 'Brak nazwy odbiorcy'
  if (!clean(t.title)) return `Brak tytułu przelewu (${t.toName})`
  return null
}

export function elixirLine(t: ElixirTransfer): string {
  const from = digits(t.fromAccount)
  const to = digits(t.toAccount)
  const grosze = Math.round(t.amount * 100)
  return [
    '110',
    t.date.replace(/-/g, ''),
    String(grosze),
    from.slice(2, 10),
    '0',
    `"${from}"`,
    `"${to}"`,
    `"${split35(t.fromName)}"`,
    `"${split35(t.toName)}"`,
    '0',
    to.slice(2, 10),
    `"${split35(t.title)}"`,
    '""',
    '""',
    '"51"',
  ].join(',')
}

export function elixirFile(transfers: ElixirTransfer[]): string {
  return transfers.map(elixirLine).join('\r\n') + '\r\n'
}

const CP1250: Record<string, number> = {
  'ą': 0xb9, 'ć': 0xe6, 'ę': 0xea, 'ł': 0xb3, 'ń': 0xf1, 'ó': 0xf3, 'ś': 0x9c, 'ź': 0x9f, 'ż': 0xbf,
  'Ą': 0xa5, 'Ć': 0xc6, 'Ę': 0xca, 'Ł': 0xa3, 'Ń': 0xd1, 'Ó': 0xd3, 'Ś': 0x8c, 'Ź': 0x8f, 'Ż': 0xaf,
}

/** Kodowanie Windows-1250 (polskie znaki; inne znaki spoza ASCII zamieniamy na „?”). */
export function toCp1250(s: string): Uint8Array {
  const out = new Uint8Array(s.length)
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]
    const c = ch.charCodeAt(0)
    out[i] = c < 0x80 ? c : CP1250[ch] ?? 0x3f
  }
  return out
}
