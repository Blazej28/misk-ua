import type { Permission } from '@/lib/team'

/**
 * Router WhatsApp: każda wiadomość od klienta przechodzi przez listę akcji (dokumenty, polisy,
 * wiadomości do księgowej, pytania o dane firmy, a z modułu Pojazdy np. tankowanie).
 * Pierwsza akcja, która „bierze” wiadomość, odpowiada. Gdy żadna – działa dotychczasowe AI z wzorców.
 *
 * Nowy moduł dopisuje się w lib/whatsapp/actions/index.ts przez registerWhatsAppAction().
 */

export interface WaMedia {
  bytes: Uint8Array | null
  contentType: string
  fileName: string
  storedUrl: string
  /** Nazwa pliku nadana przez wysyłającego */
  originalName?: string | null
  /** Plik nie dotarł: za duży albo błąd pobierania od dostawcy (wtedy bytes = null) */
  error?: 'too_large' | 'download' | null
}

export interface WaContext {
  /** Treść wiadomości (bez spacji na brzegach) */
  text: string
  /** Treść małymi literami bez polskich znaków – do prostych reguł */
  normalized: string
  media: WaMedia[]
  phone: string
  /** id zapisanej wiadomości przychodzącej (whatsapp_messages) */
  messageId: string | null
  user: { id: string; name: string; email: string } | null
  company: { id: string; name: string; nip: string | null } | null
  /** Rola i uprawnienia osoby w tej firmie (z bazy) */
  role: string | null
  permissions: Permission[]
  /** Wszystkie firmy osoby (np. do pytania „której firmy dotyczy”) z uprawnieniami w każdej z nich */
  companies: { id: string; name: string; role?: string; permissions?: Permission[] }[]
  /** Wiadomość głosowa: id nagrań (voice_messages), tekst to ich transkrypcja; confirmed = osoba potwierdziła TAK */
  voice?: { ids: string[]; confirmed: boolean }
  /** Skąd polecenie: WhatsApp (domyślnie) albo czat MiSKi w aplikacji (wtedy bez telefonu i bez odpowiedzi TAK/NIE) */
  channel?: 'whatsapp' | 'app'
  /** Dokument od nadawcy spoza firmy (np. mail na adres firmy): zostaje w tej firmie, bez przenoszenia do innych firm osoby */
  stayInCompany?: boolean
  /** Firmy, w których ta osoba nie może teraz nic zmienić (zawieszone biuro), i odpowiedź dla niej (audyt SEC-24) */
  writeBlocked?: { companyIds: string[]; text: string }
}

export interface WaResult {
  /** Odpowiedź od razu (w odpowiedzi na webhook) */
  reply: string
  /**
   * Dłuższa praca po odpowiedzi (np. odczyt dokumentu przez AI, który trwa dłużej niż czas na odpowiedź webhooka).
   * Zwrócony tekst wysyłamy osobną wiadomością.
   */
  background?: () => Promise<string | null>
  /** Klucz akcji do statystyk */
  intent: string
}

export interface WhatsAppAction {
  key: string
  /** Wyższy priorytet sprawdzany wcześniej (domyślnie 0) */
  priority?: number
  /**
   * Co przy zawieszonym biurze: brak = akcja zmienia dane firmy z ctx.company, więc router ją zatrzymuje;
   * 'read' = nic nie zmienia; 'self' = akcja sama sprawdza firmę, której dotyczy zapis.
   */
  whenSuspended?: 'read' | 'self'
  match: (ctx: WaContext) => boolean | Promise<boolean>
  handle: (ctx: WaContext) => Promise<WaResult | null>
}

const actions: WhatsAppAction[] = []

export function registerWhatsAppAction(a: WhatsAppAction) {
  const i = actions.findIndex(x => x.key === a.key)
  if (i >= 0) actions.splice(i, 1)
  actions.push(a)
  actions.sort((x, y) => (y.priority ?? 0) - (x.priority ?? 0))
}

export function registeredActions(): readonly WhatsAppAction[] {
  return actions
}

export function normalizeText(s: string): string {
  return s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l').replace(/\s+/g, ' ').trim()
}

/** Pierwsza akcja, która pasuje i zwróci wynik. Błąd akcji nie psuje odpowiedzi – idziemy dalej. */
export async function routeWhatsApp(ctx: WaContext): Promise<WaResult | null> {
  for (const a of actions) {
    try {
      if (!(await a.match(ctx))) continue
      const blocked = ctx.writeBlocked
      if (blocked && !a.whenSuspended && ctx.company && blocked.companyIds.includes(ctx.company.id))
        return { intent: a.key, reply: blocked.text }
      const r = await a.handle(ctx)
      if (r) return r
    } catch (e) {
      console.error(`[whatsapp/router] akcja ${a.key}:`, (e as Error).message)
    }
  }
  return null
}
