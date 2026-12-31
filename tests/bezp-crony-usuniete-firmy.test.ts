import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/**
 * Crony łączące się z zewnętrznymi usługami w imieniu firmy (KSeF, bank, sklepy) pomijają firmy usunięte
 * miękko (deleted_at). Wcześniej usunięta firma nadal pobierała faktury z KSeF i wyciągi z banku.
 */
const CASES: [string, RegExp][] = [
  ['app/api/cron/ksef-sync/route.ts', /from\('ksef_integrations'\)[\s\S]{0,400}\.is\('companies\.deleted_at', null\)/],
  [
    'lib/enable-banking/server.ts',
    /select\('id, companies!inner\(deleted_at\)'\)[\s\S]{0,120}\.is\('companies\.deleted_at', null\)/,
  ],
  ['lib/ecommerce/server.ts', /from\('shop_connections'\)[\s\S]{0,200}\.is\('companies\.deleted_at', null\)/],
  ['lib/ksef/permissions.ts', /select\('id, nip, is_demo'\)[\s\S]{0,120}\.is\('deleted_at', null\)/],
]

describe('crony pomijają usunięte firmy', () => {
  it.each(CASES)('%s', (file, re) => {
    expect(readFileSync(file, 'utf8')).toMatch(re)
  })
})
