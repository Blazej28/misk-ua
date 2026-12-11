import { tool } from 'ai'
import { z } from 'zod'
import { cleanMailDraft, safeInternalHref, type MiskaAssistantAction, type MiskaScreen } from '@/lib/si-msk/assistant-actions-core'

/**
 * Narzędzia MiSKi-asystentki: nic nie zapisują w bazie i nic nie wysyłają. Odkładają akcję do wykonania
 * w oknie czatu (otwórz ekran, skopiuj, szkic maila w Poczcie – „Wyślij” klika człowiek).
 * Ten plik jest identyczny w PL, SK i UA (opisy dla modelu po polsku, jak reszta instrukcji MiSKi).
 */
export function assistantTools(input: { screens: readonly MiskaScreen[]; actions: MiskaAssistantAction[]; mailAvailable: boolean }) {
  const { screens, actions } = input
  const list = screens.map(s => `${s.title}${s.group ? ` (${s.group})` : ''} → ${s.href}`).join('\n')
  const byHref = new Map(screens.map(s => [s.href.split('?')[0], s]))
  return {
    ...(screens.length
      ? {
          otworz_ekran: tool({
            description:
              'Otwiera ekran aplikacji w oknie tej osoby (okno MiSKi zostaje otwarte). Użyj, gdy ktoś prosi „otwórz / pokaż / przejdź do / zabierz mnie do …” ' +
              'albo gdy pytanie „gdzie jest …” najlepiej rozwiązać otwarciem ekranu. Dozwolone są TYLKO ekrany z tej listy (nazwa → adres) i ich podstrony z <wiedza_o_aplikacji> ' +
              '(np. /invoices/offers/przetargi, /invoices?tab=purchases, link z wyniku narzędzia):\n' +
              list,
            inputSchema: z.object({
              sciezka: z.string().describe('Adres ekranu zaczynający się od „/”, dokładnie z listy albo z <wiedza_o_aplikacji> / wyniku narzędzia'),
              nazwa: z.string().describe('Nazwa ekranu, jak w menu'),
            }),
            execute: async ({ sciezka, nazwa }) => {
              const href = safeInternalHref(sciezka)
              if (!href) return { ok: false, blad: 'To nie jest adres ekranu w aplikacji.' }
              const base = href.split('?')[0]
              // ekran z menu tej osoby albo jego podstrona (np. /invoices/offers/przetargi pod /invoices/offers)
              const known = byHref.get(base) ?? [...byHref.entries()].filter(([h]) => h !== '/' && base.startsWith(`${h}/`)).sort((a, b) => b[0].length - a[0].length)[0]?.[1]
              if (!known) return { ok: false, blad: 'Tego ekranu nie ma w menu tej osoby (brak uprawnień albo modułu). Powiedz to krótko.' }
              const title = (nazwa || known.title).slice(0, 80)
              actions.push({ type: 'navigate', href, title })
              return { ok: true, otwarto: title }
            },
          }),
        }
      : {}),
    kopiuj_do_schowka: tool({
      description:
        'Kopiuje tekst do schowka tej osoby (potem wkleja Ctrl+V). Użyj, gdy ktoś prosi „skopiuj …”. Tekst musi pochodzić z danych firmy, wyniku narzędzia albo rozmowy – nie zgaduj numerów.',
      inputSchema: z.object({
        tekst: z.string().describe('Dokładny tekst do skopiowania'),
        opis: z.string().describe('Krótko, co to jest, np. „numer konta firmy”'),
      }),
      execute: async ({ tekst, opis }) => {
        const text = tekst.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').slice(0, 10000)
        if (!text.trim()) return { ok: false, blad: 'Pusty tekst' }
        actions.push({ type: 'copy', text, label: opis.slice(0, 80) || 'tekst' })
        return { ok: true }
      },
    }),
    napisz_maila: tool({
      description:
        'Przygotowuje SZKIC maila pod dyktando i otwiera go w Poczcie aplikacji (osoba sama klika „Wyślij”; nic nie jest wysyłane). ' +
        'Użyj przy „napisz maila do …”, „przygotuj wiadomość e-mail …”, „odpowiedz na tego maila, że …” (odpowiedz=true, gdy chodzi o otwarty mail w Poczcie).' +
        (input.mailAvailable ? '' : ' Uwaga: ta osoba może nie mieć jeszcze skrzynki w Poczcie – szkic otworzy się po jej dodaniu.'),
      inputSchema: z.object({
        do: z.string().describe('Adres(y) e-mail odbiorcy, tylko gdy padły w rozmowie albo są w danych; inaczej pusty tekst'),
        temat: z.string().describe('Krótki temat'),
        tresc: z.string().describe('Treść maila: poprawnie zredagowana wersja tego, co podyktowano, z powitaniem i pożegnaniem, bez dopisywania nowych faktów'),
        odpowiedz: z.boolean().describe('true = odpowiedź na mail otwarty teraz w Poczcie'),
      }),
      execute: async args => {
        const draft = cleanMailDraft(args)
        if (!draft.text) return { ok: false, blad: 'Brak treści maila – dopytaj, co napisać.' }
        actions.push(draft)
        return { ok: true, uwaga: 'Szkic otwarty w Poczcie, NIE wysłany.' }
      },
    }),
  }
}
