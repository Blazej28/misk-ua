import { generateText } from 'ai'
import { z } from 'zod'
import { cleanNip, taxAuthorityFromText, type TaxAuthority } from '@/lib/taxes/classify'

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
  kind: z.enum(['invoice', 'receipt', 'policy', 'contract', 'zus', 'tax', 'bank', 'other']).catch('other'),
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
})
type AiResult = z.infer<typeof Result>

export interface DocumentAnalysis {
  verification: 'ok' | 'to_verify'
  note: string
  authority: TaxAuthority | null
  amount: number | null
  currency: string | null
  date: string | null
  counterparty: string | null
  counterpartyNip: string | null
  number: string | null
  confidence: number | null
}

const prompt = (company: { name: string; nip: string | null }) => `Jesteś asystentem polskiego biura rachunkowego. Odczytaj załączony dokument.
Firma klienta: "${company.name}"${company.nip ? `, NIP ${company.nip}` : ' (NIP nieznany)'}.

Odpowiedz WYŁĄCZNIE jednym obiektem JSON (bez komentarzy, bez \`\`\`):
{
 "kind": "invoice" | "receipt" | "policy" | "contract" | "zus" | "tax" | "bank" | "other",
 "number": numer dokumentu albo null,
 "date": data wystawienia "YYYY-MM-DD" albo null,
 "amount": kwota brutto do zapłaty (liczba, kropka dziesiętna) albo null,
 "currency": "PLN" | "EUR" | ... albo null,
 "seller_name", "seller_nip": sprzedawca / wystawca (dla ZUS i urzędu: ten urząd),
 "buyer_name", "buyer_nip": nabywca / płatnik,
 "other_party_name", "other_party_nip": ubezpieczający, adresat pisma albo strona umowy, jeśli inne niż wyżej,
 "authority": "zus" gdy dokument pochodzi z ZUS / dotyczy składek ZUS, "us" gdy z urzędu skarbowego, celno-skarbowego, gminy w sprawie podatku albo dotyczy podatku (PIT, CIT, VAT, PCC…); inaczej null,
 "company_role": rola firmy klienta w dokumencie: "buyer" | "seller" | "policyholder" | "addressee" | "none" (dokument dotyczy innego podmiotu) | "unclear" (nie da się stwierdzić),
 "confidence": pewność oceny company_role od 0 do 1,
 "reason": jedno krótkie zdanie po polsku, dlaczego tak oceniasz rolę firmy
}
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
export function decide(ai: AiResult, companyNip: string | null): Pick<DocumentAnalysis, 'verification' | 'note'> {
  const nip = cleanNip(companyNip)
  const nips = [ai.buyer_nip, ai.seller_nip, ai.other_party_nip].map(cleanNip).filter(n => n.length === 10)
  if (nip.length === 10 && nips.includes(nip)) return { verification: 'ok', note: 'NIP firmy jest na dokumencie' }
  const buyer = cleanNip(ai.buyer_nip)
  // NIP firmy nie występuje, a nabywcą jest ktoś inny
  if (nip.length === 10 && buyer.length === 10) {
    return { verification: 'to_verify', note: `Na dokumencie jest NIP nabywcy ${buyer}, inny niż NIP firmy` }
  }
  if (ai.company_role === 'none') return { verification: 'to_verify', note: ai.reason ? `Wygląda na dokument innego podmiotu: ${str(ai.reason, 200)}` : 'Wygląda na dokument innego podmiotu' }
  if (ai.company_role !== 'unclear' && ai.confidence >= 0.85) return { verification: 'ok', note: str(ai.reason, 300) ?? 'Dokument dotyczy firmy' }
  if (ai.kind === 'receipt') return { verification: 'to_verify', note: 'Paragon bez NIP firmy — potwierdź, że to wydatek firmy' }
  return { verification: 'to_verify', note: str(ai.reason, 300) ?? 'Nie widać, czy dokument dotyczy tej firmy' }
}

/** Odczytuje plik i ocenia go. Nigdy nie rzuca: przy błędzie zwraca „do weryfikacji”. */
export async function analyzeDocument(opts: {
  file: { bytes: Uint8Array; mime: string; name: string }
  company: { name: string; nip: string | null }
  hint?: (string | null | undefined)[]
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
  })
  const { bytes, mime } = opts.file
  const isPdf = mime === 'application/pdf'
  if (!isPdf && !IMAGE_TYPES.includes(mime)) return fallback('Tego rodzaju pliku nie odczytujemy automatycznie — sprawdź, czy dotyczy firmy')
  if (bytes.length > MAX_BYTES) return fallback('Plik jest za duży do automatycznego sprawdzenia — sprawdź, czy dotyczy firmy')

  try {
    const data = isPdf ? await firstPages(bytes) : bytes
    const { text } = await generateText({
      model: MODEL,
      abortSignal: AbortSignal.timeout(45_000),
      maxOutputTokens: 1_000,
      messages: [
        {
          role: 'user',
          content: [
            isPdf ? { type: 'file', data, mediaType: 'application/pdf' } : { type: 'image', image: data, mediaType: mime },
            { type: 'text', text: prompt(opts.company) },
          ],
        },
      ],
    })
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
      authority,
      amount,
      currency,
      date: isoDate(ai.date),
      counterparty,
      counterpartyNip: counterpartyNip.length === 10 ? counterpartyNip : null,
      number: str(ai.number, 100),
      confidence: ai.confidence,
    }
  } catch (e) {
    console.error('[documents/analyze] AI error', e instanceof Error ? e.message : e)
    return fallback('Nie udało się automatycznie sprawdzić dokumentu — sprawdź, czy dotyczy firmy')
  }
}
