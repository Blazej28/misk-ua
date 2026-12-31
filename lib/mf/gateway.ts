/**
 * Wysyłka plików JPK (JPK_V7M/K, JPK_KR_PD, JPK_PKPIR, JPK_EWP…) do bramki MF e-dokumenty.mf.gov.pl
 * wg „Specyfikacji interfejsów usług JPK” (InitUploadSigned → Put Blob → FinishUpload → Status/UPO).
 *
 * 1. XML → ZIP (DEFLATE, jeden plik) → AES-256-CBC/PKCS#7 z losowym kluczem i IV.
 * 2. Klucz AES szyfrowany RSA/PKCS#1 certyfikatem MF.
 * 3. Metadane InitUpload uwierzytelnione albo danymi autoryzującymi (AuthData, osoby fizyczne),
 *    albo podpisem kwalifikowanym / zaufanym (XAdES-BES złożony poza programem).
 */

import crypto from 'node:crypto'
import { zipSync } from 'fflate'
import { MF_JPK_CERT_PROD, MF_JPK_CERT_TEST } from './mf-certs'
import { isRecoveryMode, RECOVERY_BLOCKED_MESSAGE } from '@/lib/kopie/tryb-odtworzenia'

export type MfEnv = 'prod' | 'test'
export const MF_GATEWAY: Record<MfEnv, string> = {
  prod: 'https://e-dokumenty.mf.gov.pl/api/Storage',
  test: 'https://test-e-dokumenty.mf.gov.pl/api/Storage',
}
const PART_LIMIT = 60 * 1024 * 1024

export interface FormCode {
  code: string
  systemCode: string
  schemaVersion: string
}

/** KodFormularza z nagłówka pliku JPK (np. JPK_VAT, kodSystemowy="JPK_V7M (3)", wersjaSchemy="1-0E"). */
export function readFormCode(xml: string): FormCode {
  const m = xml.match(/<(?:\w+:)?KodFormularza\b([^>]*)>([^<]+)</)
  if (!m) throw new Error('W pliku brak elementu KodFormularza')
  const attr = (n: string) => m[1].match(new RegExp(`${n}="([^"]+)"`))?.[1] ?? ''
  const out = { code: m[2].trim(), systemCode: attr('kodSystemowy'), schemaVersion: attr('wersjaSchemy') }
  if (!out.systemCode || !out.schemaVersion) throw new Error('KodFormularza bez atrybutów kodSystemowy / wersjaSchemy')
  return out
}

export interface AuthPerson {
  nip: string
  firstName: string
  lastName: string
  birthDate: string
  /** przychód z zeznania rocznego sprzed dwóch lat (0, gdy nie było) */
  amount: number
}

/** Dane autoryzujące wg SIG-2008_v2-0.xsd. */
export function authDataXml(p: AuthPerson): string {
  const esc = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  return (
    '<?xml version="1.0" encoding="UTF-8"?>' +
    '<podp:DaneAutoryzujace xmlns:podp="http://e-deklaracje.mf.gov.pl/Repozytorium/Definicje/Podpis/">' +
    `<podp:NIP>${p.nip.replace(/\D/g, '')}</podp:NIP>` +
    `<podp:ImiePierwsze>${esc(p.firstName.trim().toUpperCase())}</podp:ImiePierwsze>` +
    `<podp:Nazwisko>${esc(p.lastName.trim().toUpperCase())}</podp:Nazwisko>` +
    `<podp:DataUrodzenia>${p.birthDate}</podp:DataUrodzenia>` +
    `<podp:Kwota>${(Math.round((Number(p.amount) || 0) * 100) / 100).toFixed(2)}</podp:Kwota>` +
    '</podp:DaneAutoryzujace>'
  )
}

export interface PreparedUpload {
  fileName: string
  /** metadane do podpisu (bez AuthData) albo gotowe (z AuthData) */
  initUpload: string
  parts: { name: string; data: Buffer; md5: string }[]
}

const b64 = (b: Buffer) => b.toString('base64')

function aes(key: Buffer, iv: Buffer, data: Buffer): Buffer {
  const c = crypto.createCipheriv('aes-256-cbc', key, iv)
  return Buffer.concat([c.update(data), c.final()])
}

export function certFor(env: MfEnv): string {
  return (
    (env === 'prod' ? process.env.MF_JPK_CERT_PROD : process.env.MF_JPK_CERT_TEST) ||
    (env === 'prod' ? MF_JPK_CERT_PROD : MF_JPK_CERT_TEST)
  )
}

/** Przygotowuje zaszyfrowane części i metadane InitUpload. */
export function prepareUpload(
  xml: string,
  opts: {
    fileName: string
    env: MfEnv
    auth?: AuthPerson | null
    documentType?: 'JPK' | 'JPKAH'
    key?: Buffer
    iv?: Buffer
  },
): PreparedUpload {
  const fileName = opts.fileName.replace(/[^a-zA-Z0-9_.-]/g, '_').slice(0, 50)
  if (fileName.length < 5) throw new Error('Za krótka nazwa pliku')
  const body = Buffer.from(xml, 'utf8')
  const form = readFormCode(xml)
  const zip = Buffer.from(zipSync({ [fileName]: new Uint8Array(body) }, { level: 9 }))
  const key = opts.key ?? crypto.randomBytes(32)
  const iv = opts.iv ?? crypto.randomBytes(16)
  const parts: PreparedUpload['parts'] = []
  const count = Math.max(1, Math.ceil(zip.length / PART_LIMIT))
  for (let i = 0; i < count; i++) {
    const chunk = zip.subarray(i * PART_LIMIT, (i + 1) * PART_LIMIT)
    const enc = aes(key, iv, chunk)
    const name = count === 1 ? `${fileName}.zip.aes` : `${fileName}.zip.${String(i + 1).padStart(3, '0')}.aes`
    parts.push({ name, data: enc, md5: b64(crypto.createHash('md5').update(enc).digest()) })
  }
  const encKey = b64(crypto.publicEncrypt({ key: certFor(opts.env), padding: crypto.constants.RSA_PKCS1_PADDING }, key))
  const authData = opts.auth ? b64(aes(key, iv, Buffer.from(authDataXml(opts.auth), 'utf8'))) : null
  const initUpload =
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<InitUpload xmlns="http://e-dokumenty.mf.gov.pl">' +
    `<DocumentType>${opts.documentType ?? 'JPK'}</DocumentType>` +
    '<Version>01.02.01.20160617</Version>' +
    `<EncryptionKey algorithm="RSA" mode="ECB" padding="PKCS#1" encoding="Base64">${encKey}</EncryptionKey>` +
    '<DocumentList><Document>' +
    `<FormCode systemCode="${form.systemCode}" schemaVersion="${form.schemaVersion}">${form.code}</FormCode>` +
    `<FileName>${fileName}</FileName>` +
    `<ContentLength>${body.length}</ContentLength>` +
    `<HashValue algorithm="SHA-256" encoding="Base64">${b64(crypto.createHash('sha256').update(body).digest())}</HashValue>` +
    `<FileSignatureList filesNumber="${parts.length}">` +
    '<Packaging><SplitZip type="split" mode="zip"/></Packaging>' +
    `<Encryption><AES size="256" block="16" mode="CBC" padding="PKCS#7"><IV bytes="16" encoding="Base64">${b64(iv)}</IV></AES></Encryption>` +
    parts
      .map(
        (p, i) =>
          `<FileSignature><OrdinalNumber>${i + 1}</OrdinalNumber><FileName>${p.name}</FileName><ContentLength>${p.data.length}</ContentLength><HashValue algorithm="MD5" encoding="Base64">${p.md5}</HashValue></FileSignature>`,
      )
      .join('') +
    '</FileSignatureList>' +
    '</Document></DocumentList>' +
    (authData ? `<AuthData>${authData}</AuthData>` : '') +
    '</InitUpload>'
  return { fileName, initUpload, parts }
}

export class MfError extends Error {
  constructor(
    message: string,
    public code?: string | number,
    public details?: unknown,
  ) {
    super(message)
  }
}

/** Bramka nie dała pewnej odpowiedzi (np. 502/504 pośrednika): plik mógł zostać przyjęty, wynik trzeba sprawdzić. */
export class MfNoResponseError extends MfError {}

async function json(res: Response) {
  const t = await res.text()
  try {
    return t ? JSON.parse(t) : {}
  } catch {
    return { Message: t.slice(0, 300) }
  }
}

/** InitUploadSigned → Put Blob → FinishUpload. Zwraca numer referencyjny. */
export async function sendUpload(
  env: MfEnv,
  initUpload: string,
  parts: { name: string; data: Buffer }[],
  opts: { onReference?: (ref: string) => Promise<void> } = {},
): Promise<string> {
  if (isRecoveryMode()) throw new Error(RECOVERY_BLOCKED_MESSAGE)
  const base = MF_GATEWAY[env]
  const init = await fetch(`${base}/InitUploadSigned`, {
    signal: AbortSignal.timeout(60_000),
    method: 'POST',
    headers: { 'Content-Type': 'application/xml' },
    body: initUpload,
  })
  const ij = await json(init)
  if (!init.ok)
    throw new MfError(
      `MF odrzuciło metadane: ${ij.Message ?? init.status}${ij.Errors ? ' – ' + [].concat(ij.Errors).join('; ') : ''}`,
      ij.Code,
      ij,
    )
  const ref: string = String(ij.ReferenceNumber ?? '').trim()
  // Numer referencyjny zapisujemy od razu (audyt A-02): gdy dalsza część przerwie się bez odpowiedzi,
  // wynik da się sprawdzić w MF zamiast wysyłać plik drugi raz
  if (ref && opts.onReference) await opts.onReference(ref)
  const list: {
    BlobName: string
    FileName: string
    Url: string
    Method: string
    HeaderList: { Key: string; Value: string }[]
  }[] = ij.RequestToUploadFileList ?? []
  for (const r of list) {
    const part = parts.find(p => p.name === r.FileName)
    if (!part) throw new MfError(`Brak części ${r.FileName}`)
    const headers: Record<string, string> = {}
    for (const h of r.HeaderList ?? []) headers[h.Key] = h.Value
    const put = await fetch(r.Url, {
      method: r.Method || 'PUT',
      headers,
      body: new Uint8Array(part.data),
      signal: AbortSignal.timeout(120_000),
    })
    if (put.status !== 201)
      throw new MfError(
        `Nie udało się wysłać części ${r.FileName} (HTTP ${put.status})`,
        put.status,
        (await put.text()).slice(0, 500),
      )
  }
  const fin = await fetch(`${base}/FinishUpload`, {
    signal: AbortSignal.timeout(60_000),
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ReferenceNumber: ref, AzureBlobNameList: list.map(r => r.BlobName) }),
  })
  if (!fin.ok) {
    const fj = await json(fin)
    // 5xx i 408 przychodzą też wtedy, gdy MF zamknęło sesję, a odpowiedź zginęła po drodze (audyt SEC-14)
    const Err = fin.status >= 500 || fin.status === 408 ? MfNoResponseError : MfError
    throw new Err(`MF nie zakończyło sesji: ${fj.Message ?? fin.status}`, fin.status, fj)
  }
  return ref
}

export interface MfStatus {
  code: number
  description: string
  details?: string
  upo?: string | null
  timestamp?: string
}

export async function checkStatus(env: MfEnv, reference: string): Promise<MfStatus> {
  const res = await fetch(`${MF_GATEWAY[env]}/Status/${encodeURIComponent(reference)}`, {
    cache: 'no-store',
    signal: AbortSignal.timeout(30_000),
  })
  const j = await json(res)
  if (!res.ok) throw new MfError(`MF nie zwróciło statusu: ${j.Message ?? res.status}`, res.status, j)
  return {
    code: Number(j.Code),
    description: String(j.Description ?? ''),
    details: j.Details,
    upo: j.Upo || null,
    timestamp: j.Timestamp,
  }
}

/** Status końcowy: 200 = UPO, 3xx w toku (poza 300), 4xx = odrzucony. */
export const statusKind = (code: number): 'done' | 'pending' | 'rejected' =>
  code === 200 ? 'done' : code >= 400 || code === 300 ? 'rejected' : 'pending'
