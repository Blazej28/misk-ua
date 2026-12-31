/** Inicjały i kolor pola firmy, która nie ma wgranego logo (przełącznik firm). */

const TONES = [
  'bg-emerald-500/15 text-emerald-800 dark:text-emerald-200',
  'bg-sky-500/15 text-sky-800 dark:text-sky-200',
  'bg-violet-500/15 text-violet-800 dark:text-violet-200',
  'bg-amber-500/20 text-amber-900 dark:text-amber-200',
  'bg-rose-500/15 text-rose-800 dark:text-rose-200',
  'bg-teal-500/15 text-teal-800 dark:text-teal-200',
]

/** Ta sama firma ma zawsze ten sam kolor. */
export function logoTone(id: string): string {
  let sum = 0
  for (const ch of id) sum = (sum * 31 + ch.charCodeAt(0)) >>> 0
  return TONES[sum % TONES.length]
}

/** „Budmar Remonty” → „BR”, „Kowalski” → „KO”. Pomija znaki, które nie są literą ani cyfrą. */
export function companyInitials(name: string): string {
  const words = name.match(/[\p{L}\p{N}]+/gu) ?? []
  if (!words.length) return '?'
  const text = words.length > 1 ? words[0]![0]! + words[1]![0]! : words[0]!.slice(0, 2)
  return text.toUpperCase()
}
