/** Adres e-mail częściowo zakryty: osoba z cudzym linkiem nie pozna pełnego adresu zaproszonego. */
export function maskEmail(e: string) {
  const [name, domain] = e.split('@')
  if (!domain) return e
  return `${name.slice(0, 2)}${'•'.repeat(Math.max(1, name.length - 2))}@${domain}`
}
