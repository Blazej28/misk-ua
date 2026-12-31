import { readChecked } from '@/lib/supabase/checked'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { sameCompany, type TaxInfo } from './info-pdf'
import { readTaxInfoPdf } from './info-pdf-ai'
import { saveObligations } from './save'
import { cleanAccount, isValidAccount } from '@/lib/country/pl/identifiers'

export type TaxImportResult =
  | {
      ok: true
      info: TaxInfo
      items: { period: string; tax_type: string; amount: number; due_date: string | null }[]
      matched: number
      companyMatch: boolean | null
    }
  | { ok: false; status: number; error: string; info?: TaxInfo; mismatch?: boolean; notTaxInfo?: boolean }

/**
 * Czy rachunek z informacji podatkowej to rachunek urzędu albo ZUS (S-01): poprawny NRB w NBP (urzędy skarbowe,
 * mikrorachunek podatkowy 1010 0071 222…) albo indywidualny rachunek składkowy ZUS (6000 0002 …).
 * Inny numer (np. podmieniony w spreparowanym PDF) nie trafia do „Podatki do zapłaty”.
 */
export function isPublicTaxAccount(v: string | null | undefined): boolean {
  let a = cleanAccount(v)
  if (a.startsWith('PL')) a = a.slice(2)
  if (!/^\d{26}$/.test(a) || !isValidAccount(a)) return false
  const bank = a.slice(2, 10)
  return bank.startsWith('1010') || bank === '60000002'
}

/** Czy plik może być informacją podatkową od księgowej (żeby nie czytać AI każdego PDF-a dwa razy). */
export function looksLikeTaxInfo(opts: {
  mime?: string | null
  kind?: string | null
  authority?: string | null
  texts: (string | null | undefined)[]
}) {
  if (opts.mime && opts.mime !== 'application/pdf') return false
  if (opts.kind === 'tax' || opts.kind === 'zus' || opts.authority) return true
  return /informacj|podatk|zobowi[aą]z|\bvat\b|\bcit\b|\bpit\b|\bzus\b|sk[lł]adk/i.test(
    opts.texts.filter(Boolean).join(' '),
  )
}

/**
 * „Informacja o zobowiązaniach podatkowych” od księgowej (PDF) → zobowiązania wysłane klientowi:
 * zamknięcie miesiąca, powiadomienie „Do zapłaty” i dopasowanie przelewów z wyciągu.
 */
export async function importTaxInfoPdf(opts: {
  companyId: string
  bytes: Uint8Array
  fileName: string
  userId: string
  force?: boolean
  documentId?: string | null
}): Promise<TaxImportResult> {
  let info: TaxInfo
  try {
    info = await readTaxInfoPdf(opts.bytes)
  } catch (e) {
    return { ok: false, status: 502, error: `Nie udało się odczytać PDF: ${(e as Error).message}` }
  }
  if (!info.isTaxInfo)
    return {
      ok: false,
      status: 422,
      error: 'To nie wygląda na informację o zobowiązaniach podatkowych od księgowej',
      notTaxInfo: true,
    }
  if (!info.items.length)
    return { ok: false, status: 422, error: info.warnings[0] ?? 'W dokumencie nie znaleziono kwot do zapłaty', info }

  const supabase = createServiceRoleClient()
  const { data: company } = await readChecked(
    supabase.from('companies').select('name, nip').eq('id', opts.companyId).maybeSingle(),
  )
  const match = sameCompany(info, company ?? {})
  if (match === false && !opts.force) {
    return {
      ok: false,
      status: 409,
      mismatch: true,
      info,
      error: `Dokument dotyczy firmy „${info.company ?? info.nip}”, a wybrana jest „${company?.name ?? ''}”. Wybierz właściwą firmę albo zapisz mimo to.`,
    }
  }

  const note = [
    `Z informacji podatkowej (PDF: ${opts.fileName.slice(0, 120)})`,
    info.author ? `sporządziła: ${info.author}` : null,
  ]
    .filter(Boolean)
    .join(', ')
  const byMonth = new Map<string, TaxInfo['items']>()
  for (const it of info.items) byMonth.set(it.period, [...(byMonth.get(it.period) ?? []), it])
  let matched = 0
  const items: { period: string; tax_type: string; amount: number; due_date: string | null }[] = []
  for (const [month, list] of byMonth) {
    const r = await saveObligations({
      companyId: opts.companyId,
      month,
      send: true,
      userId: opts.userId,
      items: list.map(it => ({
        tax_type: it.tax_type,
        amount: it.amount,
        due_date: it.due_date,
        account_number: isPublicTaxAccount(it.account_number) ? it.account_number : null,
        notes: note,
      })),
    })
    if ('error' in r) return { ok: false, status: 500, error: r.error ?? 'Błąd zapisu' }
    matched += r.matched
    items.push(...list.map(it => ({ period: month, tax_type: it.tax_type, amount: it.amount, due_date: it.due_date })))
  }
  // Dokument w „Moje dokumenty”: informacja od księgowej, w „Podatki i ZUS”
  if (opts.documentId) {
    const first = items[0]
    await supabase
      .from('documents')
      .update({
        tax_authority: 'us',
        verification_status: match === false ? 'to_verify' : 'ok',
        verification_note: `Informacja podatkowa od księgowej: ${items.map(i => `${i.tax_type} ${i.period}`).join(', ')}`,
        month: first?.period ?? undefined,
        updated_at: new Date().toISOString(),
      })
      .eq('id', opts.documentId)
      .eq('company_id', opts.companyId)
  }
  return { ok: true, info, items, matched, companyMatch: match }
}
