import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Strażnik wywołań modeli AI (FINAL HARDENING, pkt 7).
 * Każde wywołanie modelu idzie przez lib/ai (private.ts – prywatność ZDR, tracked.ts/budget.ts – limit kosztu firmy).
 * Wyjątki są jawne, z uzasadnieniem i mechanizmem limitu; nieaktualny wyjątek też jest błędem.
 * Test statyczny (czyta kod), więc łapie nowe wywołania zanim trafią na produkcję.
 */
const MODEL_FNS = [
  'generateText',
  'streamText',
  'generateObject',
  'streamObject',
  'embed',
  'embedMany',
  'generateImage',
  'experimental_generateImage',
  'experimental_transcribe',
  'experimental_generateSpeech',
]
const CALL_RE = new RegExp(`(?<![.\\w])(${MODEL_FNS.join('|')})\\s*\\(`)
const PROVIDER_IMPORT_RE =
  /from\s+['"](openai|@anthropic-ai\/sdk|@ai-sdk\/[\w-]+|@google\/genai|@google\/generative-ai|@mistralai\/[\w-]+|groq-sdk|cohere-ai)['"]/
const PROVIDER_URL_RE =
  /https:\/\/(api\.openai\.com|api\.elevenlabs\.io|api\.anthropic\.com|generativelanguage\.googleapis\.com|api\.perplexity\.ai|api\.mistral\.ai|api\.groq\.com|ai-gateway\.vercel\.sh)/
// Sam zapis zużycia (recordAiTokens) nie jest limitem: limit sprawdza assertAiBudget (także w generateTextTracked)
// przed wywołaniem modelu (audyt 20.12.2026 S4-N02 – ok. 30 modułów tylko zapisywało tokeny).
const BUDGET_RE = /\b(assertAiBudget|generateTextTracked|aiBudgetExceeded|aiBudgetExceededLimit)\b/

/** Bezpośrednie wywołania dostawcy (poza AI Gateway / lib/ai) – plik: uzasadnienie i limit. */
const DIRECT_PROVIDER_EXCEPTIONS: Record<string, string> = {
  'lib/it-projects/providers.ts':
    'Projekty informatyczne: odczyt raportów kosztów i zużycia (organization/costs, cost_report) kluczem klienta z jego konta; żadnego wywołania modelu.',
  'app/api/si-msk/glos/route.ts':
    'Głos MiSKi (TTS OpenAI): Gateway nie obsługuje mowy; limit keyRateLimited 10 min i doba na osobę, tylko zalogowani.',
  'lib/si-msk/elevenlabs.ts':
    'Głos MiSKi (ElevenLabs): Gateway nie obsługuje mowy; wołany tylko z app/api/si-msk/glos za tym samym limitem keyRateLimited i z lib/tour/record-clip.ts (teksty samouczków, każdy raz; limit na dobę rezerwowany w bazie, misk_tutorial_voice_claim).',
}

/** Funkcje modelu importowane wprost z „ai” (z pominięciem lib/ai/private.ts) – plik: uzasadnienie. */
const SDK_IMPORT_EXCEPTIONS: Record<string, string> = {}

/** Wywołania bez budżetu firmy (assertAiBudget/recordAiTokens) – mają własny limit; plik: jaki. */
const OWN_LIMIT_EXCEPTIONS: Record<string, string> = {}

function files(dir: string): string[] {
  return readdirSync(dir).flatMap(n => {
    const p = join(dir, n)
    if (statSync(p).isDirectory()) return n === 'node_modules' ? [] : files(p)
    return /\.(ts|tsx)$/.test(n) && !/\.test\.tsx?$/.test(n) ? [p] : []
  })
}
const code = (src: string) =>
  src
    .split('\n')
    .filter(l => !/^\s*(\/\/|\*|\/\*)/.test(l))
    .join('\n')

const ALL = ['app', 'lib', 'components'].flatMap(files).filter(f => !f.startsWith(join('lib', 'ai') + '/'))
const SRC = new Map(ALL.map(f => [f, code(readFileSync(f, 'utf8'))]))

describe('strażnik wywołań AI', () => {
  it('nikt nie woła dostawcy AI wprost (SDK albo adres API) poza jawnymi wyjątkami', () => {
    const bad = [...SRC]
      .filter(([f, s]) => (PROVIDER_IMPORT_RE.test(s) || PROVIDER_URL_RE.test(s)) && !DIRECT_PROVIDER_EXCEPTIONS[f])
      .map(([f]) => f)
    expect(bad).toEqual([])
  })

  it('funkcje modelu nie są importowane wprost z „ai” (tylko przez lib/ai/private.ts), poza wyjątkami', () => {
    const re = new RegExp(`import\\s*\\{[^}]*\\b(${MODEL_FNS.join('|')})\\b[^}]*\\}\\s*from\\s*['"]ai['"]`)
    const bad = [...SRC].filter(([f, s]) => re.test(s) && !SDK_IMPORT_EXCEPTIONS[f]).map(([f]) => f)
    expect(bad).toEqual([])
  })

  it('każde wywołanie modelu ma limit kosztu firmy albo jawny własny limit', () => {
    const bad = [...SRC]
      .filter(
        ([f, s]) => CALL_RE.test(s) && !BUDGET_RE.test(s) && !OWN_LIMIT_EXCEPTIONS[f] && !SDK_IMPORT_EXCEPTIONS[f],
      )
      .map(([f]) => f)
    expect(bad).toEqual([])
  })

  it('wyjątki są aktualne (plik istnieje i nadal potrzebuje wyjątku) i mają uzasadnienie', () => {
    const stale: string[] = []
    for (const [f, why] of Object.entries(DIRECT_PROVIDER_EXCEPTIONS)) {
      const s = existsSync(f) ? code(readFileSync(f, 'utf8')) : ''
      if (!(PROVIDER_IMPORT_RE.test(s) || PROVIDER_URL_RE.test(s)) || why.length < 30) stale.push(f)
    }
    for (const [f, why] of Object.entries({ ...SDK_IMPORT_EXCEPTIONS, ...OWN_LIMIT_EXCEPTIONS })) {
      const s = existsSync(f) ? code(readFileSync(f, 'utf8')) : ''
      if (!CALL_RE.test(s) || why.length < 30) stale.push(f)
    }
    for (const f of Object.keys(OWN_LIMIT_EXCEPTIONS))
      if (BUDGET_RE.test(code(readFileSync(f, 'utf8')))) stale.push(`${f} (ma już budżet – usuń wyjątek)`)
    expect(stale).toEqual([])
  })

  it('wzorzec wykrywa nowe wywołanie bez limitu (kontrola samego strażnika)', () => {
    const sample = "import { generateText } from '@/lib/ai/private'\nconst r = await generateText({ model, prompt })"
    expect(CALL_RE.test(sample) && !BUDGET_RE.test(sample)).toBe(true)
    expect(CALL_RE.test('x.generateText(1)')).toBe(false)
    expect(PROVIDER_IMPORT_RE.test("import OpenAI from 'openai'")).toBe(true)
  })
})
