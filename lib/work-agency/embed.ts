import { toSlug } from './site'

/** Fragment do wklejenia na własnej stronie agencji (public/agencja.js) – ustawienia, własne teksty i kod. */

export const EMBED_PARTS = [
  ['about', 'Hasło i opis agencji'],
  ['jobs', 'Oferty pracy'],
  ['candidate', 'Formularz „Szukam pracy”'],
  ['company', 'Formularz „Szukam pracowników”'],
  ['contact', 'Kontakt'],
  ['langs', 'Wybór języka'],
] as const
export type EmbedPart = (typeof EMBED_PARTS)[number][0]
export const EMBED_LAYOUTS = [
  ['list', 'Lista, oferta pod ofertą'],
  ['cards', 'Kafelki obok siebie'],
] as const

export interface EmbedConfig {
  show: Record<EmbedPart, boolean>
  layout: 'list' | 'cards'
  /** Własne teksty: na stronie stoi data-misk-pole="key", a treść zmienia się w MiSK */
  fields: { key: string; value: string }[]
}

/** Dane, które fragment zna zawsze: nazwa w data-misk-pole → opis. */
export const EMBED_BUILTIN = [
  ['nazwa', 'nazwa agencji'],
  ['haslo', 'hasło'],
  ['opis', 'opis agencji'],
  ['telefon', 'telefon'],
  ['whatsapp', 'WhatsApp'],
  ['email', 'e-mail'],
  ['adres', 'adres biura'],
  ['godziny', 'godziny otwarcia'],
  ['kraz', 'numer KRAZ'],
] as const
const RESERVED = new Set<string>(EMBED_BUILTIN.map(([k]) => k))
export const MAX_FIELDS = 40

/** Ustawienia z bazy albo z formularza; brak wartości = pokaż wszystko, lista. */
export function embedConfig(v: unknown): EmbedConfig {
  const c = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>
  const show = (c.show && typeof c.show === 'object' ? c.show : {}) as Record<string, unknown>
  const seen = new Set<string>()
  const fields: EmbedConfig['fields'] = []
  for (const x of Array.isArray(c.fields) ? c.fields : []) {
    const key = toSlug(String((x as { key?: unknown } | null)?.key ?? ''))
    if (!key || RESERVED.has(key) || seen.has(key) || fields.length >= MAX_FIELDS) continue
    seen.add(key)
    fields.push({
      key,
      value: String((x as { value?: unknown }).value ?? '')
        .trim()
        .slice(0, 2000),
    })
  }
  return {
    show: Object.fromEntries(EMBED_PARTS.map(([k]) => [k, show[k] !== false])) as EmbedConfig['show'],
    layout: c.layout === 'cards' ? 'cards' : 'list',
    fields,
  }
}

/** Dlaczego własnych tekstów nie można zapisać (null = można). */
export function fieldsError(v: unknown): string | null {
  const list = (v as { fields?: unknown } | null)?.fields
  if (!Array.isArray(list)) return null
  if (list.length > MAX_FIELDS) return `Możesz dodać najwyżej ${MAX_FIELDS} własnych tekstów.`
  const seen = new Set<string>()
  for (const x of list) {
    const key = toSlug(String((x as { key?: unknown } | null)?.key ?? ''))
    if (!key) return 'Wpisz nazwę każdego własnego tekstu.'
    if (RESERVED.has(key)) return `Nazwa „${key}” jest już zajęta przez dane agencji. Wybierz inną.`
    if (seen.has(key)) return `Nazwa „${key}” powtarza się. Każdy tekst musi mieć inną.`
    seen.add(key)
  }
  return null
}

export const embedSnippet = (origin: string, slug: string) =>
  `<div data-misk-agencja="${slug}"></div>\n<script src="${origin}/agencja.js" async></script>`

/** Wiadomość dla informatyka: gdzie wkleić fragment. Bez tajnego klucza, można ją wysłać mailem. */
export const embedMessage = (origin: string, slug: string, fields: EmbedConfig['fields']) => `Dzień dobry,

proszę wkleić ten fragment jeden raz na naszej stronie, w miejscu, gdzie mają być oferty pracy i formularz:

${embedSnippet(origin, slug)}

Oferty, kontakt, teksty i układ zmieniamy potem sami w programie MiSK, więc strony nie trzeba już poprawiać.

Gdzie wkleić:
- GoDaddy (kreator stron): dodaj sekcję „HTML” i wklej fragment jako własny kod.
- WordPress: dodaj blok „Własny HTML”.
- Strona w kodzie (Next.js, Vercel i inne): element <div> w treści strony, a <script> raz na stronie.

Dodatkowo (niekonieczne):
- Same dane w dowolnym miejscu strony: <span data-misk-pole="telefon"></span>
  Nazwy pól: ${[...EMBED_BUILTIN.map(([k]) => k), ...fields.map(f => f.key)].join(', ')}.
  Ten sam skrypt je wypełnia. Gdy na stronie nie ma pierwszego fragmentu, dopisz do skryptu data-agencja="${slug}".
- Części w różnych miejscach: <div data-misk-agencja="${slug}" data-pokaz="oferty"></div>
  Do wyboru: opis, oferty, praca (formularz dla kandydatów), firmy (formularz dla firm), kontakt, jezyk.
- Język: fragment bierze go z <html lang="…"> (pl, uk, ru, en). Można go ustawić: data-jezyk="uk".
- Jeśli strona ma nagłówek Content-Security-Policy, dopisz ${origin} do script-src i connect-src.

Dziękuję`
