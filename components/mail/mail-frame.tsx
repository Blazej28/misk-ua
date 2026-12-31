'use client'

import { useEffect, useMemo, useRef } from 'react'

/** Zaznaczony tekst w treści maila (pozycja względem okna aplikacji). */
export interface MailSelection {
  text: string
  x: number
  y: number
  bottom: number
  /** Prawy przycisk myszy (menu w miejscu kliknięcia) */
  context: boolean
}

/**
 * Skrypt w ramce maila: tylko zgłasza zaznaczony tekst do aplikacji (postMessage). Ramka nie ma dostępu do aplikacji
 * (bez allow-same-origin), a skrypty z treści maila blokuje CSP (działa tylko skrypt z jednorazowym nonce).
 */
const SELECTION_SCRIPT = `(function(){var t=0;function snd(ctx,e){var s=document.getSelection();var x=s?String(s):'';if(!x.trim()){parent.postMessage({misk:'mail-sel',text:''},'*');return}var r=s.getRangeAt(0).getBoundingClientRect();parent.postMessage({misk:'mail-sel',text:x.slice(0,20000),x:ctx?e.clientX:r.left+r.width/2,y:ctx?e.clientY:r.top,bottom:ctx?e.clientY:r.bottom,ctx:!!ctx},'*')}document.addEventListener('selectionchange',function(){clearTimeout(t);t=setTimeout(function(){snd(false)},350)});document.addEventListener('contextmenu',function(e){var s=document.getSelection();if(s&&String(s).trim()){e.preventDefault();clearTimeout(t);snd(true,e)}});window.addEventListener('scroll',function(){parent.postMessage({misk:'mail-sel',text:''},'*')},true)})();`

/**
 * Treść maila HTML w izolowanej ramce: bez skryptów i bez dostępu do aplikacji (sandbox bez allow-same-origin),
 * obrazy z internetu tylko po „Pokaż obrazy” (CSP), linki otwierają się w nowej karcie.
 */
export function MailFrame({
  html,
  text,
  showImages,
  onSelect,
}: {
  html: string | null
  text: string | null
  showImages: boolean
  /** Zaznaczenie tekstu w treści (menu „Zrób PDF”, „Wyślij”, „Zapytaj MiSKę”…); null = zaznaczenie zniknęło */
  onSelect?: (s: MailSelection | null) => void
}) {
  const ref = useRef<HTMLIFrameElement>(null)
  const withScript = !!onSelect
  const cb = useRef(onSelect)
  cb.current = onSelect
  useEffect(() => {
    if (!withScript) return
    const h = (e: MessageEvent) => {
      const f = ref.current
      if (!f || e.source !== f.contentWindow) return
      const d = e.data as {
        misk?: string
        text?: string
        x?: number
        y?: number
        bottom?: number
        ctx?: boolean
      } | null
      if (!d || d.misk !== 'mail-sel') return
      if (!d.text || !d.text.trim()) return cb.current?.(null)
      const r = f.getBoundingClientRect()
      const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
      cb.current?.({
        text: String(d.text).slice(0, 20000),
        x: r.left + num(d.x),
        y: r.top + num(d.y),
        bottom: r.top + num(d.bottom),
        context: !!d.ctx,
      })
    }
    window.addEventListener('message', h)
    return () => window.removeEventListener('message', h)
  }, [withScript])
  const doc = useMemo(() => {
    const nonce = withScript
      ? Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('')
      : ''
    const csp = `default-src 'none'; style-src 'unsafe-inline'; font-src data:; img-src data:${showImages ? ' https: http:' : ''}; media-src 'none'${nonce ? `; script-src 'nonce-${nonce}'` : ''}`
    const script = nonce ? `<script nonce="${nonce}">${SELECTION_SCRIPT}</script>` : ''
    const head = `<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}">${script}<base target="_blank"><style>body{font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#111;margin:12px;word-wrap:break-word}img{max-width:100%;height:auto}pre{white-space:pre-wrap}blockquote{margin:0 0 0 8px;padding-left:8px;border-left:2px solid #ccc}</style>`
    if (html) return `<!doctype html><html><head>${head}</head><body>${html}</body></html>`
    const esc = (text ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    return `<!doctype html><html><head>${head}</head><body><pre style="font-family:inherit">${esc.replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1">$1</a>')}</pre></body></html>`
  }, [html, text, showImages, withScript])
  return (
    <iframe
      ref={ref}
      title="mail"
      sandbox={`allow-popups allow-popups-to-escape-sandbox${withScript ? ' allow-scripts' : ''}`}
      srcDoc={doc}
      className="h-full min-h-[300px] w-full rounded border bg-white"
    />
  )
}

/** Czy treść ma obrazy z internetu (wtedy pokazujemy „Pokaż obrazy”). */
export const hasRemoteImages = (html: string | null) => !!html && /<img[^>]+src=["']?https?:/i.test(html)
