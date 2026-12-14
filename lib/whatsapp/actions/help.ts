import type { WhatsAppAction } from '../router'
import { RT } from '@/lib/hr/contracts/register-texts'
import { AT } from '@/lib/absences/texts'

export const HELP_TEXT = `Co możesz zrobić przez WhatsApp:
• *Wyślij zdjęcie lub PDF* faktury kosztowej, paragonu albo polisy – dodam go do dokumentów firmy (polisę także do „Moje polisy”).
• *Wyślij protokół odbioru robót* (zdjęcie lub PDF, możesz dopisać „wystaw fakturę”) – przygotuję szkic faktury sprzedaży; wystawię ją dopiero po Twoim „TAK”. Protokół do wystawionej już faktury: dopisz „do faktury <numer>”.
• *Przekaż zapytanie ofertowe klienta* (treść e-maila albo plik PDF, zdjęcie, Word, Excel) z dopiskiem „przygotuj ofertę” – przygotuję szkic oferty z Twojego cennika i wyślę link do sprawdzenia.
${RT.chat.helpLine}
${AT.waHelpLine}
• *Zapytaj o dane firmy*, np. „ile VAT do zapłaty”, „jakie faktury są niezapłacone”.
• *Napisz do księgowej*: zacznij od „do księgowej:” – wiadomość trafi do Wiadomości w aplikacji, a odpowiedź przyjdzie tutaj.
• *firma <nazwa>* – gdy masz kilka firm, wpisz nazwę, której dotyczy wiadomość.`

export const helpAction: WhatsAppAction = {
  key: 'help',
  priority: 100,
  match: ctx => /^(pomoc|help|menu|\?|co umiesz|co potrafisz|start)$/.test(ctx.normalized),
  handle: async ctx => ({
    intent: 'help',
    reply: ctx.user
      ? `${HELP_TEXT}${ctx.company ? `\n\nAktualna firma: ${ctx.company.name}` : ''}`
      : `${HELP_TEXT}\n\nNajpierw dopisz ten numer do swojego konta: w aplikacji Super Księgowa otwórz WhatsApp → „Mój numer”.`,
  }),
}
