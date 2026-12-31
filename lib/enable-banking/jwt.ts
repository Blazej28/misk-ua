import { createSign } from 'crypto'

/**
 * JWT dla Enable Banking API: RS256, nagłówek { typ: 'JWT', alg: 'RS256', kid: <application id> },
 * claims { iss: 'enablebanking.com', aud: 'api.enablebanking.com', iat, exp }. API odrzuca tokeny dłuższe niż 24 h,
 * więc wystawiamy krótkie (domyślnie 1 h) i podpisujemy przy każdym wywołaniu po stronie serwera.
 */

const b64url = (b: Buffer | string) =>
  Buffer.from(b).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_')

export const MAX_JWT_TTL = 86_400

export function signEbJwt(
  appId: string,
  privateKeyPem: string,
  opts: { ttlSeconds?: number; now?: number } = {},
): string {
  const ttl = Math.min(Math.max(opts.ttlSeconds ?? 3600, 60), MAX_JWT_TTL)
  const iat = Math.floor((opts.now ?? Date.now()) / 1000)
  const header = { typ: 'JWT', alg: 'RS256', kid: appId }
  const payload = { iss: 'enablebanking.com', aud: 'api.enablebanking.com', iat, exp: iat + ttl }
  const input = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(payload))}`
  const signature = createSign('RSA-SHA256').update(input).sign(privateKeyPem)
  return `${input}.${b64url(signature)}`
}
