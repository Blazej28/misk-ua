import { industryForCompany } from '@/lib/invoicing/industry-categories'
/**
 * Kategorie magazynu dla firm IT (PKD 58.2x, 62.xx, 63.xx): sprzęt, akcesoria, licencje, materiały biurowe,
 * marketing, catering. Kolejność reguł ma znaczenie: pierwsza pasująca wygrywa.
 */

export const IT_WAREHOUSE_CATEGORIES = [
  'Sprzęt komputerowy',
  'Akcesoria i peryferia',
  'Licencje i oprogramowanie',
  'Wyposażenie biura',
  'Materiały biurowe',
  'Marketing i reklama',
  'Catering i reprezentacja',
  'Usługi (nie towar)',
  'Inne',
] as const

export type ItWarehouseCategory = (typeof IT_WAREHOUSE_CATEGORIES)[number]

/** Firma IT wg PKD: główne, a gdy go brak – kody z rejestru. */
export function isItBusiness(c?: string | null | { pkd_main?: string | null; pkd_codes?: unknown }): boolean {
  const company = c == null ? {} : typeof c === 'string' ? { pkd_main: c } : c
  return industryForCompany(company) === 'it'
}

function norm(s: string): string {
  return s
    .toLowerCase()
    .replace(/ł/g, 'l')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ')
}

const RULES: [ItWarehouseCategory, RegExp][] = [
  [
    'Marketing i reklama',
    /\breklam|\bpublikacj|\bartykul\w* (sponsor|na portal)|\brol(ka|ki|ek)\b|\banimacj|\bgrafik|\bulotk|\bbaner|\bwizytow|\bkampani|\bpost\w* na fb|\bfanpage|\bsesj\w* (biznes|zdjec|foto)|\bbiznesoferty|\bpozycjonow|\bseo\b|\bgadzet/,
  ],
  [
    'Licencje i oprogramowanie',
    /\blicencj|\boprogramowan|\bsubskrypc|\bmicrosoft|\boffice 365|\bm365\b|\bwindows|\badobe|\bjetbrains|\bantywirus|\bdomen|\bhosting|\bvps\b|\bchmur|\baws\b|\bazure|\bgoogle workspace|\bgithub|\bsmsapi|\bpunkt\w* w serwis|\bsaas\b|\bopenai|\banthropic|\bchatgpt/,
  ],
  [
    'Usługi (nie towar)',
    /\buslug|\bprogramist|\bnotarial|\bakt\w* notar|\bwypis\b|\bczynsz|\bnajem|\bnajmu|\btaksa|\bwdrozen|\bkonsultac|\bszkoleni|\bdoradztw|\bksiegow|\bprzeglad|\bnaprawa|\bserwis\b|\babonament|\bkurier|\bprzesylk/,
  ],
  [
    'Sprzęt komputerowy',
    /\blaptop|\bnotebook|\bmacbook|\bkomputer|\bmonitor|\bserwer|\bdysk|\bssd\b|\bhdd\b|\bpamiec ram|\bram ddr|\bprocesor|\bkarta graficzn|\bplyta glown|\btablet|\bipad|\bsmartfon|\biphone|\btelefon|\brouter|\bswitch\b|\bdrukark|\bskaner|\bnas\b|\bups\b|\bprojektor/,
  ],
  [
    'Akcesoria i peryferia',
    /\bmysz|\bklawiatur|\bkabel|\bprzewod|\badapter|\bprzejsciowk|\bhub\b|\bladowark|\bzasilacz|\bsluchawk|\bkamer|\bglosnik|\bmikrofon|\bpendrive|\bpamiec usb|\bkarta pamieci|\bstacja dokuj|\btorba na laptop|\bplecak|\betui\b|\bpodkladk|\buchwyt|\bpowerbank|\bbateri/,
  ],
  [
    'Wyposażenie biura',
    /\bbiurk|\bkrzesl|\bfotel|\blamp|\bregal|\bszaf|\bczajnik|\bekspres|\blodowk|\bmikrofal|\bwieszak|\btablica|\bniszczark/,
  ],
  [
    'Materiały biurowe',
    /\bpapier|\bkopert|\bdlugopis|\btoner|\btusz|\bsegregator|\bzeszyt|\bnotes|\bkarton|\btasm|\bspinacz|\bzszywa|\bdziurkacz|\bmarker|\bkorektor|\bkoszulk|\bteczk|\bnaklejk|\betykiet|\bklej\b/,
  ],
  [
    'Catering i reprezentacja',
    /\bherbat|\bkawa|\bkawy\b|\bnapoj|\blemoniad|\bwoda\b|\bsok\b|\bpho\b|\brice\b|\bryz|\bobiad|\blunch|\bposilek|\bpizz|\bsushi|\bkanapk|\bciastk|\bciasto|\bslodycz|\bczekolad|\bowoc|\bmleko|\bcukier|\bwynos|\bopakowanie\b|\bnuoc\b|\bwolowin|\bwege\b|\bkwiat/,
  ],
]

export function itWarehouseCategory(name: string): ItWarehouseCategory {
  const n = norm(name)
  for (const [cat, re] of RULES) if (re.test(n)) return cat
  return 'Inne'
}
