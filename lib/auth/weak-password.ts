import { createHash, randomBytes } from 'crypto'

/**
 * Hasła zbyt proste, by chroniły konto z danymi firmy (najczęstsze hasła z wycieków i stare hasło domyślne 12345678).
 * Takim hasłem nie zalogujesz się na prawdziwe konto (tylko konta demo) i nie ustawisz go jako nowego.
 */
const WEAK = new Set([
  '12345678',
  '123456789',
  '1234567890',
  '0123456789',
  '87654321',
  '11111111',
  '00000000',
  '12341234',
  '11223344',
  '12121212',
  '123123123',
  'password',
  'password1',
  'password123',
  'haslo123',
  'haslo1234',
  'qwerty123',
  'qwertyuiop',
  'qwerty12',
  'abc12345',
  'abcd1234',
  'iloveyou',
  'admin123',
  'administrator',
  'zaq12wsx',
  '1qaz2wsx',
  'misk1234',
  'superksiegowa',
  'ksiegowa1',
  'heslo123',
  'parol123',
  'пароль123',
])

export function isWeakPassword(password: string): boolean {
  const p = password.trim().toLowerCase()
  if (WEAK.has(p)) return true
  // Ta sama cyfra/znak powtórzony (np. aaaaaaaa, 99999999)
  return p.length > 0 && new Set(p).size <= 2
}

/** Losowe hasło startowe (konto zakładane przez obsługę): osoba ustawia własne przez „Nie pamiętasz hasła?”. */
export function randomTemporaryPassword(): string {
  return randomBytes(12).toString('base64url')
}

/**
 * Czy hasło jest w bazie haseł z wycieków (Have I Been Pwned, metoda k-anonimowości):
 * wysyłamy tylko 5 pierwszych znaków skrótu SHA-1, nigdy hasła ani pełnego skrótu, a odpowiedź
 * jest wypełniana losowymi wpisami (Add-Padding), więc serwis nie wie, jakie hasło sprawdzamy.
 * Gdy serwis nie odpowie w 2 s, nie blokujemy (pozostałe zabezpieczenia działają dalej).
 */
export async function isBreachedPassword(password: string): Promise<boolean> {
  if (process.env.MISK_PWNED_CHECK === '0' || !password) return false
  const sha1 = createHash('sha1').update(password, 'utf8').digest('hex').toUpperCase()
  const prefix = sha1.slice(0, 5)
  const suffix = sha1.slice(5)
  try {
    const res = await fetch(`https://api.pwnedpasswords.com/range/${prefix}`, {
      headers: { 'Add-Padding': 'true', 'User-Agent': 'MiSK-password-check' },
      signal: AbortSignal.timeout(2000),
      cache: 'no-store',
    })
    if (!res.ok) return false
    const body = await res.text()
    for (const line of body.split('\n')) {
      const [hash, count] = line.trim().split(':')
      if (hash === suffix && Number(count) > 0) return true
    }
    return false
  } catch {
    return false
  }
}
