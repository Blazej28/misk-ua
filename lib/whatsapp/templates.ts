/**
 * Szablony WhatsApp (Meta) – jedyny sposób, żeby napisać do osoby, która nie pisała do MiSKi w ciągu 24 h.
 * Treści muszą być takie same jak w Menedżerze WhatsApp (zgłoszone 30.12.2026). Luźniejsze brzmienie Meta uznaje
 * za „Marketing” (droższe), dlatego tekst mówi wprost, że to powiadomienie z konta.
 * Definicje zgłaszamy do Meta przez POST /api/whatsapp/meta-templates (superadmin), a Meta je zatwierdza.
 * Treść pełnej wiadomości trzymamy w kolejce i wysyłamy, gdy osoba odpisze (wtedy znowu jest okno 24 h).
 */

export const WA_TEMPLATE_LANGUAGE = 'uk'
const FOOTER = 'MiSKa – Моя Супер Бухгалтерка'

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
      'Сповіщення з вашого облікового запису MiSK. Добрий день, {{1}}, у вас є непрочитане повідомлення від {{2}}. ' +
      'Щоб прочитати його, натисніть кнопку нижче або дайте відповідь на це сповіщення.',
    example: ['Андрій', 'вашого бухгалтера'],
    button: 'Показати повідомлення',
  },
  /** Odpowiedź administracji na pytanie, na które MiSKa nie umiała odpowiedzieć */
  adminAnswer: {
    name: 'miska_odpowiedz_na_pytanie',
    category: 'UTILITY',
    body:
      'Сповіщення з вашого облікового запису MiSK. Добрий день, {{1}}, відповідь на ваше запитання до MiSKa готова. ' +
      'Щоб прочитати її, натисніть кнопку нижче або дайте відповідь на це сповіщення.',
    example: ['Андрій'],
    button: 'Показати відповідь',
  },
  /** Przypomnienie o płatności podatku lub składki */
  taxReminder: {
    name: 'miska_przypomnienie_platnosc',
    category: 'UTILITY',
    body:
      'Добрий день, {{1}}, нагадуємо про оплату: {{2}} за {{3}} – {{4}} грн, термін спливає {{5}}. ' +
      'Номер рахунку та подробиці знайдете в MiSKa.',
    example: ['Андрій', 'ПДВ', 'жовтень 2026', '1 234,00', '25.11.2026'],
    button: 'Показати подробиці',
  },
} satisfies Record<string, WaTemplateDef>

export type WaTemplateKey = keyof typeof WA_TEMPLATES

/** Teksty przycisków: kliknięcie to prośba o czekającą wiadomość, a nie pytanie do MiSKi. */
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
  return first || 'клієнте'
}
