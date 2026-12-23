/**
 * Szablony WhatsApp (Meta) – jedyny sposób, żeby napisać do osoby, która nie pisała do MiSKI w ciągu 24 h.
 * Definicje zgłaszamy do Meta przez POST /api/whatsapp/meta-templates (superadmin), a Meta je zatwierdza.
 * Treść pełnej wiadomości trzymamy w kolejce i wysyłamy, gdy osoba odpisze (wtedy znowu jest okno 24 h).
 */

export const WA_TEMPLATE_LANGUAGE = 'pl'
const FOOTER = 'MiSKA – Moja Super Księgowa'

export interface WaTemplateDef {
  name: string
  category: 'UTILITY' | 'MARKETING'
  /** Treść z {{1}}, {{2}}… */
  body: string
  /** Przykładowe wartości zmiennych (wymagane przez Meta przy zgłoszeniu) */
  example: string[]
  /** Przycisk szybkiej odpowiedzi: kliknięcie otwiera okno 24 h i wysyła czekającą wiadomość */
  button?: string
}

export const WA_TEMPLATES = {
  /** „Masz wiadomość”: furtka do każdej wiadomości poza oknem 24 h */
  waiting: {
    name: 'miska_wiadomosc_czeka',
    category: 'UTILITY',
    body:
      'Dzień dobry {{1}}, w MiSKA czeka na Ciebie nowa wiadomość od {{2}}. ' +
      'Kliknij przycisk poniżej albo odpisz na tę wiadomość, a od razu prześlemy Ci jej treść.',
    example: ['Piotr', 'Twojej księgowej'],
    button: 'Pokaż wiadomość',
  },
  /** Odpowiedź administracji na pytanie, na które MiSKA nie umiała odpowiedzieć */
  adminAnswer: {
    name: 'miska_odpowiedz_na_pytanie',
    category: 'UTILITY',
    body:
      'Dzień dobry {{1}}, mamy już odpowiedź na Twoje pytanie do MiSKI. ' +
      'Kliknij przycisk poniżej albo odpisz na tę wiadomość, a od razu ją prześlemy.',
    example: ['Piotr'],
    button: 'Pokaż odpowiedź',
  },
  /** Przypomnienie o płatności podatku lub składki */
  taxReminder: {
    name: 'miska_przypomnienie_platnosc',
    category: 'UTILITY',
    body:
      'Dzień dobry {{1}}, przypominamy o płatności: {{2}} za {{3}} wynosi {{4}} грн, termin mija {{5}}. ' +
      'Numer konta i szczegóły znajdziesz w MiSKA.',
    example: ['Piotr', 'VAT', 'październik 2026', '1 234,00', '25.11.2026'],
    button: 'Pokaż szczegóły',
  },
} satisfies Record<string, WaTemplateDef>

export type WaTemplateKey = keyof typeof WA_TEMPLATES

/** Teksty przycisków: kliknięcie to prośba o czekającą wiadomość, a nie pytanie do MiSKI. */
export const WA_TEMPLATE_BUTTONS = Object.values(WA_TEMPLATES)
  .map(t => (t as WaTemplateDef).button)
  .filter((b): b is string => !!b)

export function isTemplateButtonReply(text: string): boolean {
  const t = text.trim().toLowerCase()
  return WA_TEMPLATE_BUTTONS.some(b => b.toLowerCase() === t)
}

/** Payload do POST /{waba}/message_templates */
export function templateCreatePayload(t: WaTemplateDef) {
  const components: Record<string, unknown>[] = [
    { type: 'BODY', text: t.body, ...(t.example.length ? { example: { body_text: [t.example] } } : {}) },
    { type: 'FOOTER', text: FOOTER },
  ]
  if (t.button) components.push({ type: 'BUTTONS', buttons: [{ type: 'QUICK_REPLY', text: t.button }] })
  return { name: t.name, language: WA_TEMPLATE_LANGUAGE, category: t.category, components }
}

/** Wstawia wartości do treści – do zapisu w historii, co dokładnie poszło. */
export function renderTemplateBody(t: WaTemplateDef, params: string[]): string {
  return t.body.replace(/\{\{(\d+)\}\}/g, (_, n) => params[Number(n) - 1] ?? '')
}

/** Imię do powitania: pierwsze słowo nazwy, albo neutralnie. */
export function greetingName(name: string | null | undefined): string {
  const first = (name ?? '').trim().split(/\s+/)[0]
  return first || 'Państwu'
}
