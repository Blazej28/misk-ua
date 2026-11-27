import { tool } from 'ai'
import { z } from 'zod'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { createProtocolDraft } from '@/lib/invoicing/protocol-draft'
import { formatDraftForWhatsApp, nameScore, plDate, plMoney, type DraftSummary } from '@/lib/invoicing/protocol-core'
import { dueDaysFrom, readingFromRequest, requestDate } from '@/lib/si-msk/invoice-draft-core'

export interface InvoiceDraftState {
  invoiceId: string | null
  summary: DraftSummary | null
}

/** Podsumowanie szkicu: na WhatsAppie z poleceniami TAK / NIE, w aplikacji z linkiem do szkicu. */
export function formatInvoiceDraft(s: DraftSummary, channel: 'whatsapp' | 'app'): string {
  if (channel === 'whatsapp') return formatDraftForWhatsApp(s).replace('Szkic faktury z protokołu', 'Szkic faktury')
  const rates = [...new Set(s.items.map(i => i.vat_rate))].map(r => (/^\d+$/.test(r) ? `${r}%` : r)).join('/')
  return [
    `Przygotowałam **szkic faktury** w firmie ${s.companyName} (jeszcze nie jest wystawiona):`,
    `- Nabywca: ${s.buyerName ?? 'nieznany'}${s.buyerNip ? `, NIP ${s.buyerNip}` : ''}`,
    ...s.items.slice(0, 6).map(i => `- ${i.name}: ${i.quantity.toLocaleString('pl-PL')} ${i.unit} × ${plMoney(i.unit_price, s.currency)}`),
    `- Netto ${plMoney(s.net, s.currency)}, VAT ${rates} ${plMoney(s.vat, s.currency)}, **brutto ${plMoney(s.gross, s.currency)}**`,
    `- Data sprzedaży ${plDate(s.saleDate)}, termin płatności ${plDate(s.dueDate)}${s.splitPayment ? ', MPP' : ''}`,
    ...(s.projectName ? [`- Projekt: ${s.projectName}`] : []),
    ...s.warnings.map(w => `- ⚠️ ${w}`),
    '',
    `Sprawdź szkic i wystaw go przyciskiem „Wystaw”: ${s.link}`,
  ].join('\n')
}

/**
 * Narzędzie MiSKI „utworz_szkic_faktury”: z prośby użytkownika tworzy SZKIC faktury sprzedaży (status draft).
 * Firma zawsze z sesji, nie od modelu. Faktura nie jest wystawiana – na WhatsAppie czeka na „TAK”
 * (ten sam mechanizm co szkic z protokołu), w aplikacji na przycisk „Wystaw”.
 */
export function invoiceDraftTool(opts: {
  companyId: string
  companyName: string
  companyNip: string | null
  userId: string
  /** Numer WhatsApp – wtedy szkic czeka na odpowiedź TAK / NIE w tej rozmowie */
  phone?: string | null
  state: InvoiceDraftState
}) {
  return tool({
    description:
      'Tworzy SZKIC faktury sprzedaży tej firmy (nie wystawia jej – użytkownik zatwierdza szkic). Użyj, gdy użytkownik prosi o wystawienie / ' +
      'przygotowanie faktury i podaje nabywcę oraz kwotę. Przepisz dane dokładnie z wiadomości, niczego nie wymyślaj.',
    inputSchema: z.object({
      nabywca_nazwa: z.string().min(2).max(300).describe('Pełna nazwa nabywcy, jak w wiadomości (np. „GRUPA KDM sp. z o.o.”)'),
      nabywca_nip: z.string().max(20).optional().nullable().describe('NIP nabywcy, jeśli podany'),
      nabywca_adres: z.string().max(300).optional().nullable().describe('Adres nabywcy: ulica, kod, miasto – jeśli podany'),
      pozycje: z
        .array(
          z.object({
            nazwa: z.string().min(2).max(500).describe('Nazwa pozycji / tytuł faktury, pełny tekst z wiadomości (np. „Wykonanie prac zgodnie z umową …”)'),
            ilosc: z.number().positive().optional().nullable(),
            jednostka: z.string().max(20).optional().nullable().describe('Np. kpl, szt., m2, usł. Puste = kpl'),
            cena_netto: z.number().optional().nullable().describe('Cena jednostkowa netto'),
            wartosc_netto: z.number().optional().nullable().describe('Wartość netto pozycji („190 251,74 zł netto” = 190251.74)'),
          }),
        )
        .min(1)
        .max(30),
      stawka_vat: z.number().optional().nullable().describe('Stawka VAT w %: 23, 8, 5 albo 0. Puste, gdy nie podano'),
      termin_dni: z.number().int().optional().nullable().describe('Termin płatności w dniach od daty wystawienia („21 dni od dziś” = 21)'),
      data_wystawienia: z.string().optional().nullable().describe('RRRR-MM-DD; „dzisiaj” = dzisiejsza data'),
      data_sprzedazy: z.string().optional().nullable().describe('RRRR-MM-DD („24.11.2026” = 2026-11-24)'),
      numer_umowy: z.string().max(100).optional().nullable(),
      inwestycja: z.string().max(200).optional().nullable().describe('Nazwa budowy / inwestycji / projektu, jeśli podana'),
      uwagi: z.string().max(500).optional().nullable().describe('Dodatkowa uwaga na fakturze, tylko jeśli użytkownik o nią prosi'),
      firma_wystawcy: z.string().max(200).optional().nullable().describe('Firma, która ma wystawić fakturę, jeśli użytkownik ją wskazał („dla fachowcy sp. z o.o.”)'),
    }),
    execute: async input => {
      if (opts.state.invoiceId) return 'Szkic tej faktury już powstał – nie twórz drugiego.'
      if (input.firma_wystawcy && nameScore(input.firma_wystawcy, opts.companyName) < 0.5 && !opts.companyName.toLowerCase().includes(input.firma_wystawcy.toLowerCase().split(/\s+/)[0] ?? '')) {
        return `Rozmowa dotyczy firmy ${opts.companyName}, a użytkownik wskazał „${input.firma_wystawcy}”. Nie twórz szkicu – poproś, żeby napisał prośbę z nazwą właściwej firmy albo przełączył firmę w aplikacji.`
      }
      const reading = readingFromRequest(input, opts.companyNip)
      if (!reading.items.length) return 'Brak kwoty do zafakturowania – zapytaj użytkownika o kwotę netto.'
      const draft = await createProtocolDraft({
        companyId: opts.companyId,
        userId: opts.userId,
        via: opts.phone ? 'whatsapp' : 'app',
        reading,
        overrides: {
          issueDate: requestDate(input.data_wystawienia),
          saleDate: requestDate(input.data_sprzedazy),
          dueDays: dueDaysFrom(input),
          notes: [input.numer_umowy ? `Umowa nr ${input.numer_umowy}` : null, input.uwagi].filter(Boolean).join(', ') || null,
        },
      })
      if ('error' in draft) return `Nie udało się przygotować szkicu: ${draft.error}`
      opts.state.invoiceId = draft.invoiceId
      opts.state.summary = draft.summary
      if (opts.phone) {
        const supabase = createServiceRoleClient()
        await supabase.from('whatsapp_pending_invoices').update({ status: 'expired', decided_at: new Date().toISOString() }).eq('user_id', opts.userId).eq('status', 'pending')
        const { error } = await supabase.from('whatsapp_pending_invoices').insert({ company_id: opts.companyId, invoice_id: draft.invoiceId, user_id: opts.userId, phone: opts.phone })
        if (error) console.error('[si-msk/invoice-draft] potwierdzenie:', error.message)
      }
      return `Szkic utworzony (nie wystawiony). Podsumowanie zobaczy użytkownik:\n${formatInvoiceDraft(draft.summary, opts.phone ? 'whatsapp' : 'app')}`
    },
  })
}
