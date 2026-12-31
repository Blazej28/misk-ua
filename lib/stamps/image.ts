/**
 * Przygotowanie skanu pieczątki/podpisu w przeglądarce: usuwa białe (jasne) tło, przycina do tuszu,
 * zmniejsza do rozsądnego rozmiaru i zwraca PNG z przezroczystością.
 * `level` 0–100: im wyżej, tym więcej jasnych pikseli staje się przezroczystych.
 */
export const MAX_SIDE = 1400

export async function loadImage(file: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.decoding = 'async'
    img.src = url
    await img.decode()
    return img
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
}

/** Próg jasności: poniżej `low` piksel jest tuszem (pełny), powyżej `high` – tłem (przezroczysty), pomiędzy – miękka krawędź. */
export function thresholds(level: number) {
  const high = Math.round(250 - (Math.min(100, Math.max(0, level)) / 100) * 110) // 250 … 140
  return { low: high - 45, high }
}

export function removeBackground(data: Uint8ClampedArray, level: number) {
  const { low, high } = thresholds(level)
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3]
    if (a === 0) continue
    const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]
    const alpha = lum >= high ? 0 : lum <= low ? 1 : (high - lum) / (high - low)
    data[i + 3] = Math.round(a * alpha)
  }
}

/** Najmniejszy prostokąt z widocznym tuszem (z małym marginesem). */
export function inkBounds(data: Uint8ClampedArray, w: number, h: number) {
  let x0 = w,
    y0 = h,
    x1 = -1,
    y1 = -1
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (data[(y * w + x) * 4 + 3] > 24) {
        if (x < x0) x0 = x
        if (x > x1) x1 = x
        if (y < y0) y0 = y
        if (y > y1) y1 = y
      }
    }
  }
  if (x1 < 0) return null
  const m = Math.round(Math.max(w, h) * 0.01)
  return {
    x: Math.max(0, x0 - m),
    y: Math.max(0, y0 - m),
    w: Math.min(w, x1 + m + 1) - Math.max(0, x0 - m),
    h: Math.min(h, y1 + m + 1) - Math.max(0, y0 - m),
  }
}

export async function prepareStamp(
  img: HTMLImageElement,
  level: number,
): Promise<{ blob: Blob; url: string; width: number; height: number } | null> {
  const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight))
  const w = Math.max(1, Math.round(img.naturalWidth * scale))
  const h = Math.max(1, Math.round(img.naturalHeight * scale))
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const ctx = c.getContext('2d', { willReadFrequently: true })
  if (!ctx) return null
  ctx.drawImage(img, 0, 0, w, h)
  const id = ctx.getImageData(0, 0, w, h)
  removeBackground(id.data, level)
  const b = inkBounds(id.data, w, h)
  if (!b) return null
  ctx.putImageData(id, 0, 0)
  const out = document.createElement('canvas')
  out.width = b.w
  out.height = b.h
  out.getContext('2d')!.drawImage(c, b.x, b.y, b.w, b.h, 0, 0, b.w, b.h)
  const blob = await new Promise<Blob | null>(r => out.toBlob(r, 'image/png'))
  if (!blob) return null
  return { blob, url: URL.createObjectURL(blob), width: b.w, height: b.h }
}
