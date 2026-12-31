/** Treść wysyłanej wiadomości: tekst użytkownika + cytat oryginału (HTML i zwykły tekst). */
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

function paragraphs(text: string): string {
  return esc(text)
    .split(/\n{2,}/)
    .map(
      p =>
        `<p style="margin:0 0 12px">${p.replace(/\n/g, '<br>').replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1">$1</a>')}</p>`,
    )
    .join('')
}

/** sig = stopka (HTML gotowy z lib/email/signature – wstawiany bez zmian – i wersja tekstowa), przed cytatem. */
export function buildMailBodies(
  text: string,
  quote: string,
  sig?: { html: string; text: string } | null,
): { html: string; text: string } {
  const t0 = text.replace(/\r\n/g, '\n').trimEnd()
  const t = sig?.text ? `${t0}\n\n${sig.text.trim()}` : t0
  const q = quote.replace(/\r\n/g, '\n').trim()
  const html =
    `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#111">${paragraphs(t0)}` +
    (sig?.html ? `<div style="margin:16px 0 0">${sig.html}</div>` : sig?.text ? paragraphs(sig.text.trim()) : '') +
    (q
      ? `<blockquote style="margin:16px 0 0;padding-left:12px;border-left:3px solid #ccc;color:#444">${paragraphs(q)}</blockquote>`
      : '') +
    '</div>'
  const plain = q
    ? `${t}\n\n${q
        .split('\n')
        .map(l => `> ${l}`)
        .join('\n')}`
    : t
  return { html, text: plain }
}

/** Temat odpowiedzi / przekazania bez dokładania kolejnych „Odp:”. */
export function prefixedSubject(subject: string, prefix: string): string {
  const s = subject.trim()
  const base = s.replace(/^((re|odp|aw|fw|fwd|pd|tr|wg|sv|vs|ref|rv)\s*(\[\d+\])?\s*:\s*)+/i, '')
  return `${prefix} ${base}`.trim()
}

/** Tekst z HTML (do cytatu w odpowiedzi). */
export function htmlToPlain(html: string): string {
  return html
    .replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|li|h\d|blockquote)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/**
 * Cytat w odpowiedzi bez śmieci z wersji tekstowej Outlooka: [cid:image001.jpg@…] (obrazki z treści),
 * „adres<mailto:adres>” i „tekst<https://…>” (linki doklejone za tekstem), nadmiar pustych linii.
 */
export function cleanQuote(text: string): string {
  return text
    .replace(/\r\n/g, '\n')
    .replace(/\[cid:[^\]\n]*\]/gi, '')
    .replace(/(\S)<(?:mailto|https?|tel):[^>\s]*>/gi, '$1')
    .replace(/<((?:https?|mailto):[^>\s]+)>/gi, '$1')
    .replace(/[ \t\u00a0]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}
