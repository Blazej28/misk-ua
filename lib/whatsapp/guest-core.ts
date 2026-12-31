import crypto from 'crypto'
import { normalizeCode } from '@/lib/referral-program/core'

/**
 * WhatsApp MiSKi dla osób spoza MiSK (numer, którego nie ma w żadnym koncie) – czyste zasady bez bazy.
 *
 * - Polecający wysyła znajomemu swój link wa.me z gotową wiadomością „… Kod polecenia: KOD”.
 *   MiSKa odczytuje kod z tej (albo wcześniejszej) wiadomości i podaje link rejestracji /p/KOD,
 *   więc konto założone z tego linku zostaje przypisane do polecającego (program polecający).
 * - Link rejestracji z WhatsAppa ma zaszyfrowany token z numerem nadawcy: link dostał tylko ten telefon,
 *   więc po rejestracji numer od razu trafia do konta (bez „KOD 123456”).
 */

/**
 * Tekst wiadomości, którą znajomy wysyła do MiSKi z linku polecającego. Kod musi zostać w treści
 * (WhatsApp nie przekazuje nic innego), więc jest tylko krótkim znacznikiem „#KOD” na końcu.
 */
export function waReferralText(code: string): string {
  return `Добрий день, MiSKa! 👋 #${code}`
}

/** Krótki link do wysłania znajomemu: www.misk.work/wa/KOD → przekierowanie do WhatsAppa MiSKi (app/wa/[code]). */
export function waShortLink(origin: string, code: string): string {
  return `${origin.replace(/\/$/, '')}/wa/${code}`
}

/** Link wa.me do MiSKi z gotową wiadomością z kodem polecającego. */
export function waReferralHref(miskDigits: string, code: string): string {
  return `https://wa.me/${miskDigits}?text=${encodeURIComponent(waReferralText(code))}`
}

/** „+48 455 449 445” – numer MiSKi do pokazania ludziom. */
export function formatMiskNumber(digits: string): string {
  if (digits.startsWith('380') && digits.length === 12)
    return `+380 ${digits.slice(3, 5)} ${digits.slice(5, 8)} ${digits.slice(8, 10)} ${digits.slice(10)}`
  return digits.startsWith('48') && digits.length === 11
    ? `+48 ${digits.slice(2, 5)} ${digits.slice(5, 8)} ${digits.slice(8)}`
    : `+${digits}`
}

/** Wiadomość do przekazania znajomemu (np. przez WhatsApp „Udostępnij”), z numerem MiSKi do zapisania. */
export function waShareMessage(waHref: string, miskDigits?: string | null): string {
  const phone = miskDigits ? ` Номер MiSKa у WhatsApp: ${formatMiskNumber(miskDigits)}.` : ''
  return `Подивіться MiSK – Моя Інтерактивна Супер Бухгалтерка. Напишіть MiSKa у WhatsApp, вона все пояснить і проведе через реєстрацію: ${waHref}${phone}`
}

/** Link „wyślij znajomemu” – WhatsApp sam pyta, do kogo. */
export function waShareHref(waHref: string, miskDigits?: string | null): string {
  return `https://wa.me/?text=${encodeURIComponent(waShareMessage(waHref, miskDigits))}`
}

/** Numer MiSKi (same cyfry) z META_WA_DISPLAY_NUMBER albo null. */
export function miskWaDigits(raw = process.env.META_WA_DISPLAY_NUMBER): string | null {
  const d = (raw || '').replace(/\D/g, '')
  return d.length >= 8 ? d : null
}

/** [wzorzec, czy kod musi mieć literę] – sam „KOD 123456” to potwierdzenie numeru, nie polecenie */
const CODE_PATTERNS: [RegExp, boolean][] = [
  [/(?:^|\s)#([a-z0-9]{6,12})\b/iu, false],
  [/\/(?:p|wa)\/([a-z0-9]{6,12})\b/iu, false],
  [/polec\w*\s*[:#-]?\s*([a-z0-9]{6,12})\b/iu, true],
  [/\bkod\w*\s*[:#-]?\s*([a-z0-9]*[a-z][a-z0-9]*)\b/iu, true],
]

/** Kod polecającego z treści wiadomości („Kod polecenia: ABCD2345”, link …/p/ABCD2345). */
export function extractReferralCode(text: string): string | null {
  const t = String(text ?? '')
  for (const [re, needsLetter] of CODE_PATTERNS) {
    const m = t.match(re)
    if (m && (!needsLetter || /[a-z]/i.test(m[1]))) {
      const c = normalizeCode(m[1])
      if (c) return c
    }
  }
  return null
}

const GREETING_ONLY =
  /^(привіт|вітаю|добрий день|добрии день|доброго дня|добрий вечір|добрии вечір|доброго ранку|дякую|добре|dzien dobry|dobry wieczor|dzien dobry miska|czesc|hej|hejka|siema|witam|witaj|halo|hello|hi|elo|yo|ok|okej|dziekuje|dzieki)[\s!.,]*(miska|misk)?[\s!.,]*$/

/**
 * Czy po wycięciu gotowej formułki z linku zostało pytanie, na które warto odpowiedzieć
 * (inaczej wystarczy samo powitanie).
 */
export function hasRealQuestion(text: string): boolean {
  let t = String(text ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ł/g, 'l')
  t = t
    .replace(/kod\w*\s*polec\w*\s*[:#-]?\s*[a-z0-9]{6,12}/g, ' ')
    .replace(/#[a-z0-9]{6,12}\b/g, ' ')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, ' ')
    .replace(/chce poznac misk\.?/g, ' ')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (!t) return false
  if (GREETING_ONLY.test(t)) return false
  const rest = t
    .replace(
      /^(dzien dobry|czesc|hej|witam|witaj|halo|привіт|вітаю|добрий день|добрии день|доброго дня)( miska)?[\s!.,]*/,
      '',
    )
    .trim()
  return rest.length >= 3 && !GREETING_ONLY.test(rest)
}

export const GUEST_T = {
  welcome: (link: string, referred: boolean) =>
    [
      'Добрий день! Я MiSKa – Моя Інтерактивна Супер Бухгалтерка. Чим можу допомогти?',
      'Розповім про програму: рахунки, документи з телефону, податки й ЄСВ, робота з бухгалтером. Запитуйте сміливо, тут у WhatsApp.',
      `Коли захочете почати, створіть обліковий запис тут (це 2 хвилини): ${link}`,
      referred
        ? 'Посилання пов’язане з особою, яка вас запросила, і з цим номером WhatsApp – після реєстрації одразу впізнаю вас тут.'
        : 'Після реєстрації за цим посиланням цей номер WhatsApp буде одразу пов’язаний з вашим обліковим записом.',
      'Зберігаю цей номер і розмову, щоб відповідати на запитання та мати змогу зв’язатися з вами щодо MiSK. Правила: www.misk.work/polityka-prywatnosci',
    ].join('\n\n'),
  media: (link: string) =>
    `Охоче прийму документи, але спершу потрібен ваш обліковий запис у MiSK – тоді знатиму, до якої компанії їх зберегти. Створіть його тут: ${link}`,
  limit: (link: string) =>
    `Дякую за запитання! На сьогодні це все, на що можу відповісти без облікового запису. Створіть його тут: ${link}, а завтра охоче продовжимо розмову.`,
  /** Wykorzystane pytania o przepisy na dziś (pytania o program działają dalej) */
  lawLimit: (link: string) =>
    `На сьогодні використано ${GUEST_LAW_PER_DAY} безкоштовні запитання про законодавство. Поверніться завтра або створіть обліковий запис і запитуйте без обмежень, також про справи своєї компанії: ${link}`,
  /** Dopisek pod odpowiedzią z kompendium */
  lawFooter: (left: number, link: string) =>
    left > 0
      ? `На сьогодні у вас залишилося ${left} ${left === 1 ? 'запитання' : left < 5 ? 'запитання' : 'запитань'} про законодавство.`
      : `Це було останнє безкоштовне запитання про законодавство на сьогодні. З обліковим записом запитуйте без обмежень: ${link}`,
  lawNoHits: 'Не знайшла норми, яка відповідає на це запитання. Спробуйте іншими словами.',
  lawUnavailable: (link: string) =>
    `Довідник законодавства тимчасово недоступний. Спробуйте за мить. Обліковий запис у MiSK можна створити тут: ${link}`,
  aiFailed: (link: string) =>
    `Вибачте, зараз не вдалося відповісти. Спробуйте за мить. Обліковий запис у MiSK можна створити тут: ${link}`,
  pendingCode: (code: string, who: string) =>
    [
      `Обліковий запис MiSK (${who}) просить підключити цей номер WhatsApp.`,
      `Якщо це ваш обліковий запис, надішліть сюди повідомлення: КОД ${code}`,
      'Якщо цей номер вказали не ви, НЕ надсилайте код – інакше повідомлення з цього номера потрапляли б до чужого облікового запису. Просто проігноруйте це повідомлення.',
    ].join('\n\n'),
  /** Wiadomość po rejestracji z linku z WhatsAppa (w ciągu 24 h od rozmowy, więc bez szablonu) */
  registered: (name: string) =>
    `Вітаємо в MiSK, ${name}! Обліковий запис створено, а цей номер WhatsApp уже пов’язаний з ним. Можна надсилати сюди документи й запитувати мене про свою компанію.`,
}

/** Pytań o przepisy (kompendium) z jednego numeru spoza MiSK na dobę – jak na stronie /kompendium-przepisow. */
export const GUEST_LAW_PER_DAY = 3

const fold = (text: string) =>
  String(text ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ł/g, 'l')

/** Pytanie o MiSK (program, konto, ceny) – idzie do rozmowy o programie, nawet gdy pada w nim „VAT” czy „ZUS”. */
const PROGRAM_WORDS =
  /\b(misk\w*|program\w*|aplikacj\w*|apk\w*|konto|konta|kontem|rejestr\w*|zaloz\w*|logow\w*|cen[aeyi]\w*|cennik\w*|koszt(uje|ujecie|uja)|abonament\w*|pakiet\w*|funkcj\w*|wdroz\w*|demo|wersj\w*|biur\w* rachunk\w*|polec\w*)\b/

/** Słowa pytania o przepisy (podatki, ZUS, kadry, rachunkowość). */
const LAW_WORDS =
  /\b(vat\w*|pit\w*|cit\w*|zus\w*|podat\w*|skladk\w*|ulg\w*|odlicz\w*|przepis\w*|ustaw\w*|art|artykul\w*|rozporzadz\w*|kodeks\w*|ordynacj\w*|ryczalt\w*|kpir|amortyz\w*|srodk\w* trwal\w*|urlop\w*|wypowiedz\w*|zlecen\w*|o dzielo|umow\w* o prace|wynagrodz\w*|minimaln\w*|chorobow\w*|zasilk\w*|deklarac\w*|jpk\w*|zeznani\w*|interpretac\w*|fakturowa\w*|kasa fiskaln\w*|kas\w* fiskaln\w*|kosztem|w koszty|(do|w) kosztow|koszty uzyskania|ksiegowa\w* (zdarzen|operac)\w*|split payment|mpp|bilans\w*|sprawozdan\w*|rachunkowosc\w*|dzialalnosc\w*|samochod\w* firmow\w*|leasing\w*|ksef obowiaz\w*|obowiaz\w* ksef|termin\w* (platnosci|zaplaty|zlozenia|wplaty))\b/

/**
 * Czy wiadomość od numeru spoza MiSK to pytanie o przepisy (odpowiedź z kompendium, limit dzienny),
 * a nie o program. Pytanie, w którym pada MiSK, konto czy cena, zostaje rozmową o programie.
 */
export function isLawQuestion(_text: string): boolean {
  // W UA nie ma jeszcze kompendium przepisów – pytania o przepisy idą do rozmowy o programie
  return false
}

/** Odpowiedź z kompendium na WhatsAppie: tekst, źródła z linkami (zwykły tekst, bez Markdown) i dopisek o limicie. */
export function formatGuestLawAnswer(
  answer: string,
  sources: { act: string; unit: string; url: string | null }[],
  footer: string,
): string {
  const seen = new Set<string>()
  const lines: string[] = []
  for (const s of sources) {
    const label = [s.act, s.unit].filter(Boolean).join(', ')
    if (!label || seen.has(label)) continue
    seen.add(label)
    lines.push(s.url ? `- ${label}: ${s.url}` : `- ${label}`)
    if (lines.length >= 3) break
  }
  const clean = answer.replace(/\*\*(.+?)\*\*/g, '*$1*').trim()
  return [clean, lines.length ? `Джерела:\n${lines.join('\n')}` : '', footer].filter(Boolean).join('\n\n')
}

/** Najwięcej pytań od nieznanego numeru na dobę (bezpiecznik kosztów AI). */
export const GUEST_DAILY_LIMIT = Number(process.env.WA_GUEST_DAILY_LIMIT) || 30
/** Wszystkich wiadomości od numerów spoza MiSK na dobę (bezpiecznik kosztów AI, jak czat na stronie). */
export const GUEST_GLOBAL_DAILY_LIMIT = Number(process.env.WA_GUEST_GLOBAL_DAILY_LIMIT) || 1000
/** Ważność linku rejestracji z WhatsAppa. */
export const GUEST_TOKEN_TTL_MS = 14 * 24 * 3600 * 1000

// Token linku rejestracji (AES-256-GCM: numer nie jest widoczny w adresie, token nie da się podrobić)

export interface GuestToken {
  phone: string
  code: string | null
  exp: number
}

function key(secret: string): Buffer {
  return crypto.createHash('sha256').update(`wa-register:${secret}`).digest()
}

export function sealGuestToken(t: GuestToken, secret: string): string {
  const iv = crypto.randomBytes(12)
  const c = crypto.createCipheriv('aes-256-gcm', key(secret), iv)
  const body = Buffer.concat([c.update(JSON.stringify({ p: t.phone, c: t.code, e: t.exp }), 'utf8'), c.final()])
  return Buffer.concat([iv, c.getAuthTag(), body]).toString('base64url')
}

export function openGuestToken(token: unknown, secret: string, now = Date.now()): GuestToken | null {
  if (typeof token !== 'string' || token.length < 40 || token.length > 400 || !/^[A-Za-z0-9_-]+$/.test(token))
    return null
  try {
    const raw = Buffer.from(token, 'base64url')
    const d = crypto.createDecipheriv('aes-256-gcm', key(secret), raw.subarray(0, 12))
    d.setAuthTag(raw.subarray(12, 28))
    const json = Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString('utf8')
    const o = JSON.parse(json) as { p?: unknown; c?: unknown; e?: unknown }
    if (typeof o.p !== 'string' || !/^\+\d{8,15}$/.test(o.p)) return null
    if (typeof o.e !== 'number' || o.e < now) return null
    return { phone: o.p, code: normalizeCode(o.c), exp: o.e }
  } catch {
    return null
  }
}

/** Link rejestracji z WhatsAppa: /p/KOD?wa=… (z poleceniem) albo /register?wa=…. */
export function guestRegisterLink(base: string, code: string | null, token: string): string {
  const b = base.replace(/\/$/, '')
  return code ? `${b}/p/${code}?wa=${token}` : `${b}/register?wa=${token}`
}

/** „+48 600 123 456” – numer do pokazania na formularzu. */
export function formatPhone(e164: string): string {
  const d = e164.replace(/\D/g, '')
  if (d.startsWith('380') && d.length === 12)
    return `+380 ${d.slice(3, 5)} ${d.slice(5, 8)} ${d.slice(8, 10)} ${d.slice(10)}`
  if (d.startsWith('48') && d.length === 11) return `+48 ${d.slice(2, 5)} ${d.slice(5, 8)} ${d.slice(8)}`
  return e164
}
