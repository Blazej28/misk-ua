import { describe, expect, it } from 'vitest'
import { toPem } from '@/lib/ksef/client-connect'

describe('certyfikat klienta jako PEM', () => {
  it('PEM zostaje, base64 DER dostaje nagłówki', () => {
    expect(toPem('-----BEGIN CERTIFICATE-----\nAAA\n-----END CERTIFICATE-----\n')).toBe(
      '-----BEGIN CERTIFICATE-----\nAAA\n-----END CERTIFICATE-----',
    )
    const b64 = 'A'.repeat(70)
    expect(toPem(b64)).toBe(`-----BEGIN CERTIFICATE-----\n${'A'.repeat(64)}\nAAAAAA\n-----END CERTIFICATE-----`)
  })
})
