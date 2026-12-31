/**
 * Wygląd naklejek QR narzędzi (ramka, wzór, rogi, logo, kolory) – czyste funkcje, bez Reacta i bazy.
 * qrSvg() rysuje gotową naklejkę jako SVG; ten sam SVG idzie na kartę narzędzia, do etykiet i do PNG.
 */

import { round2 } from '@/lib/utils'

export type QrFrame = 'none' | 'label' | 'box' | 'top' | 'rounded'
export type QrDots = 'square' | 'rounded' | 'dots' | 'classy'
export type QrCorners = 'square' | 'rounded' | 'circle'
export type QrLogo = 'none' | 'company' | 'custom'

export interface QrDesign {
  frame: QrFrame
  dots: QrDots
  corners: QrCorners
  color: string
  frameColor: string
  logo: QrLogo
}

export const FRAMES: QrFrame[] = ['label', 'box', 'top', 'rounded', 'none']
export const DOTS: QrDots[] = ['square', 'rounded', 'dots', 'classy']
export const CORNERS: QrCorners[] = ['square', 'rounded', 'circle']
export const LOGOS: QrLogo[] = ['company', 'custom', 'none']

/** Jak stare naklejki z online-qr-generator.com: czarna ramka i osobny pasek z kodem. */
export const CLASSIC_DESIGN: QrDesign = {
  frame: 'label',
  dots: 'square',
  corners: 'square',
  color: '#000000',
  frameColor: '#000000',
  logo: 'none',
}

/** Domyślny wygląd dla nowych firm: zaokrąglony wzór, okrągłe rogi, logo firmy w środku. */
export const DEFAULT_DESIGN: QrDesign = {
  frame: 'box',
  dots: 'rounded',
  corners: 'rounded',
  color: '#111827',
  frameColor: '#111827',
  logo: 'company',
}

export const PRESETS: { id: string; design: QrDesign }[] = [
  { id: 'modern', design: DEFAULT_DESIGN },
  { id: 'classic', design: CLASSIC_DESIGN },
  {
    id: 'dots',
    design: {
      frame: 'rounded',
      dots: 'dots',
      corners: 'circle',
      color: '#0f172a',
      frameColor: '#0f172a',
      logo: 'company',
    },
  },
  {
    id: 'navy',
    design: {
      frame: 'top',
      dots: 'classy',
      corners: 'rounded',
      color: '#1e3a8a',
      frameColor: '#1e3a8a',
      logo: 'company',
    },
  },
  {
    id: 'green',
    design: {
      frame: 'box',
      dots: 'rounded',
      corners: 'circle',
      color: '#14532d',
      frameColor: '#15803d',
      logo: 'company',
    },
  },
  {
    id: 'orange',
    design: {
      frame: 'label',
      dots: 'dots',
      corners: 'rounded',
      color: '#111827',
      frameColor: '#ea580c',
      logo: 'company',
    },
  },
]

const HEX = /^#[0-9a-fA-F]{6}$/

function luminance(hex: string) {
  const n = parseInt(hex.slice(1), 16)
  return (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255
}

/** Za jasny kolor wzoru – telefon może nie odczytać kodu na białym tle. */
export function tooLight(hex: string) {
  return luminance(hex) > 0.55
}

export function normalizeDesign(x: unknown, fallback: QrDesign = DEFAULT_DESIGN): QrDesign {
  const o = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>
  const pick = <T extends string>(v: unknown, list: T[], d: T): T => (list.includes(v as T) ? (v as T) : d)
  const col = (v: unknown, d: string) => (typeof v === 'string' && HEX.test(v) ? v.toLowerCase() : d)
  return {
    frame: pick(o.frame, FRAMES, fallback.frame),
    dots: pick(o.dots, DOTS, fallback.dots),
    corners: pick(o.corners, CORNERS, fallback.corners),
    color: (c => (tooLight(c) ? fallback.color : c))(col(o.color, fallback.color)),
    frameColor: col(o.frameColor, fallback.frameColor),
    logo: pick(o.logo, LOGOS, fallback.logo),
  }
}

export function sameDesign(a: QrDesign, b: QrDesign): boolean {
  return (
    a.frame === b.frame &&
    a.dots === b.dots &&
    a.corners === b.corners &&
    a.color === b.color &&
    a.frameColor === b.frameColor &&
    a.logo === b.logo
  )
}

/** Kontrast: jasny kolor (np. żółty) dostaje czarny napis, ciemny – biały. */
export function textOn(hex: string): string {
  return luminance(hex) > 0.62 ? '#000000' : '#ffffff'
}

export interface QrMatrix {
  size: number
  get(row: number, col: number): boolean
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const M = 10 // jednostka = 1 moduł QR

function inFinder(r: number, c: number, n: number) {
  return (r < 7 && c < 7) || (r < 7 && c >= n - 7) || (r >= n - 7 && c < 7)
}

function roundRectPath(x: number, y: number, w: number, h: number, r: number) {
  r = Math.min(r, w / 2, h / 2)
  return `M${round2(x + r)} ${round2(y)}H${round2(x + w - r)}A${round2(r)} ${round2(r)} 0 0 1 ${round2(x + w)} ${round2(y + r)}V${round2(y + h - r)}A${round2(r)} ${round2(r)} 0 0 1 ${round2(x + w - r)} ${round2(y + h)}H${round2(x + r)}A${round2(r)} ${round2(r)} 0 0 1 ${round2(x)} ${round2(y + h - r)}V${round2(y + r)}A${round2(r)} ${round2(r)} 0 0 1 ${round2(x + r)} ${round2(y)}Z`
}

function circlePath(cx: number, cy: number, r: number) {
  return `M${round2(cx - r)} ${round2(cy)}A${round2(r)} ${round2(r)} 0 1 0 ${round2(cx + r)} ${round2(cy)}A${round2(r)} ${round2(r)} 0 1 0 ${round2(cx - r)} ${round2(cy)}Z`
}

function eye(x: number, y: number, kind: QrCorners, color: string) {
  const o = 7 * M
  if (kind === 'circle') {
    const c = o / 2
    return `<path fill="${color}" fill-rule="evenodd" d="${circlePath(x + c, y + c, 3.5 * M)}${circlePath(x + c, y + c, 2.5 * M)}"/><path fill="${color}" d="${circlePath(x + c, y + c, 1.5 * M)}"/>`
  }
  const ro = kind === 'rounded' ? 2.2 * M : 0
  const ri = kind === 'rounded' ? 1.4 * M : 0
  const rc = kind === 'rounded' ? 0.9 * M : 0
  return `<path fill="${color}" fill-rule="evenodd" d="${roundRectPath(x, y, o, o, ro)}${roundRectPath(x + M, y + M, 5 * M, 5 * M, ri)}"/><path fill="${color}" d="${roundRectPath(x + 2 * M, y + 2 * M, 3 * M, 3 * M, rc)}"/>`
}

/** Moduły QR jako jedna ścieżka; pomija rogi (rysowane osobno) i pole pod logo. */
function modulesPath(m: QrMatrix, dots: QrDots, ox: number, oy: number, hole: number) {
  const n = m.size
  const h0 = Math.floor((n - hole) / 2)
  const h1 = h0 + hole
  const on = (r: number, c: number) =>
    r >= 0 &&
    c >= 0 &&
    r < n &&
    c < n &&
    m.get(r, c) &&
    !inFinder(r, c, n) &&
    !(hole && r >= h0 && r < h1 && c >= h0 && c < h1)
  let d = ''
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (!on(r, c)) continue
      const x = ox + c * M
      const y = oy + r * M
      if (dots === 'square') d += `M${x} ${y}h${M}v${M}h-${M}Z`
      else if (dots === 'dots') d += circlePath(x + M / 2, y + M / 2, M * 0.5)
      else if (dots === 'rounded') {
        // zaokrąglone tylko te rogi, gdzie nie ma sąsiada – wzór „płynie” jak w generatorach
        const up = on(r - 1, c),
          dn = on(r + 1, c),
          lf = on(r, c - 1),
          rt = on(r, c + 1)
        const k = M / 2
        const tl = !up && !lf ? k : 0,
          tr = !up && !rt ? k : 0,
          br = !dn && !rt ? k : 0,
          bl = !dn && !lf ? k : 0
        d += `M${x + tl} ${y}H${x + M - tr}${tr ? `A${tr} ${tr} 0 0 1 ${x + M} ${y + tr}` : ''}V${y + M - br}${br ? `A${br} ${br} 0 0 1 ${x + M - br} ${y + M}` : ''}H${x + bl}${bl ? `A${bl} ${bl} 0 0 1 ${x} ${y + M - bl}` : ''}V${y + tl}${tl ? `A${tl} ${tl} 0 0 1 ${x + tl} ${y}` : ''}Z`
      } else {
        // classy: liść – zaokrąglony lewy górny i prawy dolny róg
        const k = M * 0.45
        d += `M${x + k} ${y}H${x + M}V${y + M - k}A${k} ${k} 0 0 1 ${x + M - k} ${y + M}H${x}V${y + k}A${k} ${k} 0 0 1 ${x + k} ${y}Z`
      }
    }
  }
  return d
}

export interface QrSvgOptions {
  /** Napis w ramce, np. kod narzędzia „DR012”. */
  label?: string
  /** Adres obrazka logo (najlepiej data:image/…). Bez niego logo się nie rysuje. */
  logoHref?: string | null
}

/** Ile modułów w środku zasłania logo (nieparzyście, ok. 22% szerokości). */
export function logoHole(size: number) {
  const h = Math.round(size * 0.22)
  return h % 2 === size % 2 ? h : h + 1
}

/** Gotowa naklejka jako SVG (viewBox w jednostkach modułu; skaluje się do dowolnej wielkości). */
export function qrSvg(m: QrMatrix, d: QrDesign, opts: QrSvgOptions = {}): string {
  const n = m.size
  const quiet = 2 * M
  const q = n * M + 2 * quiet // kwadrat z kodem i marginesem
  const withLogo = d.logo !== 'none' && !!opts.logoHref
  const hole = withLogo ? logoHole(n) : 0
  const label = (opts.label ?? '').trim()
  const fc = d.frameColor
  const txt = textOn(fc)
  const B = 2.2 * M // grubość ramki
  const LH = label ? 9 * M : 0 // wysokość paska z napisem
  const font = `font-family="ui-monospace,SFMono-Regular,Menlo,Consolas,monospace" font-weight="700"`

  let W = q,
    H = q,
    qx = 0,
    qy = 0
  const parts: string[] = []
  const labelText = (cx: number, cy: number, maxW: number) => {
    const size = Math.min(5.6 * M, (maxW / Math.max(label.length, 3)) * 1.55)
    return `<text x="${round2(cx)}" y="${round2(cy)}" fill="${txt}" font-size="${round2(size)}" ${font} text-anchor="middle" dominant-baseline="central" letter-spacing="${round2(size * 0.04)}">${esc(label)}</text>`
  }

  if (d.frame === 'none') {
    W = q
    H = q + (label ? LH : 0)
    parts.push(`<rect width="${W}" height="${H}" rx="${2 * M}" fill="#ffffff"/>`)
    if (label)
      parts.push(
        `<text x="${W / 2}" y="${q + LH / 2 - M}" fill="${d.color}" font-size="${5 * M}" ${font} text-anchor="middle" dominant-baseline="central">${esc(label)}</text>`,
      )
  } else if (d.frame === 'label') {
    // stara naklejka: kwadrat w grubej ramce + osobny pasek pod spodem
    const G = 1.6 * M
    W = q + 2 * B
    H = q + 2 * B + (label ? G + LH : 0)
    parts.push(
      `<path fill="${fc}" fill-rule="evenodd" d="${roundRectPath(0, 0, W, q + 2 * B, 4 * M)}${roundRectPath(B, B, q, q, 2.4 * M)}"/>`,
    )
    parts.push(`<path fill="#ffffff" d="${roundRectPath(B, B, q, q, 2.4 * M)}"/>`)
    if (label) {
      parts.push(`<path fill="${fc}" d="${roundRectPath(0, q + 2 * B + G, W, LH, 3 * M)}"/>`)
      parts.push(labelText(W / 2, q + 2 * B + G + LH / 2, W))
    }
    qx = B
    qy = B
  } else if (d.frame === 'box') {
    // jedna ramka, napis w dolnym pasku
    W = q + 2 * B
    H = q + B + (label ? LH : B)
    parts.push(`<path fill="${fc}" d="${roundRectPath(0, 0, W, H, 4 * M)}"/>`)
    parts.push(`<path fill="#ffffff" d="${roundRectPath(B, B, q, q, 2.4 * M)}"/>`)
    if (label) parts.push(labelText(W / 2, q + B + LH / 2, W))
    qx = B
    qy = B
  } else if (d.frame === 'top') {
    // napis u góry w „dymku”, kod pod spodem w cienkiej ramce
    const T = label ? LH : 0
    const P = 1.4 * M
    W = q + 2 * P
    H = T + (label ? 1.6 * M : 0) + q + 2 * P
    if (label) {
      parts.push(
        `<path fill="${fc}" d="${roundRectPath(0, 0, W, T, 3 * M)}M${W / 2 - 1.6 * M} ${T}L${W / 2} ${T + 1.6 * M}L${W / 2 + 1.6 * M} ${T}Z"/>`,
      )
      parts.push(labelText(W / 2, T / 2, W))
    }
    const y0 = H - q - 2 * P
    parts.push(
      `<path fill="${fc}" fill-rule="evenodd" d="${roundRectPath(0, y0, W, q + 2 * P, 3.4 * M)}${roundRectPath(P, y0 + P, q, q, 2.2 * M)}"/>`,
    )
    parts.push(`<path fill="#ffffff" d="${roundRectPath(P, y0 + P, q, q, 2.2 * M)}"/>`)
    qx = P
    qy = y0 + P
  } else {
    // rounded: miękka, gruba ramka w kolorze i napis w pigułce zachodzącej na dół ramki
    const P = 3 * M
    W = q + 2 * P
    H = q + 2 * P + (label ? LH / 2 + M : 0)
    parts.push(`<path fill="${fc}" d="${roundRectPath(0, 0, W, q + 2 * P, 6 * M)}"/>`)
    parts.push(
      `<path fill="#ffffff" d="${roundRectPath(P * 0.55, P * 0.55, W - P * 1.1, q + 2 * P - P * 1.1, 4.6 * M)}"/>`,
    )
    if (label) {
      const pw = Math.min(W * 0.8, Math.max(label.length * 4.2 * M + 6 * M, W * 0.45))
      const py = q + 2 * P - LH / 2 + M
      parts.push(
        `<path fill="${fc}" stroke="#ffffff" stroke-width="${M}" d="${roundRectPath((W - pw) / 2, py, pw, LH - M, (LH - M) / 2)}"/>`,
      )
      parts.push(labelText(W / 2, py + (LH - M) / 2, pw))
    }
    qx = P
    qy = P
  }

  const ox = qx + quiet
  const oy = qy + quiet
  parts.push(`<path fill="${d.color}" d="${modulesPath(m, d.dots, ox, oy, hole)}"/>`)
  parts.push(eye(ox, oy, d.corners, d.color))
  parts.push(eye(ox + (n - 7) * M, oy, d.corners, d.color))
  parts.push(eye(ox, oy + (n - 7) * M, d.corners, d.color))
  if (withLogo) {
    const s = hole * M
    const lx = ox + ((n - hole) / 2) * M
    const ly = oy + ((n - hole) / 2) * M
    const pad = 0.6 * M
    parts.push(`<path fill="#ffffff" d="${roundRectPath(lx, ly, s, s, 1.6 * M)}"/>`)
    parts.push(
      `<image href="${esc(opts.logoHref!)}" x="${round2(lx + pad)}" y="${round2(ly + pad)}" width="${round2(s - 2 * pad)}" height="${round2(s - 2 * pad)}" preserveAspectRatio="xMidYMid meet"/>`,
    )
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${round2(W)} ${round2(H)}" width="${round2(W)}" height="${round2(H)}">${parts.join('')}</svg>`
}

/** Poziom korekcji błędów: z logo musi być H (logo zasłania część kodu). */
export function errorLevel(d: QrDesign, hasLogo: boolean): 'H' | 'M' {
  return d.logo !== 'none' && hasLogo ? 'H' : 'M'
}
