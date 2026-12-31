import { tool } from 'ai'
import { z } from 'zod'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { createProtocolDraft } from '@/lib/invoicing/protocol-draft'
import { formatDraftForWhatsApp, nameScore, plDate, plMoney, type DraftSummary } from '@/lib/invoicing/protocol-core'
import { dueDaysFrom, readingFromRequest, requestDate } from '@/lib/si-msk/invoice-draft-core'
import { IW_LOCALE, IW_T } from '@/lib/invoicing/invoice-wa-texts'

export interface InvoiceDraftState {
  /** Szkice utworzone w tej odpowiedzi (jeden na każdą fakturę z prośby) */
  drafts: { invoiceId: string; summary: DraftSummary }[]
  /** Faktury z prośby, których nie udało się przygotować */
  errors: string[]
}

export const newDraftState = (): InvoiceDraftState => ({ drafts: [], errors: [] })

/** Tekst dla użytkownika po utworzeniu szkiców (null = żaden szkic nie powstał). */
export function draftStateText(state: InvoiceDraftState, channel: 'whatsapp' | 'app'): string | null {
  if (!state.drafts.length) return null
  const text = formatInvoiceDrafts(
    state.drafts.map(d => d.summary),
    channel,
  )
  return state.errors.length ? `${text}\n\n⚠️ ${IW_T.notPrepared(state.errors.join('; '))}` : text
}

/** Najwięcej szkiców z jednej wiadomości. */
export const MAX_DRAFTS = 20

/** Podsumowanie szkicu: na WhatsAppie z poleceniami TAK / NIE, w aplikacji z linkiem do szkicu. */
export function formatInvoiceDraft(s: DraftSummary, channel: 'whatsapp' | 'app'): string {
  const T = IW_T
  if (channel === 'whatsapp') return formatDraftForWhatsApp(s, { title: T.draftTitle })
  const rates = [...new Set(s.items.map(i => i.vat_rate))].map(r => (/^\d+$/.test(r) ? `${r}%` : r)).join('/')
  return [
    T.appDraftIntro(s.companyName),
    `- ${T.buyer}: ${s.buyerName ?? T.unknownBuyer}${s.buyerNip ? `, ${T.idLabel} ${s.buyerNip}` : ''}`,
    ...s.items
      .slice(0, 6)
      .map(
        i => `- ${i.name}: ${i.quantity.toLocaleString(IW_LOCALE)} ${i.unit} × ${plMoney(i.unit_price, s.currency)}`,
      ),
    `- ${T.net} ${plMoney(s.net, s.currency)}, ${T.vat} ${rates} ${plMoney(s.vat, s.currency)}, **${T.gross.toLowerCase()} ${plMoney(s.gross, s.currency)}**`,
    `- ${T.saleDate} ${plDate(s.saleDate)}, ${T.due} ${plDate(s.dueDate)}${s.splitPayment && T.splitPayment ? `, ${T.splitPayment}` : ''}`,
    ...(s.projectName ? [`- ${T.project}: ${s.projectName}`] : []),
    ...s.warnings.map(w => `- ⚠️ ${w}`),
    '',
    T.appDraftFooter(s.link),
  ].join('\n')
}

/** Podsumowanie kilku szkiców naraz: po jednej linijce na szkic z linkiem i suma na końcu. */
export function formatInvoiceDrafts(drafts: DraftSummary[], channel: 'whatsapp' | 'app'): string {
  const T = IW_T
  if (drafts.length === 1) return formatInvoiceDraft(drafts[0], channel)
  const s0 = drafts[0]
  const sum = (k: 'net' | 'vat' | 'gross') => Math.round(drafts.reduce((a, d) => a + d[k], 0) * 100) / 100
  const buyers = [
    ...new Set(drafts.map(d => `${d.buyerName ?? T.unknownBuyer}${d.buyerNip ? `, ${T.idLabel} ${d.buyerNip}` : ''}`)),
  ]
  const rate = (d: DraftSummary) =>
    [...new Set(d.items.map(i => i.vat_rate))].map(r => (/^\d+$/.test(r) ? `${r}%` : r)).join('/')
  const short = (t: string) => (t.length > 90 ? `${t.slice(0, 88).trimEnd()}…` : t)
  const warnings = [...new Set(drafts.flatMap(d => d.warnings).filter(w => !w.startsWith(T.projectNotFoundPrefix)))]
  const wa = channel === 'whatsapp'
  const b = (t: string) => (wa ? `*${t}*` : `**${t}**`)
  const gross = T.gross.toLowerCase()
  return [
    T.manyIntro(drafts.length, s0.companyName, b),
    `${T.manyBuyer}: ${buyers.join('; ')}`,
    '',
    ...drafts.map(
      (d, i) =>
        `${i + 1}. ${short(d.items[0]?.name ?? '')}${d.items.length > 1 ? T.manyMoreItems(d.items.length - 1) : ''} – ${T.net.toLowerCase()} ${plMoney(d.net, d.currency)}, ${T.vat} ${rate(d)} ${plMoney(d.vat, d.currency)}, ${gross} ${plMoney(d.gross, d.currency)}` +
        `${T.manyProject(d.projectName)}${d.splitPayment && T.splitPayment ? `, ${T.splitPayment}` : ''}${wa ? `\n   ${d.link}` : ` – [${T.manyOpen}](${d.link})`}`,
    ),
    '',
    `${T.manyTotal}: ${T.net.toLowerCase()} ${plMoney(sum('net'), s0.currency)}, ${T.vat} ${plMoney(sum('vat'), s0.currency)}, ${b(`${gross} ${plMoney(sum('gross'), s0.currency)}`)}`,
    `${T.saleDate} ${plDate(s0.saleDate)}, ${T.due} ${plDate(s0.dueDate)}`,
    ...warnings.map(w => `${wa ? '⚠️' : '- ⚠️'} ${w}`),
    '',
    wa ? T.manyFooterWa : T.manyFooterApp,
  ].join('\n')
}

/**
 * Narzędzie MiSKi „utworz_szkic_faktury”: z prośby użytkownika tworzy SZKIC faktury sprzedaży (status draft).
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
  const invoiceSchema = z.object({
    nabywca_nazwa: z
      .string()
      .min(2)
      .max(300)
      .describe('Pełna nazwa nabywcy, jak w wiadomości (np. „GRUPA KDM sp. z o.o.”)'),
    nabywca_nip: z.string().max(20).optional().nullable().describe('NIP nabywcy, jeśli podany'),
    nabywca_adres: z
      .string()
      .max(300)
      .optional()
      .nullable()
      .describe('Adres nabywcy: ulica, kod, miasto – jeśli podany'),
    pozycje: z
      .array(
        z.object({
          nazwa: z
            .string()
            .min(2)
            .max(500)
            .describe(
              'Nazwa pozycji / tytuł faktury, pełny tekst z wiadomości (np. „Wykonanie prac zgodnie z umową …”)',
            ),
          ilosc: z.number().positive().optional().nullable(),
          jednostka: z.string().max(20).optional().nullable().describe('Np. kpl, szt., m2, usł. Puste = kpl'),
          cena_netto: z.number().optional().nullable().describe('Cena jednostkowa netto'),
          wartosc_netto: z
            .number()
            .optional()
            .nullable()
            .describe('Wartość netto pozycji („190 251,74 грн netto” = 190251.74)'),
        }),
      )
      .min(1)
      .max(30),
    stawka_vat: z
      .number()
      .optional()
      .nullable()
      .describe('Stawka VAT tej faktury w %: 23, 8, 5 albo 0 – z wiersza, którego dotyczy. Puste, gdy nie podano'),
    termin_dni: z
      .number()
      .int()
      .optional()
      .nullable()
      .describe('Termin płatności w dniach od daty wystawienia („21 dni od dziś” = 21)'),
    data_wystawienia: z.string().optional().nullable().describe('RRRR-MM-DD; „dzisiaj” = dzisiejsza data'),
    data_sprzedazy: z.string().optional().nullable().describe('RRRR-MM-DD („24.11.2026” = 2026-11-24)'),
    numer_umowy: z.string().max(100).optional().nullable(),
    inwestycja: z
      .string()
      .max(200)
      .optional()
      .nullable()
      .describe(
        'Nazwa budowy / inwestycji TEJ faktury, jeśli podana (np. „HOSSA Chwarzno Wiczlino”, „Bastion Lew”). Nie zgaduj.',
      ),
    uwagi: z
      .string()
      .max(500)
      .optional()
      .nullable()
      .describe('Dodatkowa uwaga na fakturze, tylko jeśli użytkownik o nią prosi'),
    waluta: z
      .string()
      .max(3)
      .optional()
      .nullable()
      .describe('Kod waluty ISO, gdy inna niż krajowa („w euro” = EUR, „w dolarach” = USD). Puste = waluta krajowa'),
    jezyk_faktury: z
      .enum(['pl', 'en', 'de', 'pl-en', 'pl-de'])
      .optional()
      .nullable()
      .describe(
        'Język wydruku, tylko gdy użytkownik o niego prosi: en = po angielsku, de = po niemiecku, pl-en / pl-de = dwujęzyczna (pl = język kraju)',
      ),
    nabywca_kraj: z
      .string()
      .max(2)
      .optional()
      .nullable()
      .describe('Kod kraju nabywcy ISO (DE, FR, US, GB…), gdy nabywca jest z zagranicy'),
    nabywca_vat_ue: z
      .string()
      .max(20)
      .optional()
      .nullable()
      .describe('Numer VAT UE nabywcy z prefiksem kraju, np. DE123456789 – tylko jeśli podany'),
    rodzaj_transakcji: z
      .enum(['domestic', 'wdt', 'export', 'services_eu', 'services_non_eu'])
      .optional()
      .nullable()
      .describe(
        'Tylko gdy użytkownik to wprost powiedział: wdt = dostawa towarów do firmy z UE, export = eksport towarów poza UE, services_eu = usługa dla firmy z UE, services_non_eu = usługa dla firmy spoza UE. Nie zgaduj – stawki 0% nie ustawiaj sam.',
      ),
  })
  return tool({
    description:
      'Tworzy SZKICE faktur sprzedaży tej firmy (nie wystawia ich – użytkownik zatwierdza każdy szkic). Użyj, gdy użytkownik prosi o wystawienie / ' +
      'przygotowanie faktury lub faktur i podaje nabywcę oraz kwoty. Jeden element tablicy „faktury” = jeden szkic. Gdy użytkownik wkleja kilka wierszy ' +
      '(każdy z własną kwotą, stawką VAT i opisem, np. z arkusza) i prosi o faktury / szkice, każdy wiersz to OSOBNA faktura z jedną pozycją i stawką VAT ' +
      'z tego wiersza – wszystkie w jednym wywołaniu. Kilka pozycji na jednej fakturze tylko, gdy użytkownik wyraźnie prosi o jedną fakturę. ' +
      'Przepisz dane dokładnie z wiadomości, niczego nie wymyślaj. Gdy użytkownik podał tylko numer identyfikacyjny nabywcy (NIP / IČO / ЄДРПОУ) bez nazwy, ' +
      'wpisz ten numer także w nabywca_nazwa – nazwę i adres pobiorę z rejestru. Stawki VAT i terminu nie dopytuj: bez nich szkic dostaje stawkę i termin ' +
      'z poprzednich faktur nabywcy albo domyślne, a użytkownik poprawi je przed zatwierdzeniem.',
    inputSchema: z.object({
      faktury: z.array(invoiceSchema).min(1).max(MAX_DRAFTS),
      firma_wystawcy: z
        .string()
        .max(200)
        .optional()
        .nullable()
        .describe('Firma, która ma wystawić faktury, jeśli użytkownik ją wskazał jako wystawcę („wystaw z firmy X”)'),
    }),
    execute: async ({ faktury, firma_wystawcy }) => {
      if (opts.state.drafts.length) return 'Szkice z tej wiadomości już powstały – nie twórz kolejnych.'
      if (
        firma_wystawcy &&
        nameScore(firma_wystawcy, opts.companyName) < 0.5 &&
        !opts.companyName.toLowerCase().includes(firma_wystawcy.toLowerCase().split(/\s+/)[0] ?? '')
      ) {
        return `Rozmowa dotyczy firmy ${opts.companyName}, a użytkownik wskazał „${firma_wystawcy}”. Nie twórz szkicu – poproś, żeby napisał prośbę z nazwą właściwej firmy albo przełączył firmę w aplikacji.`
      }
      const errors = opts.state.errors
      const seen = new Set<string>()
      // Po kolei, nie równolegle: każdy szkic czyta historię nabywcy i serię numeracji
      for (const [i, input] of faktury.entries()) {
        const key = JSON.stringify([input.nabywca_nazwa, input.stawka_vat, input.pozycje])
        if (seen.has(key)) continue
        seen.add(key)
        const reading = readingFromRequest(input, opts.companyNip)
        if (!reading.items.length) {
          errors.push(`${IW_T.invoiceN(i + 1)}: ${IW_T.noNet}`)
          continue
        }
        const draft = await createProtocolDraft({
          companyId: opts.companyId,
          userId: opts.userId,
          via: opts.phone ? 'whatsapp' : 'app',
          reading,
          strictProject: true,
          overrides: {
            issueDate: requestDate(input.data_wystawienia),
            saleDate: requestDate(input.data_sprzedazy),
            dueDays: dueDaysFrom(input),
            notes:
              [input.numer_umowy ? `Umowa nr ${input.numer_umowy}` : null, input.uwagi].filter(Boolean).join(', ') ||
              null,
            foreign:
              input.waluta ||
              input.jezyk_faktury ||
              input.nabywca_kraj ||
              input.nabywca_vat_ue ||
              input.rodzaj_transakcji
                ? {
                    currency: input.waluta,
                    docLanguage: input.jezyk_faktury,
                    buyerCountry: input.nabywca_kraj,
                    buyerVatUe: input.nabywca_vat_ue,
                    transactionType: input.rodzaj_transakcji,
                  }
                : null,
          },
        })
        if ('error' in draft) errors.push(`${IW_T.invoiceN(i + 1)}: ${draft.error}`)
        else opts.state.drafts.push(draft)
      }
      if (!opts.state.drafts.length) return `Nie udało się przygotować szkicu: ${errors.join('; ') || 'brak kwot'}`
      // Na WhatsAppie „TAK / NIE” dotyczy jednego szkicu; kilka szkiców zatwierdza się w aplikacji
      if (opts.phone && opts.state.drafts.length === 1) {
        const supabase = createServiceRoleClient()
        await supabase
          .from('whatsapp_pending_invoices')
          .update({ status: 'expired', decided_at: new Date().toISOString() })
          .eq('user_id', opts.userId)
          .eq('status', 'pending')
        const { error } = await supabase.from('whatsapp_pending_invoices').insert({
          company_id: opts.companyId,
          invoice_id: opts.state.drafts[0].invoiceId,
          user_id: opts.userId,
          phone: opts.phone,
        })
        if (error) console.error('[si-msk/invoice-draft] potwierdzenie:', error.message)
      }
      const text = formatInvoiceDrafts(
        opts.state.drafts.map(d => d.summary),
        opts.phone ? 'whatsapp' : 'app',
      )
      return `Utworzono szkiców: ${opts.state.drafts.length} (nie wystawione).${errors.length ? ` Nie udało się: ${errors.join('; ')}.` : ''} Podsumowanie zobaczy użytkownik:\n${text}`
    },
  })
}
