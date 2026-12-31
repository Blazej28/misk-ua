import { APP_LOCALE } from '@/lib/country'
import type { SupabaseClient } from '@supabase/supabase-js'
import { inboxAddress } from '@/lib/email/inbound-core'
import { countUnread } from '@/lib/messages/counts'
import { escapeData, type SiSection } from '@/lib/si-msk/scope'
import { todayInPoland } from '@/lib/insurance/reminders'
import { withEffectiveDue } from '@/lib/tax/due-dates'
import { allRows } from '@/lib/supabase/fetch-all'

export function pln(n: number) {
  return `${n.toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} грн`
}

/** Jak escapeData, ale bez skracania do 300 znaków (linie układa kod, z rejestru są tylko nazwy kodów). */
function escapeLine(v: string): string {
  return v.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/[<>]/g, '')
}

export function addDays(day: string, n: number): string {
  return new Date(Date.parse(day + 'T12:00:00Z') + n * 86_400_000).toISOString().slice(0, 10)
}

/** Poprzedni miesiąc względem dnia YYYY-MM-DD: [rok, miesiąc, etykieta]. */
export function prevMonth(today: string): [number, number, string] {
  const y = Number(today.slice(0, 4))
  const m = Number(today.slice(5, 7))
  return m === 1 ? [y - 1, 12, 'poprzedni miesiąc'] : [y, m - 1, 'poprzedni miesiąc']
}

export interface InvoiceLike {
  issue_date: string | null
  due_date: string | null
  gross: number | string | null
  payment_status: string | null
  corrections?: number
  paid_amount: number | string | null
}

/** Kwoty faktury w PLN: faktury walutowe po kursie NBP (gross_pln), wpłaty tym samym kursem. */
function inPln<T extends { gross_pln?: unknown; corrections_total?: unknown; paid_amount?: unknown }>(
  r: T,
  gross: unknown,
) {
  const g = Number(gross || 0)
  const gPln = r.gross_pln != null ? Number(r.gross_pln) : g
  const fx = g ? gPln / g : 1
  return {
    ...r,
    gross: gPln,
    corrections: Number(r.corrections_total || 0) * fx,
    paid_amount: Number(r.paid_amount || 0) * fx,
  }
}

export /** Podsumowanie faktur: bieżący i poprzedni miesiąc, rok, nieopłacone i po terminie (brutto, PLN). */
function summarizeInvoices(rows: InvoiceLike[], today: string, verb: string): string[] {
  const monthStart = today.slice(0, 8) + '01'
  const [py, pm] = prevMonth(today)
  const prevStart = `${py}-${String(pm).padStart(2, '0')}-01`
  const yearStart = today.slice(0, 4) + '-01-01'
  const gross = (r: InvoiceLike) => Number(r.gross || 0)
  const left = (r: InvoiceLike) => Math.max(0, gross(r) + (r.corrections ?? 0) - Number(r.paid_amount || 0))
  const sum = (xs: InvoiceLike[], f = gross) => xs.reduce((n, r) => n + f(r), 0)
  const d = (r: InvoiceLike) => r.issue_date ?? ''
  const month = rows.filter(r => d(r) >= monthStart && d(r) <= today)
  const prev = rows.filter(r => d(r) >= prevStart && d(r) < monthStart)
  const year = rows.filter(r => d(r) >= yearStart && d(r) <= today)
  const unpaid = rows.filter(r => r.payment_status !== 'paid' && left(r) > 0.005)
  const overdue = unpaid.filter(r => r.due_date && r.due_date < today)
  return [
    `${verb} w bieżącym miesiącu (od ${monthStart} do dziś): ${month.length} szt., brutto ${pln(sum(month))}`,
    `${verb} w poprzednim miesiącu: ${prev.length} szt., brutto ${pln(sum(prev))}`,
    `${verb} od początku roku: ${year.length} szt., brutto ${pln(sum(year))}`,
    `Nieopłacone: ${unpaid.length} szt., pozostało ${pln(sum(unpaid, left))}`,
    `Po terminie płatności: ${overdue.length} szt., pozostało ${pln(sum(overdue, left))}`,
  ]
}

/**
 * Buduje blok danych firmy dla MiSKi – po stronie serwera, tylko z sekcji dozwolonych dla roli.
 * Same podsumowania (liczby, sumy, terminy): bez list kontrahentów, bez danych osobowych, bez wynagrodzeń.
 * Każda sekcja jest odporna na brak tabeli (wtedy „brak danych”).
 */
export async function buildCompanyData(
  supabase: SupabaseClient,
  companyId: string,
  userId: string,
  sections: SiSection[],
  now = new Date(),
): Promise<{ companyName: string; block: string; missing: string[] }> {
  const { data: company } = await supabase
    .from('companies')
    .select('name, nip, tax_form, legal_form, vat_payer, ryczalt_rate, accounting_records, invoice_inbox_token')
    .eq('id', companyId)
    .maybeSingle()
  const companyName = (company?.name as string) || 'Firma'
  const today = todayInPoland(now)
  const monthStart = today.slice(0, 8) + '01'
  const yearAgo = `${Number(today.slice(0, 4)) - 1}-01-01`
  const lines: string[] = [`Firma: ${escapeData(companyName)}${company?.nip ? `, NIP ${escapeData(company.nip)}` : ''}`]
  if (company?.invoice_inbox_token) {
    // Adres e-mail firmy do dokumentów – w odpowiedziach podawaj ten, a nie przykładowy z opisu aplikacji
    lines.push(`Adres e-mail firmy do dokumentów: ${escapeData(inboxAddress(String(company.invoice_inbox_token)))}`)
  }

  const missing: string[] = []
  const safe = async (title: string, fn: () => Promise<string[]>) => {
    try {
      lines.push('', `## ${title}`, ...(await fn()))
    } catch (e) {
      lines.push('', `## ${title}`, 'brak danych')
      missing.push(`${title}: ${(e as Error)?.message?.slice(0, 120) ?? 'błąd'}`)
    }
  }

  if (sections.includes('sales')) {
    await safe(
      'Faktury sprzedaży (te same co w zakładce Sprzedaż: wystawione w aplikacji + pobrane z KSeF)',
      async () => {
        const [app, ksef] = await Promise.all([
          allRows(
            supabase
              .from('sales_invoices')
              .select(
                'issue_date, due_date, gross_total, gross_pln, corrections_total, payment_status, paid_amount, ksef_number, status',
              )
              .eq('company_id', companyId)
              .neq('status', 'draft')
              .neq('status', 'cancelled')
              .gte('issue_date', yearAgo),
          ),
          allRows(
            supabase
              .from('ksef_imported_invoices')
              .select(
                'issue_date, due_date, gross_amount, gross_pln, corrections_total, payment_status, paid_amount, ksef_number',
              )
              .eq('company_id', companyId)
              .eq('subject_type', 'Subject1')
              .neq('review_status', 'hidden')
              .gte('issue_date', yearAgo),
          ),
        ])
        if (app.error && ksef.error) throw app.error
        const own = (app.data ?? []).map(r => inPln(r, r.gross_total))
        const ownKsef = new Set(own.map(r => r.ksef_number).filter(Boolean))
        const fromKsef = (ksef.data ?? [])
          .filter(r => !r.ksef_number || !ownKsef.has(r.ksef_number))
          .map(r => inPln(r, r.gross_amount))
        return summarizeInvoices([...own, ...fromKsef] as InvoiceLike[], today, 'Wystawione')
      },
    )
  }

  if (sections.includes('costs')) {
    await safe(
      'Faktury zakupowe (te same co w zakładce Zakupy: e-faktury i zatwierdzone ze zdjęć / paragonów / e-maili)',
      async () => {
        const { data, error } = await allRows(
          supabase
            .from('ksef_imported_invoices')
            .select('issue_date, due_date, gross_amount, gross_pln, payment_status, paid_amount, photo_review_status')
            .eq('company_id', companyId)
            .eq('subject_type', 'Subject2')
            .not('review_status', 'in', '(hidden,rejected)')
            .gte('issue_date', yearAgo),
        )
        if (error) throw error
        // Szkice ze zdjęć czekające na „Zatwierdź” nie są jeszcze na liście Zakupów – liczone osobno
        const rows = data ?? []
        const drafts = rows.filter(r => r.photo_review_status === 'pending').length
        const out = summarizeInvoices(
          rows.filter(r => r.photo_review_status !== 'pending').map(r => inPln(r, r.gross_amount)) as InvoiceLike[],
          today,
          'Otrzymane',
        )
        if (drafts)
          out.push(
            `Szkice ze zdjęć / paragonów czekające na zatwierdzenie (kafelek „Faktury i paragony ze zdjęć”, jeszcze nie w kosztach): ${drafts} szt.`,
          )
        out.push(
          'Szczegóły konkretnego dokumentu (czy jest, w której firmie, status, link) – narzędzie szukaj_dokumentow.',
        )
        return out
      },
    )
    await safe('Dokumenty dodane ręcznie i zdjęcia faktur (WhatsApp, „Moje dokumenty”)', async () => {
      const { data, error } = await allRows(
        supabase
          .from('documents')
          .select(
            'status, created_at, source, document_type, ai_invoice_number, counterparty, amount, duplicate_of, ksef_invoice_id, sales_invoice_id, superseded_at, ksef_invoice:ksef_imported_invoices!ksef_invoice_id(origin, photo_review_status)',
          )
          .eq('company_id', companyId)
          .gte('created_at', monthStart)
          .order('created_at', { ascending: false }),
      )
      if (error) throw error
      const rows = data ?? []
      const out = [`Dokumenty dodane w tym miesiącu: ${rows.length} (wszystkie są w „Moje dokumenty”)`]
      const inv = rows
        .filter(
          r =>
            r.document_type === 'sales_invoice' || r.document_type === 'cost_invoice' || r.document_type === 'receipt',
        )
        .slice(0, 20)
      if (inv.length) {
        out.push('Zdjęcia faktur i paragonów dodane w tym miesiącu (gdzie są w aplikacji):')
        for (const r of inv) {
          const kind =
            r.document_type === 'sales_invoice' ? 'sprzedaż' : r.document_type === 'receipt' ? 'paragon' : 'zakup'
          const linked = (Array.isArray(r.ksef_invoice) ? r.ksef_invoice[0] : r.ksef_invoice) as
            { origin?: string | null; photo_review_status?: string | null } | null | undefined
          const where = r.duplicate_of
            ? 'dubel – wysłana drugi raz, liczy się pierwszy egzemplarz'
            : r.ksef_invoice_id
              ? linked?.origin === 'photo'
                ? linked.photo_review_status === 'pending'
                  ? 'szkic w Faktury → Zakupy, kafelek „Faktury i paragony ze zdjęć” – czeka na „Zatwierdź”'
                  : 'jest w Faktury → Zakupy (zakup ze zdjęcia, w kosztach miesiąca wystawienia)'
                : linked?.origin === 'misk'
                  ? 'jest w Faktury → Zakupy (wystawiona przez sprzedawcę w MiSK), zdjęcie w historii'
                  : 'jest w KSeF – w Faktury (wersja z KSeF), zdjęcie w historii'
              : r.sales_invoice_id
                ? r.superseded_at
                  ? 'zapisana w Faktury → Sprzedaż'
                  : 'szkic w Faktury → Sprzedaż (sekcja „Ze zdjęć”), czeka na zatwierdzenie'
                : r.document_type === 'sales_invoice'
                  ? 'Faktury → Sprzedaż, sekcja „Ze zdjęć” (jeszcze nie zapisana w Fakturach)'
                  : 'Moje dokumenty – zakup jeszcze nie powstał (odczyt AI w toku albo błąd odczytu)'
          out.push(
            `- ${r.ai_invoice_number ?? 'bez numeru'} (${kind}${r.counterparty ? `, ${escapeData(r.counterparty)}` : ''}${r.amount != null ? `, ${Number(r.amount).toFixed(2)} грн` : ''}${r.source === 'whatsapp' ? ', z WhatsApp' : ''}): ${where}`,
          )
        }
      }
      return out
    })
  }

  if (sections.includes('taxes')) {
    await safe('VAT (z rejestrów VAT, jak w zakładce Rejestry VAT i JPK)', async () => {
      const { buildVatRegister } = await import('@/lib/jpk/vat-register')
      const { loadJpkSettings } = await import('@/lib/jpk/jpk-service')
      const settings = await loadJpkSettings(companyId).catch(() => null)
      const basis = settings?.jpk_tax_basis === 'issue' ? 'issue' : 'sale'
      const out: string[] = []
      for (const [y, m, label] of [
        prevMonth(today),
        [Number(today.slice(0, 4)), Number(today.slice(5, 7)), 'bieżący miesiąc (niepełny)'],
      ] as [number, number, string][]) {
        const reg = await buildVatRegister(companyId, y, m, basis)
        const diff = reg.taxDue - reg.taxDeductible
        out.push(
          `${String(m).padStart(2, '0')}.${y} – ${label}: VAT należny ${pln(reg.taxDue)}, naliczony do odliczenia ${pln(reg.taxDeductible)}, ` +
            (diff >= 0 ? `różnica do zapłaty ok. ${pln(diff)}` : `nadwyżka ok. ${pln(-diff)}`) +
            ` (bez przeniesień z poprzednich okresów; ostateczna kwota w deklaracji od księgowej)`,
        )
      }
      return out
    })
    await safe('Podatki i ZUS do zapłaty (zatwierdzone przez księgową)', async () => {
      const { data, error } = await supabase
        .from('tax_obligations')
        .select('tax_type, month, amount, paid_amount, due_date, status')
        .eq('company_id', companyId)
        .not('sent_at', 'is', null)
        .in('status', ['pending', 'overdue', 'partially_paid'])
        .order('due_date')
        .limit(10)
      if (error) throw error
      if (!data?.length) return ['Brak nieopłaconych zobowiązań przekazanych przez księgową']
      return withEffectiveDue(data).map(t => {
        const left = Number(t.amount || 0) - Number(t.paid_amount || 0)
        const late = t.status === 'overdue' || (t.due_date && t.due_date < today)
        return `- ${escapeData(t.tax_type)} za ${escapeData(t.month)}: do zapłaty ${pln(left)}, termin ${escapeData(t.due_date)}${late ? ' (PO TERMINIE)' : ''}`
      })
    })
  }

  if (sections.includes('taxes')) {
    const books = await import('./books')
    const profile = {
      tax_form: (company?.tax_form as string) ?? null,
      legal_form: (company?.legal_form as string) ?? null,
      vat_payer: (company?.vat_payer as boolean) ?? null,
      accounting_records: (company?.accounting_records as string) ?? null,
      ryczalt_rate: (company?.ryczalt_rate as number) ?? null,
    }
    lines.push('', '## Profil podatkowy firmy', ...books.profileLines(profile))
    let citQuarterly = false
    await safe(
      'Księga przychodów i rozchodów / ryczałt i zaliczki PIT (jak w Księgowość → KPiR i ewidencja ryczałtu)',
      async () => {
        const r = await books.pitLines(companyId, today)
        if (!r) return ['Nie dotyczy tej firmy (forma opodatkowania inna niż skala, liniowy lub ryczałt)']
        return r.lines
      },
    )
    await safe(
      'Pełna księgowość, rozrachunki i CIT (jak w Księgowość → Pełna księgowość / Rozrachunki / Sprawozdania)',
      async () => {
        const r = await books.glLines(supabase, companyId, today)
        if (!r) return ['Firma nie ma planu kont – nie prowadzi pełnej księgowości w aplikacji']
        citQuarterly = r.citQuarterly
        return r.lines
      },
    )
    await safe('Środki trwałe', async () => (await books.assetLines(today, companyId)) ?? [])
    await safe('Najbliższe terminy podatkowe i ЄСВ tej firmy (jak w Kalendarzu terminów)', () =>
      books.deadlineLines(supabase, companyId, companyName, profile, today, { citQuarterly }),
    )
  }

  if (sections.includes('hr')) {
    await safe('Kadry (te same osoby co w Kadry → Pracownicy, razem ze zleceniobiorcami)', async () => {
      const in30 = addDays(today, 30)
      const [emp, workers, contracts, absences] = await Promise.all([
        allRows(supabase.from('employees').select('status').eq('company_id', companyId)),
        allRows(supabase.from('attendance_workers').select('active, contract_end').eq('company_id', companyId)),
        supabase
          .from('employment_contracts')
          .select('end_date')
          .eq('company_id', companyId)
          .gte('end_date', today)
          .lte('end_date', in30)
          .limit(1000),
        supabase
          .from('absences')
          .select('status')
          .eq('company_id', companyId)
          .lte('start_date', today)
          .gte('end_date', today)
          .limit(1000),
      ])
      if (emp.error && workers.error) throw emp.error
      const e = emp.data ?? []
      const w = workers.data ?? []
      const activeEmp = e.filter(x => x.status === 'active').length
      const activeW = w.filter(x => x.active).length
      const endingW = w.filter(
        x => x.active && x.contract_end && x.contract_end >= today && x.contract_end <= in30,
      ).length
      return [
        `Osoby razem: ${e.length + w.length} (pracownicy na etacie: ${e.length}, zleceniobiorcy z kartoteki: ${w.length})`,
        `Aktywni: ${activeEmp + activeW} (etat: ${activeEmp}, zlecenia: ${activeW})`,
        `Umowy kończące się w ciągu 30 dni: ${(contracts.data ?? []).length + endingW}`,
        `Osoby nieobecne dzisiaj: ${absences.error ? 'brak danych' : (absences.data ?? []).length}`,
      ]
    })
  }

  if (sections.includes('messages')) {
    await safe('Twoje wiadomości', async () => {
      const c = await countUnread(supabase, companyId, userId)
      return [`Nieprzeczytane wiadomości: ${c.unread}`, `Dokumenty czekające na Twój podpis: ${c.to_sign}`]
    })
  }

  return { companyName, block: lines.join('\n'), missing }
}
