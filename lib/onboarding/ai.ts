import { generateText } from '@/lib/ai/private'
import { assertAiBudget } from '@/lib/ai/budget'
import { recordAiTokens } from '@/lib/billing/usage'
import { MODULES } from '@/lib/modules'
import {
  INDUSTRIES,
  industryFeatures,
  industryFromPkd,
  industryShortcuts,
  isIndustry,
  onboardingModuleKeys,
  proposeModules,
  ruleProposal,
  withoutCovered,
  type ModuleProposal,
  type OnboardingAnalysis,
  type Proposal,
} from './rules'
import {
  MAX_QUESTIONS,
  TOPICS,
  isTopicKey,
  mergeCoverage,
  mustAskMore,
  nextTopic,
  ruleCoverage,
  type Coverage,
  type TopicKey,
} from './interview'
import { UPCOMING_MODULES, isUpcomingKey, proposeUpcoming } from './upcoming'
import { AI_MODELS } from '@/lib/ai/models'

export { MAX_QUESTIONS }

const MODEL = process.env.ONBOARDING_MODEL || process.env.TAX_ADVISOR_MODEL || AI_MODELS.smart

export interface ChatTurn {
  role: 'user' | 'ai'
  text: string
  at?: string
}

export interface CompanyBrief {
  name: string
  nip: string | null
  legalForm: string | null
  taxForm: string | null
  pkdMain: string | null
  pkdCodes: { code: string; name: string | null; main: boolean }[]
}

const SYSTEM = `Jesteś MiSKĄ, asystentką programu księgowego MiSK w wersji ukraińskiej (firmy i ФОП w Ukrainie). Przeprowadzasz wywiad z nowym klientem, żeby dobrać jego firmie moduły programu i poznać potrzeby, których program jeszcze nie obsługuje.
Dostajesz dane firmy (kod КВЕД, jeśli klient go podał) i rozmowę. ZASADA: rzeczywisty opis działalności jest ważniejszy niż КВЕД (kod bywa nieaktualny albo zbyt ogólny).
Klient pisze po ukraińsku (czasem po rosyjsku). WSZYSTKIE teksty w odpowiedzi (question, summary, activities, customers, employees, salesChannels, needs, problems, missing, upcoming, reason) pisz PO UKRAIŃSKU.

Musisz poznać DOKŁADNIE te tematy:
${TOPICS.map(t => `- ${t.key}${t.required ? ' (WYMAGANY)' : ''}: ${t.hint}`).join('\n')}
Temat jest poznany ("covered": true) tylko wtedy, gdy klient opisał go konkretnie (przykłady, liczby, kolejne kroki), a nie jednym ogólnikiem.
Czynności (activities) muszą być opisane krok po kroku: wszystkie rzeczy, które firma robi na co dzień, od zapytania klienta do zapłaty. Problemy (problems) muszą być konkretne: co zabiera czas, o czym się zapomina, co robi się ręcznie.

Dopóki brakuje tematu WYMAGANEGO albo opis jest ogólnikowy, zadaj JEDNO krótkie, konkretne pytanie po ukraińsku o najważniejszy brakujący temat (done=false, "topic" = klucz tematu). Możesz poprosić o przykład z ostatniego tygodnia. Nie pytaj o rzeczy, które klient już powiedział. Gdy wiesz wystarczająco dużo, zwróć done=true.

Odpowiedz WYŁĄCZNIE obiektem JSON:
{"done":true|false,"question":"pytanie albo null","topic":"klucz tematu pytania albo null","covered":{${TOPICS.map(t => `"${t.key}":bool`).join(',')}},"industry":"jedna z: ${Object.keys(INDUSTRIES).join(', ')}","summary":"2-4 zdania o firmie","activities":["czynności firmy krok po kroku, krótko"],"customers":"kim są klienci albo null","employees":"pracownicy, podwykonawcy albo null","salesChannels":"jak sprzedaje albo null","needs":["potrzeby"],"problems":["konkretne problemy klienta"],"missing":["potrzeby, których program nie obsługuje ani nie ma ich w katalogu modułów wkrótce, krótko, np. Kurierzy"],"upcoming":{"klucz":"krótko dlaczego, po ukraińsku, do klienta"},"hasCar":bool,"hasLeasing":bool,"foreignSubscriptions":bool,"businessType":"services|trade|mixed|other","modulesOn":{"klucz":"krótko dlaczego WŁĄCZYĆ, po ukraińsku, do klienta"},"modulesOff":{"klucz":"krótko dlaczego na razie WYŁĄCZYĆ, po ukraińsku, do klienta"}}
Każdy klucz modułu z listy podaj DOKŁADNIE RAZ: w "modulesOn" (firma go potrzebuje) albo w "modulesOff" (nie potrzebuje). Uzasadnienie musi pasować do listy: w "modulesOn" piszesz, po co moduł się przyda, w "modulesOff" – dlaczego na razie nie jest potrzebny. W "upcoming" podaj tylko moduły z katalogu „wkrótce”, które naprawdę przydadzą się tej firmie (np. wulkanizacja lub detailing → przechowalnia opon). Gdy główny kod działalności to budownictwo (41–43), nie wyłączaj modułów budowlanych (projekty, protokoły odbioru robót, oferty, WZ od dostawców) tylko dlatego, że firma ma też transport, sklep albo sprzedaż towaru. Firma jednoosobowa bez pracowników i podwykonawców: wyłącz kadry, pracowników na budowach, przetargi i kaucje, chyba że klient o nich mówi. Nie włączaj job_time, gdy włączasz site_workers (godziny z budów zbiera już ten moduł). Proste słowa, bez żargonu.`

function parse(text: string): Record<string, unknown> | null {
  const s = text.indexOf('{')
  const e = text.lastIndexOf('}')
  if (s < 0 || e <= s) return null
  try {
    return JSON.parse(text.slice(s, e + 1)) as Record<string, unknown>
  } catch {
    return null
  }
}

const str = (v: unknown, max = 600) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)
const list = (v: unknown, max = 8) =>
  Array.isArray(v)
    ? v
        .map(x => str(x, 200))
        .filter((x): x is string => !!x)
        .slice(0, max)
    : []

/**
 * Wybór AI dla modułu: klucz w "modulesOn" = włączony, w "modulesOff" = wyłączony (przełącznik zawsze
 * zgadza się z uzasadnieniem). Starszy format "modules": {klucz: {on, reason}} też działa; bez odpowiedzi AI – reguły.
 */
export function aiModule(d: Record<string, unknown>, m: ModuleProposal): ModuleProposal {
  const obj = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})
  const on = obj(d.modulesOn)
  const off = obj(d.modulesOff)
  if (m.key in on && !(m.key in off)) return { key: m.key, on: true, reason: str(on[m.key], 200) ?? m.reason }
  if (m.key in off && !(m.key in on))
    return { key: m.key, on: false, reason: str(off[m.key], 200) ?? 'Поки не потрібно. Увімкнути можна будь-коли.' }
  const a = obj(obj(d.modules)[m.key])
  if (typeof a.on === 'boolean') return { key: m.key, on: a.on, reason: str(a.reason, 200) ?? m.reason }
  return m
}

export interface AiStep {
  question: string | null
  /** Temat pytania (z wywiadu). */
  topic: TopicKey | null
  /** Tematy, które klient już opisał. */
  coverage: Coverage
  proposal: Proposal | null
}

/** Pytanie zapasowe o najważniejszy brakujący temat (bez AI). */
function fallbackQuestion(coverage: Coverage): { question: string; topic: TopicKey } | null {
  const t = nextTopic(coverage)
  return t ? { question: t.question, topic: t.key } : null
}

/**
 * Kolejny krok rozmowy: pytanie uzupełniające albo propozycja. Gdy AI nie odpowie,
 * propozycja z reguł (onboarding nigdy nie zatrzymuje się przez błąd modelu).
 */
export async function onboardingStep(
  company: CompanyBrief,
  conversation: ChatTurn[],
  opts: { force?: boolean; companyId: string; userId: string | null; coverage?: Partial<Coverage> | null },
): Promise<AiStep> {
  const userText = conversation
    .filter(t => t.role === 'user')
    .map(t => t.text)
    .join('\n')
  const asked = conversation.filter(t => t.role === 'ai').length
  const mustFinish = opts.force || asked >= MAX_QUESTIONS
  const rulesCov = mergeCoverage(opts.coverage, ruleCoverage(userText))
  const keys = onboardingModuleKeys()
  const modulesInfo = MODULES.filter(m => (keys as string[]).includes(m.key)).map(
    m => `- ${m.key}: ${m.label} – ${m.hint}`,
  )
  const prompt = [
    `Firma: ${company.name}${company.nip ? `, ЄДРПОУ/РНОКПП ${company.nip}` : ''}`,
    company.legalForm ? `Forma prawna: ${company.legalForm}` : '',
    company.taxForm ? `Opodatkowanie: ${company.taxForm}` : '',
    'Kody КВЕД (od klienta):',
    ...(company.pkdCodes.length
      ? company.pkdCodes.map(k => `- ${k.code}${k.main ? ' (główny)' : ''}${k.name ? ` – ${k.name}` : ''}`)
      : [company.pkdMain ? `- ${company.pkdMain} (główny)` : '- brak danych']),
    '',
    'Moduły programu do dobrania:',
    ...modulesInfo,
    '',
    UPCOMING_MODULES.length ? 'Katalog modułów „wkrótce” (jeszcze ich nie ma, zbieramy zainteresowanie):' : '',
    ...UPCOMING_MODULES.map(m => `- ${m.key}: ${m.label} – ${m.hint}`),
    '',
    'Rozmowa:',
    ...conversation.map(t => `${t.role === 'user' ? 'KLIENT' : 'MISKA'}: ${t.text}`),
    '',
    mustFinish
      ? 'Nie zadawaj więcej pytań: zwróć done=true i pełną propozycję.'
      : `Zadano już pytań: ${asked} (najwyżej ${MAX_QUESTIONS}).`,
  ]
    .filter(Boolean)
    .join('\n')

  const pkdList = company.pkdCodes.map(c => c.code)
  try {
    await assertAiBudget(opts.companyId)
    const { text, usage } = await generateText({
      model: MODEL,
      system: SYSTEM,
      prompt,
      maxOutputTokens: 3500,
      abortSignal: AbortSignal.timeout(50_000),
    })
    await recordAiTokens({ companyId: opts.companyId, userId: opts.userId, source: 'onboarding', model: MODEL, usage })
    const d = parse(text)
    if (!d) throw new Error('nieczytelna odpowiedź AI')
    const question = str(d.question, 400)
    const coverage = mergeCoverage(rulesCov, d.covered as Record<string, unknown> | null)
    // Zgodność AI z regułami: temat wymagany liczy się dopiero, gdy AI uznało go za opisany konkretnie
    const aiCov = mergeCoverage(opts.coverage, d.covered as Record<string, unknown> | null)
    for (const t of TOPICS) if (t.required) coverage[t.key] = aiCov[t.key]
    if (d.done !== true && question && !mustFinish) {
      return {
        question,
        topic: isTopicKey(d.topic) ? d.topic : (nextTopic(coverage)?.key ?? null),
        coverage,
        proposal: null,
      }
    }
    if (mustAskMore(coverage, asked, !!opts.force)) {
      const f = fallbackQuestion(coverage)
      if (f) return { ...f, coverage, proposal: null }
    }

    const fallback = ruleProposal(userText, company.pkdMain, pkdList)
    const industry = isIndustry(d.industry) ? d.industry : fallback.analysis.industry
    const modules = proposeModules(industry, userText, {}, industryFromPkd(company.pkdMain)).map(m => aiModule(d, m))
    const aiUpcoming: Record<string, string> = {}
    if (d.upcoming && typeof d.upcoming === 'object' && !Array.isArray(d.upcoming)) {
      for (const [k, v] of Object.entries(d.upcoming as Record<string, unknown>))
        if (isUpcomingKey(k)) aiUpcoming[k] = str(v, 200) ?? 'Підходить для вашої діяльності.'
    }
    const bt = d.businessType
    const analysis: OnboardingAnalysis = {
      industry,
      industryLabel: INDUSTRIES[industry],
      summary: str(d.summary) ?? fallback.analysis.summary,
      customers: str(d.customers, 300),
      employees: str(d.employees, 300),
      salesChannels: str(d.salesChannels, 300),
      activities: list(d.activities, 15),
      needs: list(d.needs),
      problems: list(d.problems),
      missing: [...new Set([...list(d.missing), ...fallback.analysis.missing])],
      hasCar: d.hasCar === true || fallback.analysis.hasCar,
      hasLeasing: d.hasLeasing === true || fallback.analysis.hasLeasing,
      foreignSubscriptions: d.foreignSubscriptions === true || fallback.analysis.foreignSubscriptions,
      businessType:
        bt === 'services' || bt === 'trade' || bt === 'mixed' || bt === 'other' ? bt : fallback.analysis.businessType,
      source: 'ai',
    }
    const codes = [company.pkdMain ?? '', ...pkdList].filter(Boolean)
    return {
      question: null,
      topic: null,
      coverage,
      proposal: {
        analysis,
        modules,
        upcoming: withoutCovered(proposeUpcoming(userText, codes, aiUpcoming), modules),
        features: industryFeatures(industry),
        shortcuts: industryShortcuts(industry, modules),
      },
    }
  } catch (e) {
    console.warn('[onboarding] AI niedostępne:', (e as Error).message?.slice(0, 200))
    // Bez AI wywiad i tak dopytuje o brakujące tematy wymagane, potem propozycja z reguł
    if (mustAskMore(rulesCov, asked, !!opts.force)) {
      const f = fallbackQuestion(rulesCov)
      if (f) return { ...f, coverage: rulesCov, proposal: null }
    }
    return {
      question: null,
      topic: null,
      coverage: rulesCov,
      proposal: ruleProposal(userText, company.pkdMain, pkdList),
    }
  }
}
