/**
 * KSeF certificate and environment utilities
 * Centralized helpers for loading cert PEM/Key from env vars
 */

export function getCertPem(): string {
  const raw = process.env.KSEF_CERT_PEM
  if (!raw) throw new Error('KSEF_CERT_PEM is not set')
  return raw.replace(/\\n/g, '\n')
}

export function getCertKey(): string {
  const raw = process.env.KSEF_CERT_KEY
  if (!raw) throw new Error('KSEF_CERT_KEY is not set')
  return raw.replace(/\\n/g, '\n')
}

export function getCertPassword(): string {
  return process.env.KSEF_CERT_PASSWORD ?? ''
}
