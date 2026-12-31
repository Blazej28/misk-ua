import { generateTextTracked } from '@/lib/ai/tracked'
import { createServiceRoleClient } from '@/lib/supabase/server'
import catalogJson from './catalog.json'
import type { Dict, TargetLanguage } from './core'
import { groupPrompt, parseGroupTranslations, parseTranslations, translationPrompt } from './server-utils'
import EN from './dict/en'
import DE from './dict/de'
import RU from './dict/ru'
import UK from './dict/uk'
import UK_FILE from './static/uk.json'
import { AI_MODELS } from '@/lib/ai/models'

/**
 * Tłumaczenia napisów spoza ręcznych słowników: tabela ui_translations (wspólna dla
 * wszystkich), a brakujące tłumaczy SI raz na zawsze. Tłumaczymy wyłącznie napisy
 * z katalogu programu, nigdy dane firm. Zdania pokazywane w kawałkach tłumaczymy razem.
 */

interface Catalog {
  keys: string[]
  groups: { sentence: string; keys: string[] }[]
}
const catalog = catalogJson as Catalog
const CATALOG = new Set(catalog.keys)
const GROUP_OF = new Map<string, number>()
catalog.groups.forEach((g, i) => g.keys.forEach(k => GROUP_OF.has(k) || GROUP_OF.set(k, i)))

const STATIC: Record<TargetLanguage, Dict> = { en: EN, de: DE, ru: RU, uk: { ...(UK_FILE as Dict), ...UK } }
const MODELS = [process.env.I18N_MODEL || AI_MODELS.smart, AI_MODELS.fast]

/**
 * Tłumaczenie przez SI w czasie działania jest WYŁĄCZONE (20.12.2026: tłumaczenie katalogu przez AI Gateway
 * kosztowało ok. 37 $ w kilka godzin i wyczerpało kredyt potrzebny MiSCE). Teksty tłumaczymy z góry poza
 * aplikacją i zapisujemy w słowniku (repo albo tabela ui_translations); aplikacja tylko je czyta.
 * Brakujący napis zostaje w języku źródłowym. Włączenie wyjątkowo: zmienna środowiskowa I18N_AI_ENABLED=1.
 */
export function i18nAiEnabled(): boolean {
  return process.env.I18N_AI_ENABLED === '1'
}

export function inCatalog(text: string): boolean {
  return CATALOG.has(text)
}

async function ask(prompt: string): Promise<string | null> {
  for (const model of MODELS) {
    try {
      const res = await generateTextTracked(
        { source: 'i18n_translate' },
        {
          model,
          prompt,
          maxOutputTokens: 16000,
          abortSignal: AbortSignal.timeout(120_000),
        },
      )
      return res.text
    } catch (e) {
      console.error('[i18n] SI', model, (e as Error).name, (e as Error).message?.slice(0, 200))
    }
  }
  return null
}

async function translateSingles(lang: TargetLanguage, texts: string[]): Promise<Dict> {
  const out: Dict = {}
  if (!texts.length) return out
  const raw = await ask(translationPrompt(lang, texts))
  const arr = raw ? parseTranslations(raw, texts.length) : null
  if (!arr) {
    // Zła odpowiedź (np. pominięty napis): dzielimy paczkę na pół i próbujemy jeszcze raz
    if (texts.length < 4) return out
    const half = Math.ceil(texts.length / 2)
    const [x, y] = await Promise.all([
      translateSingles(lang, texts.slice(0, half)),
      translateSingles(lang, texts.slice(half)),
    ])
    return { ...x, ...y }
  }
  texts.forEach((t, j) => {
    if (arr[j]) out[t] = arr[j]
  })
  return out
}

async function translateGroups(lang: TargetLanguage, idx: number[]): Promise<Dict> {
  const out: Dict = {}
  if (!idx.length) return out
  const groups = idx.map(i => catalog.groups[i])
  const raw = await ask(groupPrompt(lang, groups))
  const arr = raw
    ? parseGroupTranslations(
        raw,
        groups.map(g => g.keys.length),
      )
    : null
  if (!arr) {
    if (idx.length < 2) return out
    const half = Math.ceil(idx.length / 2)
    const [x, y] = await Promise.all([
      translateGroups(lang, idx.slice(0, half)),
      translateGroups(lang, idx.slice(half)),
    ])
    return { ...x, ...y }
  }
  groups.forEach((g, j) => arr[j]?.forEach((t, k) => (out[g.keys[k]] = t)))
  return out
}

async function save(lang: TargetLanguage, dict: Dict) {
  const rows = Object.entries(dict).map(([source, text]) => ({ lang, source, text, origin: 'ai' }))
  if (!rows.length) return
  const supabase = createServiceRoleClient()
  const { error } = await supabase
    .from('ui_translations')
    .upsert(rows, { onConflict: 'lang,source', ignoreDuplicates: true })
  if (error) console.error('[i18n] zapis:', error.code)
}

/** Brakujące napisy: zdania w kawałkach razem, pozostałe paczkami. */
async function translateMissing(lang: TargetLanguage, missing: string[], concurrency = 1): Promise<Dict> {
  if (!i18nAiEnabled()) return {}
  const groupIdx = [...new Set(missing.filter(k => GROUP_OF.has(k)).map(k => GROUP_OF.get(k)!))]
  const singles = missing.filter(k => !GROUP_OF.has(k))
  const jobs: (() => Promise<Dict>)[] = []
  for (let i = 0; i < groupIdx.length; i += 25) jobs.push(() => translateGroups(lang, groupIdx.slice(i, i + 25)))
  for (let i = 0; i < singles.length; i += 80) jobs.push(() => translateSingles(lang, singles.slice(i, i + 80)))
  const result: Dict = {}
  for (let i = 0; i < jobs.length; i += concurrency) {
    const done = await Promise.all(jobs.slice(i, i + concurrency).map(j => j()))
    for (const d of done) {
      Object.assign(result, d)
      await save(lang, d)
    }
  }
  return result
}

/** Wszystkie zapisane tłumaczenia języka (bez ręcznego słownika). */
export async function storedTranslations(lang: TargetLanguage): Promise<Dict> {
  const supabase = createServiceRoleClient()
  const out: Dict = {}
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from('ui_translations')
      .select('source, text')
      .eq('lang', lang)
      .order('source')
      .range(from, from + 999)
    if (error) throw new Error(error.message)
    for (const r of data ?? []) out[r.source as string] = r.text as string
    if (!data || data.length < 1000) break
  }
  return out
}

/** Pełny słownik języka dla przeglądarki: zapisane tłumaczenia + ręczny słownik (ma pierwszeństwo). */
export async function fullDictionary(lang: TargetLanguage): Promise<Dict> {
  // Ukraiński jest w całości w repo (lib/i18n/static/uk.json + lib/i18n/dict/uk.ts), bez tabeli w bazie
  if (lang === 'uk') return STATIC.uk
  const stored = await storedTranslations(lang)
  const out: Dict = {}
  for (const [k, v] of Object.entries(stored)) if (CATALOG.has(k)) out[k] = v
  return { ...out, ...STATIC[lang] }
}

/** Tłumaczenia dla listy napisów (tylko z katalogu). */
export async function translateUi(lang: TargetLanguage, texts: string[]): Promise<Dict> {
  const wanted = [...new Set(texts)].filter(t => typeof t === 'string' && CATALOG.has(t)).slice(0, 150)
  const result: Dict = {}
  const stat = STATIC[lang]
  const rest: string[] = []
  for (const t of wanted) {
    if (stat[t]) result[t] = stat[t]
    else rest.push(t)
  }
  if (!rest.length) return result

  const supabase = createServiceRoleClient()
  const { data, error } = await supabase
    .from('ui_translations')
    .select('source, text')
    .eq('lang', lang)
    .in('source', rest)
  if (error) {
    console.error('[i18n] odczyt:', error.code)
    return result
  }
  for (const r of data ?? []) result[r.source as string] = r.text as string
  const missing = rest.filter(t => !(t in result))
  if (!missing.length) return result
  return { ...result, ...(await translateMissing(lang, missing, 2)) }
}

/** Tłumaczy z góry cały katalog (porcjami, do upływu czasu). */
export async function prefill(
  lang: TargetLanguage,
  deadlineMs: number,
): Promise<{ total: number; before: number; added: number; left: number }> {
  const stored = await storedTranslations(lang)
  const stat = STATIC[lang]
  const missing = catalog.keys.filter(k => !(k in stored) && !(k in stat))
  const started = Date.now()
  let added = 0
  // Porcje po ok. 1200 napisów, 8 zapytań do SI naraz
  for (let i = 0; i < missing.length && Date.now() - started < deadlineMs; i += 1200) {
    const d = await translateMissing(lang, missing.slice(i, i + 1200), 8)
    added += Object.keys(d).length
  }
  return {
    total: catalog.keys.length,
    before: Object.keys(stored).length,
    added,
    left: Math.max(0, missing.length - added),
  }
}
