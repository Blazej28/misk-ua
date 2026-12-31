import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { APICallError, stepCountIs, tool } from 'ai'
import { z } from 'zod'
import { anthropicModelId, officialSearchTool, shouldUseGateway } from '@/lib/ai/direct'
import { generateText } from '@/lib/ai/private'

type Call = { url: string; headers: Headers; body: Record<string, unknown> }
let calls: Call[] = []
let anthropicReplies: (() => Response)[] = []
let gatewayReplies: (() => Response)[] = []

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const claude = (content: unknown[], stop = 'end_turn') =>
  json({
    id: 'msg_1',
    type: 'message',
    role: 'assistant',
    model: 'claude-sonnet-5-5',
    content,
    stop_reason: stop,
    stop_sequence: null,
    usage: { input_tokens: 10, output_tokens: 2 },
  })
const viaGateway = () =>
  json({
    content: [{ type: 'text', text: 'z bramki' }],
    finishReason: { unified: 'stop', raw: 'end_turn' },
    usage: { inputTokens: { total: 1 }, outputTokens: { total: 1 } },
    warnings: [],
  })
const apiError = (status: number, message: string) => () =>
  json({ type: 'error', error: { type: 'x', message } }, status)

const MODEL = 'anthropic/claude-sonnet-5.5'
const toAnthropic = () => calls.filter(c => c.url.startsWith('https://api.anthropic.com/'))
const toGateway = () => calls.filter(c => c.url.includes('ai-gateway.vercel.sh'))

describe('Claude wprost z API Anthropic', () => {
  beforeEach(() => {
    calls = []
    gatewayReplies = []
    anthropicReplies = [() => claude([{ type: 'text', text: 'od Anthropic' }])]
    vi.stubEnv('ANTHROPIC_API_KEY', 'klucz-testowy')
    vi.stubEnv('AI_GATEWAY_API_KEY', 'bramka-testowa')
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.stubGlobal('fetch', async (u: string | URL | Request, init?: RequestInit) => {
      const url = String(u)
      calls.push({ url, headers: new Headers(init?.headers), body: JSON.parse(String(init?.body ?? '{}')) })
      return url.startsWith('https://api.anthropic.com/')
        ? anthropicReplies.shift()!()
        : (gatewayReplies.shift() ?? viaGateway)()
    })
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  it('nazwa modelu z rejestru zamienia się na nazwę w API Anthropic', () => {
    expect(anthropicModelId('anthropic/claude-haiku-5.5')).toBe('claude-haiku-5-5')
  })

  it('z kluczem zapytanie idzie do Anthropic, z cache promptu, bez bramki', async () => {
    const r = await generateText({ model: MODEL, prompt: 'x', providerOptions: { gateway: { caching: 'auto' } } })
    expect(r.text).toBe('od Anthropic')
    expect(toGateway()).toHaveLength(0)
    expect(toAnthropic()[0].headers.get('x-api-key')).toBe('klucz-testowy')
    expect(toAnthropic()[0].body).toMatchObject({ model: 'claude-sonnet-5-5', cache_control: { type: 'ephemeral' } })
  })

  it('bez klucza i dla innych dostawców zostaje bramka', async () => {
    await generateText({ model: 'google/gemini-2.5-flash', prompt: 'x' })
    vi.stubEnv('ANTHROPIC_API_KEY', '')
    await generateText({ model: MODEL, prompt: 'x' })
    expect(toAnthropic()).toHaveLength(0)
    expect(toGateway()).toHaveLength(2)
  })

  it('brak środków na koncie Anthropic: to samo zapytanie idzie przez bramkę z ochroną prywatności', async () => {
    anthropicReplies = [apiError(400, 'Your credit balance is too low to access the Anthropic API.')]
    const r = await generateText({ model: MODEL, prompt: 'x' })
    expect(r.text).toBe('z bramki')
    expect(toGateway()[0].headers.get('ai-language-model-id')).toBe(MODEL)
    expect(toGateway()[0].body.providerOptions).toMatchObject({
      gateway: { zeroDataRetention: true, disallowPromptTraining: true },
    })
  })

  it('awaria w drugim kroku nie wykonuje narzędzia drugi raz', async () => {
    anthropicReplies = [
      () => claude([{ type: 'tool_use', id: 't1', name: 'zapisz', input: {} }], 'tool_use'),
      apiError(529, 'Overloaded'),
    ]
    const execute = vi.fn(async () => 'ok')
    const r = await generateText({
      model: MODEL,
      prompt: 'x',
      tools: { zapisz: tool({ inputSchema: z.object({}), execute }) },
      stopWhen: stepCountIs(3),
    })
    expect(r.text).toBe('z bramki')
    expect(execute).toHaveBeenCalledTimes(1)
  })

  it('zapas dla modelu bez ZDR ponawia sam krok, bez trenowania i bez drugiego uruchomienia narzędzi', async () => {
    gatewayReplies = [apiError(400, 'no_zdr_providers_available')]
    anthropicReplies = [apiError(401, 'invalid x-api-key')]
    const r = await generateText({ model: 'anthropic/claude-opus-5.6', prompt: 'x' })
    expect(r.text).toBe('z bramki')
    expect(toAnthropic()).toHaveLength(1)
    expect(toGateway().map(c => c.body.providerOptions)).toMatchObject([
      { gateway: { zeroDataRetention: true } },
      { gateway: { zeroDataRetention: false, disallowPromptTraining: true } },
    ])
  })

  it('błąd samego zapytania i przerwanie nie idą przez bramkę', async () => {
    anthropicReplies = [apiError(400, 'messages: invalid')]
    await expect(generateText({ model: MODEL, prompt: 'x' })).rejects.toThrow('messages: invalid')
    expect(toGateway()).toHaveLength(0)
    expect(shouldUseGateway(new Error('przerwane'), AbortSignal.abort())).toBe(false)
    const e = (statusCode: number) => new APICallError({ message: 'x', url: '', requestBodyValues: {}, statusCode })
    expect([401, 429, 500].map(s => shouldUseGateway(e(s)))).toEqual([true, true, true])
  })

  it('wyszukiwarka przepisów: Claude z kluczem, Perplexity przez bramkę', () => {
    const domains = ['podatki.gov.pl', 'gov.pl']
    expect(officialSearchTool(MODEL, domains)).toMatchObject({
      id: 'anthropic.web_search_20260209',
      args: { allowedDomains: ['podatki.gov.pl', 'www.gov.pl'] },
    })
    vi.stubEnv('ANTHROPIC_API_KEY', '')
    expect(officialSearchTool(MODEL, domains)).toMatchObject({ id: 'gateway.perplexity_search' })
  })
})
