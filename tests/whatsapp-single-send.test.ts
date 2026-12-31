import fs from 'fs'
import path from 'path'
import { describe, expect, it } from 'vitest'

/**
 * Przegląd architektury F-20: tekst i pliki WhatsApp wysyła tylko lib/whatsapp/send.ts (deliverWhatsApp i funkcje
 * nad nim) – tam jest blokada demo; bezpośrednie metaSendText/metaSendMedia gdzie indziej ją omijały (Centrum AI).
 */
function files(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) return e.name === 'node_modules' ? [] : files(p)
    return /\.(ts|tsx)$/.test(e.name) ? [p] : []
  })
}

describe('jedna wysyłka WhatsApp', () => {
  it('metaSendText / metaSendMedia tylko w lib/whatsapp/send.ts i meta.ts', () => {
    const root = path.resolve(__dirname, '..')
    const allowed = new Set(['lib/whatsapp/send.ts', 'lib/whatsapp/meta.ts'])
    const bad = ['app', 'lib', 'components']
      .flatMap(d => files(path.join(root, d)))
      .map(f => path.relative(root, f).split(path.sep).join('/'))
      .filter(f => !allowed.has(f) && /\bmetaSend(Text|Media)\b/.test(fs.readFileSync(path.join(root, f), 'utf8')))
    expect(bad).toEqual([])
  })

  it('bramkę SMS (SMSAPI) woła tylko lib/comm/sms.ts (F-19)', () => {
    const root = path.resolve(__dirname, '..')
    const bad = ['app', 'lib']
      .flatMap(d => files(path.join(root, d)))
      .map(f => path.relative(root, f).split(path.sep).join('/'))
      .filter(f => f !== 'lib/comm/sms.ts')
      .filter(f => /smsApiUrl\b(?!:)|SMSAPI_URL/.test(fs.readFileSync(path.join(root, f), 'utf8')))
    expect(bad).toEqual([])
  })
})
