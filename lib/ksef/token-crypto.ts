import { ksefApiBase } from '@/lib/ksef/environment'
import { ksefHttp } from '@/lib/ksef/http'
import { constants, publicEncrypt, X509Certificate } from 'crypto'

const KSEF_BASE = ksefApiBase()

/** Klucz publiczny KSeF do szyfrowania tokenów KSeF (usage: KsefTokenEncryption) */
export async function ksefTokenPublicKey() {
  const { data } = await ksefHttp.get(`${KSEF_BASE}/security/public-key-certificates`, {
    headers: { Accept: 'application/json' },
  })
  const now = Date.now()
  const certs = (Array.isArray(data) ? data : []).filter(
    (c: any) =>
      Array.isArray(c?.usage) && c.usage.includes('KsefTokenEncryption') && (!c.validTo || Date.parse(c.validTo) > now),
  )
  if (!certs.length) throw new Error('KSeF nie udostępnił klucza do szyfrowania tokenów. Spróbuj później.')
  return new X509Certificate(Buffer.from(certs[0].certificate, 'base64')).publicKey
}

/** „token|timestampMs” zaszyfrowane RSA-OAEP SHA-256 kluczem KSeF (POST /auth/ksef-token) */
export function encryptKsefToken(
  token: string,
  timestampMs: number,
  publicKey: Parameters<typeof publicEncrypt>[0],
): string {
  return publicEncrypt(
    { key: publicKey as any, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' },
    Buffer.from(`${token}|${timestampMs}`, 'utf8'),
  ).toString('base64')
}
