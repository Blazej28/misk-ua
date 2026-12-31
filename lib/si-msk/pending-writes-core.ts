/**
 * Zapisy narzędzi MiSKi dopiero po potwierdzeniu człowieka (przegląd bezpieczeństwa 15.12, F-15).
 *
 * Model widzi treści z zewnątrz (dokumenty, maile, nazwy kontrahentów w wynikach narzędzi), więc tekst podrzucony
 * w takim dokumencie mógłby nakłonić go do zapisu w granicach uprawnień osoby. Dlatego każde narzędzie, które
 * zmienia dane, w rozmowie tylko PRZYGOTOWUJE zapis (wiersz w miska_pending_writes), a wykonuje go dopiero
 * kliknięcie „Zapisz” w okienku MiSKi (albo „tak”) lub odpowiedź TAK na WhatsAppie – zawsze z uprawnieniami tej osoby.
 *
 * Plik czysty (bez bazy): które wywołania zapisują, treść pytania na karcie i tekst wyniku.
 */
import { AT } from '@/lib/si-msk/assistant-actions-texts'
import { moduleLabel } from '@/lib/modules'
import { MODULES_SETTINGS_HREF } from '@/lib/modules/catalog'
import { resolveMenuTarget } from '@/lib/modules/tabs'

type Args = Record<string, unknown>

/** Nazwa narzędzia → czy to wywołanie zapisuje (odczyty, np. „lista”, idą od razu). */
export const WRITE_GUARDS: Record<string, (a: Args) => boolean> = {
  windykacja: a => a.akcja === 'wstrzymaj',
  wyzeruj_zalegle: () => true,
  anomalie: a => a.akcja === 'w_porzadku',
  przypomnienie: a => a.akcja === 'ustaw' || a.akcja === 'odwolaj',
  poranny_brief: a => a.akcja === 'wlacz' || a.akcja === 'wylacz',
  zapisz_sugestie: () => true,
  pamiec: a => a.akcja !== 'lista',
  dziennik: a => a.akcja === 'cofnij',
  dodaj_nieobecnosc: () => true,
  deleguj_pracownika: () => true,
  zapisz_a1: () => true,
  przypnij_do_delegacji: () => true,
  // nierozpoznany moduł albo zakładka: nie ma czego potwierdzać, narzędzie od razu odpowiada, że nie wie, o co chodzi
  moduly: a =>
    (a.akcja === 'wlacz' || a.akcja === 'wylacz' || a.akcja === 'ukryj' || a.akcja === 'pokaz') &&
    !!resolveMenuTarget(a),
}

export const PENDING_WRITE_MINUTES = 30

export function needsConfirmation(tool: string, args: unknown): boolean {
  const g = WRITE_GUARDS[tool]
  return !!g && g((args ?? {}) as Args)
}

/** Tekst z danych do pytania na karcie: jedna linia, bez znaków sterujących. */
export const cardText = (v: unknown, n = 120) =>
  typeof v === 'string'
    ? v
        .replace(/[\u0000-\u001f\u007f]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, n)
    : ''
const s = cardText

/** Pytanie na karcie potwierdzenia – z argumentów, które przygotował model (osoba widzi, CO zostanie zapisane). */
export function describeWrite(tool: string, a: Args): string {
  switch (tool) {
    case 'windykacja':
      return AT.pw.dunningPause(s(a.kto, 100) || '?')
    case 'anomalie':
      return AT.pw.anomalyOk(s(a.klucz, 80))
    case 'przypomnienie':
      return a.akcja === 'odwolaj'
        ? AT.pw.reminderCancel
        : AT.pw.reminderAdd(s(a.tekst, 200), [s(a.data, 10), s(a.godzina, 5) || '08:00'].filter(Boolean).join(' '))
    case 'poranny_brief':
      return a.akcja === 'wlacz' ? AT.pw.briefOn(typeof a.godzina === 'number' ? a.godzina : 8) : AT.pw.briefOff
    case 'zapisz_sugestie':
      return AT.pw.suggestion(s(a.tekst, 300))
    case 'pamiec':
      return a.akcja === 'zapamietaj'
        ? AT.pw.memorySave(s(a.tekst, 200))
        : a.akcja === 'zapomnij'
          ? AT.pw.memoryForget(s(a.tekst, 200))
          : AT.pw.askFirst(a.akcja === 'pytaj_zawsze')
    case 'dziennik':
      return AT.pw.logUndo(typeof a.nr === 'number' ? a.nr : null)
    case 'dodaj_nieobecnosc': {
      const from = s(a.od, 10)
      return AT.pw.absence(s(a.kto) || AT.pw.absenceMe, from, s(a.do, 10) || from)
    }
    case 'deleguj_pracownika':
      return AT.pw.posting(s(a.osoba), s(a.kraj, 40), s(a.od, 10), s(a.do, 10))
    case 'zapisz_a1':
      return AT.pw.a1(s(a.osoba))
    case 'przypnij_do_delegacji':
      return AT.pw.tripPin(s(a.szukaj, 60), s(a.osoba))
    case 'moduly': {
      const target = resolveMenuTarget(a)
      if (!target) return AT.pw.generic
      if (target.kind === 'tab')
        return a.akcja === 'ukryj' || a.akcja === 'pokaz'
          ? AT.pw.myTab(a.akcja === 'ukryj', target.tab.label)
          : AT.pw.companyTab(a.akcja === 'wylacz', target.tab.label)
      const key = target.key
      if (a.akcja === 'ukryj' || a.akcja === 'pokaz') return AT.pw.myMenu(a.akcja === 'ukryj', moduleLabel(key))
      return AT.pw.module(a.akcja === 'wlacz', moduleLabel(key))
    }
    default:
      return AT.pw.generic
  }
}

/** Ekran, który karta może otworzyć obok „Zapisz” (pusty = bez przycisku). */
export function hrefForWrite(tool: string): string {
  switch (tool) {
    case 'windykacja':
      return '/invoices'
    case 'wyzeruj_zalegle':
      return '/invoices?tab=purchases&unpaid=1'
    case 'przypomnienie':
    case 'dodaj_nieobecnosc':
      return '/kalendarz'
    case 'deleguj_pracownika':
    case 'zapisz_a1':
      return '/hr/delegowanie'
    case 'przypnij_do_delegacji':
      return '/hr/delegacje'
    case 'moduly':
      return MODULES_SETTINGS_HREF
    default:
      return ''
  }
}

// Narzędzia, których „uwaga” jest zdaniem dla osoby (u pozostałych to podpowiedź dla modelu, np. „w czacie jest Cofnij”)
const HUMAN_NOTE = new Set(['deleguj_pracownika', 'przypnij_do_delegacji'])

/** Tekst dla osoby po wykonaniu zapisu (wynik narzędzia był pisany dla modelu – bierzemy z niego tylko zdania dla ludzi). */
export function resultText(tool: string, result: unknown): { ok: boolean; text: string } {
  if (typeof result === 'string') return { ok: true, text: result.slice(0, 1500) }
  const r = (result ?? {}) as Record<string, unknown>
  if (r.ok === false) return { ok: false, text: s(r.blad, 500) || AT.confirmErrorLabel }
  const parts = [
    r.zapisano,
    r.przypieto,
    r.delegacja,
    r.delegowanie,
    r.rozliczenie,
    HUMAN_NOTE.has(tool) ? r.uwaga : '',
    r.dalej,
    r.link,
  ]
    .map(x => s(x, 600))
    .filter(Boolean)
  return {
    ok: true,
    text: parts.length
      ? parts.join('\n')
      : typeof r.kiedy === 'string'
        ? `${AT.pw.done} ${s(r.kiedy, 60)}`
        : AT.pw.done,
  }
}

/**
 * WhatsApp: odpowiedź z pytaniem o przygotowany zapis (dokładnie to, które jest w bazie). `draft` – w tej samej
 * odpowiedzi jest szkic faktury czekający na TAK, więc zapis został anulowany i mówimy o tym wprost.
 */
export function withWriteQuestion(text: string, question: string | null, draft: boolean): string {
  if (!question) return text
  if (draft) return `${text}\n\n${AT.pw.droppedForInvoice(question)}`
  const rest = text.replaceAll(question, '').replaceAll(AT.pw.waAsk, '').trim()
  return [rest, question, AT.pw.waAsk].filter(Boolean).join('\n\n')
}
