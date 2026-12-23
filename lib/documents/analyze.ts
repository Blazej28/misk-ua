import { hasCompanyCodeLength, hasTaxIdLength } from '@/lib/country/ua/ids'
import { generateText } from '@/lib/ai/private'
import { recordAiTokens } from '@/lib/billing/usage'
import { z } from 'zod'
import { cleanNip, taxAuthorityFromText, type TaxAuthority } from '@/lib/taxes/classify'
import { isEncryptedPdf, pdfPlainText } from '@/lib/pdf/text'
import { maskPesel } from '@/lib/security/pii'
import type { SpotPayment } from '@/lib/invoicing/paid-on-spot-core'
import { LICENSE_TYPES, type LicenseData } from '@/lib/licenses/core'

/**
 * Odczyt dokumentu przez AI (Vercel AI Gateway) przy dodawaniu w „Moje dokumenty”:
 * czy dotyczy firmy (NIP / nazwa nabywcy, sprzedawcy, ubezpieczającego, adresata),
 * czy to dokument ZUS / urzędu, oraz podstawowe dane (kwota, data, kontrahent, numer).
 */

const MODEL = process.env.DOCUMENT_AI_MODEL || 'anthropic/claude-haiku-5.5'
const MAX_BYTES = 10 * 1024 * 1024
const MAX_PDF_PAGES = 5
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp']

const Result = z.object({
  kind: z.enum(['invoice', 'receipt', 'policy', 'contract', 'protocol', 'license', 'zus', 'tax', 'bank', 'payroll', 'other']).catch('other'),
  number: z.string().nullish(),
  date: z.string().nullish(),
  amount: z.number().nullish(),
  currency: z.string().nullish(),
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
      premium: z.number().nullish(),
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
  /** Identyfikatory stron z dokumentu (8–10 cyfr) – do sprawdzenia, czy dokument nie jest dla innej firmy tej osoby */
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

const prompt = (company: { name: string; nip: string | null }) => `Jesteś asystentem polskiego biura rachunkowego. Odczytaj załączony dokument.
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
 "reason": jedno krótkie zdanie po polsku, dlaczego tak oceniasz rolę firmy,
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
   "name": nazwa jak w tytule dokumentu (w języku dokumentu),
   "type": "transport" (licencja / zezwolenie na transport drogowy, wypis) | "software" (licencja na oprogramowanie, subskrypcja programu) | "concession" (koncesja) | "permit" (zezwolenie, pozwolenie, np. na alkohol, odpady) | "certificate" (certyfikat, uprawnienie, świadectwo kompetencji firmy) | "other",
   "number": numer licencji / koncesji / zezwolenia albo klucz licencji – bez danych osobowych, albo null,
   "issuer": wydawca (urząd, organ, producent programu) albo null,
   "valid_from", "valid_until": okres ważności "YYYY-MM-DD" (bezterminowa = null)
 }
}
Dokument z tytułem „Protokół” / „Акт виконаних робіт” / „Акт приймання” (odbioru, wykonanych prac, częściowy, końcowy) albo z tabelą wykonanych prac / robót (ilości, jednostki, stawki lub wartości) to "kind": "protocol" — także bez podpisów i bez numeru, nawet gdy jest w nim kwota do zapłaty. "invoice" tylko dla dokumentu z tytułem faktury i jej numerem.
Faktura lub rachunek za licencję (np. za program, subskrypcję) to "invoice", nie "license" – "license" tylko dla samej licencji, koncesji, zezwolenia lub certyfikatu.
Porównuj przede wszystkim NIP, potem nazwę. Paragon bez NIP nabywcy to "unclear". Nie zgaduj — brak danych to null.`

function parseJson(text: string): AiResult | null {
  const m = text.match(/\{[\s\S]*\}/)
  if (!m) return null
  try {
    const r = Result.safeParse(JSON.parse(m[0]))
    return r.success ? r.data : null
  } catch {
    return null
  }
}

async function firstPages(buf: Uint8Array): Promise<Uint8Array> {
  const { PDFDocument } = await import('pdf-lib')
  const src = await PDFDocument.load(buf, { ignoreEncryption: true })
  if (src.getPageCount() <= MAX_PDF_PAGES) return buf
  const out = await PDFDocument.create()
  const pages = await out.copyPages(src, Array.from({ length: MAX_PDF_PAGES }, (_, i) => i))
  pages.forEach(p => out.addPage(p))
  return out.save()
}

const str = (s: string | null | undefined, max = 300) => {
  const v = (s ?? '').replace(/\s+/g, ' ').trim().slice(0, max)
  return v || null
}
const isoDate = (s: string | null | undefined) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) ? s : null)

/** Ocena: dokument dotyczy firmy tylko wtedy, gdy jest to oczywiste (zgodny NIP albo pewna ocena bez sprzecznego NIP). */
/** Identyfikator strony: same cyfry, 8–10 (SK: IČO / DIČ / IČ DPH bez „SK”; UA: ЄДРПОУ / РНОКПП). */
const partyId = (s: string | null | undefined) => {
  const d = String(s ?? '').replace(/\D/g, '')
  return d.length >= 8 && d.length <= 10 ? d : null
}

export function decide(ai: AiResult, companyNip: string | null): Pick<DocumentAnalysis, 'verification' | 'note'> {
  const nip = cleanNip(companyNip)
  const nips = [ai.buyer_nip, ai.seller_nip, ai.other_party_nip].map(cleanNip).filter(n => hasTaxIdLength(n))
  if (hasCompanyCodeLength(nip) && nips.includes(nip)) return { verification: 'ok', note: 'NIP firmy jest na dokumencie' }
  const buyer = cleanNip(ai.buyer_nip)
  // NIP firmy nie występuje, a nabywcą jest ktoś inny
  if (hasCompanyCodeLength(nip) && hasCompanyCodeLength(buyer)) {
    return { verification: 'to_verify', note: `Na dokumencie jest NIP nabywcy ${buyer}, inny niż NIP firmy` }
  }
  if (ai.company_role === 'none') return { verification: 'to_verify', note: ai.reason ? `Wygląda na dokument innego podmiotu: ${str(ai.reason, 200)}` : 'Wygląda na dokument innego podmiotu' }
  if (ai.company_role !== 'unclear' && ai.confidence >= 0.85) return { verification: 'ok', note: str(ai.reason, 300) ?? 'Dokument dotyczy firmy' }
  if (ai.kind === 'receipt') return { verification: 'to_verify', note: 'Paragon bez NIP firmy — potwierdź, że to wydatek firmy' }
  return { verification: 'to_verify', note: str(ai.reason, 300) ?? 'Nie widać, czy dokument dotyczy tej firmy' }
}

/** Notatki po nieudanym odczycie AI (chwilowy błąd albo ucięta odpowiedź) – wtedy próbujemy jeszcze raz. */
export const AI_READ_FAILED = ['Nie udało się odczytać dokumentu — sprawdź, czy dotyczy firmy', 'Nie udało się automatycznie sprawdzić dokumentu — sprawdź, czy dotyczy firmy']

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
  const { bytes, mime } = opts.file
  const isPdf = mime === 'application/pdf'
  if (!isPdf && !IMAGE_TYPES.includes(mime)) return fallback('Tego rodzaju pliku nie odczytujemy automatycznie — sprawdź, czy dotyczy firmy')
  // Duży PDF (do 50 MB) czytamy z pierwszych stron, więc limit dotyczy tylko zdjęć
  if (bytes.length > MAX_BYTES && !isPdf) return fallback('Plik jest za duży do automatycznego sprawdzenia — sprawdź, czy dotyczy firmy')

  try {
    // PDF zabezpieczony przed edycją (np. z banku): AI widzi w nim puste strony, więc dostaje odszyfrowany tekst
    let plain = isPdf && isEncryptedPdf(bytes) ? await pdfPlainText(bytes, MAX_PDF_PAGES) : null
    if (isPdf && isEncryptedPdf(bytes) && !plain) return fallback('PDF jest zabezpieczony i nie ma tekstu do odczytu — sprawdź, czy dotyczy firmy')
    let data = plain ? null : isPdf ? await firstPages(bytes) : bytes
    // Pierwsze strony dużego PDF nadal za duże (ciężki skan): AI czyta warstwę tekstową, a gdy jej nie ma – sprawdzenie ręczne
    if (data && data.length > MAX_BYTES) {
      const t = isPdf ? await pdfPlainText(bytes, MAX_PDF_PAGES).catch(() => null) : null
      if (!t || t.trim().length <= 80) return fallback('Plik jest za duży do automatycznego sprawdzenia — sprawdź, czy dotyczy firmy')
      plain = t
      data = null
    }
    const { text, usage } = await generateText({
      model: MODEL,
      abortSignal: AbortSignal.timeout(45_000),
      maxOutputTokens: 2_500,
      messages: [
        {
          role: 'user',
          content: plain
            ? [{ type: 'text', text: `${prompt(opts.company)}\n\nTekst dokumentu:\n\n${maskPesel(plain.slice(0, 60_000))}` }]
            : [
                isPdf ? { type: 'file', data: data!, mediaType: 'application/pdf' } : { type: 'image', image: data!, mediaType: mime },
                { type: 'text', text: prompt(opts.company) },
              ],
        },
      ],
    })
    await recordAiTokens({ companyId: opts.companyId, source: 'documents', model: MODEL, usage })
    const ai = parseJson(text)
    if (!ai) return fallback('Nie udało się odczytać dokumentu — sprawdź, czy dotyczy firmy')
    const { verification, note } = decide(ai, opts.company.nip)
    // Kontrahent = druga strona (dla zakupu sprzedawca, dla sprzedaży nabywca)
    const counterparty =
      ai.company_role === 'seller' ? str(ai.buyer_name) : str(ai.seller_name) ?? str(ai.other_party_name)
    const counterpartyNip = cleanNip(ai.company_role === 'seller' ? ai.buyer_nip : ai.seller_nip)
    const authority: TaxAuthority | null =
      ai.authority ?? (ai.kind === 'zus' ? 'zus' : ai.kind === 'tax' ? 'us' : null) ?? fromText ?? taxAuthorityFromText(ai.seller_name)
    const amount = typeof ai.amount === 'number' && Number.isFinite(ai.amount) && Math.abs(ai.amount) < 1e12 ? Math.round(ai.amount * 100) / 100 : null
    const currency = ai.currency && /^[A-Z]{3}$/.test(ai.currency.toUpperCase()) ? ai.currency.toUpperCase() : null
    return {
      verification,
      note,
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
              typeof ai.policy.premium === 'number' && Number.isFinite(ai.policy.premium) && ai.policy.premium >= 0 && ai.policy.premium < 1e10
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
    return fallback('Nie udało się automatycznie sprawdzić dokumentu — sprawdź, czy dotyczy firmy')
  }
}
