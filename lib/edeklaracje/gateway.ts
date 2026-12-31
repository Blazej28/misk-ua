/**
 * Bramka e-Deklaracje MF (SOAP, document/literal): wysyłka deklaracji PIT-4R, PIT-11, CIT-8 i zeznań rocznych PIT.
 * – sendUnsignDocument: deklaracja z danymi autoryzującymi (osoba fizyczna, bez podpisu),
 * – sendDocument: deklaracja podpisana podpisem kwalifikowanym (XAdES otoczony, cały plik),
 * – requestUPO: status przetwarzania i UPO po numerze referencyjnym.
 * Statusy: 200 = przyjęta, UPO gotowe; 3xx = w trakcie; 4xx = odrzucona;
 * 100/101 po wysłaniu = dokument NIE został przyjęty (błędny komunikat, prośba o ponowne przesłanie).
 */

export type EdekEnv = 'prod' | 'test'
import { isRecoveryMode, RECOVERY_BLOCKED_MESSAGE } from '@/lib/kopie/tryb-odtworzenia'
export const EDEK_GATEWAY: Record<EdekEnv, string> = {
  prod: 'https://bramka.e-deklaracje.mf.gov.pl/uslugi/dokumenty',
  test: 'https://test-bramka.edeklaracje.gov.pl/uslugi/dokumenty',
}
const NS = 'https://bramka.e-deklaracje.mf.gov.pl/xsd'

export class EdekError extends Error {}
/** Deklaracja mogła dotrzeć, ale nie znamy wyniku (limit czasu, zerwane połączenie, awaria albo nieczytelna odpowiedź). */
export class EdekNoResponseError extends EdekError {}

export const EDEK_UNKNOWN =
  'Bramka e-Deklaracji nie potwierdziła przyjęcia – deklaracja mogła dotrzeć, więc program nie wyśle jej drugi raz. Sprawdź w e-Urzędzie Skarbowym albo w urzędzie i uzgodnij tę wysyłkę: „Mam numer referencyjny” albo „Nie dotarła”.'

/** Połączenie w ogóle nie powstało, więc dokument na pewno nie wyszedł. */
const NOT_CONNECTED =
  /^(ENOTFOUND|EAI_AGAIN|ECONNREFUSED|EHOSTUNREACH|ENETUNREACH|UND_ERR_CONNECT_TIMEOUT|ERR_TLS_.*|CERT_.*|DEPTH_ZERO_SELF_SIGNED_CERT|SELF_SIGNED_CERT_IN_CHAIN|UNABLE_TO_.*)$/

function neverConnected(e: unknown): boolean {
  const c = (e as { cause?: { code?: string; errors?: { code?: string }[] } })?.cause
  const codes = c?.errors?.length ? c.errors.map(x => x.code) : [c?.code]
  return codes.every(x => NOT_CONNECTED.test(String(x ?? '')))
}

export interface EdekResult {
  refId?: string
  status: number
  description: string
  upo?: string
}

const decode = (s: string) =>
  s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&amp;/g, '&')

function tag(xml: string, name: string): string | undefined {
  const m = xml.match(new RegExp(`<(?:[\\w-]+:)?${name}\\b[^>]*>([\\s\\S]*?)</(?:[\\w-]+:)?${name}>`))
  if (!m) return undefined
  const v = m[1].trim()
  const cdata = v.match(/^<!\[CDATA\[([\s\S]*)\]\]>$/)
  return cdata ? cdata[1] : decode(v)
}

export function envelope(op: string, fields: Record<string, string>): string {
  const body = Object.entries(fields)
    .map(([k, v]) => `<x:${k}>${v}</x:${k}>`)
    .join('')
  return (
    '<?xml version="1.0" encoding="UTF-8"?>' +
    `<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:x="${NS}">` +
    `<soapenv:Header/><soapenv:Body><x:${op}>${body}</x:${op}></soapenv:Body></soapenv:Envelope>`
  )
}

/** Odpowiedź bramki → wynik (refId, status, statusOpis, upo). */
export function parseResponse(xml: string): EdekResult {
  const fault = tag(xml, 'faultstring')
  if (fault) throw new EdekError(`Bramka e-Deklaracji: ${fault}`)
  const raw = tag(xml, 'status')
  const status = Number(raw)
  if (!raw || !Number.isFinite(status))
    throw new EdekNoResponseError('Bramka e-Deklaracji zwróciła nieczytelną odpowiedź')
  const upo = tag(xml, 'upo')
  return {
    refId: tag(xml, 'refId') || undefined,
    status,
    description: tag(xml, 'statusOpis') ?? '',
    upo: upo && upo.includes('<') ? upo : undefined,
  }
}

async function call(env: EdekEnv, op: string, fields: Record<string, string>): Promise<EdekResult> {
  if (isRecoveryMode()) throw new Error(RECOVERY_BLOCKED_MESSAGE)
  let res: Response
  try {
    res = await fetch(EDEK_GATEWAY[env], {
      method: 'POST',
      headers: { 'Content-Type': 'text/xml; charset=utf-8', SOAPAction: `urn:${op}` },
      body: envelope(op, fields),
      signal: AbortSignal.timeout(45_000),
    })
  } catch (e) {
    const text = `Brak połączenia z bramką e-Deklaracji (${(e as Error).message})`
    throw neverConnected(e) ? new EdekError(text) : new EdekNoResponseError(text)
  }
  let text: string
  try {
    text = await res.text()
  } catch (e) {
    throw new EdekNoResponseError(`Bramka e-Deklaracji przerwała odpowiedź (${(e as Error).message})`)
  }
  if (!res.ok && !/faultstring|<(\w+:)?status>/.test(text))
    throw new (res.status >= 500 ? EdekNoResponseError : EdekError)(
      `Bramka e-Deklaracji odpowiedziała błędem HTTP ${res.status}`,
    )
  return parseResponse(text)
}

const b64 = (xml: string) => Buffer.from(xml, 'utf8').toString('base64')

/** Wysyłka jest przyjęta dopiero z numerem referencyjnym; 100/101 to prośba o ponowne przesłanie. */
async function accepted(sending: Promise<EdekResult>): Promise<EdekResult> {
  let r: EdekResult
  try {
    r = await sending
  } catch (e) {
    throw e instanceof EdekNoResponseError ? new EdekNoResponseError(EDEK_UNKNOWN) : e
  }
  if (r.status < 200)
    throw new EdekError(
      `Bramka e-Deklaracji nie przyjęła dokumentu (${r.status}: ${r.description || 'brak opisu'}). Wyślij go ponownie.`,
    )
  // Bez numeru nie da się pobrać UPO, więc przyjęcie bez niego to też wynik nieznany
  if (!r.refId && edekStatusKind(r.status) !== 'rejected') throw new EdekNoResponseError(EDEK_UNKNOWN)
  return r
}

/** Deklaracja z danymi autoryzującymi (bez podpisu). */
export function sendUnsigned(env: EdekEnv, xml: string) {
  return accepted(call(env, 'sendUnsignDocument', { document: b64(xml), language: 'pl', signatureType: 'PIT' }))
}

/** Deklaracja podpisana podpisem kwalifikowanym (XAdES). */
export function sendSigned(env: EdekEnv, xml: string) {
  return accepted(call(env, 'sendDocument', { document: b64(xml) }))
}

export function requestUpo(env: EdekEnv, refId: string) {
  return call(env, 'requestUPO', { refId, language: 'pl' })
}

/** Status dokumentu z numerem referencyjnym (100/102 = powtórz pytanie o UPO, dokument czeka). */
export function edekStatusKind(code: number): 'done' | 'rejected' | 'pending' {
  if (code === 200) return 'done'
  if (code >= 400) return 'rejected'
  return 'pending'
}

export const EDEK_SOURCES = ['pit4r', 'pit11', 'cit8', 'pit_roczny', 'pit_prywatny'] as const
export type EdekSource = (typeof EDEK_SOURCES)[number]
export const isEdekSource = (s: string): s is EdekSource => (EDEK_SOURCES as readonly string[]).includes(s)

/** Numer referencyjny wpisany przez użytkownika (bez odstępów); null = to nie wygląda na numer. */
export function cleanReference(v: unknown): string | null {
  const s = String(v ?? '').replace(/\s+/g, '')
  return /^[A-Za-z0-9-]{10,80}$/.test(s) ? s : null
}

/**
 * Czy UPO dotyczy innej deklaracji niż wysłana: inny NIP albo inny formularz. Porównujemy tylko to, co jest w UPO.
 * Zwraca opis różnicy albo null.
 */
export function upoMismatch(sentXml: string, upo: string): string | null {
  const nips = (xml: string) =>
    [...xml.matchAll(/<(?:[\w-]+:)?NIP\d?\b[^>]*>([^<]*)</g)]
      .map(m => m[1].replace(/\D/g, ''))
      .filter(n => n.length === 10)
  const form = (xml: string) => /kodSystemowy="([^"]+)"/.exec(xml)?.[1].replace(/\s/g, '')
  const upoNips = nips(upo)
  const own = nips(sentXml)
  if (upoNips.length && own.length && !upoNips.some(n => own.includes(n))) return 'inny NIP'
  const [a, b] = [form(sentXml), form(upo)]
  return a && b && a !== b ? `inny formularz (${b})` : null
}
