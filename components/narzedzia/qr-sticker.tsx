'use client'

import { useEffect, useState } from 'react'
import { api } from '@/lib/http/client'
import { CLASSIC_DESIGN, DEFAULT_DESIGN, errorLevel, qrSvg, type QrDesign } from '@/lib/narzedzia/qr-design'

/** Wygląd kodów firmy: wzór + logo do środka (data URL). */
export interface QrLook {
  design: QrDesign
  logo: string | null
}

export interface QrDesignState extends QrLook {
  has_company_logo: boolean
  has_custom_logo: boolean
}

export const CLASSIC_LOOK: QrLook = { design: CLASSIC_DESIGN, logo: null }

const cache = new Map<string, QrDesignState>()
const listeners = new Set<() => void>()

/** Wygląd kodów QR firmy (jeden odczyt na firmę, odświeżany po zapisie w ustawieniach). */
export function useQrDesign(companyId: string | undefined) {
  const [state, setState] = useState<QrDesignState | null>(companyId ? (cache.get(companyId) ?? null) : null)
  useEffect(() => {
    if (!companyId) return
    let alive = true
    const load = () => {
      const c = cache.get(companyId)
      if (c) return setState(c)
      api<QrDesignState>(`/api/narzedzia/wyglad-qr?company_id=${companyId}`)
        .then(s => {
          cache.set(companyId, s)
          if (alive) setState(s)
        })
        .catch(
          () =>
            alive && setState({ design: DEFAULT_DESIGN, logo: null, has_company_logo: false, has_custom_logo: false }),
        )
    }
    load()
    listeners.add(load)
    return () => {
      alive = false
      listeners.delete(load)
    }
  }, [companyId])
  return state
}

/** Po zapisie w ustawieniach – wszystkie otwarte podglądy przerysowują się nowym wyglądem. */
export function setQrDesignCache(companyId: string, s: QrDesignState) {
  cache.set(companyId, s)
  listeners.forEach(l => l())
}

/** SVG naklejki (string). */
export async function buildStickerSvg(url: string, code: string, look: QrLook): Promise<string> {
  const QR = (await import('qrcode')).default
  const q = QR.create(url, { errorCorrectionLevel: errorLevel(look.design, !!look.logo) })
  const m = { size: q.modules.size, get: (r: number, c: number) => !!q.modules.get(r, c) }
  return qrSvg(m, look.design, { label: code, logoHref: look.logo })
}

const fit = (svg: string) =>
  svg.replace(/ width="[\d.]+" height="[\d.]+">/, ' width="100%" height="100%" preserveAspectRatio="xMidYMid meet">')

/**
 * Naklejka QR w wyglądzie firmy. Pole ma stałe proporcje 4:5 – zmiana wzoru czy przełączenie
 * starej/nowej naklejki nie przesuwa niczego obok.
 */
export function QrSticker({
  url,
  code,
  look,
  className,
}: {
  url: string
  code: string
  look: QrLook | null
  className?: string
}) {
  const [svg, setSvg] = useState<string | null>(null)
  const key = look ? JSON.stringify(look.design) + (look.logo?.length ?? 0) : ''
  useEffect(() => {
    if (!look) return
    let alive = true
    buildStickerSvg(url, code, look)
      .then(s => alive && setSvg(fit(s)))
      .catch(() => alive && setSvg(null))
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, code, key])
  return (
    <div className={className}>
      <div className="flex aspect-[4/5] w-full items-center justify-center">
        {svg ? (
          <div className="h-full w-full" role="img" aria-label={code} dangerouslySetInnerHTML={{ __html: svg }} />
        ) : (
          <div className="aspect-square w-full animate-pulse rounded-2xl bg-gray-100" />
        )}
      </div>
    </div>
  )
}

/** SVG → PNG (canvas). Logo jest data URL, więc obrazek nie „brudzi” canvasu. */
export async function svgToPngDataUrl(svg: string, width: number): Promise<string> {
  const vb = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg)
  const w0 = vb ? parseFloat(vb[1]) : 1
  const h0 = vb ? parseFloat(vb[2]) : 1
  const height = Math.round((width * h0) / w0)
  const sized = svg.replace(/ width="[\d.]+" height="[\d.]+">/, ` width="${width}" height="${height}">`)
  const img = new Image()
  const src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(sized)
  await new Promise<void>((res, rej) => {
    img.onload = () => res()
    img.onerror = () => rej(new Error('PNG'))
    img.src = src
  })
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const g = canvas.getContext('2d')!
  g.fillStyle = '#fff'
  g.fillRect(0, 0, width, height)
  g.drawImage(img, 0, 0, width, height)
  return canvas.toDataURL('image/png')
}

/** Ta sama naklejka jako plik PNG (np. do wysłania drukarni albo na drukarkę etykiet). */
export async function downloadStickerPng(url: string, code: string, look: QrLook) {
  const png = await svgToPngDataUrl(await buildStickerSvg(url, code, look), 1200)
  const a = document.createElement('a')
  a.href = png
  a.download = `${code}.png`
  a.click()
}
