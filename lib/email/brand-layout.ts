/**
 * Elegancki szablon e-maili systemowych MiSK (kod przy rejestracji, kod do nowego hasła):
 * logo, kolory marki, wyraźny kod i stopka z danymi kontaktowymi.
 * Tylko tabele i style w linii – tak e-mail wygląda tak samo w Gmailu, Outlooku i na telefonie.
 */
import { COMPANY } from '@/lib/company/info'
import { displayCompanyName } from '@/lib/company/display-name'
import { fromHeader } from '@/lib/email/inbound-core'

export const MISK_SENDER_NAME = 'MiSK – Moja Interaktywna Super Księgowa'

const NAVY = '#0b1f3a'
const TEAL = '#0f8f86'
const MUTED = '#5b6b7f'
const BG = '#eef3f6'

export const EMAIL_COLORS = { navy: NAVY, teal: TEAL, muted: MUTED }

export const escapeEmailHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const esc = escapeEmailHtml

/** Nadawca z nazwą marki MiSK i adresem z EMAIL_FROM (domena zweryfikowana w Resend). */
export function brandedFrom(name: string): string | undefined {
  const from = process.env.EMAIL_FROM ?? ''
  const addr = from.match(/<([^>]+)>/)?.[1] ?? (from.includes('@') ? from.trim() : '')
  return addr ? fromHeader(name, addr) : undefined
}

export function emailAssetBaseUrl(): string {
  return (process.env.NEXT_PUBLIC_APP_URL || 'https://mojasuperksiegowa.pl').replace(/\/$/, '')
}

export interface BrandedEmail {
  /** Krótki tekst widoczny w skrzynce obok tematu */
  preheader: string
  title: string
  /** Akapity nad kodem */
  intro: string[]
  /** Kod jednorazowy pokazany dużymi cyframi */
  code?: string
  /** Mały dopisek pod kodem, np. ważność */
  codeNote?: string
  /** Akapity pod kodem (np. „to nie Ty?”) */
  outro?: string[]
  /** Hasło pod treścią; puste = bez hasła (np. mail osobisty z kontakt@) */
  slogan?: string
  footerLines: string[]
  /** Treść zwykłym tekstem (zamiast intro): akapity po pustej linii, nowe linie i klikalne linki (np. „Nowa wiadomość” z kontakt@) */
  bodyText?: string
  /** Przycisk pod treścią */
  button?: { label: string; url: string }
  /** Język e-maila (atrybut lang); domyślnie pl */
  lang?: string
  /** Logo z podpisem w języku e-maila; domyślnie polskie */
  logo?: { src: string; alt: string }
  /** Gotowy HTML nad przyciskiem zamiast intro (np. karta z kwotą); tekst w środku musi już przejść przez escapeEmailHtml */
  contentHtml?: string
  /** Wiadomość firmy do jej klienta albo pracownika: nazwa tej firmy zamiast logo, kolorów i kontaktu MiSK */
  company?: string
  /** Bok logo w px; domyślnie 180, powiadomienia mają mniejsze, żeby treść była widoczna od razu */
  logoSize?: number
  /** Przycisk i dopisek zaraz pod kodem (np. „Ustaw nowe hasło” z linkiem do okna z wpisanym kodem) */
  afterCode?: { button: { label: string; url: string }; note?: string }
}

/** Tekst → akapity w kolorach marki, linki klikalne w kolorze morskim, **tekst** = pogrubienie. */
export function brandedTextHtml(text: string): string {
  return text
    .replace(/\r\n/g, '\n')
    .split(/\n{2,}/)
    .map(t => t.trim())
    .filter(Boolean)
    .map(
      t =>
        `<p style="margin:0 0 14px;font-size:15px;line-height:1.6;color:${NAVY};word-break:break-word">${esc(t)
          .replace(/\*\*([^*\n]+?)\*\*/g, '<strong>$1</strong>')
          .replace(
            /^• (.*)$/gm,
            '<span style="display:block;padding:3px 0 3px 16px;text-indent:-12px">&bull;&nbsp;$1</span>',
          )
          .replace(/(<\/span>)\n/g, '$1')
          .replace(/\n(?=<span style="display:block)/g, '')
          .replace(/\n/g, '<br>')
          .replace(
            /(https?:\/\/[^\s<]+[^\s<.,;:!?)])/g,
            `<a href="$1" style="color:${TEAL};font-weight:bold;text-decoration:underline">$1</a>`,
          )}</p>`,
    )
    .join('')
}

export function brandedEmailHtml(m: BrandedEmail): string {
  const base = emailAssetBaseUrl()
  const p = (t: string) => `<p style="margin:0 0 14px;font-size:15px;line-height:1.6;color:${NAVY}">${esc(t)}</p>`
  const code = m.code
    ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:22px auto 8px">
        <tr><td style="background:#f2fbfa;border:1px solid #bfe6e1;border-radius:12px;padding:16px 18px 16px 28px;font-family:'Courier New',Courier,monospace;font-size:34px;font-weight:bold;letter-spacing:10px;color:${NAVY};text-align:center">${esc(m.code)}</td></tr>
      </table>${m.codeNote ? `<p style="margin:0 0 22px;font-size:13px;color:${MUTED};text-align:center">${esc(m.codeNote)}</p>` : ''}`
    : ''
  const buttonHtml = (b: { label: string; url: string }) =>
    `<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:6px auto 22px"><tr><td style="border-radius:10px;background:${TEAL}"><a href="${esc(b.url)}" style="display:inline-block;padding:13px 28px;font-size:15px;font-weight:bold;color:#ffffff;text-decoration:none;border-radius:10px">${esc(b.label)}</a></td></tr></table>`
  const button = m.button ? buttonHtml(m.button) : ''
  const afterCode = m.afterCode
    ? `${m.afterCode.note ? `<p style="margin:0 0 10px;font-size:13px;line-height:1.5;color:${MUTED};text-align:center">${esc(m.afterCode.note)}</p>` : ''}${buttonHtml(m.afterCode.button)}`
    : ''
  const logo = m.logo ?? { src: '/images/email/misk-logo.png', alt: 'MiSK – Moja Interaktywna Super Księgowa' }
  const logoSize = m.logoSize ?? 180
  // Przycisk zaraz pod akapitem z jego linkiem (bez linku w treści – pod treścią)
  let bodyHtml = m.contentHtml ? m.contentHtml : m.bodyText ? brandedTextHtml(m.bodyText) : m.intro.map(p).join('')
  if (button) {
    const at = m.button ? bodyHtml.indexOf(`href="${esc(m.button.url)}"`) : -1
    const end = at >= 0 ? bodyHtml.indexOf('</p>', at) : -1
    bodyHtml = end >= 0 ? bodyHtml.slice(0, end + 4) + button + bodyHtml.slice(end + 4) : bodyHtml + button
  }
  const footer = m.footerLines.map(l => `<div style="margin:0 0 4px">${esc(l)}</div>`).join('')
  return `<!DOCTYPE html>
<html lang="${esc(m.lang ?? 'pl')}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(m.title)}</title></head>
<body style="margin:0;padding:0;background:${BG}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(m.preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${BG}">
  <tr><td align="center" style="padding:28px 12px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;background:#ffffff;border-radius:16px;overflow:hidden;font-family:Arial,Helvetica,sans-serif">
      <tr><td style="height:6px;background:${TEAL};background-image:linear-gradient(90deg,${TEAL},#1f5fae);font-size:0;line-height:0">&nbsp;</td></tr>
      ${
        m.company
          ? `<tr><td style="padding:26px 36px 10px;font-size:17px;line-height:1.4;font-weight:bold;color:${NAVY}">${esc(displayCompanyName(m.company))}</td></tr>`
          : `<tr><td align="center" style="padding:28px 32px 8px">
        <img src="${base}${esc(logo.src)}" width="${logoSize}" height="${logoSize}" alt="${esc(logo.alt)}" style="display:block;border:0;width:${logoSize}px;height:${logoSize}px">
      </td></tr>`
      }
      <tr><td style="padding:12px 36px 8px">
        ${m.title ? `<h1 style="margin:0 0 18px;font-size:22px;line-height:1.3;color:${NAVY};text-align:center">${esc(m.title)}</h1>` : ''}
        ${bodyHtml}
        ${code}
        ${afterCode}
        ${(m.outro ?? []).map(t => `<p style="margin:0 0 12px;font-size:13px;line-height:1.6;color:${MUTED}">${esc(t)}</p>`).join('')}
      </td></tr>
      ${
        m.slogan
          ? `<tr><td style="padding:8px 36px 28px">
        <p style="margin:0;font-size:15px;color:${TEAL};font-weight:bold;font-style:italic;text-align:center">${esc(m.slogan)}</p>
      </td></tr>`
          : '<tr><td style="padding:0 36px 20px;font-size:0;line-height:0">&nbsp;</td></tr>'
      }
      <tr><td style="background:#f6f9fb;border-top:1px solid #e3eaf0;padding:18px 36px;font-size:12px;line-height:1.5;color:${MUTED};text-align:center">
        ${footer}
        ${m.company ? '' : `<div style="margin-top:6px"><a href="mailto:${esc(COMPANY.email)}" style="color:${TEAL};text-decoration:none">${esc(COMPANY.email)}</a> · ${esc(COMPANY.phone)}</div>`}
      </td></tr>
    </table>
  </td></tr>
</table>
</body></html>`
}

/** Powiadomienie z programu (przypomnienie, prośba, zaproszenie): logo MiSK, tytuł, treść i przycisk. */
export function notificationEmailHtml(title: string, text: string, button?: { label: string; url: string }): string {
  return brandedEmailHtml({
    preheader: preheaderOf(text),
    title: displayCompanyName(title),
    intro: [],
    bodyText: text,
    button,
    logoSize: 96,
    footerLines: [MISK_SENDER_NAME],
  })
}

/** Wiadomość firmy do jej klienta albo pracownika (faktura, przesyłka, umowa): bez logo i danych kontaktowych MiSK. */
export function companyEmailHtml(company: string, text: string, button?: { label: string; url: string }): string {
  const name = displayCompanyName(company)
  return brandedEmailHtml({
    preheader: preheaderOf(text),
    title: '',
    intro: [],
    bodyText: text,
    button,
    company: name || 'Wiadomość',
    footerLines: [name ? `Wysłano w imieniu ${name} z programu MiSK` : 'Wysłano z programu MiSK'],
  })
}

const preheaderOf = (text: string) => text.replace(/\*\*/g, '').replace(/\s+/g, ' ').trim().slice(0, 140)
