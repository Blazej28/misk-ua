import { lookup } from 'dns/promises'
import { isIP, type LookupFunction } from 'net'

/**
 * Adresy sieci wewnętrznych i specjalnych (SSRF): pętla zwrotna, sieci prywatne, link-local (metadane chmury
 * 169.254.169.254), CGNAT, multicast i zarezerwowane. Wspólne dla poczty (lib/mail/host-guard.ts) i pobierania
 * plików z adresów spoza aplikacji (lib/tenders/files.ts).
 */
export function isPrivateV4(ip: string): boolean {
  if (isIP(ip) !== 4) return true
  const [a, b, c] = ip.split('.').map(Number)
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127) ||
    // Protokoły IETF, dokumentacja, dawny 6to4 i testy wydajności (RFC 6890)
    (a === 192 && b === 0 && (c === 0 || c === 2)) ||
    (a === 192 && b === 88 && c === 99) ||
    (a === 198 && (b === 18 || b === 19)) ||
    (a === 198 && b === 51 && c === 100) ||
    (a === 203 && b === 0 && c === 113) ||
    a >= 224
  )
}

/** Osiem grup 16-bitowych adresu IPv6 (dowolny poprawny zapis, także `::ffff:1.2.3.4` i `fe80::1%eth0`) albo null. */
function v6Groups(ip: string): number[] | null {
  let v = ip.split('%')[0]
  if (isIP(v) !== 6) return null
  const dotted = /(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(v)
  if (dotted) {
    const [a, b, c, d] = dotted.slice(1).map(Number)
    v = `${v.slice(0, dotted.index)}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`
  }
  const part = (s: string) => (s ? s.split(':').map(g => parseInt(g, 16)) : [])
  const [head, tail] = v.split('::')
  if (tail === undefined) return part(head)
  const h = part(head)
  const t = part(tail)
  return [...h, ...Array<number>(8 - h.length - t.length).fill(0), ...t]
}

const embeddedV4 = (hi: number, lo: number) => `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`

/**
 * Lista dozwolonych zamiast zabronionych: publiczne są tylko adresy z 2000::/3 bez podsieci specjalnych (IANA), a adres
 * IPv4 zapisany w IPv6 (::ffff:0:0/96, NAT64 64:ff9b::/96) tak jak ten IPv4 – w każdym zapisie, także szesnastkowym
 * (audyt 22.12.2026, S02). Pętla zwrotna, fe80::/10, fc00::/7, ff00::/8 i cała reszta = wewnętrzne.
 */
export function isPrivateV6(ip: string): boolean {
  const g = v6Groups(ip)
  if (!g) return true
  const zero = (from: number, to: number) => g.slice(from, to).every(x => x === 0)
  if (zero(0, 5) && g[5] === 0xffff) return isPrivateV4(embeddedV4(g[6], g[7]))
  if (g[0] === 0x64 && g[1] === 0xff9b && zero(2, 6)) return isPrivateV4(embeddedV4(g[6], g[7]))
  if (g[0] < 0x2000 || g[0] > 0x3fff) return true
  return (
    (g[0] === 0x2001 && g[1] < 0x200) || // 2001::/23 (Teredo, ORCHID i inne protokoły IETF)
    (g[0] === 0x2001 && g[1] === 0xdb8) || // dokumentacja
    g[0] === 0x2002 || // 6to4 (zawiera adres IPv4)
    (g[0] === 0x3fff && g[1] < 0x1000) // dokumentacja
  )
}

export function isPrivateAddress(ip: string): boolean {
  const kind = isIP(ip)
  if (kind === 4) return isPrivateV4(ip)
  if (kind === 6) return isPrivateV6(ip)
  return true
}

/** Nazwa hosta bez kropki na końcu (`localhost.` = `localhost`) i małymi literami. */
export function normalizeHostname(host: string): string {
  return host.trim().toLowerCase().replace(/\.+$/, '')
}

/**
 * Czy nazwa hosta wskazuje wyłącznie adresy publiczne (sprawdzenie w DNS tuż przed połączeniem).
 * Adres IP zamiast nazwy, brak odpowiedzi DNS albo choć jeden adres wewnętrzny = nie.
 */
export async function resolvesToPublic(host: string): Promise<boolean> {
  const h = normalizeHostname(host)
  if (!h || isIP(h)) return false
  try {
    const addrs = await lookup(h, { all: true })
    return addrs.length > 0 && addrs.every(a => !isPrivateAddress(a.address))
  } catch {
    return false
  }
}

/** Adres odrzucony przy samym połączeniu (kod błędu z publicLookup). */
export const PRIVATE_ADDRESS_CODE = 'EPRIVATEADDR'

/**
 * `lookup` dla http/https.request: połączenie trafia dokładnie pod adres, który tu sprawdziliśmy. Sama kontrola DNS przed
 * połączeniem nie wystarcza, bo druga odpowiedź DNS może być inna (DNS rebinding).
 */
export const publicLookup: LookupFunction = (hostname, options, callback) => {
  lookup(normalizeHostname(hostname), { all: true }).then(
    addrs => {
      if (!addrs.length || addrs.some(a => isPrivateAddress(a.address)))
        return callback(Object.assign(new Error('adres niedozwolony'), { code: PRIVATE_ADDRESS_CODE }), '', 0)
      if (options.all) callback(null, addrs)
      else callback(null, addrs[0].address, addrs[0].family)
    },
    (e: NodeJS.ErrnoException) => callback(e, '', 0),
  )
}
