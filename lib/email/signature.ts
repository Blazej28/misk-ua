/**
 * Stopki maili pracowników (tabela email_signatures, SQL 115).
 * Każda osoba w firmie ma własną stopkę: imię i nazwisko, telefon, dane firmy (kilka linii) i logo.
 * Stopka trafia na koniec odpowiedzi wysyłanych z adresu firmy (Moje dokumenty → „Odpowiedz” przy mailu).
 * Logo w mailu to zwykły obrazek z publicznego adresu /api/public/email-signature-logo/<losowy token>
 * (Gmail i Outlook nie pokazują obrazków z data: URL).
 */

export type SignatureTheme = 'dark' | 'light'

export interface EmailSignature {
  enabled: boolean
  full_name: string
  phone: string
  /** Dane firmy, jedna informacja w linii (nazwa, adres, telefon, NIP, KRS) */
  company_lines: string
  show_logo: boolean
  theme: SignatureTheme
}

export interface CompanyForSignature {
  name?: string | null
  street?: string | null
  address?: string | null
  postal_code?: string | null
  city?: string | null
  nip?: string | null
  krs?: string | null
}

const LEGAL_FORMS: [RegExp, string][] = [
  [/\s*SP[OÓ]ŁKA Z OGRANICZON[AĄ] ODPOWIEDZIALNO[SŚ]CI[AĄ]\s*$/i, ' Sp. z o.o.'],
  [/\s*SP[OÓ]ŁKA AKCYJNA\s*$/i, ' S.A.'],
  [/\s*SP[OÓ]ŁKA KOMANDYTOWA\s*$/i, ' Sp.k.'],
  [/\s*SP[OÓ]ŁKA JAWNA\s*$/i, ' Sp.j.'],
  [/\s*SP[OÓ]ŁKA CYWILNA\s*$/i, ' s.c.'],
  [/,?\s*SPOLO[CČ]NOS[TŤ] S RU[CČ]EN[IÍ]M OBMEDZEN[YÝ]M\s*$/i, ' s.r.o.'],
  [/,?\s*AKCIOV[AÁ] SPOLO[CČ]NOS[TŤ]\s*$/i, ' a.s.'],
  [/^\s*ТОВАРИСТВО З ОБМЕЖЕНОЮ ВІДПОВІДАЛЬНІСТЮ\s*/i, 'ТОВ '],
  [/^\s*ФІЗИЧНА ОСОБА[\s-–]+ПІДПРИЄМЕЦЬ\s*/i, 'ФОП '],
]

/** „KUPCY SPÓŁKA Z OGRANICZONĄ ODPOWIEDZIALNOŚCIĄ” → „KUPCY Sp. z o.o.” */
export function shortCompanyName(name: string): string {
  let n = name.trim()
  for (const [re, short] of LEGAL_FORMS) n = n.replace(re, short)
  return n
}

function formatNip(nip: string): string {
  // ЄДРПОУ i РНОКПП pisze się bez kresek
  return nip.replace(/[\s-]/g, '')
}

/** „GDAŃSK” → „Gdańsk”, „PIOTRKÓW TRYBUNALSKI” → „Piotrków Trybunalski” (tylko gdy całość wielkimi literami). */
export function titleCase(v: string): string {
  const t = v.trim()
  if (!t || t !== t.toUpperCase() || !/\p{Lu}/u.test(t)) return t
  return t.toLowerCase().replace(/(^|[\s\-/(])(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase())
}

/** Ulica bez kodu i miasta (dane z GUS mają czasem „POTOKOWA 2, GDAŃSK, 80-283”), z „ul.” gdy brak przedrostka. */
export function streetLine(c: CompanyForSignature): string {
  let street = (c.street || c.address || '').trim()
  if (!street) return ''
  street = street.split(',')[0].trim()
  street = titleCase(street).replace(/^(Ul|Al|Pl|Os)\.?\s/, m => m.toLowerCase())
  if (/^(ul\.|al\.|pl\.|os\.|aleja|aleje|plac|osiedle|rynek)/i.test(street)) return street
  return `ul. ${street}`
}

/** Podpowiedź danych firmy do nowej stopki (z danych firmy w aplikacji). */
export function defaultCompanyLines(c: CompanyForSignature): string {
  const lines: string[] = []
  if (c.name) lines.push(shortCompanyName(c.name))
  // Kolejność jak w stopce Andrzeja Kowalczuka: kod i miasto, potem ulica
  const city = [c.postal_code?.trim(), c.city ? titleCase(c.city) : ''].filter(Boolean).join(' ')
  if (city) lines.push(city)
  const street = streetLine(c)
  if (street) lines.push(street)
  if (c.nip) lines.push(`Код: ${formatNip(c.nip)}`)
  if (c.krs) lines.push(`KRS: ${c.krs}`)
  return lines.join('\n')
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** Numer telefonu w linii („tel. +48 502 108 820”) jako klikalny link tel:. */
function lineHtml(line: string, linkColor: string): string {
  const m = line.match(/^(.*?)(\+?\d[\d\s-]{7,}\d)\s*$/)
  if (m && /tel/i.test(m[1])) {
    const num = m[2].replace(/[\s-]/g, '')
    return `${esc(m[1])}<a href="tel:${esc(num)}" style="color:${linkColor};text-decoration:none">${esc(m[2])}</a>`
  }
  return esc(line)
}

/** „+48725568766” → „+48 725 568 766”, „733987008” → „733 987 008” (inne zapisy bez zmian). */
export function formatPhone(phone: string): string {
  const p = phone.trim()
  const m = p.replace(/[\s-]/g, '').match(/^(\+48)?(\d{3})(\d{3})(\d{3})$/)
  const u = p.replace(/[\s-]/g, '').match(/^(?:\+380|0)(\d{2})(\d{3})(\d{2})(\d{2})$/)
  if (u) return `+380 ${u[1]} ${u[2]} ${u[3]} ${u[4]}`
  return m ? `${m[1] ? '+48 ' : ''}${m[2]} ${m[3]} ${m[4]}` : p
}

function phoneLine(phone: string): string {
  const p = phone.trim()
  if (!p) return ''
  return /^tel/i.test(p) ? p : `tel: ${formatPhone(p)}`
}

/** HTML stopki (tabela, style w linii – tak działa w Gmailu, Outlooku i na telefonach). */
export function signatureHtml(sig: EmailSignature, logoUrl: string | null): string {
  const dark = sig.theme === 'dark'
  const bg = dark ? '#1e1e1e' : '#ffffff'
  const fg = dark ? '#ffffff' : '#111111'
  const muted = dark ? '#e5e5e5' : '#333333'
  const link = dark ? '#d4af37' : '#0f766e'
  // Ramka wizytówki: złota cienka linia na ciemnym tle, szara na jasnym
  const frame = dark ? '#b8962e' : '#d4d4d4'
  const name = sig.full_name.trim()
  const phone = phoneLine(sig.phone)
  const lines = sig.company_lines
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(Boolean)
  const right = [
    name ? `<div style="font-size:17px;font-weight:bold;color:${fg};line-height:1.35">${esc(name)}</div>` : '',
    phone
      ? `<div style="font-size:15px;font-weight:bold;color:${fg};line-height:1.35;margin-bottom:6px">${lineHtml(phone, fg)}</div>`
      : '',
    ...lines.map(l => `<div style="font-size:13px;color:${muted};line-height:1.55">${lineHtml(l, link)}</div>`),
  ].join('')
  const logo =
    sig.show_logo && logoUrl
      ? `<td style="padding:16px 22px 16px 18px;vertical-align:middle"><img src="${esc(logoUrl)}" alt="${esc(lines[0] || 'Logo')}" width="240" style="display:block;width:240px;max-width:240px;height:auto;border:0"></td>`
      : ''
  return (
    `<table cellpadding="0" cellspacing="0" border="0" role="presentation" style="margin-top:18px;background:${bg};border-collapse:separate;border:1px solid ${frame};border-radius:8px;font-family:Arial,Helvetica,sans-serif">` +
    `<tr>${logo}<td style="padding:16px 22px 16px ${logo ? '4px' : '18px'};vertical-align:middle">${right}</td></tr></table>`
  )
}

/** Wersja tekstowa (dla programów pocztowych bez HTML). */
export function signatureText(sig: EmailSignature): string {
  return ['--', sig.full_name.trim(), phoneLine(sig.phone), ...sig.company_lines.split(/\r?\n/).map(l => l.trim())]
    .filter(Boolean)
    .join('\n')
}

export function appBaseUrl(): string {
  return (process.env.NEXT_PUBLIC_APP_URL || 'https://mojasuperksiegowa.pl').replace(/\/$/, '')
}

export function signatureLogoUrl(token: string, updatedAt?: string | null): string {
  const v = updatedAt ? `?v=${encodeURIComponent(String(Date.parse(updatedAt) || ''))}` : ''
  return `${appBaseUrl()}/api/public/email-signature-logo/${token}${v}`
}

export const LOGO_MAX = 700_000
export const LOGO_RE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/
