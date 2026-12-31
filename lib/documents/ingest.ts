import type { DocumentAnalysis } from '@/lib/documents/analyze'
import { normalizeSearchText } from '@/lib/search-text'

/**
 * Wspólne reguły przyjęcia dokumentu do „Moje dokumenty” – jedne dla wszystkich kanałów:
 * „Dodaj dokument” / czat MiSKi (app/api/documents/upload), WhatsApp i e-mail na adres firmy
 * (lib/whatsapp/actions/document.ts) oraz ponowny odczyt (app/api/documents/[id]/reanalyze).
 *
 * Kanał odpowiada tylko za odebranie pliku i odpowiedź (JSON albo wiadomość); rodzaj dokumentu,
 * ścieżka pliku w magazynie i pola z odczytu AI liczą się tutaj. Nowa reguła (nowy rodzaj, kraj)
 * – tylko w tym pliku.
 */

export type IngestSource = 'upload' | 'whatsapp' | 'email'

/** Nazwa rodzaju dokumentu w odpowiedziach dla użytkownika (WhatsApp, e-mail). */
export const DOCUMENT_KIND_LABEL: Record<string, string> = {
  cost_invoice: 'рахунок на витрати',
  sales_invoice: 'рахунок продажу',
  receipt: 'чек',
  policy: 'поліс',
  contract: 'договір',
  protocol: 'акт приймання',
  bank_statement: 'банківська виписка',
  other: 'документ',
}

/** Tekst podpowiedzi (nazwa, opis, treść wiadomości) w postaci do porównań: małe litery, bez polskich znaków. */
export function ingestHint(texts: (string | null | undefined)[]): string {
  return normalizeSearchText(texts.filter(Boolean).join(' '))
}

/**
 * Rodzaj dokumentu w aplikacji na podstawie odczytu AI i podpowiedzi z nazwy / opisu / treści wiadomości
 * (podpowiedź już znormalizowana – `ingestHint`).
 */
export function documentTypeFor(a: Pick<DocumentAnalysis, 'kind' | 'companyRole'> | null, hint: string): string {
  // Słowa ukraińskie i rosyjskie bez \b (nie działa z cyrylicą); polskie zostają dla osób piszących po polsku
  if (/\bpolis|ubezpiecz|поліс|полис|страх/.test(hint)) return 'policy'
  // „licencja / koncesja / zezwolenie” w nazwie lub dopisku – o ile AI nie widzi faktury (faktura za licencję to koszt)
  if (
    /\blicencj|\bkoncesj|\bzezwoleni|ліценз|лиценз|концес|дозвіл на|разрешение на/.test(hint) &&
    a?.kind !== 'invoice' &&
    a?.kind !== 'receipt'
  )
    return 'license'
  if (/\bparagon|(^|[^\p{L}])чек(?!\p{L}{2})|квитанц/u.test(hint)) return 'receipt'
  if (/\bfaktur.*sprzedaz|\bsprzedaz|продаж/.test(hint)) return 'sales_invoice'
  // „wystaw fakturę / faktury na podstawie zdjęć” – to nasza sprzedaż (wcześniej samo „faktur” dawało koszt)
  if (
    /(^|[^\p{L}])(wystaw|вистав|выстав)/u.test(hint) &&
    a?.companyRole !== 'buyer' &&
    (!a?.kind || a.kind === 'invoice' || a.kind === 'other')
  )
    return 'sales_invoice'
  // „faktura” w dopisku nie mówi, czyja: gdy AI widzi naszą firmę jako sprzedawcę (np. „wystaw faktury z załączników”), to sprzedaż
  if (a?.kind === 'invoice' && a.companyRole === 'seller') return 'sales_invoice'
  // „protokół” w nazwie pliku / opisie: protokół wykonanych prac (z niego wystawia się fakturę), o ile AI nie widzi faktury
  if (/protok|протокол|(^|[^\p{L}])акт(?!\p{L}{3})/u.test(hint) && a?.kind !== 'invoice') return 'protocol'
  if (/\bkoszt|\bzakup|витрат|закуп|расход/.test(hint) && (!a?.kind || a.kind === 'invoice' || a.kind === 'other'))
    return 'cost_invoice'
  if (
    /\bfaktur|рахун|(^|[^\p{L}])сч[её]т(?!чик)|накладн/u.test(hint) &&
    (!a?.kind || a.kind === 'invoice' || a.kind === 'other')
  )
    return 'cost_invoice'
  switch (a?.kind) {
    case 'invoice':
      return a.companyRole === 'seller' ? 'sales_invoice' : 'cost_invoice'
    case 'receipt':
      return 'receipt'
    case 'policy':
      return 'policy'
    case 'license':
      return 'license'
    case 'contract':
      return 'contract'
    case 'protocol':
      return 'protocol'
    case 'bank':
      return 'bank_statement'
    default:
      return 'other'
  }
}

/**
 * „Faktura” bez wskazania strony (wybrana ręcznie w „Dodaj dokument”): AI mówi, czy firma kupuje, czy sprzedaje
 * → koszt (Zakupy) albo sprzedaż (szkic w Fakturach). Inne rodzaje bez zmian.
 */
export function invoiceSide(type: string, a: Pick<DocumentAnalysis, 'companyRole'> | null): string {
  if (type !== 'invoice' || !a) return type
  if (a.companyRole === 'buyer') return 'cost_invoice'
  if (a.companyRole === 'seller') return 'sales_invoice'
  return type
}

/**
 * Ścieżka pliku w magazynie: zawsze pod folderem firmy (`documents/<firma>/<rok>/<miesiąc>/…`), bo /api/files
 * sprawdza dostęp po tym folderze. Nazwa: kanał + czas, żeby dwa pliki o tej samej nazwie się nie nadpisały.
 */
export function documentStoragePath(o: {
  companyId: string
  source: IngestSource
  fileName?: string | null
  ext?: string
  index?: number
  now?: Date
}): string {
  const now = o.now ?? new Date()
  const y = now.getFullYear()
  const mo = String(now.getMonth() + 1).padStart(2, '0')
  const stamp = now.getTime()
  const name =
    o.source === 'upload'
      ? `${stamp}-${(o.fileName || 'plik').replace(/[^a-zA-Z0-9._-]/g, '_')}`
      : `${o.source}-${now.toISOString().slice(0, 10)}-${stamp}-${o.index ?? 0}.${o.ext || 'bin'}`
  return `documents/${o.companyId}/${y}/${mo}/${name}`
}

type AnalysisForRow = Pick<
  DocumentAnalysis,
  | 'verification'
  | 'note'
  | 'authority'
  | 'number'
  | 'date'
  | 'counterpartyNip'
  | 'counterparty'
  | 'amount'
  | 'currency'
  | 'confidence'
>

/**
 * Pola wiersza `documents` z odczytu AI (weryfikacja „dotyczy firmy”, urząd, numer, data, kontrahent, kwota).
 * Jedno miejsce mapowania odczytu na kolumny – kanał dokłada tylko swoje pola (nazwa, opis, źródło, plik).
 */
export function analysisColumns(a: AnalysisForRow | null) {
  return {
    verification_status: a?.verification ?? null,
    verification_note: a?.note ?? null,
    tax_authority: a?.authority ?? null,
    ai_invoice_number: a?.number ?? null,
    ai_issue_date: a?.date ?? null,
    ai_contractor_nip: a?.counterpartyNip ?? null,
    ai_contractor_name: a?.counterparty ?? null,
    ai_gross_amount: a?.amount ?? null,
    ai_currency: a?.currency ?? null,
    ai_confidence: a?.confidence ?? null,
  }
}
