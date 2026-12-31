import { type DocRecord, type PaymentInfo } from '@/components/documents/document-links-dialog'
import { STATEMENT_EXT } from '@/components/bank/statement-import'
import { formatDate } from '@/lib/utils'
import { LT } from '@/lib/licenses/texts'

/** Moje dokumenty: wiersze z API, podpisy linków, sortowanie, wyciągi z importu (bez Reacta). */

export interface Document {
  id: string
  company_id: string
  file_name: string
  file_url: string
  file_type: string
  media_content_type?: string
  category: string
  status: string
  extracted_data?: Record<string, unknown>
  sender_phone?: string
  company_name?: string
  message_body?: string
  created_at: string
  updated_at: string
  source: string
  has_media?: boolean
  /** Wgrany wyciąg bankowy (z bank_imports) — otwiera listę operacji zamiast podglądu pliku. */
  bank?: { importId: string; total: number }
  /** Data, której dokument dotyczy (YYYY-MM-DD): wyciąg — koniec okresu, faktura — data wystawienia, inne — data dokumentu. */
  doc_date?: string | null
  /** Okres wyciągu do wyświetlenia w kolumnie „Dotyczy”. */
  period?: { from: string; to: string } | null
  /** Dokument dodany w aplikacji (tabela documents): projekt, kwota, płatność. */
  record?: DocRecord
  /** Teczka przypisana ręcznie (Moje dokumenty → „Teczka”) i umowa, do której dokument jest przypięty. */
  folderKey?: string | null
  contractId?: string | null
  /** Pytanie księgowej („Wymaga wyjaśnienia”) albo odpowiedź klienta. */
  statusNote?: string | null
  /** Wgrany plik z podpisem elektronicznym (Profil Zaufany). */
  eSign?: { count: number; at: string | null; url: string | null } | null
  /** Kto wrzucił dokument (użytkownik aplikacji albo numer WhatsApp). */
  uploadedBy?: string | null
}

export interface DocumentRow {
  id: string
  company_id: string
  file_name: string
  file_url: string | null
  mime_type: string | null
  document_type: string | null
  status: string
  description: string | null
  source: string | null
  created_at: string
  updated_at: string
  project_id?: string | null
  amount?: number | string | null
  currency?: string | null
  doc_date?: string | null
  ai_issue_date?: string | null
  counterparty?: string | null
  insurance_policy_id?: string | null
  verification_status?: 'ok' | 'to_verify' | null
  verification_note?: string | null
  tax_authority?: 'zus' | 'us' | null
  payment_method?: string | null
  refund_status?: string | null
  project?: { id: string; name: string } | null
  payment?: PaymentInfo | null
  duplicate_of?: string | null
  ksef_invoice_id?: string | null
  ksef_invoice?: { origin: string | null; description_status: string | null } | null
  sales_invoice_id?: string | null
  superseded_at?: string | null
  folder_key?: string | null
  company_contract_id?: string | null
  /** Status w przepływie klient → księgowa (liczy serwer, z faktury z KSeF, gdy powiązana). */
  flow_status?: string
  status_note?: string | null
  e_signature?: string | null
  e_signed_count?: number | null
  e_signed_at?: string | null
  e_signed_file_url?: string | null
  /** Kto wrzucił dokument (imię i nazwisko albo e-mail użytkownika). */
  uploaded_by_name?: string | null
}

/** Faktura ze zdjęcia a Faktury: dubel, wersja z KSeF, szkic / wystawiona w aplikacji. */
export function invoiceLinkOf(r: DocumentRow): { label: string; href: string | null; muted: boolean } | null {
  if (r.duplicate_of) return { label: 'Dubel – wysłana drugi raz, nie liczy się podwójnie', href: null, muted: true }
  if (r.ksef_invoice_id && r.ksef_invoice?.origin === 'photo')
    return r.ksef_invoice.description_status === 'to_describe'
      ? {
          label: 'W Fakturach → Zakupy – czeka na opis fakturzystki',
          href: `/ksef/${r.ksef_invoice_id}?from=invoices`,
          muted: false,
        }
      : {
          label: 'W Fakturach → Zakupy (spoza KSeF) – opisz projekt, pozycje i płatność',
          href: `/ksef/${r.ksef_invoice_id}?from=invoices`,
          muted: false,
        }
  if (r.ksef_invoice_id)
    return {
      label: 'Jest w KSeF – ważniejsza wersja z KSeF, to zdjęcie zostaje w historii',
      href: r.document_type === 'sales_invoice' ? '/invoices?tab=sales' : '/invoices?tab=purchases',
      muted: true,
    }
  if (r.sales_invoice_id)
    return r.superseded_at
      ? { label: 'Zapisana w Fakturach sprzedaży', href: `/invoices/sales/${r.sales_invoice_id}`, muted: true }
      : {
          label: 'Szkic faktury czeka na zatwierdzenie – otwórz, sprawdź i kliknij „Sprawdzone, zatwierdź”',
          href: `/invoices/sales/${r.sales_invoice_id}`,
          muted: false,
        }
  if (r.document_type === 'sales_invoice')
    return { label: 'Nie ma jej w Fakturach ani w KSeF – przygotuj szkic', href: '/invoices?tab=sales', muted: false }
  if (r.document_type === 'cost_invoice')
    return {
      label: 'Czeka na KSeF – kliknij, a w Zakupach „Odczytaj i opisz” doda ją od razu',
      href: '/invoices?tab=purchases',
      muted: false,
    }
  return null
}

/** Rodzaje dokumentów do wyboru przy dodawaniu. */
export const DOC_KINDS: { value: string; label: string }[] = [
  { value: 'auto', label: 'Rozpoznaj automatycznie (AI)' },
  { value: 'invoice', label: 'Faktura (spoza KSeF)' },
  { value: 'receipt', label: 'Paragon (zakup)' },
  { value: 'cash_report', label: 'Sprzedaż z kasy fiskalnej (raport miesięczny lub dobowe)' },
  { value: 'policy', label: 'Polisa ubezpieczeniowa' },
  { value: 'note', label: 'Notatka' },
  { value: 'contract', label: 'Umowa' },
  { value: 'protocol', label: 'Protokół (odbioru / wykonanych prac)' },
  { value: 'license', label: LT.docKind },
  { value: 'other', label: 'Inny dokument' },
  { value: 'bank_statement', label: 'Wyciąg bankowy' },
]

/** Rodzaje do „Zmień rodzaj” przy zapisanym dokumencie (poprawka rozpoznania AI). */
export const RETYPE_KINDS: { value: string; label: string }[] = [
  { value: 'cost_invoice', label: 'Faktura kosztowa (zakup)' },
  { value: 'sales_invoice', label: 'Faktura sprzedaży' },
  { value: 'receipt', label: 'Paragon (zakup)' },
  { value: 'policy', label: 'Polisa ubezpieczeniowa' },
  { value: 'contract', label: 'Umowa' },
  { value: 'protocol', label: 'Protokół (odbioru / wykonanych prac)' },
  { value: 'license', label: LT.docKind },
  { value: 'bank_statement', label: 'Wyciąg bankowy' },
  { value: 'other', label: 'Inny dokument' },
  { value: 'non_accounting', label: 'Nie do księgowania' },
]

/** Komentarze tylko przy dokumentach z tabeli documents (nie przy wyciągach). */
export const commentable = (d: { id: string; bank?: unknown }) =>
  !d.bank && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(d.id)

/** Dokument z tabeli documents jako wiersz listy. */
export function rowToDocument(r: DocumentRow): Document {
  const type = r.document_type || 'other'
  const amount = r.amount === null || r.amount === undefined || r.amount === '' ? null : Number(r.amount)
  return {
    id: r.id,
    company_id: r.company_id,
    file_name: r.file_name,
    file_url: r.file_url || '',
    file_type: r.mime_type === 'application/pdf' ? 'pdf' : r.mime_type || '',
    media_content_type: r.mime_type || undefined,
    category: type,
    status: r.flow_status ?? r.status,
    statusNote: r.status_note ?? null,
    message_body: r.description || undefined,
    created_at: r.created_at,
    updated_at: r.updated_at,
    source: 'upload',
    doc_date: r.doc_date ?? r.ai_issue_date ?? null,
    folderKey: r.folder_key ?? null,
    contractId: r.company_contract_id ?? null,
    uploadedBy: r.uploaded_by_name ?? null,
    eSign: r.e_signature
      ? { count: r.e_signed_count ?? 1, at: r.e_signed_at ?? null, url: r.e_signed_file_url ?? null }
      : null,
    record: {
      id: r.id,
      type,
      name: r.file_name,
      projectId: r.project_id ?? null,
      amount,
      currency: r.currency ?? null,
      docDate: r.doc_date ?? null,
      counterparty: r.counterparty ?? null,
      payment: r.payment
        ? { ...r.payment, amount: r.payment.amount === undefined ? undefined : Number(r.payment.amount) }
        : null,
      policyId: r.insurance_policy_id ?? null,
      verification: r.verification_status ?? null,
      verificationNote: r.verification_note ?? null,
      taxAuthority: r.tax_authority ?? null,
      paymentMethod: r.payment_method ?? null,
      refundStatus: r.refund_status ?? null,
      invoiceLink: invoiceLinkOf(r),
      taxInfo: r.verification_note?.startsWith('Informacja podatkowa od księgowej')
        ? r.verification_note.replace('Informacja podatkowa od księgowej: ', 'Odczytano: ')
        : null,
      payrollInfo: r.verification_note?.startsWith('Dokument płacowy od księgowej')
        ? r.verification_note
            .replace('Dokument płacowy od księgowej: ', '')
            .replace(/\.*\s*Zapisany w Kadry → Płace\.?$/, '')
        : null,
    },
  }
}

export type SortKey = 'doc_desc' | 'doc_asc' | 'added_desc' | 'added_asc'
export const SORTS: { value: SortKey; label: string }[] = [
  { value: 'doc_desc', label: 'Data dokumentu: najnowsze' },
  { value: 'doc_asc', label: 'Data dokumentu: najstarsze' },
  { value: 'added_desc', label: 'Data dodania: najnowsze' },
  { value: 'added_asc', label: 'Data dodania: najstarsze' },
]
/** Data, której dotyczy dokument; bez niej data dodania. */
export const docDateOf = (d: { doc_date?: string | null; created_at: string }) =>
  (d.doc_date || d.created_at).slice(0, 10)

export const EMPTY_META = {
  name: '',
  description: '',
  amount: '',
  docDate: '',
  counterparty: '',
  projectId: null as string | null,
  addToPolicies: true,
  policyNumber: '',
  insurerName: '',
  policyStart: '',
  policyEnd: '',
}

export interface BankImport {
  id: string
  file_name: string | null
  format: string
  date_from: string | null
  date_to: string | null
  total_count: number
  new_count: number
  matched_count: number
  account_number: string | null
  created_at: string
}

export const looksLikeStatement = (f: File) =>
  STATEMENT_EXT.test(f.name) || /wyci[aą]g|statement|historia|history_|zestawienie[ _]operacji|mt940|camt/i.test(f.name)

/** Wyciąg jako wiersz listy dokumentów. */
export function importToDocument(i: BankImport, companyId: string): Document {
  const period = i.date_from && i.date_to ? `${formatDate(i.date_from)} – ${formatDate(i.date_to)}` : ''
  const acc = i.account_number ? `rachunek …${i.account_number.slice(-4)}` : ''
  const ops = `${i.total_count} operacji${i.new_count !== i.total_count ? ` (nowych ${i.new_count})` : ''}`
  return {
    id: `bank-${i.id}`,
    company_id: companyId,
    file_name: i.file_name || 'Wyciąg bankowy',
    file_url: '',
    file_type: i.format,
    category: 'bank_statement',
    status: 'processed',
    message_body: [
      i.format === 'history'
        ? 'Historia rachunku (wstępnie, przed wyciągiem)'
        : i.format === 'enable_banking'
          ? 'Historia transakcji z banku (połączenie Open Banking, nie oficjalny wyciąg)'
          : '',
      period,
      acc,
      ops,
    ]
      .filter(Boolean)
      .join(' · '),
    created_at: i.created_at,
    updated_at: i.created_at,
    source: 'bank',
    bank: { importId: i.id, total: i.total_count },
    doc_date: i.date_to ?? i.date_from,
    period: i.date_from && i.date_to ? { from: i.date_from, to: i.date_to } : null,
  }
}

export const DOCS_SCROLL_KEY = 'documents-list-scroll'
