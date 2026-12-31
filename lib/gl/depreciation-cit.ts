import { loadAssets, monthlyBookTax } from '@/lib/assets/server'
import type { CitAdjustment } from './cit'

/** Opis automatycznej korekty CIT; po nim UI rozpoznaje korektę z ewidencji (bez przycisku „Usuń”). */
export const AUTO_DEPRECIATION_KUP = 'Amortyzacja podatkowa wyższa niż bilansowa (z ewidencji środków trwałych)'

/**
 * Koszty podatkowe spoza ksiąg z różnicy planów amortyzacji: gdy odpis podatkowy (po limicie dla aut)
 * jest wyższy niż bilansowy, nadwyżka obniża dochód do CIT. Odwrotna różnica jest już w księgach na 400-NKUP.
 */
export async function depreciationCitAdjustments(
  companyId: string,
  year: number,
): Promise<(CitAdjustment & { id: string; auto: true })[]> {
  const { assets, ready } = await loadAssets(companyId).catch(() => ({ assets: [], ready: false }))
  if (!ready || !assets.length) return []
  const months = monthlyBookTax(assets, year)
  return Object.entries(months)
    .filter(([, v]) => v.extraTaxCost > 0)
    .map(([m, v]) => ({
      id: `auto-am-${m}`,
      auto: true as const,
      month: Number(m),
      kind: 'kup' as const,
      amount: v.extraTaxCost,
      description: AUTO_DEPRECIATION_KUP,
    }))
}
