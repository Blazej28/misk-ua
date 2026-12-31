'use client'

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import {
  LANG_COOKIE,
  LANG_STORAGE,
  cleanUiLanguage,
  looksTranslatable,
  type Dict,
  type UiLanguage,
} from '@/lib/i18n/core'
import { DomTranslator } from '@/lib/i18n/dom'

interface LanguageContextValue {
  lang: UiLanguage
  setLang: (lang: UiLanguage) => void
}

const LanguageContext = createContext<LanguageContextValue>({ lang: 'pl', setLang: () => {} })

export function useLanguage() {
  return useContext(LanguageContext)
}

/** Wersja pamięci podręcznej tłumaczeń w przeglądarce (zmiana = pobranie od nowa). */
const CACHE_VERSION = 3
const cacheKey = (lang: string) => `msk-i18n-${lang}-v${CACHE_VERSION}`
/** Napisy, których serwer nie tłumaczy (np. nazwy firm), żeby nie pytać o nie ponownie. */
const SKIP_MARK = '\u0000'

function readCache(lang: string): Dict {
  try {
    return JSON.parse(localStorage.getItem(cacheKey(lang)) || '{}') as Dict
  } catch {
    return {}
  }
}

function writeCache(lang: string, dict: Dict) {
  try {
    localStorage.setItem(cacheKey(lang), JSON.stringify(dict))
  } catch {
    /* pełna pamięć – trudno */
  }
}

async function loadStatic(lang: UiLanguage): Promise<Dict> {
  if (lang === 'en') return (await import('@/lib/i18n/dict/en')).default
  if (lang === 'de') return (await import('@/lib/i18n/dict/de')).default
  if (lang === 'ru') return (await import('@/lib/i18n/dict/ru')).default
  if (lang === 'uk') return (await import('@/lib/i18n/dict/uk')).default
  return {}
}

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<UiLanguage>('pl')
  const translator = useRef<DomTranslator | null>(null)
  const dict = useRef<Dict>({})
  const pending = useRef(new Set<string>())
  const asked = useRef(new Set<string>())
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const langRef = useRef<UiLanguage>('pl')

  const flush = useCallback(async () => {
    timer.current = null
    const target = langRef.current
    if (target === 'pl' || !pending.current.size) return
    const texts = [...pending.current].slice(0, 150)
    texts.forEach(t => pending.current.delete(t))
    try {
      const res = await fetch('/api/i18n/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lang: target, texts }),
      })
      if (!res.ok) return
      const json = (await res.json()) as { translations?: Dict }
      if (langRef.current !== target) return
      const got = json.translations ?? {}
      const cached = readCache(target)
      for (const t of texts) {
        const tr = got[t]
        // Brak tłumaczenia nie trafia już na stałe do pamięci przeglądarki: chwilowy błąd SI
        // zostawiał napisy po polsku na zawsze (mieszanka języków). Pytamy ponownie przy następnym wejściu.
        if (typeof tr === 'string' && tr) {
          cached[t] = tr
          dict.current[t] = tr
        }
      }
      writeCache(target, cached)
      translator.current?.setDict(dict.current)
      translator.current?.refresh()
    } catch {
      /* brak sieci – zostaje po polsku */
    } finally {
      if (pending.current.size) timer.current = setTimeout(flush, 300)
    }
  }, [])

  const onMissing = useCallback(
    (key: string) => {
      if (asked.current.has(key) || !looksTranslatable(key) || key.length > 600) return
      asked.current.add(key)
      pending.current.add(key)
      if (!timer.current) timer.current = setTimeout(flush, 700)
    },
    [flush],
  )

  const apply = useCallback(
    async (next: UiLanguage) => {
      langRef.current = next
      document.documentElement.lang = next
      if (!translator.current) translator.current = new DomTranslator(onMissing)
      if (next === 'pl') {
        translator.current.restore()
        return
      }
      const [stat] = await Promise.all([loadStatic(next)])
      if (langRef.current !== next) return
      const cached = readCache(next)
      const merged: Dict = {}
      asked.current = new Set()
      pending.current = new Set()
      for (const [k, v] of Object.entries(cached)) {
        if (v === SKIP_MARK) asked.current.add(k)
        else merged[k] = v
      }
      dict.current = { ...merged, ...stat }
      translator.current.restore()
      translator.current.setDict(dict.current)
      translator.current.start()
      // Cały słownik języka z serwera (raz, potem z pamięci przeglądarki; odświeżany w tle)
      try {
        const res = await fetch(`/api/i18n/dict?lang=${next}`)
        if (!res.ok || langRef.current !== next) return
        const full = ((await res.json()) as { dict?: Dict }).dict ?? {}
        const cachedNow = readCache(next)
        for (const [k, v] of Object.entries(full)) {
          cachedNow[k] = v
          asked.current.delete(k)
        }
        writeCache(next, cachedNow)
        dict.current = { ...dict.current, ...full }
        translator.current?.setDict(dict.current)
        translator.current?.refresh()
      } catch {
        /* brak sieci – zostaje to, co w pamięci */
      }
    },
    [onMissing],
  )

  useEffect(() => {
    let stored: string | null = null
    try {
      stored = localStorage.getItem(LANG_STORAGE)
    } catch {
      /* prywatne okno */
    }
    // Testy e2e czytają napisy źródłowe (polskie); w prawdziwym buildzie zmiennej nie ma i polskiego nie da się wybrać.
    const sourceTexts = process.env.NEXT_PUBLIC_E2E_SOURCE_TEXTS === '1' && stored === 'pl'
    const initial: UiLanguage = sourceTexts ? 'pl' : cleanUiLanguage(stored)
    setLangState(initial)
    if (initial !== 'pl') void apply(initial)
    return () => translator.current?.stop()
  }, [apply])

  const setLang = useCallback(
    (next: UiLanguage) => {
      // Język przed zmianą: strona przetłumaczona w przeglądarce nie zawsze wraca w całości (React nie
      // odtwarza tekstów, które przetłumaczyliśmy), więc przy zmianie z tłumaczenia przeładowujemy stronę.
      const prev = langRef.current
      setLangState(next)
      try {
        localStorage.setItem(LANG_STORAGE, next)
      } catch {
        /* prywatne okno */
      }
      document.cookie = `${LANG_COOKIE}=${next}; path=/; max-age=31536000; samesite=lax`
      if (prev !== 'pl' && prev !== next) {
        window.location.reload()
        return
      }
      void apply(next)
    },
    [apply],
  )

  return <LanguageContext.Provider value={{ lang, setLang }}>{children}</LanguageContext.Provider>
}
