import { hasCompanyCodeLength, hasTaxIdLength } from '@/lib/country/ua/ids'
import { generateText } from '@/lib/ai/private'
import { recordAiTokens } from '@/lib/billing/usage'
import { aiBudgetExceededLimit, aiBudgetText } from '@/lib/ai/budget'
import { z } from 'zod'
import { cleanNip, taxAuthorityFromText, type TaxAuthority } from '@/lib/taxes/classify'
import { isEncryptedPdf, pdfPlainText } from '@/lib/pdf/text'
import { maskPesel } from '@/lib/security/pii'
import type { SpotPayment } from '@/lib/invoicing/paid-on-spot-core'
import { contentMime, xmlInvoiceText } from '@/lib/files/mime'
import { parseAmount } from './photo-purchase-core'
import { LICENSE_TYPES, type LicenseData } from '@/lib/licenses/core'
import { AI_MODELS } from '@/lib/ai/models'
import { limitPdfPages, pagesPrompt, withPagesNote } from '@/lib/pdf/limit-pages'

/**
 * Odczyt dokumentu przez AI (Vercel AI Gateway) przy dodawaniu w „Moje dokumenty”:
 * czy dotyczy firmy (NIP / nazwa nabywcy, sprzedawcy, ubezpieczającego, adresata),
 * czy to dokument ZUS / urzędu, oraz podstawowe dane (kwota, data, kontrahent, numer).
 */

const MODEL = process.env.DOCUMENT_AI_MODEL || AI_MODELS.fast
const MAX_BYTES = 10 * 1024 * 1024
const MAX_PDF_PAGES = 5
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp']
/** Formaty czytane przez AI: PDF, zdjęcia i e-faktury XML (UBL / Peppol, XRechnung, ZUGFeRD, FatturaPA) */
const READABLE = ['application/pdf', ...IMAGE_TYPES, 'application/xml']
/** Kwota w każdym zapisie („1.234,56 €”, „$1,234.56”); nieczytelna = null, a nie błąd całego odczytu */
const amountField = z.preprocess(parseAmount, z.number().finite()).nullish().catch(null)

const Result = z.object({
  kind: z
    .enum(['invoice', 'receipt', 'policy', 'contract', 'protocol', 'license', 'zus', 'tax', 'bank', 'payroll', 'other'])
    .catch('other'),
  number: z.string().nullish(),
  date: z.string().nullish(),
  amount: amountField,
  currency: z.string().nullish().catch(null),
  seller_name: z.string().nullish(),
  seller_nip: z.string().nullish(),
  buyer_name: z.string().nullish(),
  buyer_nip: z.string().nullish(),
  other_party_name: z.string().nullish(),
  other_party_nip: z.string().nullish(),
  authority: z.enum(['zus', 'us']).nullish().catch(null),
  company_role: z.enum(['buyer', 'seller', 'policyholder', 'addressee', 'none', 'unclear']).catch('unclear'),
  confidence: z.number().min(0).max(1).catch(0),
  reason: z.string().nullish(),
  paid: z.boolean().nullish().catch(null),
  payment_method: z.enum(['cash', 'card', 'mobile', 'transfer', 'other']).nullish().catch(null),
  paid_date: z.string().nullish(),
  lease_doc: z.enum(['contract', 'schedule', 'annex', 'other']).nullish().catch(null),
  policy: z
    .object({
      number: z.string().nullish(),
      insurer: z.string().nullish(),
      type: z.enum(['oc_auto', 'ac_auto', 'oc_firm', 'life', 'property', 'health', 'other']).catch('other'),
      start_date: z.string().nullish(),
      end_date: z.string().nullish(),
      premium: amountField,
      frequency: z.enum(['monthly', 'quarterly', 'annual', 'one_time']).catch('annual'),
      insured_object: z.string().nullish(),
      relation: z.enum(['new', 'renewal', 'annex']).catch('new'),
      base_number: z.string().nullish(),
      sum_insured: z.string().nullish(),
    })
    .nullish()
    .catch(null),
  license: z
    .object({
      name: z.string().nullish(),
      type: z.enum(LICENSE_TYPES).catch('other'),
      number: z.string().nullish(),
      issuer: z.string().nullish(),
      valid_from: z.string().nullish(),
      valid_until: z.string().nullish(),
    })
    .nullish()
    .catch(null),
})
type AiResult = z.infer<typeof Result>

export interface DocumentAnalysis {
  verification: 'ok' | 'to_verify'
  /** Rodzaj dokumentu wg AI (null, gdy nie odczytano) */
  kind?: AiResult['kind'] | null
  /** Rola firmy w dokumencie wg AI (kupujący = koszt, sprzedawca = sprzedaż) */
  companyRole?: AiResult['company_role'] | null
  note: string
  authority: TaxAuthority | null
  amount: number | null
  currency: string | null
  date: string | null
  counterparty: string | null
  counterpartyNip: string | null
  /** NIP-y stron z dokumentu (10 cyfr) – do sprawdzenia, czy dokument nie jest dla innej firmy tej osoby */
  partyNips?: { buyer: string | null; seller: string | null; other: string | null }
  number: string | null
  confidence: number | null
  policy: PolicyData | null
  /** Dane licencji / koncesji / zezwolenia (do zakładki Licencje); null = to nie licencja */
  license?: LicenseData | null
  /** Zapłacono na miejscu (gotówka / karta / BLIK) wg dokumentu — tylko dokumenty kosztowe */
  payment?: SpotPayment | null
  /** Dokument umowy leasingu (umowa, harmonogram, aneks…) — trafia do „Leasingi”; null = nie dotyczy */
  leaseDoc?: 'contract' | 'schedule' | 'annex' | 'other' | null
}

/** Dane polisy odczytane z dokumentu (do „Moje polisy”). */
export interface PolicyData {
  number: string | null
  insurer: string | null
  type: 'oc_auto' | 'ac_auto' | 'oc_firm' | 'life' | 'property' | 'health' | 'other'
  startDate: string | null
  endDate: string | null
  premium: number | null
  frequency: 'monthly' | 'quarterly' | 'annual' | 'one_time'
  insuredObject: string | null
  /** new = nowa polisa, renewal = kontynuacja (nowy okres), annex = aneks / rozszerzenie istniejącej polisy */
  relation: 'new' | 'renewal' | 'annex'
  /** Numer polisy, której dotyczy aneks / kontynuacja, jeśli inny niż własny. */
  baseNumber: string | null
  sumInsured: string | null
}

const prompt = (company: {
  name: string
  nip: string | null
}) => `Jesteś asystentem polskiego biura rachunkowego. Odczytaj załączony dokument.
Firma klienta: "${company.name}"${company.nip ? `, NIP ${company.nip}` : ' (NIP nieznany)'}.

Odpowiedz WYŁĄCZNIE jednym obiektem JSON (bez komentarzy, bez \`\`\`):
{
 "kind": "invoice" | "receipt" | "policy" | "contract" | "license" (licencja, koncesja, zezwolenie, wypis z licencji, certyfikat lub uprawnienie wydane firmie, licencja na oprogramowanie – dokument potwierdzający prawo firmy do prowadzenia działalności lub używania czegoś, zwykle z numerem i okresem ważności; po słowacku „licencia”, „koncesia”, „povolenie”, „oprávnenie”, po ukraińsku „ліцензія”, „дозвіл”) | "protocol" (protokół odbioru robót, protokół wykonanych prac / usług, protokół częściowy lub końcowy, protokół zdawczo-odbiorczy, przerób, obmiar, zestawienie lub wykaz wykonanych prac, kosztorys powykonawczy (ukraiński: „акт виконаних робіт”, „акт приймання-передачі”, „акт наданих послуг”, „довідка про вартість робіт”) – wszystko, co opisuje wykonane prace do zafakturowania) | "zus" | "tax" | "bank" | "payroll" (lista płac, lista wynagrodzeń, lista rachunków, rachunek do umowy zlecenia lub o dzieło, pasek / odcinek wypłaty – z nazwiskami i kwotami brutto/netto) | "other",
 "number": numer dokumentu albo null,
 "date": data wystawienia "YYYY-MM-DD" albo null,
 "amount": kwota brutto do zapłaty (liczba, kropka dziesiętna) albo null,
 "currency": "UAH" | "EUR" | ... albo null,
 "seller_name", "seller_nip": sprzedawca / wystawca (dla ZUS i urzędu: ten urząd),
 "buyer_name", "buyer_nip": nabywca / płatnik,
 "other_party_name", "other_party_nip": ubezpieczający, adresat pisma albo strona umowy, jeśli inne niż wyżej,
 "authority": "zus" gdy dokument pochodzi z ZUS / dotyczy składek ZUS, "us" gdy z urzędu skarbowego, celno-skarbowego, gminy w sprawie podatku albo dotyczy podatku (PIT, CIT, VAT, PCC…); inaczej null,
 "company_role": rola firmy klienta w dokumencie: "buyer" | "seller" | "policyholder" | "addressee" | "none" (dokument dotyczy innego podmiotu) | "unclear" (nie da się stwierdzić),
 "confidence": pewność oceny company_role od 0 do 1,
 "reason": jedno krótkie zdanie po ukraińsku, dlaczego tak oceniasz rolę firmy,
 "paid": true gdy dokument mówi, że już zapłacono (np. „zapłacono”, „zapłacono gotówką/kartą”, paragon fiskalny), false gdy jest do zapłaty (termin płatności, przelew), null gdy nie wiadomo,
 "payment_method": "cash" (gotówka) | "card" (karta płatnicza, terminal) | "mobile" (BLIK, płatność telefonem) | "transfer" (przelew) | "other" | null,
 "paid_date": data zapłaty "YYYY-MM-DD" albo null,
 "lease_doc": TYLKO gdy dokument dotyczy umowy leasingu (inaczej null): "contract" (umowa leasingu, wniosek / oferta leasingowa podpisana), "schedule" (harmonogram opłat leasingowych), "annex" (aneks do umowy leasingu, cesja, zmiana harmonogramu), "other" (OWU leasingu, protokół odbioru przedmiotu leasingu, wezwanie od leasingodawcy, zgoda na wykup). Zwykła miesięczna faktura za ratę leasingu to null,
 "policy": TYLKO dla polisy, aneksu lub certyfikatu ubezpieczenia (inaczej null): {
   "number": numer polisy,
   "insurer": nazwa ubezpieczyciela,
   "type": "oc_auto" (OC komunikacyjne) | "ac_auto" (AC) | "oc_firm" (OC działalności / zawodowe) | "life" | "property" (mienie) | "health" | "other",
   "start_date", "end_date": okres ochrony "YYYY-MM-DD",
   "premium": składka łączna w okresie (liczba),
   "frequency": "annual" | "quarterly" | "monthly" | "one_time",
   "insured_object": przedmiot ubezpieczenia (np. pojazd z nr rej., zakres OC) albo null,
   "relation": "new" (nowa polisa) | "renewal" (kontynuacja / wznowienie na kolejny okres) | "annex" (aneks, rozszerzenie, zmiana sumy lub zakresu istniejącej polisy),
   "base_number": numer polisy kontynuowanej lub zmienianej aneksem, jeśli dokument go podaje i jest inny niż "number", albo null,
   "sum_insured": suma ubezpieczenia jako tekst (np. "2 000 000 PLN") albo null
 },
 "license": TYLKO dla "kind": "license" (inaczej null): {
   "name": nazwa jak w tytule dokumentu (np. „Licencja na wykonywanie transportu drogowego rzeczy”, „Koncesja na obrót paliwami”, „Microsoft 365 Business Standard”),
   "type": "transport" (licencja / zezwolenie na transport drogowy, wypis) | "software" (licencja na oprogramowanie, subskrypcja programu) | "concession" (koncesja) | "permit" (zezwolenie, pozwolenie, np. na alkohol, odpady) | "certificate" (certyfikat, uprawnienie, świadectwo kompetencji firmy) | "other",
   "number": numer licencji / koncesji / zezwolenia albo klucz licencji – bez danych osobowych, albo null,
   "issuer": wydawca (urząd, organ, producent programu) albo null,
   "valid_from", "valid_until": okres ważności "YYYY-MM-DD" (bezterminowa = null)
 }
}
Dokument z tytułem „Protokół” / „Акт виконаних робіт” / „Акт приймання” (odbioru, wykonanych prac, częściowy, końcowy) albo z tabelą wykonanych prac / robót (ilości, jednostki, stawki lub wartości) to "kind": "protocol" — także bez podpisów i bez numeru, nawet gdy jest w nim kwota do zapłaty. "invoice" tylko dla dokumentu z tytułem faktury i jej numerem.
Faktura lub rachunek za licencję (np. za program, subskrypcję) to "invoice", nie "license" – "license" tylko dla samej licencji, koncesji, zezwolenia lub certyfikatu.
Porównuj przede wszystkim NIP, potem nazwę. Paragon bez NIP nabywcy to "unclear". Nie zgaduj — brak danych to null.`

export function parseJson(text: string): AiResult | null {
  const m = text.match(/\{[\s\S]*\}/)
  if (!m) return null
  try {
    const r = Result.safeParse(JSON.parse(m[0]))
    return r.success ? r.data : null
  } catch {
    return null
  }
}

const str = (s: string | null | undefined, max = 300) => {
  const v = (s ?? '').replace(/\s+/g, ' ').trim().slice(0, max)
  return v || null
}
const isoDate = (s: string | null | undefined) =>
  s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) ? s : null

/** Ocena: dokument dotyczy firmy tylko wtedy, gdy jest to oczywiste (zgodny NIP albo pewna ocena bez sprzecznego NIP). */
/**
 * Polski NIP z pola dokumentu: „PL 527-200-00-00” → „5272000000”. Numer VAT innego kraju (DE…, SK…, CZ…)
 * to nie NIP, nawet gdy ma 10 cyfr (np. słowacki IČ DPH) – zwraca pusty tekst.
 */
export function polishNip(s: string | null | undefined): string {
  const t = (s ?? '').toUpperCase().replace(/[\s.\-/]/g, '')
  if (/^[A-Z]{2}/.test(t) && !t.startsWith('UA')) return ''
  return cleanNip(t)
}

const nip10 = (s: string | null | undefined) => {
  const n = polishNip(s)
  return hasTaxIdLength(n) ? n : null
}

/** Czy nazwa strony z dokumentu zawiera nazwę firmy (bez formy prawnej, wielkości liter i znaków). */
function nameMatches(party: string | null | undefined, company: string | null | undefined): boolean {
  const norm = (v: string) =>
    v
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/ł/g, 'l')
      .replace(/\b(sp|z|o|oo|spolka|spolka z ograniczona odpowiedzialnoscia|s\.?a|sa|sk|spk|sj|ska|p\.?s\.?a)\b/g, ' ')
      .replace(/[^a-z0-9]+/g, '')
  const a = norm(String(party ?? ''))
  const b = norm(String(company ?? ''))
  if (b.length < 3 || !a) return false
  if (a === b) return true
  // krótki fragment („A”) nie jest dowodem, że to nazwa firmy
  if (a.length < 4) return false
  return a.includes(b) || b.includes(a)
}
/** Ocena: dokument dotyczy firmy tylko wtedy, gdy jest to oczywiste (zgodny NIP albo pewna ocena bez sprzecznego NIP). */
/** Identyfikator strony: same cyfry, 8–10 (SK: IČO / DIČ / IČ DPH bez „SK”; UA: ЄДРПОУ / РНОКПП). */
const partyId = (s: string | null | undefined) => {
  const d = String(s ?? '').replace(/\D/g, '')
  return d.length >= 8 && d.length <= 10 ? d : null
}

export function decide(
  ai: AiResult,
  companyNip: string | null,
  companyName?: string | null,
): Pick<DocumentAnalysis, 'verification' | 'note'> {
  const nip = cleanNip(companyNip)
  const nips = [ai.buyer_nip, ai.seller_nip, ai.other_party_nip].map(polishNip).filter(n => hasTaxIdLength(n))
  if (hasCompanyCodeLength(nip) && nips.includes(nip)) return { verification: 'ok', note: 'Код компанії є в документі' }
  const buyer = polishNip(ai.buyer_nip)
  // NIP firmy nie występuje, a nabywcą jest ktoś inny
  if (hasCompanyCodeLength(nip) && hasCompanyCodeLength(buyer)) {
    return { verification: 'to_verify', note: `У документі код покупця ${buyer}, відмінний від коду компанії` }
  }
  if (ai.company_role === 'none')
    return {
      verification: 'to_verify',
      note: ai.reason
        ? `Схоже на документ іншого суб’єкта: ${str(ai.reason, 200)}`
        : 'Схоже на документ іншого суб’єкта',
    }
  // samo słowo modelu nie wystarczy, gdy dokument pokazuje inną firmę po stronie firmy
  if (ai.company_role === 'seller' || ai.company_role === 'buyer') {
    const side = ai.company_role === 'seller' ? ai.seller_nip : ai.buyer_nip
    const sideNip = polishNip(side)
    if (hasCompanyCodeLength(nip) && hasCompanyCodeLength(sideNip) && sideNip !== nip) {
      const who = ai.company_role === 'seller' ? 'продавця' : 'покупця'
      return { verification: 'to_verify', note: `У документі код ${who} ${sideNip}, відмінний від коду компанії` }
    }
    // Faktura bez NIP firmy i bez jej nazwy po stronie firmy: nie zatwierdzamy na samo słowo modelu.
    // zagraniczny numer VAT (DE…, SK…) to nie NIP firmy – wtedy też potrzebna jej nazwa.
    if (
      ai.kind === 'invoice' &&
      !hasTaxIdLength(sideNip) &&
      !nameMatches(ai.company_role === 'seller' ? ai.seller_name : ai.buyer_name, companyName)
    )
      return {
        verification: 'to_verify',
        note: String(side ?? '').trim()
          ? `У рахунку є номер ${str(side, 40)}, а не код чи назва компанії — перевірте, чи стосується він компанії`
          : 'У рахунку не видно коду чи назви компанії — перевірте, чи стосується він компанії',
      }
  } else if (
    // faktura z inną rolą („addressee”, „policyholder”) też wymaga NIP albo nazwy firmy
    ai.kind === 'invoice' &&
    ai.company_role !== 'unclear' &&
    !nameMatches(ai.buyer_name, companyName) &&
    !nameMatches(ai.seller_name, companyName)
  ) {
    return {
      verification: 'to_verify',
      note: 'У рахунку не видно коду чи назви компанії — перевірте, чи стосується він компанії',
    }
  }
  if (ai.company_role !== 'unclear' && ai.confidence >= 0.85)
    return { verification: 'ok', note: str(ai.reason, 300) ?? 'Документ стосується компанії' }
  if (ai.kind === 'receipt')
    return { verification: 'to_verify', note: 'Чек без коду компанії — підтвердьте, що це витрата компанії' }
  return { verification: 'to_verify', note: str(ai.reason, 300) ?? 'Не видно, чи документ стосується цієї компанії' }
}

/** Notatki po nieudanym odczycie AI (chwilowy błąd albo ucięta odpowiedź) – wtedy próbujemy jeszcze raz. */
export const AI_READ_FAILED = [
  'Не вдалося прочитати документ — перевірте, чи стосується він компанії',
  'Не вдалося автоматично перевірити документ — перевірте, чи стосується він компанії',
]

type AnalyzeOpts = Parameters<typeof analyzeOnce>[0]

/** Odczytuje plik i ocenia go. Nigdy nie rzuca: przy błędzie zwraca „do weryfikacji”. Nieudany odczyt AI powtarza raz. */
export async function analyzeDocument(opts: AnalyzeOpts): Promise<DocumentAnalysis> {
  const first = await analyzeOnce(opts)
  if (!AI_READ_FAILED.includes(first.note)) return first
  return analyzeOnce(opts)
}

async function analyzeOnce(opts: {
  file: { bytes: Uint8Array; mime: string; name: string }
  company: { name: string; nip: string | null }
  hint?: (string | null | undefined)[]
  /** Firma, której liczymy zużycie tokenów AI */
  companyId?: string | null
  /** Kto wysłał plik (id konta albo „worker:<id>” pracownika z budowy) – do raportu kosztów wg osób */
  userId?: string | null
  /** Gotowa warstwa tekstowa PDF (np. faktura wycięta z pliku zbiorczego): AI czyta tekst zamiast pliku */
  text?: string | null
}): Promise<DocumentAnalysis> {
  const fromText = taxAuthorityFromText(opts.file.name, ...(opts.hint ?? []))
  const fallback = (note: string): DocumentAnalysis => ({
    verification: 'to_verify',
    note,
    authority: fromText,
    amount: null,
    currency: null,
    date: null,
    counterparty: null,
    counterpartyNip: null,
    number: null,
    confidence: null,
    policy: null,
  })
  const { bytes } = opts.file
  // Typ z zawartości: faktury z portali i maili mają często ogólny typ („application/octet-stream”) albo nazwę bez rozszerzenia
  const mime = contentMime(opts.file.mime, bytes, READABLE)
  const isPdf = mime === 'application/pdf'
  const isXml = mime === 'application/xml'
  if (mime === 'image/heic')
    return fallback('Фото у форматі HEIC (iPhone) — збережіть його як JPG, щоб AI міг його прочитати')
  if (!READABLE.includes(mime))
    return fallback('Файли цього типу не читаємо автоматично — перевірте, чи стосується він компанії')
  // Duży PDF (do 50 MB) czytamy z pierwszych stron, więc limit dotyczy tylko zdjęć i innych plików
  if (bytes.length > MAX_BYTES && !isPdf)
    return fallback('Файл завеликий для автоматичної перевірки — перевірте, чи стосується він компанії')

  try {
    // PDF zabezpieczony przed edycją (np. z banku): AI widzi w nim puste strony, więc dostaje odszyfrowany tekst
    let plain =
      opts.text && opts.text.trim().length > 80
        ? opts.text
        : isXml
          ? xmlInvoiceText(bytes)
          : isPdf && isEncryptedPdf(bytes)
            ? await pdfPlainText(bytes, MAX_PDF_PAGES)
            : null
    if (isXml && !plain?.trim()) return fallback('Порожній файл XML — перевірте, чи стосується він компанії')
    if (isPdf && isEncryptedPdf(bytes) && !plain)
      return fallback('PDF захищений і не має тексту для читання — перевірте, чи стосується він компанії')
    const cut = !plain && isPdf ? await limitPdfPages(bytes, MAX_PDF_PAGES) : null
    let data = plain ? null : (cut?.bytes ?? bytes)
    // Pierwsze strony dużego PDF nadal za duże (ciężki skan): AI czyta warstwę tekstową, a gdy jej nie ma – sprawdzenie ręczne
    if (data && data.length > MAX_BYTES) {
      const t = isPdf ? await pdfPlainText(bytes, MAX_PDF_PAGES).catch(() => null) : null
      if (!t || t.trim().length <= 80)
        return fallback('Файл завеликий для автоматичної перевірки — перевірте, чи стосується він компанії')
      plain = t
      data = null
    }
    // Dzienny limit AI firmy (i globalny MiSK): dokument zostaje „do weryfikacji” bez wywołania modelu
    const budgetLimit = await aiBudgetExceededLimit(opts.companyId)
    if (budgetLimit) return fallback(aiBudgetText(budgetLimit))
    const { text, usage } = await generateText({
      model: MODEL,
      abortSignal: AbortSignal.timeout(45_000),
      maxOutputTokens: 2_500,
      messages: [
        {
          role: 'user',
          content: plain
            ? [
                {
                  type: 'text',
                  text: `${prompt(opts.company)}\n\nTekst dokumentu:\n\n${maskPesel(plain.slice(0, 60_000))}`,
                },
              ]
            : [
                isPdf
                  ? { type: 'file', data: data!, mediaType: 'application/pdf' }
                  : { type: 'image', image: data!, mediaType: mime },
                { type: 'text', text: prompt(opts.company) + pagesPrompt(cut) },
              ],
        },
      ],
    })
    const ai = parseJson(text)
    // Zdjęcie, które nie jest dokumentem (np. z budowy), liczymy w kosztach osobno od dokumentów
    const isPhoto = !isPdf && mime.startsWith('image/') && ai?.kind === 'other'
    await recordAiTokens({
      companyId: opts.companyId,
      userId: opts.userId,
      source: isPhoto ? 'photos' : 'documents',
      model: MODEL,
      usage,
    })
    if (!ai) return fallback('Не вдалося прочитати документ — перевірте, чи стосується він компанії')
    const { verification, note } = decide(ai, opts.company.nip, opts.company.name)
    // Kontrahent = druga strona (dla zakupu sprzedawca, dla sprzedaży nabywca)
    const counterparty =
      ai.company_role === 'seller' ? str(ai.buyer_name) : (str(ai.seller_name) ?? str(ai.other_party_name))
    const counterpartyNip = polishNip(ai.company_role === 'seller' ? ai.buyer_nip : ai.seller_nip)
    const authority: TaxAuthority | null =
      ai.authority ??
      (ai.kind === 'zus' ? 'zus' : ai.kind === 'tax' ? 'us' : null) ??
      fromText ??
      taxAuthorityFromText(ai.seller_name)
    const amount =
      typeof ai.amount === 'number' && Number.isFinite(ai.amount) && Math.abs(ai.amount) < 1e12
        ? Math.round(ai.amount * 100) / 100
        : null
    const currency = ai.currency && /^[A-Z]{3}$/.test(ai.currency.toUpperCase()) ? ai.currency.toUpperCase() : null
    return {
      verification,
      note: withPagesNote(cut, note) ?? '',
      kind: ai.kind,
      companyRole: ai.company_role,
      authority,
      amount,
      currency,
      date: isoDate(ai.date),
      counterparty,
      counterpartyNip: hasTaxIdLength(counterpartyNip) ? counterpartyNip : null,
      partyNips: { buyer: partyId(ai.buyer_nip), seller: partyId(ai.seller_nip), other: partyId(ai.other_party_nip) },
      number: str(ai.number, 100),
      confidence: ai.confidence,
      leaseDoc: ai.lease_doc ?? null,
      payment:
        (ai.kind === 'invoice' || ai.kind === 'receipt') &&
        ai.company_role !== 'seller' &&
        ai.paid !== false &&
        (ai.paid === true || ai.kind === 'receipt') &&
        (ai.payment_method === 'cash' || ai.payment_method === 'card' || ai.payment_method === 'mobile')
          ? { method: ai.payment_method, date: isoDate(ai.paid_date) ?? isoDate(ai.date) }
          : null,
      policy: ai.policy
        ? {
            number: str(ai.policy.number, 100),
            insurer: str(ai.policy.insurer, 200),
            type: ai.policy.type,
            startDate: isoDate(ai.policy.start_date),
            endDate: isoDate(ai.policy.end_date),
            premium:
              typeof ai.policy.premium === 'number' &&
              Number.isFinite(ai.policy.premium) &&
              ai.policy.premium >= 0 &&
              ai.policy.premium < 1e10
                ? Math.round(ai.policy.premium * 100) / 100
                : null,
            frequency: ai.policy.frequency,
            insuredObject: str(ai.policy.insured_object, 300),
            relation: ai.policy.relation,
            baseNumber: str(ai.policy.base_number, 100),
            sumInsured: str(ai.policy.sum_insured, 100),
          }
        : null,
      license:
        ai.kind === 'license' && ai.license
          ? {
              name: str(ai.license.name, 200),
              type: ai.license.type,
              number: str(ai.license.number, 100),
              issuer: str(ai.license.issuer, 200),
              validFrom: isoDate(ai.license.valid_from),
              validUntil: isoDate(ai.license.valid_until),
            }
          : null,
    }
  } catch (e) {
    console.error('[documents/analyze] AI error', e instanceof Error ? e.message : e)
    return fallback('Не вдалося автоматично перевірити документ — перевірте, чи стосується він компанії')
  }
}
