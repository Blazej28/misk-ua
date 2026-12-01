/**
 * Proste formuły w polach kwot (jak w arkuszu): „=12,5*1,1”, „(30+4,2)/2”, „100-15%”.
 * Tylko liczby, + − × ÷, nawiasy i procent – bez zmiennych i funkcji, więc nic nie wykonuje kodu.
 */

/** Czy tekst to formuła do przeliczenia (a nie zwykła liczba). */
export function isFormula(text: string): boolean {
  const t = text.trim()
  if (!t) return false
  if (t.startsWith('=')) return true
  // zwykła liczba, także ujemna i z przecinkiem / spacjami tysięcy
  if (/^-?[\d\s]*[.,]?\d*$/.test(t)) return false
  return /^[-+*/×÷x:()%\d\s.,]+$/i.test(t)
}

/** Liczy formułę; null, gdy tekst nie jest poprawnym wyrażeniem. */
export function evalFormula(text: string): number | null {
  const src = text.trim().replace(/^=/, '').replace(/×|x|X/g, '*').replace(/÷|:/g, '/')
  const tokens: (number | string)[] = []
  let i = 0
  while (i < src.length) {
    const ch = src[i]
    if (/\s/.test(ch)) {
      i++
      continue
    }
    if (/[\d.,]/.test(ch)) {
      let j = i
      while (j < src.length && /[\d.,]/.test(src[j])) j++
      const raw = src.slice(i, j).replace(',', '.')
      if ((raw.match(/\./g) ?? []).length > 1) return null
      const v = Number(raw)
      if (!Number.isFinite(v)) return null
      tokens.push(v)
      i = j
      continue
    }
    if ('+-*/()%'.includes(ch)) {
      tokens.push(ch)
      i++
      continue
    }
    return null
  }
  if (!tokens.length) return null

  let p = 0
  const peek = () => tokens[p]
  // wyrażenie: składnik (+|- składnik)*
  const expr = (): number | null => {
    let left = term()
    if (left == null) return null
    while (peek() === '+' || peek() === '-') {
      const op = tokens[p++]
      // „100-15%” = 100 minus 15% ze 100 (jak w kalkulatorze)
      const right = term(left)
      if (right == null) return null
      left = op === '+' ? left + right : left - right
    }
    return left
  }
  // składnik: czynnik (*|/ czynnik)*
  const term = (base?: number): number | null => {
    let left = factor(base)
    if (left == null) return null
    while (peek() === '*' || peek() === '/') {
      const op = tokens[p++]
      const right = factor()
      if (right == null) return null
      if (op === '/' && right === 0) return null
      left = op === '*' ? left * right : left / right
    }
    return left
  }
  const factor = (base?: number): number | null => {
    const t = peek()
    let v: number | null
    if (t === '-' || t === '+') {
      p++
      const inner = factor(base)
      v = inner == null ? null : t === '-' ? -inner : inner
      return v
    }
    if (t === '(') {
      p++
      v = expr()
      if (v == null || tokens[p++] !== ')') return null
    } else if (typeof t === 'number') {
      p++
      v = t
    } else return null
    if (peek() === '%') {
      p++
      v = base != null ? (base * v) / 100 : v / 100
    }
    return v
  }
  const result = expr()
  if (result == null || p !== tokens.length || !Number.isFinite(result)) return null
  return result
}

/** Wynik formuły jako tekst do pola kwoty (2 miejsca po przecinku, bez zbędnych zer). */
export function formulaValue(text: string): string | null {
  const v = evalFormula(text)
  if (v == null) return null
  return String(Math.round((v + Number.EPSILON) * 100) / 100)
}
