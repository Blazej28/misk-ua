/**
 * Rozmiar widoku (A- / A+ w menu konta): skaluje cały interfejs przez rozmiar czcionki <html>
 * (Tailwind liczy odstępy w rem). Zapamiętany w przeglądarce, osobno na każdym komputerze.
 */
export const UI_SCALE_KEY = 'ui_scale'
export const UI_SCALES = [80, 87.5, 100, 112.5, 125] as const
export const UI_SCALE_DEFAULT = 100

export function readUiScale(): number {
  try {
    const v = Number(localStorage.getItem(UI_SCALE_KEY))
    return (UI_SCALES as readonly number[]).includes(v) ? v : UI_SCALE_DEFAULT
  } catch {
    return UI_SCALE_DEFAULT
  }
}

export function applyUiScale(scale: number) {
  document.documentElement.style.fontSize = scale === UI_SCALE_DEFAULT ? '' : `${scale}%`
  try {
    if (scale === UI_SCALE_DEFAULT) localStorage.removeItem(UI_SCALE_KEY)
    else localStorage.setItem(UI_SCALE_KEY, String(scale))
  } catch {
    /* tryb prywatny */
  }
  window.dispatchEvent(new Event('ui-scale-change'))
}

/** Zod próbuje eval() dla szybkości; polityka treści (CSP) i tak go blokuje, a każda strona zgłaszałaby naruszenie. */
const ZOD_NO_EVAL = '(globalThis.__zod_globalConfig??={}).jitless=true;'

/** Skrypt w <head>: ustawia zapamiętany rozmiar przed pierwszym malowaniem (bez mignięcia). */
export const UI_SCALE_INIT_SCRIPT = `${ZOD_NO_EVAL}try{var s=Number(localStorage.getItem('${UI_SCALE_KEY}'));if([${UI_SCALES.join(',')}].indexOf(s)>-1&&s!==${UI_SCALE_DEFAULT})document.documentElement.style.fontSize=s+'%'}catch(e){}`
