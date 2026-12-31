// Menu przedsiębiorcy (Tryb użytkownika), etap 1 nowej nawigacji (17.12.2026).
// Zamiast dwóch dużych grup „Faktury i sprzedaż” i „Dokumenty i księgowość” menu ma grupy według pytań
// przedsiębiorcy: co sprzedałem (Sprzedaż), co kupiłem (Zakupy i koszty), ile mam pieniędzy (Pieniądze),
// a księgi do wglądu na dole (Księgowość (podgląd)). Żadna pozycja nie znika: te same adresy, uprawnienia i moduły.
//
// Przełącznik: CLIENT_MENU_V2 = false przywraca dotychczasowy układ jedną zmianą.
export const CLIENT_MENU_V2 = true

/** Zakładka „Zakupy” na liście faktur – osobna pozycja menu w grupie „Zakupy i koszty”. */
export const PURCHASES_HREF = '/invoices?tab=purchases'

type Item = { href: string }
type Group<I extends Item, Icon> = { id: string; title: string; icon: Icon; items: I[] }

// Sprzedaż: najczęstsze na górze; „Zostań protokolantem firmy” (rzadkie) na końcu
const SALES_FIRST = ['/invoices', '/invoices/recurring', '/invoices/offers', '/invoices/price-list']
const SALES_LAST = ['/invoices/zostan-protokolantem']
const PURCHASES = ['/client/documents', '/invoices/wz-od-dostawcow']
const MONEY = ['/invoices/do-zaplacenia', '/invoices/bank/accounts', '/client/taxes']
const BOOKS = ['/ksiegi', '/ksiegi/srodki-trwale', '/invoices/vat']

/**
 * Nowy układ grup menu klienta z dotychczasowych grup. Pozycje są te same (ten sam obiekt),
 * zmienia się tylko grupa i kolejność; pozycja spoza list zostaje w swojej dawnej grupie.
 */
export function regroupClientMenu<I extends Item, Icon>(
  groups: Group<I, Icon>[],
  extra: { purchases: I; icons: { purchases: Icon; money: Icon; books: Icon } },
): Group<I, Icon>[] {
  const sales = groups.find(g => g.id === 'invoices')
  const docs = groups.find(g => g.id === 'documents')
  if (!sales || !docs) return groups
  const all = [...sales.items, ...docs.items]
  const pick = (hrefs: string[]) => hrefs.map(h => all.find(i => i.href === h)).filter((i): i is I => !!i)
  const placed = new Set([...SALES_FIRST, ...SALES_LAST, ...PURCHASES, ...MONEY, ...BOOKS])
  const salesItems = [...pick(SALES_FIRST), ...sales.items.filter(i => !placed.has(i.href)), ...pick(SALES_LAST)]
  // Pozycje „Dokumentów i księgowości” spoza list (nowe w przyszłości) trafiają do Zakupów i kosztów
  const purchaseItems = [extra.purchases, ...pick(PURCHASES), ...docs.items.filter(i => !placed.has(i.href))]
  const out: Group<I, Icon>[] = []
  for (const g of groups) {
    if (g.id === 'invoices') {
      out.push({ ...g, title: 'Sprzedaż', items: salesItems })
      out.push({ ...g, id: 'purchases', title: 'Zakupy i koszty', icon: extra.icons.purchases, items: purchaseItems })
      out.push({ ...g, id: 'money', title: 'Pieniądze', icon: extra.icons.money, items: pick(MONEY) })
    } else if (g.id === 'documents') {
      out.push({ ...g, id: 'books', title: 'Księgowość (podgląd)', icon: extra.icons.books, items: pick(BOOKS) })
    } else out.push(g)
  }
  return out
}

/** Kolejność menu bocznego klienta (pozycje: href, grupy: group:id); czego nie ma na liście, trafia na koniec. */
export const CLIENT_SIDEBAR_ORDER_V1 = [
  '/client',
  'group:invoices',
  'group:documents',
  'group:agency',
  '/client/reports',
  'group:hr',
  'group:company',
  '/messages',
  '/poczta',
  '/whatsapp',
  '/si-msk',
  '/program-polecajacy',
]
export const CLIENT_SIDEBAR_ORDER_V2 = [
  '/client',
  'group:invoices',
  'group:purchases',
  'group:money',
  'group:agency',
  '/client/reports',
  'group:hr',
  'group:production',
  'group:company',
  'group:books',
  '/messages',
  '/poczta',
  '/whatsapp',
  '/si-msk',
  '/program-polecajacy',
]
