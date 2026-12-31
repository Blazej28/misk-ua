import { useSeasonTheme } from '@/lib/season-theme-client'

/**
 * MiSKa w czapce Mikołaja – gdy aktywny jest motyw „Święta” (lib/season-theme.ts:
 * automatycznie 11–31 grudnia albo włączony ręcznie w /nimda/motywy; superadmin może go wyłączyć).
 */
export { isChristmasSeason, SWIETA_DO, SWIETA_OD } from '@/lib/season-theme'

const MISKA_IMAGES = ['miska-avatar.webp', 'miska-popiersie.webp', 'miska-postac.webp'] as const
export type MiskaImage = (typeof MISKA_IMAGES)[number]

/** Ścieżka obrazka MiSKi – w motywie świątecznym wersja w czapce Mikołaja. */
export function miskaImageSrc(name: MiskaImage, christmas: boolean): string {
  return christmas ? `/images/swieta/${name}` : `/images/${name}`
}

/**
 * Czapka Mikołaja jest wyłączona (decyzja właściciela z 22.12.2026: wygląda prześmiewczo). MiSKa wszędzie wygląda
 * jak zwykle, także w motywie „Święta” – lampki i śnieg zostają. `true` przywraca czapkę.
 */
const SANTA_HAT: boolean = false

/** true, gdy MiSKa ma mieć czapkę Mikołaja (motyw „Święta” i włączona czapka). Serwer zawsze widzi false. */
export function useChristmasSeason(): boolean {
  const season = useSeasonTheme()
  return SANTA_HAT && season === 'swieta'
}
