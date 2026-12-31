/**
 * integracje zewnętrzne – limit czasu na każdym wywołaniu fetch po stronie serwera
 * i ochrona webhooków przed powtórką (Meta).
 */
import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync, statSync } from 'fs'
import path from 'path'
import { META_MESSAGE_MAX_AGE_MS, metaStatusesNotToOverwrite, webhookTooOld } from '@/lib/webhooks/replay'

const root = path.resolve(__dirname, '..')

/** Wywołania bez sygnału świadomie: wewnętrzne adresy aplikacji i opakowania fetch, które przekazują `init` dalej. */
const ALLOWED = new Set([
  'lib/http/client.ts', // klient przeglądarki (fetch do własnego API)
  'lib/whatsapp.ts', // '/api/whatsapp/send' – własne API
  'lib/ksef/import-selected-client.ts', // '/api/ksef/invoices/import' – własne API
  'lib/supabase/server.ts', // opakowanie klienta bazy: przekazuje init z supabase-js
  'app/api/ai/answer-feedback/route.ts', // własne /api/whatsapp/send
])

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name.startsWith('.')) continue
    const p = path.join(dir, name)
    if (statSync(p).isDirectory()) walk(p, out)
    else if (/\.ts$/.test(name)) out.push(p)
  }
  return out
}

function fetchCallsWithoutSignal(file: string): number[] {
  const s = readFileSync(file, 'utf8')
  if (/^\s*['"]use client['"]/.test(s)) return []
  const lines: number[] = []
  for (const m of s.matchAll(/(?<![\w.])fetch\(/g)) {
    let depth = 1
    let j = m.index! + m[0].length
    while (j < s.length && depth > 0) {
      if (s[j] === '(') depth++
      else if (s[j] === ')') depth--
      j++
    }
    const call = s.slice(m.index!, j)
    if (/signal|timeout/i.test(call)) continue
    const initVar = /,\s*(\w+)\s*\)$/.exec(call)
    if (initVar && new RegExp(`${initVar[1]}\\s*[:=][^;]*signal`).test(s)) continue
    lines.push(s.slice(0, m.index!).split('\n').length)
  }
  return lines
}

describe('fetch po stronie serwera ma limit czasu', () => {
  it('app/ i lib/: każde wywołanie fetch z AbortSignal (poza wewnętrznymi)', () => {
    const files = [...walk(path.join(root, 'app')), ...walk(path.join(root, 'lib'))]
    const bad: string[] = []
    for (const f of files) {
      const rel = path.relative(root, f)
      if (ALLOWED.has(rel)) continue
      for (const line of fetchCallsWithoutSignal(f)) bad.push(`${rel}:${line}`)
    }
    expect(bad).toEqual([])
  })

  it('web-push z opcją timeout', () => {
    const s = readFileSync(path.join(root, 'lib/push/send.ts'), 'utf8')
    const calls = [...s.matchAll(/sendNotification\(([\s\S]*?)\n\s*\)/g)]
    expect(calls.length).toBeGreaterThan(0)
    for (const c of calls) expect(c[1]).toMatch(/timeout:/)
  })
})

describe('webhooki – ochrona przed powtórką', () => {
  const now = Date.parse('2026-12-16T12:00:00Z')
  it('Meta: wiadomość starsza niż okno zajęć (6 dni) jest odrzucana', () => {
    const sec = (ms: number) => String(Math.floor(ms / 1000))
    expect(webhookTooOld(sec(now - 60_000), META_MESSAGE_MAX_AGE_MS, now)).toBe(false)
    expect(webhookTooOld(sec(now - 8 * 86_400_000), META_MESSAGE_MAX_AGE_MS, now)).toBe(true)
    expect(webhookTooOld('', META_MESSAGE_MAX_AGE_MS, now)).toBe(false)
  })

  it('Meta: status nie cofa się (powtórzony „sent” nie nadpisze „read”)', () => {
    expect(metaStatusesNotToOverwrite('sent')).toEqual(expect.arrayContaining(['sent', 'delivered', 'read']))
    expect(metaStatusesNotToOverwrite('delivered')).toEqual(expect.arrayContaining(['delivered', 'read']))
    expect(metaStatusesNotToOverwrite('delivered')).not.toContain('sent')
    expect(metaStatusesNotToOverwrite('failed')).toEqual(expect.arrayContaining(['read', 'delivered']))
  })

  it('Meta webhook: sprawdza wiek wiadomości i nie cofa statusu', () => {
    const s = readFileSync(path.join(root, 'lib/whatsapp/meta-process.ts'), 'utf8')
    expect(s).toMatch(/webhookTooOld\(m\.timestamp, META_MESSAGE_MAX_AGE_MS\)/)
    expect(s).toMatch(/metaStatusesNotToOverwrite\(s\.status\)/)
  })
})
