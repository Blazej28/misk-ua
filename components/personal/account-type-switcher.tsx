/** Czy ekran należy do konta prywatnego („Moje podatki”, /prywatne…). */
export const isPersonalPath = (p: string | null | undefined) => !!p && (p === '/prywatne' || p.startsWith('/prywatne/'))
