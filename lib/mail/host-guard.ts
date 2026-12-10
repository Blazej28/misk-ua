import { lookup } from 'dns/promises'
import { isIP } from 'net'
import { MailError } from './types'
import { MT } from './texts'

/** Porty, na których działają serwery poczty (inne odrzucamy, żeby nie łączyć się z dowolnymi usługami). */
export const MAIL_PORTS = new Set([25, 143, 465, 587, 993, 2525])

const HOST_RE = /^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i

function privateV4(ip: string): boolean {
  const [a, b] = ip.split('.').map(Number)
  return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224
}
function privateV6(ip: string): boolean {
  const v = ip.toLowerCase()
  if (v.startsWith('::ffff:')) return privateV4(v.slice(7))
  return v === '::' || v === '::1' || v.startsWith('fc') || v.startsWith('fd') || v.startsWith('fe80') || v.startsWith('ff')
}

/**
 * Serwer IMAP/SMTP podany przez użytkownika: tylko publiczna nazwa domeny na porcie pocztowym
 * (bez adresów sieci wewnętrznych serwera aplikacji).
 */
export async function assertPublicMailHost(host: string, port: number): Promise<void> {
  const h = host.trim().toLowerCase()
  if (!MAIL_PORTS.has(port)) throw new MailError(MT.errPort)
  if (isIP(h) || !HOST_RE.test(h) || h.endsWith('.local') || h.endsWith('.internal') || h === 'localhost') throw new MailError(MT.errHostPrivate)
  let addrs: { address: string; family: number }[] = []
  try {
    addrs = await lookup(h, { all: true })
  } catch {
    throw new MailError(MT.errConnect(h))
  }
  if (!addrs.length || addrs.some(a => (a.family === 6 ? privateV6(a.address) : privateV4(a.address)))) throw new MailError(MT.errHostPrivate)
}
