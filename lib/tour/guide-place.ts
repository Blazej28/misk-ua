/**
 * Gdzie staje MiSKa podczas kroku samouczka: obok karty z opisem, tak żeby nie zasłaniać podświetlonego miejsca,
 * a dłonią wskazywać w jego stronę. Gdy na ekranie nie ma na nią miejsca (telefon, praca w formularzu),
 * zostaje samo popiersie w kółku przy krawędzi karty.
 */
export interface Rect {
  top: number
  left: number
  width: number
  height: number
}

export interface GuidePlace extends Rect {
  /** postac = MiSKa od pasa w górę obok karty, kolko = twarz w kółku na krawędzi karty. */
  kind: 'postac' | 'kolko'
  /** Odbicie w poziomie: dłoń wskazuje w lewo zamiast w prawo. */
  flip: boolean
}

const RATIO = 640 / 760
const SIZES = [320, 240]
const CIRCLE = 84
const EDGE = 8

function overlap(a: Rect, b: Rect | null): number {
  if (!b) return 0
  const w = Math.min(a.left + a.width, b.left + b.width) - Math.max(a.left, b.left)
  const h = Math.min(a.top + a.height, b.top + b.height) - Math.max(a.top, b.top)
  return w > 0 && h > 0 ? w * h : 0
}

const inside = (r: Rect, vp: { w: number; h: number }) =>
  r.left >= EDGE && r.top >= EDGE && r.left + r.width <= vp.w - EDGE && r.top + r.height <= vp.h

export function placeGuide({
  card,
  hole,
  vp,
  small,
}: {
  card: Rect
  hole: Rect | null
  vp: { w: number; h: number }
  /** Zawsze tylko kółko (telefon, krok „Spróbuj sam”). */
  small: boolean
}): GuidePlace {
  const target = hole ?? card
  const targetX = target.left + target.width / 2
  const flipFor = (r: Rect) => targetX < r.left + r.width / 2
  if (!small) {
    for (const height of SIZES) {
      const width = Math.round(height * RATIO)
      const top = Math.min(card.top + card.height - height, vp.h - height)
      const options: Rect[] = [
        { left: card.left - width - 6, top, width, height },
        { left: card.left + card.width + 6, top, width, height },
        { left: card.left, top: card.top - height, width, height },
        { left: card.left + card.width - width, top: card.top - height, width, height },
      ]
      for (const o of options) {
        const r = { ...o, top: Math.max(o.top, EDGE) }
        if (inside(r, vp) && !overlap(r, hole) && !overlap(r, card)) return { ...r, kind: 'postac', flip: flipFor(r) }
      }
    }
  }
  const above = card.top - CIRCLE + 14
  const below = card.top + card.height - 14
  const right = card.left + card.width - CIRCLE - 14
  const corners = [
    { left: card.left + 14, top: above },
    { left: right, top: above },
    { left: card.left + 14, top: below },
    { left: right, top: below },
  ].map(c => ({ ...c, width: CIRCLE, height: CIRCLE }))
  const cost = (r: Rect) => overlap(r, hole) + (inside(r, vp) ? 0 : 2 * CIRCLE * CIRCLE)
  const best = corners.reduce((a, b) => (cost(b) < cost(a) ? b : a))
  return { ...best, kind: 'kolko', flip: false }
}
