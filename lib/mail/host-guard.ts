import { lookup } from 'dns/promises'
import { isIP } from 'net'
import { MailError } from './types'
import { MT } from './texts'
import { isPrivateV4 as privateV4, isPrivateV6 as privateV6 } from '@/lib/security/public-address'

/** Porty, na których działają serwery poczty (inne odrzucamy, żeby nie łączyć się z dowolnymi usługami). */
export const MAIL_PORTS = new Set([25, 143, 465, 587, 993, 2525])

const HOST_RE = /^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i

/**
 * Serwer IMAP/SMTP podany przez użytkownika: tylko publiczna nazwa domeny na porcie pocztowym
 * (bez adresów sieci wewnętrznych serwera aplikacji).
 *
 * DNS rebinding (inna odpowiedź DNS przy sprawdzeniu, inna przy połączeniu): sprawdzamy przed każdym
 * połączeniem, łączymy się tylko na porty pocztowe (MAIL_PORTS), a TLS weryfikuje certyfikat dla podanej
 * nazwy hosta – usługa wewnętrzna pod podmienionym adresem nie przejdzie weryfikacji i nie dostanie loginu.
 * Funkcja działa na Vercelu (bez dostępu do sieci wewnętrznej z usługami bez TLS na tych portach).
 */
export async function assertPublicMailHost(host: string, port: number): Promise<void> {
  const h = host.trim().toLowerCase()
  if (!MAIL_PORTS.has(port)) throw new MailError(MT.errPort)
  if (isIP(h) || !HOST_RE.test(h) || h.endsWith('.local') || h.endsWith('.internal') || h === 'localhost')
    throw new MailError(MT.errHostPrivate)
  let addrs: { address: string; family: number }[] = []
  try {
    addrs = await lookup(h, { all: true })
  } catch {
    throw new MailError(MT.errConnect(h))
  }
  if (!addrs.length || addrs.some(a => (a.family === 6 ? privateV6(a.address) : privateV4(a.address))))
    throw new MailError(MT.errHostPrivate)
}
