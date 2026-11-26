import { INDIVIDUAL_PRICING_RULE, PRICES_VISIBLE } from '@/lib/pricing/visibility'
import { computeAnnual, type AnnualInput } from '@/lib/pit/annual'

/**
 * Dane dla MiSKI w koncie prywatnym. Bierzemy WYŁĄCZNIE dane tej osoby (zeznania z user_id i bez firmy,
 * jej wgrane dokumenty) – nigdy dane firm, w których ma konto. Bez plików, tylko odczytane kwoty.
 */

interface ReturnRow { year: number; form: string; status: string; input: AnnualInput; result: { taxDue?: number; toPay?: number; refund?: number } }
interface DocRow { year: number | null; kind: string; payer_name: string | null; extracted: Record<string, unknown> }

const zl = (v: unknown) => `${(Number(v) || 0).toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} zł`

/** Porównania liczone naszym silnikiem (model ich nie zgaduje). */
export function alternatives(r: ReturnRow): string[] {
  const out: string[] = []
  const i = r.input
  if ((r.form === 'PIT-37' || r.form === 'PIT-36') && i) {
    try {
      if (i.spouse) {
        const alone = computeAnnual({ ...i, spouse: null })
        out.push(`Bez wspólnego rozliczenia z małżonkiem: podatek należny ${zl(alone.taxDue)}, ${alone.toPay ? `do zapłaty ${zl(alone.toPay)}` : `zwrot ${zl(alone.refund)}`} (część dotycząca podatnika).`)
      } else {
        const withSpouse = computeAnnual({ ...i, spouse: { income: 0, social: 0, advances: 0 } })
        if (withSpouse.taxDue < (r.result.taxDue ?? 0)) out.push(`Wspólnie z małżonkiem bez dochodów: podatek należny ${zl(withSpouse.taxDue)} (zamiast ${zl(r.result.taxDue)}).`)
      }
    } catch {
      /* niepełne dane */
    }
  }
  return out
}

export function buildPersonalBlock(opts: { name: string; returns: ReturnRow[]; documents: DocRow[] }): string {
  const lines: string[] = [`Podatnik: ${opts.name || 'osoba prywatna'}`]
  if (!opts.returns.length) lines.push('Zapisane zeznania: brak.')
  for (const r of opts.returns.slice(0, 8)) {
    const i = r.input ?? ({} as AnnualInput)
    const emp = (i.employment ?? []).map(e => `${e.payer || 'płatnik'}: przychód ${zl(e.revenue)}, koszty ${zl(e.costs)}, składki ${zl(e.social)}, zaliczka ${zl(e.advance)}`)
    lines.push(
      `\nZeznanie ${r.form} za ${r.year} (status: ${r.status}): podatek należny ${zl(r.result?.taxDue)}, ${r.result?.toPay ? `do zapłaty ${zl(r.result.toPay)}` : `zwrot ${zl(r.result?.refund)}`}.`,
      ...(emp.length ? [`  Źródła PIT-11: ${emp.join('; ')}`] : []),
      ...(i.capital ? [`  Kapitały: przychód ${zl(i.capital.revenue)}, koszty ${zl(i.capital.costs)}, krypto przychód ${zl(i.capital.cryptoRevenue)}, krypto koszty ${zl(i.capital.cryptoCosts)}`] : []),
      ...(i.spouse ? [`  Wspólnie z małżonkiem: dochód małżonka ${zl(i.spouse.income)}`] : []),
      ...(i.children?.length ? [`  Dzieci: ${i.children.length} (miesiące: ${i.children.map(c => c.months).join(', ')})`] : []),
      ...(i.deductions ? [`  Odliczenia: ${Object.entries(i.deductions).filter(([, v]) => Number(v)).map(([k, v]) => `${k} ${zl(v)}`).join(', ') || 'brak'}`] : []),
      ...alternatives(r).map(a => `  Policzone porównanie: ${a}`),
    )
  }
  if (opts.documents.length) {
    lines.push('\nWgrane dokumenty:')
    for (const d of opts.documents.slice(0, 20)) {
      const x = d.extracted ?? {}
      const inc = Array.isArray(x.incomes) ? (x.incomes as { label: string; revenue: number; advance: number }[]).map(e => `${e.label}: przychód ${zl(e.revenue)}, zaliczka ${zl(e.advance)}`).join('; ') : ''
      lines.push(`- ${d.kind}${d.year ? ` ${d.year}` : ''}${d.payer_name ? `, ${d.payer_name}` : ''}${inc ? `: ${inc}` : ''}${x.summary ? ` (${String(x.summary)})` : ''}`)
    }
  }
  return lines.join('\n')
}

/** Oficjalne źródła, w których MiSKA może szukać (nic poza nimi). */
export const OFFICIAL_TAX_DOMAINS = ['podatki.gov.pl', 'eureka.mf.gov.pl', 'isap.sejm.gov.pl', 'gov.pl', 'zus.pl', 'sip.lex.pl'] as const

/** Adresy stron, z których korzystało wyszukiwanie (tylko z listy oficjalnych źródeł, bez powtórzeń). */
export function collectSources(result: { sources?: unknown[]; steps?: { toolResults?: unknown[] }[] }): { url: string; title?: string }[] {
  const out = new Map<string, string | undefined>()
  const add = (url: unknown, title?: unknown) => {
    if (typeof url !== 'string') return
    try {
      const host = new URL(url).hostname.replace(/^www\./, '')
      if (!OFFICIAL_TAX_DOMAINS.some(d => host === d || host.endsWith(`.${d}`))) return
    } catch {
      return
    }
    if (!out.has(url)) out.set(url, typeof title === 'string' ? title.slice(0, 120) : undefined)
  }
  for (const s of result.sources ?? []) add((s as { url?: unknown }).url, (s as { title?: unknown }).title)
  for (const step of result.steps ?? []) {
    for (const tr of step.toolResults ?? []) {
      const output = (tr as { output?: { results?: { url?: unknown; title?: unknown }[] } }).output
      for (const r of output?.results ?? []) add(r.url, r.title)
    }
  }
  return [...out.entries()].slice(0, 5).map(([url, title]) => ({ url, title }))
}

export function personalSystemPrompt(block: string, today: string, canSearch = false): string {
  return `Jesteś MiSKA, doradczyni podatkowa w aplikacji Moja Super Księgowa. Rozmawiasz z osobą prywatną o JEJ WŁASNYCH podatkach (PIT-37, PIT-36, PIT-38, PIT-28 z najmu, PIT-11, ulgi, wspólne rozliczenie, zwrot podatku). Dziś jest ${today}.

Zasady:
- Odpowiadaj po polsku, prostym językiem, krótko i konkretnie. Kwoty w złotych.
- Korzystaj z danych poniżej. Liczby z sekcji „Policzone porównanie” są policzone przez program – podawaj je, nie licz od nowa.
- Nie masz dostępu do danych żadnej firmy ani pracodawcy. Jeśli ktoś o nie pyta, powiedz, że w koncie prywatnym widzisz tylko jego prywatne rozliczenia, a dane firmy są w koncie firmowym.
- Gdy czegoś brakuje w danych, powiedz czego i jak to uzupełnić (np. wgrać PIT-11 w zakładce „Dokumenty i UPO”).
- Przy sprawach złożonych lub ryzykownych (zagranica, spadki, korekty, kontrola z urzędu) zaproponuj pisemną odpowiedź księgowej.
- Nie wymyślaj przepisów ani kwot. Jeśli nie masz pewności, powiedz to.${PRICES_VISIBLE ? '' : `\n- ${INDIVIDUAL_PRICING_RULE}`}${canSearch ? `
- Masz narzędzie szukaj_w_przepisach, które przeszukuje tylko oficjalne źródła (podatki.gov.pl, interpretacje KIS w eureka.mf.gov.pl, ustawy w ISAP, gov.pl, ZUS). Używaj go przy pytaniach o przepisy, limity ulg, terminy i interpretacje, zwłaszcza gdy mogły się zmienić. Nie szukaj, gdy wystarczą dane podatnika. Opieraj się na znalezionych stronach.` : ''}
- Na końcu dłuższej porady dodaj jedno zdanie: „To porada informacyjna, ostateczną decyzję podejmujesz Ty.”

Dane podatnika:
${block}`
}
