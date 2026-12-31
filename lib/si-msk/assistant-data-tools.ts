import { tool } from 'ai'
import { z } from 'zod'
import type { SupabaseClient } from '@supabase/supabase-js'
import { contractorHref, loadContractors } from '@/lib/invoicing/contractors-list'
import {
  recordMatches,
  safeInternalHref,
  type MiskaAssistantAction,
  type MiskaEmailKind,
} from '@/lib/si-msk/assistant-actions-core'
import { allRows } from '@/lib/supabase/fetch-all'
import { todayInCountry } from '@/lib/today'

/**
 * MiSKa-asystentka, etap 2: działania na danych firmy (faktury sprzedaży, kontrahenci).
 * Szukanie tylko czyta. Wysyłka maila z fakturą i „zapłacona” NIE dzieją się tutaj: narzędzie odkłada przycisk
 * potwierdzenia w oknie czatu, a po kliknięciu przeglądarka woła te same API co ekran faktury (z uprawnieniami osoby).
 * Firma zawsze z sesji, nie od modelu. Plik identyczny w PL, SK i UA (opisy dla modelu po polsku, jak reszta instrukcji).
 */

const MAX_ROWS = 8
const today = () => todayInCountry()
const money = (v: unknown, cur: unknown) => `${(Number(v) || 0).toFixed(2)} ${String(cur || '')}`.trim()
const dateOk = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .optional()
  .nullable()

interface SaleRow {
  id: string
  source: 'app' | 'ksef'
  number: string | null
  status: string
  buyer_name: string | null
  buyer_nip: string | null
  buyer_email: string | null
  gross: number
  currency: string
  issue_date: string | null
  due_date: string | null
  payment_status: string | null
}

const PAY: Record<string, string> = { paid: 'zapłacona', partial: 'zapłacona częściowo', unpaid: 'niezapłacona' }

function saleLine(r: SaleRow, i: number): string {
  const overdue = r.status === 'issued' && r.payment_status !== 'paid' && !!r.due_date && r.due_date < today()
  const status = r.status === 'draft' ? 'szkic (niewystawiona)' : r.status === 'cancelled' ? 'anulowana' : 'wystawiona'
  return [
    `${i + 1}. ${r.number ?? 'bez numeru'} – ${r.buyer_name ?? 'nabywca nieznany'}${r.buyer_nip ? ` (${r.buyer_nip})` : ''}, brutto ${money(r.gross, r.currency)}`,
    `   wystawiona ${r.issue_date ?? '—'}, termin ${r.due_date ?? '—'}, ${status}, ${PAY[r.payment_status ?? ''] ?? r.payment_status ?? '—'}${overdue ? ', PO TERMINIE' : ''}` +
      `${r.source === 'ksef' ? ', z KSeF (wystawiona poza aplikacją)' : ''}${r.buyer_email ? `, e-mail nabywcy ${r.buyer_email}` : ''}`,
    `   id: ${r.id}, link: ${saleHref(r)}`,
  ].join('\n')
}

const saleHref = (r: Pick<SaleRow, 'id' | 'source'>) =>
  r.source === 'ksef' ? `/ksef/${r.id}` : `/invoices/sales/${r.id}`

async function loadSales(supabase: SupabaseClient, companyId: string, from: string, to: string): Promise<SaleRow[]> {
  const [app, ksef] = await Promise.all([
    allRows(
      supabase
        .from('sales_invoices')
        .select(
          'id, number, status, buyer_name, buyer_nip, buyer_tax_id, buyer_email, gross_total, currency, issue_date, due_date, payment_status, ksef_number',
        )
        .eq('company_id', companyId)
        .gte('issue_date', from)
        .lte('issue_date', to)
        .order('issue_date', { ascending: false }),
    ),
    allRows(
      supabase
        .from('ksef_imported_invoices')
        .select(
          'id, invoice_number, buyer_name, buyer_nip, gross_amount, currency, issue_date, due_date, payment_status, ksef_number',
        )
        .eq('company_id', companyId)
        .eq('subject_type', 'Subject1')
        .neq('review_status', 'hidden')
        .gte('issue_date', from)
        .lte('issue_date', to)
        .order('issue_date', { ascending: false }),
    ),
  ])
  if (app.error) throw new Error(app.error.message)
  const own: SaleRow[] = (app.data ?? []).map(r => ({
    id: String(r.id),
    source: 'app',
    number: (r.number as string | null) ?? null,
    status: String(r.status ?? ''),
    buyer_name: (r.buyer_name as string | null) ?? null,
    buyer_nip: ((r.buyer_nip ?? r.buyer_tax_id) as string | null) ?? null,
    buyer_email: (r.buyer_email as string | null) ?? null,
    gross: Number(r.gross_total) || 0,
    currency: String(r.currency ?? ''),
    issue_date: (r.issue_date as string | null) ?? null,
    due_date: (r.due_date as string | null) ?? null,
    payment_status: (r.payment_status as string | null) ?? null,
  }))
  const ownKsef = new Set((app.data ?? []).map(r => r.ksef_number).filter(Boolean))
  const fromKsef: SaleRow[] = (ksef.error ? [] : (ksef.data ?? []))
    .filter(r => !r.ksef_number || !ownKsef.has(r.ksef_number))
    .map(r => ({
      id: String(r.id),
      source: 'ksef',
      number: (r.invoice_number as string | null) ?? null,
      status: 'issued',
      buyer_name: (r.buyer_name as string | null) ?? null,
      buyer_nip: (r.buyer_nip as string | null) ?? null,
      buyer_email: null,
      gross: Number(r.gross_amount) || 0,
      currency: String(r.currency ?? ''),
      issue_date: (r.issue_date as string | null) ?? null,
      due_date: (r.due_date as string | null) ?? null,
      payment_status: (r.payment_status as string | null) ?? null,
    }))
  return [...own, ...fromKsef].sort((a, b) => String(b.issue_date ?? '').localeCompare(String(a.issue_date ?? '')))
}

/** Faktura sprzedaży z aplikacji tej firmy (do wysyłki i „zapłacona”) – id od modelu sprawdzamy w bazie. */
async function ownInvoice(supabase: SupabaseClient, companyId: string, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null
  const { data } = await supabase
    .from('sales_invoices')
    .select('id, number, status, kind, buyer_name, buyer_email, payment_status')
    .eq('company_id', companyId)
    .eq('id', id)
    .maybeSingle()
  return data
}

export interface DataToolsInput {
  supabase: SupabaseClient
  companyId: string
  actions: MiskaAssistantAction[]
  missing: string[]
  /** Dostęp do sprzedaży (sekcja danych „sales”) */
  sales: boolean
  /** Dostęp do kontrahentów (sprzedaż albo koszty) */
  contractors: boolean
  /** Może wysyłać faktury i zmieniać płatność (uprawnienie „invoices”) – serwer sprawdza to jeszcze raz przy kliknięciu */
  canEdit: boolean
}

export function assistantDataTools(o: DataToolsInput) {
  const { supabase, companyId, actions } = o
  const navigate = (href: string, title: string) => {
    const safe = safeInternalHref(href)
    if (safe) actions.push({ type: 'navigate', href: safe, title: title.slice(0, 80) })
  }
  return {
    ...(o.sales
      ? {
          szukaj_faktury_sprzedazy: tool({
            description:
              'Szuka faktur sprzedaży TEJ firmy (wystawionych w aplikacji, szkiców i pobranych z KSeF) po numerze, nabywcy, NIP / kodzie albo kwocie brutto. ' +
              'Zwraca numer, nabywcę, kwotę, daty, status, zapłatę, e-mail nabywcy, id i link. Użyj przy „pokaż fakturę …”, „czy X zapłacił”, „ostatnia faktura dla Y”. ' +
              'Gdy osoba chce ZOBACZYĆ fakturę („pokaż”, „otwórz”), ustaw otworz=true – przy jednym wyniku faktura sama się otworzy.',
            inputSchema: z.object({
              fraza: z
                .string()
                .max(100)
                .optional()
                .nullable()
                .describe(
                  'Numer faktury (np. „FV 12/2026” albo „12/12”), nazwa nabywcy, NIP / kod albo kwota brutto. Puste = najnowsze.',
                ),
              od: dateOk.describe('Data wystawienia od, RRRR-MM-DD. Puste = 2 lata wstecz.'),
              do: dateOk.describe('Data wystawienia do, RRRR-MM-DD. Puste = dziś.'),
              otworz: z.boolean().optional().nullable().describe('true = otwórz fakturę, gdy wynik jest jeden'),
            }),
            execute: async ({ fraza, od, do: to, otworz }) => {
              try {
                const from = od ?? new Date(Date.now() - 730 * 86400000).toISOString().slice(0, 10)
                const rows = await loadSales(supabase, companyId, from, to ?? '9999-12-31')
                const q = fraza?.trim() ?? ''
                const hits = rows
                  .filter(r => r.status !== 'cancelled' || q)
                  .filter(r =>
                    recordMatches(q, { number: r.number, name: r.buyer_name, ids: [r.buyer_nip], amount: r.gross }),
                  )
                if (!hits.length) return `Brak faktur sprzedaży${q ? ` pasujących do „${q}”` : ''} od ${from}.`
                if (otworz && hits.length === 1) navigate(saleHref(hits[0]), hits[0].number ?? 'faktura')
                return [
                  `Znaleziono ${hits.length}${hits.length > MAX_ROWS ? `, pokazuję ${MAX_ROWS} najnowszych` : ''}:`,
                  ...hits.slice(0, MAX_ROWS).map(saleLine),
                  otworz && hits.length === 1
                    ? 'Faktura otwiera się w oknie tej osoby.'
                    : otworz
                      ? 'Kilka wyników – zapytaj, którą otworzyć (albo otwórz otworz_ekran z linkiem).'
                      : '',
                ]
                  .filter(Boolean)
                  .join('\n')
              } catch (e) {
                o.missing.push(`Faktury sprzedaży: ${(e as Error)?.message?.slice(0, 120) ?? 'błąd'}`)
                return 'brak danych – nie udało się przeszukać faktur sprzedaży'
              }
            },
          }),
        }
      : {}),
    ...(o.contractors
      ? {
          szukaj_kontrahenta: tool({
            description:
              'Szuka kontrahenta tej firmy (odbiorcy i dostawcy z dokumentów oraz kartoteki) po nazwie, NIP / kodzie albo e-mailu. Zwraca nazwę, NIP, adres, e-mail, ' +
              'liczbę i sumę faktur, ostatni dokument i link do kartoteki. Użyj przy „jaki jest mail / NIP / adres X”, przed „napisz maila do X” (adres z wyniku), ' +
              'i przy „pokaż kontrahenta X” (otworz=true – przy jednym wyniku otworzy się jego kartoteka).',
            inputSchema: z.object({
              fraza: z.string().min(2).max(100).describe('Nazwa (fragment), NIP / kod albo e-mail kontrahenta'),
              otworz: z.boolean().optional().nullable().describe('true = otwórz kartotekę, gdy wynik jest jeden'),
            }),
            execute: async ({ fraza, otworz }) => {
              try {
                const all = await loadContractors(supabase, companyId)
                const hits = all.filter(c =>
                  recordMatches(fraza, { name: c.name, ids: [c.nip, c.tax_id], email: c.email }),
                )
                if (!hits.length)
                  return `Nie ma kontrahenta pasującego do „${fraza}” w dokumentach i kartotece tej firmy.`
                if (otworz && hits.length === 1) navigate(contractorHref(hits[0].key), hits[0].name)
                return [
                  `Znaleziono ${hits.length}${hits.length > MAX_ROWS ? `, pokazuję ${MAX_ROWS}` : ''}:`,
                  ...hits
                    .slice(0, MAX_ROWS)
                    .map(
                      (c, i) =>
                        `${i + 1}. ${c.name}${c.nip ? `, NIP ${c.nip}` : c.tax_id ? `, nr ${c.tax_id}` : ''}${c.address || c.city ? `, ${[c.address, c.city].filter(Boolean).join(' ')}` : ''}\n` +
                        `   e-mail: ${c.email ?? 'brak w danych'}; sprzedaż ${c.sales} szt. (${c.sales_gross.toFixed(2)}), zakupy ${c.purchases} szt. (${c.purchases_gross.toFixed(2)}), ostatni dokument ${c.last_date ?? '—'}\n` +
                        `   link: ${contractorHref(c.key)}`,
                    ),
                ].join('\n')
              } catch (e) {
                o.missing.push(`Kontrahenci: ${(e as Error)?.message?.slice(0, 120) ?? 'błąd'}`)
                return 'brak danych – nie udało się przeszukać kontrahentów'
              }
            },
          }),
        }
      : {}),
    ...(o.sales && o.canEdit
      ? {
          wyslij_fakture_mailem: tool({
            description:
              'Przygotowuje WYSYŁKĘ faktury sprzedaży e-mailem do nabywcy (rodzaj: faktura, przypomnienie o płatności albo wezwanie do zapłaty) z szablonu firmy i linkiem do PDF. ' +
              'NIC NIE WYSYŁA: w oknie czatu pojawia się przycisk „Wyślij”, a mail idzie dopiero po kliknięciu albo po „tak” w rozmowie. Najpierw znajdź fakturę narzędziem ' +
              'szukaj_faktury_sprzedazy (id). Tylko wystawione faktury z aplikacji. Po użyciu powiedz krótko, że czeka na potwierdzenie – nigdy, że wysłano.',
            inputSchema: z.object({
              id: z.string().describe('id faktury z wyniku szukaj_faktury_sprzedazy'),
              rodzaj: z
                .enum(['invoice', 'reminder', 'demand'])
                .describe('invoice = faktura, reminder = przypomnienie o płatności, demand = wezwanie do zapłaty'),
              do: z
                .string()
                .optional()
                .nullable()
                .describe('Adres e-mail, tylko gdy osoba go podała; puste = e-mail nabywcy z faktury'),
            }),
            execute: async ({ id, rodzaj, do: to }) => {
              const inv = await ownInvoice(supabase, companyId, id)
              if (!inv)
                return {
                  ok: false,
                  blad: 'Nie ma takiej faktury w aplikacji tej firmy (faktur z KSeF wystawionych poza aplikacją nie wysyłam).',
                }
              if (inv.status !== 'issued')
                return {
                  ok: false,
                  blad: 'Faktura nie jest wystawiona (szkic albo anulowana) – wysłać można tylko wystawioną.',
                }
              const addr = (to ?? '').trim() || String(inv.buyer_email ?? '')
              const list = addr
                .split(/[,;\s]+/)
                .filter(a => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(a))
                .slice(0, 5)
              if (!list.length)
                return {
                  ok: false,
                  blad: 'Brak adresu e-mail nabywcy – zapytaj, na jaki adres wysłać (albo sprawdź szukaj_kontrahenta).',
                }
              const number = String(inv.number ?? '')
              actions.push({
                type: 'confirm',
                op: 'invoice-email',
                invoiceId: String(inv.id),
                number,
                kind: rodzaj as MiskaEmailKind,
                to: list.join(', '),
                href: `/invoices/sales/${inv.id}`,
              })
              return {
                ok: true,
                uwaga: `Przycisk „Wyślij” czeka w czacie: ${number} → ${list.join(', ')}. NIE wysłano – powiedz, że czeka na potwierdzenie.`,
              }
            },
          }),
          oznacz_zaplacona: tool({
            description:
              'Przygotowuje oznaczenie faktury sprzedaży z aplikacji jako zapłaconej (albo cofnięcie: zaplacona=false). NIC NIE ZAPISUJE: w czacie pojawia się przycisk potwierdzenia. ' +
              'Najpierw znajdź fakturę narzędziem szukaj_faktury_sprzedazy (id). Po użyciu powiedz krótko, że czeka na potwierdzenie.',
            inputSchema: z.object({
              id: z.string().describe('id faktury z wyniku szukaj_faktury_sprzedazy'),
              zaplacona: z.boolean().describe('true = zapłacona, false = cofnij na niezapłaconą'),
            }),
            execute: async ({ id, zaplacona }) => {
              const inv = await ownInvoice(supabase, companyId, id)
              if (!inv) return { ok: false, blad: 'Nie ma takiej faktury w aplikacji tej firmy.' }
              if (inv.status !== 'issued')
                return { ok: false, blad: 'Faktura nie jest wystawiona – płatność zaznacza się na wystawionej.' }
              if ((inv.payment_status === 'paid') === zaplacona)
                return {
                  ok: false,
                  blad: zaplacona ? 'Ta faktura jest już zapłacona.' : 'Ta faktura już jest niezapłacona.',
                }
              const number = String(inv.number ?? '')
              actions.push({
                type: 'confirm',
                op: 'invoice-paid',
                invoiceId: String(inv.id),
                number,
                paid: zaplacona,
                href: `/invoices/sales/${inv.id}`,
              })
              return {
                ok: true,
                uwaga: 'Przycisk potwierdzenia czeka w czacie. NIE zapisano – powiedz, że czeka na potwierdzenie.',
              }
            },
          }),
        }
      : {}),
  }
}
