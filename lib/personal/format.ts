/** Kwoty w koncie prywatnym: spacja co 3 cyfry (także 4-cyfrowe), przecinek dziesiętny. */
const NBSP = ' '

function group(intPart: string): string {
  return intPart.replace(/\B(?=(\d{3})+(?!\d))/g, NBSP)
}

/** 1902386.37 → „1 902 386,37” */
export function fmtAmount(v: number | null | undefined, digits = 2): string {
  const x = Number.isFinite(v as number) ? (v as number) : 0
  const neg = x < 0
  const [i, d] = Math.abs(x).toFixed(digits).split('.')
  return `${neg ? '−' : ''}${group(i)}${d ? `,${d}` : ''}`
}

/** Wartość pola w trakcie pisania: „1902386,3” → „1 902 386,3”. Nie dodaje zer, nie zmienia tego, co ktoś pisze. */
export function fmtInput(raw: string): string {
  const s = String(raw ?? '').replace(/[\s ]/g, '')
  if (!s) return ''
  const m = /^(-?)(\d*)([.,]?)(\d*)$/.exec(s)
  if (!m) return s
  const [, sign, i, sep, d] = m
  return `${sign}${group(i)}${sep ? ',' : ''}${d}`
}

/** Z pola do zapisu: bez spacji, przecinek zostaje (parsowanie zamienia go na kropkę). */
export function unfmtInput(display: string): string {
  return String(display ?? '')
    .replace(/[\s ]/g, '')
    .replace(/[^\d,.-]/g, '')
}
