'use client'

import { useMemo } from 'react'

/**
 * Treść maila HTML w izolowanej ramce: bez skryptów i bez dostępu do aplikacji (sandbox bez allow-same-origin),
 * obrazy z internetu tylko po „Pokaż obrazy” (CSP), linki otwierają się w nowej karcie.
 */
export function MailFrame({ html, text, showImages }: { html: string | null; text: string | null; showImages: boolean }) {
  const doc = useMemo(() => {
    const csp = `default-src 'none'; style-src 'unsafe-inline'; font-src data:; img-src data:${showImages ? ' https: http:' : ''}; media-src 'none'`
    const head = `<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}"><base target="_blank"><style>body{font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#111;margin:12px;word-wrap:break-word}img{max-width:100%;height:auto}pre{white-space:pre-wrap}blockquote{margin:0 0 0 8px;padding-left:8px;border-left:2px solid #ccc}</style>`
    if (html) return `<!doctype html><html><head>${head}</head><body>${html}</body></html>`
    const esc = (text ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    return `<!doctype html><html><head>${head}</head><body><pre style="font-family:inherit">${esc.replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1">$1</a>')}</pre></body></html>`
  }, [html, text, showImages])
  return <iframe title="mail" sandbox="allow-popups allow-popups-to-escape-sandbox" srcDoc={doc} className="h-full min-h-[300px] w-full rounded border bg-white" />
}

/** Czy treść ma obrazy z internetu (wtedy pokazujemy „Pokaż obrazy”). */
export const hasRemoteImages = (html: string | null) => !!html && /<img[^>]+src=["']?https?:/i.test(html)
