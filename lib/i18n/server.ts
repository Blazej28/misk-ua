import { generateText } from 'ai'
import { createServiceRoleClient } from '@/lib/supabase/server'
import catalog from './catalog.json'
import type { Dict, TargetLanguage } from './core'
import { parseTranslations, translationPrompt } from './server-utils'
import EN from './dict/en'
import DE from './dict/de'
import RU from './dict/ru'

/**
 * Tłumaczenia napisów spoza ręcznych słowników: najpierw tabela ui_translations,
 * a brakujące tłumaczy SI (raz na zawsze, wspólnie dla wszystkich użytkowników).
 * Tłumaczymy wyłącznie napisy z katalogu programu, nigdy dane firm.
 */

const CATALOG = new Set(catalog as string[])
const STATIC: Record<TargetLanguage, Dict> = { en: EN, de: DE, ru: RU }
const MODEL = process.env.I18N_MODEL || process.env.SI_MSK_MODEL || 'anthropic/claude-haiku-5.5'

export function inCatalog(text: string): boolean {
  return CATALOG.has(text)
}

async function translateWithAi(lang: TargetLanguage, texts: string[]): Promise<Dict> {
  const out: Dict = {}
  for (let i = 0; i < texts.length; i += 50) {
    const chunk = texts.slice(i, i + 50)
    try {
      const res = await generateText({
        model: MODEL,
        prompt: translationPrompt(lang, chunk),
        maxOutputTokens: 8000,
        abortSignal: AbortSignal.timeout(45_000),
      })
      const arr = parseTranslations(res.text, chunk.length)
      if (!arr) continue
      chunk.forEach((t, j) => {
        if (arr[j]) out[t] = arr[j]
      })
    } catch (e) {
      console.error('[i18n] tłumaczenie SI:', (e as Error).name)
    }
  }
  return out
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
  const { data, error } = await supabase.from('ui_translations').select('source, text').eq('lang', lang).in('source', rest)
  if (error) {
    console.error('[i18n] odczyt:', error.code)
    return result
  }
  for (const r of data ?? []) result[r.source as string] = r.text as string
  const missing = rest.filter(t => !(t in result))
  if (!missing.length) return result

  const fresh = await translateWithAi(lang, missing)
  const rows = Object.entries(fresh).map(([source, text]) => ({ lang, source, text, origin: 'ai' }))
  if (rows.length) {
    const { error: insErr } = await supabase.from('ui_translations').upsert(rows, { onConflict: 'lang,source', ignoreDuplicates: true })
    if (insErr) console.error('[i18n] zapis:', insErr.code)
  }
  return { ...result, ...fresh }
}
