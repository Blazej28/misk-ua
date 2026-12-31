import { round2 } from '@/lib/utils'
import { parseSplitPayment, type PurchaseCandidate, type PurchaseInvoice, type TxLike } from './purchase-rank'

/**
 * Jedna płatność na platformie (Allegro itp.) za koszyk od kilku sprzedawców: na wyciągu jest jedna kwota (np. 1000 zł),
 * a do KSeF każdy sprzedawca przysyła swoją fakturę (4 × 250 zł). Szukamy faktur z dni zakupu, których suma równa się
 * płatności co do grosza. Pewne zestawy łączy automat (surePurchaseGroups), resztę zatwierdza osoba.
 * Same obliczenia, bez bazy (testy: tests/bank-purchase-group.test.ts).
 */

/** Platformy, na których jednym koszykiem kupuje się od wielu sprzedawców. */
const MARKETPLACE = /\bprom\.ua|rozetka|розетка|\bolx\b|amazon/i
/** Wzorce ILIKE tych samych platform (wstępny filtr w bazie). */
export const MARKETPLACE_LIKE = ['%prom.ua%', '%rozetka%', '%розетка%', '%olx%', '%amazon%']

/** Dni wystawienia faktury względem płatności: najpierw ciasno, potem szerzej (faktura po wysyłce). */
const WINDOWS: [number, number][] = [
  [-1, 3],
  [-3, 10],
]
const MAX_PARTS = 6
const MAX_POOL = 40

export interface PurchaseGroupPart {
  source: 'purchase'
  id: string
  number: string | null
  seller_name: string | null
  issue_date: string | null
  amount: number
}

export const isMarketplaceTx = (tx: Pick<TxLike, 'title' | 'counterparty_name'>) =>
  MARKETPLACE.test(`${tx.counterparty_name ?? ''} ${tx.title ?? ''}`)

const cents = (v: number) => Math.round(v * 100)
const days = (a: string, b: string) => Math.round((Date.parse(a) - Date.parse(b)) / 86_400_000)

/** Ile z płatności jest jeszcze do rozliczenia (grosze). */
const freeCents = (tx: TxLike) => cents(Math.abs(tx.amount)) - cents(tx.matched_amount ?? 0)
const [WIDE_FROM, WIDE_TO] = WINDOWS[WINDOWS.length - 1]

/**
 * Ile faktur najwyżej łączyć. Przy wielu fakturach z tych samych dni któraś suma może trafić w kwotę przypadkiem,
 * więc liczba sprawdzanych zestawów nie może przekroczyć `chance` (10%, automat 1%) liczby możliwych kwot (w groszach).
 */
export function maxParts(pool: number, target: number, chance = 0.1): number {
  let sets = 0
  let comb = pool
  let best = 1
  for (let k = 2; k <= Math.min(MAX_PARTS, pool); k++) {
    comb = (comb * (pool - k + 1)) / k
    sets += comb
    if (sets > target * chance) break
    best = k
  }
  return best
}

/** Jedyny zestaw 2–6 faktur o sumie równej płatności; brak albo kilka możliwych zestawów = null. */
export function suggestPurchaseGroup(
  tx: TxLike,
  invoices: PurchaseInvoice[],
  { windows = WINDOWS, chance = 0.1 }: { windows?: [number, number][]; chance?: number } = {},
): PurchaseGroupPart[] | null {
  if (tx.amount >= 0 || !isMarketplaceTx(tx) || parseSplitPayment(tx.title)) return null
  if ((tx.currency || 'UAH').toUpperCase() !== 'UAH') return null
  const target = freeCents(tx)
  if (target <= 0) return null
  const open = invoices
    .filter(
      i => (i.currency || 'UAH').toUpperCase() === 'UAH' && i.issue_date && i.payment_status !== 'transfer_ordered',
    )
    .map(i => ({ i, left: cents(round2(i.gross - i.paid_amount)), d: days(i.issue_date!, tx.booking_date) }))
    .filter(x => x.left > 0 && x.left <= target)
  // Jedna faktura na całą kwotę: to zwykła propozycja, nie zestaw
  if (open.some(x => x.left === target && x.d >= WIDE_FROM && x.d <= WIDE_TO)) return null

  for (const [from, to] of windows) {
    const pool = open.filter(x => x.d >= from && x.d <= to).sort((a, b) => b.left - a.left)
    if (pool.length < 2) continue
    if (pool.length > MAX_POOL) return null
    const limit = maxParts(pool.length, target, chance)
    if (limit < 2) return null
    const found: number[][] = []
    const pick: number[] = []
    const dfs = (start: number, left: number) => {
      if (found.length > 1) return
      if (left === 0) {
        found.push([...pick])
        return
      }
      if (pick.length >= limit) return
      for (let n = start; n < pool.length; n++) {
        if (pool[n].left > left) continue
        pick.push(n)
        dfs(n + 1, left - pool[n].left)
        pick.pop()
      }
    }
    dfs(0, target)
    if (found.length > 1) return null
    if (found.length === 1)
      return found[0].map(n => ({
        source: 'purchase' as const,
        id: pool[n].i.id,
        number: pool[n].i.number,
        seller_name: pool[n].i.seller_name,
        issue_date: pool[n].i.issue_date,
        amount: pool[n].left / 100,
      }))
  }
  return null
}

/**
 * Propozycje dla wielu płatności: jedna faktura najwyżej w jednej propozycji (starsza płatność ma pierwszeństwo).
 * Zestaw z fakturą, która sama równa się innej płatności, odpada: ta faktura należy raczej do tamtej płatności.
 */
export function suggestPurchaseGroups<T extends TxLike & { id: string }>(
  txs: T[],
  invoices: PurchaseInvoice[],
): Map<string, PurchaseGroupPart[]> {
  const out = new Map<string, PurchaseGroupPart[]>()
  const used = new Set<string>()
  for (const tx of txs) {
    if (tx.amount >= 0) continue
    const free = freeCents(tx)
    for (const i of invoices) {
      if (!i.issue_date || cents(round2(i.gross - i.paid_amount)) !== free) continue
      const d = days(i.issue_date, tx.booking_date)
      if (d >= WIDE_FROM && d <= WIDE_TO) used.add(i.id)
    }
  }
  for (const tx of [...txs].sort((a, b) => a.booking_date.localeCompare(b.booking_date) || a.id.localeCompare(b.id))) {
    const g = suggestPurchaseGroup(tx, invoices)
    if (!g || g.some(p => used.has(p.id))) continue
    for (const p of g) used.add(p.id)
    out.set(tx.id, g)
  }
  return out
}

/** Przelew za fakturę wychodzi zwykle do 45 dni po jej wystawieniu. */
const TRANSFER_DAYS = 45

/**
 * Zestawy, które automat łączy sam (co godzinę, lib/bank/save.ts rematchUnmatched). Ostrzej niż propozycje:
 * - od płatności minęło ponad 10 dni, więc przyszły już wszystkie faktury z dni zakupu,
 * - jeden możliwy zestaw w całym okresie, a szansa na przypadkową zgodność sumy nie przekracza 1%,
 * - żadna z faktur nie pasuje do innej nierozliczonej płatności (`others`: wszystkie nierozliczone wydatki firmy).
 */
export function surePurchaseGroups<T extends TxLike & { id: string }>(
  txs: T[],
  others: (TxLike & { id: string })[],
  invoices: PurchaseInvoice[],
  today: string,
): Map<string, PurchaseGroupPart[]> {
  const byId = new Map(invoices.map(i => [i.id, i]))
  // Wszystkie możliwe zestawy (także te tylko do zatwierdzenia): faktura w dwóch zestawach jest sporna
  const uses = new Map<string, Set<string>>()
  const use = (tx: string, g: PurchaseGroupPart[] | null) => {
    for (const p of g ?? []) uses.set(p.id, (uses.get(p.id) ?? new Set()).add(tx))
  }
  const sure = new Map<string, PurchaseGroupPart[]>()
  for (const tx of txs) {
    use(tx.id, suggestPurchaseGroup(tx, invoices))
    const g = suggestPurchaseGroup(tx, invoices, { windows: [[WIDE_FROM, WIDE_TO]], chance: 0.01 })
    use(tx.id, g)
    if (g && days(today, tx.booking_date) > WIDE_TO) sure.set(tx.id, g)
  }
  for (const [id, g] of sure) {
    const disputed = g.some(
      p =>
        uses.get(p.id)!.size > 1 ||
        others.some(o => {
          if (o.id === id || o.amount >= 0 || freeCents(o) !== cents(p.amount)) return false
          const d = days(byId.get(p.id)!.issue_date!, o.booking_date)
          return d >= -TRANSFER_DAYS && d <= WIDE_TO
        }),
    )
    if (disputed) sure.delete(id)
  }
  return sure
}

/** Okno „Dopasuj…”: wszystkie niezapłacone faktury z dni zakupu, mniejsze niż płatność – do ręcznego zaznaczenia kilku. */
export function marketplacePool(tx: TxLike, invoices: PurchaseInvoice[], skip: Set<string>): PurchaseCandidate[] {
  if (tx.amount >= 0 || !isMarketplaceTx(tx) || (tx.currency || 'UAH').toUpperCase() !== 'UAH') return []
  const free = freeCents(tx)
  return invoices
    .filter(i => {
      if (skip.has(i.id) || !i.issue_date || (i.currency || 'UAH').toUpperCase() !== 'UAH') return false
      const left = cents(round2(i.gross - i.paid_amount))
      const d = days(i.issue_date, tx.booking_date)
      return left > 0 && left < free && d >= WIDE_FROM && d <= WIDE_TO
    })
    .map(i => {
      const remaining = round2(i.gross - i.paid_amount)
      return {
        source: 'purchase' as const,
        id: i.id,
        number: i.number,
        seller_name: i.seller_name,
        issue_date: i.issue_date,
        currency: i.currency || 'UAH',
        gross: round2(i.gross),
        remaining,
        score: 0,
        reasons: ['faktura z dni tego zakupu'],
        amount: remaining,
        split_payment: false,
        vat_amount: null,
      }
    })
}
