/**
 * „Ułóż pulpit” (od 30.12.2026): karty Panelu klienta i Panelu księgowej działają jak widżety w telefonie –
 * każdą można zwinąć, ukryć i przesunąć. Kolejność list niżej = układ domyślny; rzadko potrzebne karty są na końcu,
 * a `folded` zwija je na start. Układ jest osobisty (dashboard_layouts, migracja 530) i wspólny dla wszystkich firm osoby.
 * Karty z pilnymi sprawami (podatki na górze, „Do zrobienia dziś”, potwierdzenie firmy) celowo nie są widżetami.
 */
export interface WidgetDef {
  /** Klucz w bazie: nie zmieniaj po wdrożeniu. */
  id: string
  label: string
  folded?: true
}

export const BOARDS = {
  firma: [
    { id: 'pytania-ksef', label: 'Pytania o faktury z KSeF' },
    { id: 'braki', label: 'Księgowa prosi o dokumenty' },
    { id: 'do-zaplaty', label: 'Do zapłaty' },
    { id: 'propozycje', label: 'MiSKa proponuje' },
    { id: 'miesiac', label: 'Miesiąc w liczbach' },
    { id: 'komplet', label: 'Komplet dokumentów' },
    { id: 'konfiguracja', label: 'Konfiguracja konta' },
    { id: 'obowiazki', label: 'Obowiązki i terminy' },
    { id: 'kasa', label: 'Gotówka w kasie' },
    { id: 'limity', label: 'Limity roczne' },
    { id: 'rozliczenia', label: 'Historia rozliczeń', folded: true },
  ],
  biuro: [
    { id: 'kadry', label: 'Kadry klientów' },
    { id: 'kafelki', label: 'Liczby biura' },
    { id: 'na-dzis', label: 'Na dziś' },
    { id: 'propozycje', label: 'MiSKa proponuje' },
    { id: 'klienci', label: 'Przegląd klientów' },
    { id: 'limity', label: 'Limity roczne klientów' },
    { id: 'oplata', label: 'Opłata biura za MiSK' },
    { id: 'panel-bomba', label: 'Przenoszenie klientów z innego biura' },
  ],
} as const satisfies Record<string, readonly WidgetDef[]>

export type BoardId = keyof typeof BOARDS
export type WidgetId<B extends BoardId = BoardId> = (typeof BOARDS)[B][number]['id']

export interface BoardLayout {
  order: string[]
  hidden: string[]
  /** true = zwinięta, false = rozwinięta mimo układu domyślnego */
  folded: Record<string, boolean>
}
export type Layouts = Partial<Record<BoardId, BoardLayout>>

export const EMPTY_LAYOUT: BoardLayout = { order: [], hidden: [], folded: {} }
const defs = (board: BoardId): readonly WidgetDef[] => BOARDS[board]

/** Tylko znane karty, bez powtórek – to, co przyszło z przeglądarki albo z bazy. */
export function cleanLayouts(v: unknown): Layouts {
  const src = (v && typeof v === 'object' ? v : {}) as Record<string, Partial<BoardLayout> | undefined>
  const out: Layouts = {}
  for (const board of Object.keys(BOARDS) as BoardId[]) {
    const b = src[board]
    if (!b || typeof b !== 'object') continue
    const known = new Set(defs(board).map(d => d.id))
    const ids = (x: unknown) => (Array.isArray(x) ? [...new Set(x)].filter(i => known.has(i)) : []) as string[]
    const folded = b.folded && typeof b.folded === 'object' ? Object.entries(b.folded) : []
    out[board] = {
      order: ids(b.order),
      hidden: ids(b.hidden),
      folded: Object.fromEntries(folded.filter(([k, on]) => known.has(k) && typeof on === 'boolean')),
    }
  }
  return out
}

/**
 * Karty w kolejności osoby. Karta dodana do programu po zapisaniu układu staje za swoją poprzedniczką
 * z układu domyślnego, a nie na samym końcu.
 */
export function arrange(board: BoardId, l: BoardLayout = EMPTY_LAYOUT) {
  const list = defs(board)
  const order = l.order.filter(id => list.some(d => d.id === id))
  if (!order.length) order.push(...list.map(d => d.id))
  list.forEach((d, i) => {
    if (order.includes(d.id)) return
    order.splice(i ? order.indexOf(list[i - 1].id) + 1 : 0, 0, d.id)
  })
  return order.map(id => {
    const d = list.find(x => x.id === id)!
    return { id, label: d.label, hidden: l.hidden.includes(id), folded: l.folded[id] ?? !!d.folded }
  })
}

/** Przeniesienie karty na inne miejsce listy. */
export function moveTo(order: readonly string[], id: string, index: number): string[] {
  const rest = order.filter(x => x !== id)
  rest.splice(Math.max(0, Math.min(index, rest.length)), 0, id)
  return rest
}
