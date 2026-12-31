import { fullDictionary } from '@/lib/i18n/server'
import { cleanUiLanguage, isTargetLanguage } from '@/lib/i18n/core'
import type { MiskaScreen } from '@/lib/si-msk/assistant-actions-core'

/**
 * Nazwy ekranów w języku interfejsu osoby (menu w kodzie jest po polsku, a przeglądarka tłumaczy je słownikiem):
 * MiSKa mówi „Otwieram …” tak, jak osoba widzi to w menu, i rozumie obie nazwy. Plik identyczny w PL, SK i UA.
 */
export async function localizeScreens(screens: MiskaScreen[], rawLang: unknown): Promise<MiskaScreen[]> {
  const lang = cleanUiLanguage(rawLang)
  if (!screens.length || !isTargetLanguage(lang)) return screens
  const dict = await fullDictionary(lang).catch(() => ({}) as Record<string, string>)
  return screens.map(s => {
    const title = dict[s.title]
    if (!title || title === s.title) return s
    return {
      ...s,
      title: title.slice(0, 80),
      alt: s.title,
      ...(s.group ? { group: (dict[s.group] ?? s.group).slice(0, 60) } : {}),
    }
  })
}
