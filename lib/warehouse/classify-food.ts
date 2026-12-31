import { industryForCompany } from '@/lib/invoicing/industry-categories'
/**
 * Kategorie magazynu dla sklepu spożywczego i cukierni/piekarni (PKD 47.1x, 47.2x, 10.7x, 10.8x, 56.xx).
 * Kolejność reguł ma znaczenie: pierwsza pasująca wygrywa.
 */

export const FOOD_WAREHOUSE_CATEGORIES = [
  'Surowce cukiernicze i piekarskie',
  'Opakowania i dekoracje cukiernicze',
  'Pieczywo i wyroby cukiernicze',
  'Nabiał i jaja',
  'Mięso, wędliny i ryby',
  'Owoce i warzywa',
  'Lody i mrożonki',
  'Napoje',
  'Kawa i herbata',
  'Słodycze i przekąski',
  'Artykuły spożywcze suche',
  'Wyroby tytoniowe',
  'Kwiaty i znicze',
  'Chemia i higiena',
  'Leki i suplementy',
  'Karma dla zwierząt',
  'Wyposażenie i sprzęt',
  'Usługi (nie towar)',
  'Pozostałe',
] as const

export type FoodWarehouseCategory = (typeof FOOD_WAREHOUSE_CATEGORIES)[number]

const FOOD_INDUSTRIES = new Set(['sklep_spozywczy', 'produkcja_spozywcza', 'gastronomia', 'hotelarstwo'])

/**
 * Firma spożywcza (sklep, piekarnia, cukiernia, gastronomia, hotel) wg PKD: główne, a gdy go brak – kody z rejestru.
 * Przyjmuje sam kod głównego PKD albo wiersz firmy z pkd_main i pkd_codes.
 */
export function isFoodBusiness(c?: string | null | { pkd_main?: string | null; pkd_codes?: unknown }): boolean {
  const company = c == null ? {} : typeof c === 'string' ? { pkd_main: c } : c
  return FOOD_INDUSTRIES.has(industryForCompany(company))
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

const RULES: [FoodWarehouseCategory, RegExp][] = [
  [
    'Usługi (nie towar)',
    /\buslug|\banaliza|\bderatyz|\bdezynsek|\bprogram\b|\bprogram komp|\bantywirus|\braportowani|\bobt\b|\bprzechowywanie probk|\bbadanie|\bobslug|\babonament|\bprzeglad|\blicencj/,
  ],
  [
    'Wyposażenie i sprzęt',
    /\biphone|\betui\b|\bkuchenk|\blodowk|\bzlewozmywak|\bzamrazark|\bmikrofal|\bwag[ai] (elektr|sklep)|\bregal|\bczajnik|\bmikser|\bkasa fiskal|\bdrukark|\btelefon|\bklej do tapet|\bzar h7|\bzarowk/,
  ],
  [
    'Wyroby tytoniowe',
    /\bmarlboro|\bwinston|\bdavidoff|\bluckies|\bld (green|blue|red|silver|pink)|\bwest (silver|red|blue)|\bpall mall|\bcamel|\bchesterfield|\bl m\b|\bpapieros|\bb26 ttt|\btyton|\bgilz|\biqos|\bheets|\bterea/,
  ],
  [
    'Kwiaty i znicze',
    /\bchryzantem|\bfrezj|\bros[ae]\b|\broze\b|\btulipan|\bgozdzik|\blilia|\bgerber|\bznicz|\bwklad (kaganek|zwr|ligero)|\bkaganek|\bwiazank|\bstroik|\bdoniczk|\bkwiat/,
  ],
  [
    'Leki i suplementy',
    /\bapap|\bibuprom|\bpolopiryn|\bvitamus|\bwitamin|\bvita c|\bpastylki|\bisla\b|\btabl\b|\bsuplement|\bmagnez/,
  ],
  ['Karma dla zwierząt', /\bkarma|\bdla kota|\bdla psa|\bwhiskas|\bfelix|\bfeliks|\bpedigree|\bfriskies/],
  [
    'Chemia i higiena',
    /\bmop\b|\bplyn do|\bproszek do|\bpapier toal|\bpapier tolet|\brecznik pap|\bnivea|\bmydl|\bszampon|\bpasta do zeb|\bdomestos|\bludwik|\bcif\b|\bsrodek czysz|\bgabk|\bbateria gp|\bbaterie|\bzapalk|\bzapalniczk|\bpampers|\bchusteczk|\bwkladki|\bpodpaski|\bkrem \d+ml|\bdezodor|\bgaz propan/,
  ],
  [
    'Opakowania i dekoracje cukiernicze',
    /\bpudelk\w* tortow|\bpodklad|\bpapilotk|\btopper|\bkule (na tort|kulki)|\bkuleczki na pik|\btasiemk|\bfontann|\bpisak spozyw|\bkrazek|\bdekoracj|\bozdob|\bswieczk|\btorb|\bworeczk|\bworki\b|\blunch box|\bpoj ops|\bpojemnik|\breklamowk|\bfolia spoz|\bserwetk|\bbig box|\btacka|\bkubek pap|\bslomk|\brolka\b/,
  ],
  [
    'Surowce cukiernicze i piekarskie',
    /\bbarwnik|\bkrem do tortow|\bmasa krowkow|\bw zelu|\bfruzelad|\bmargaryna (cukiern|beskidzka 80 10)|\bunifet|\bpuder|\bmix na ciasto|\bfond\b|\bcream hazelnut|\bdecor up|\bprontallus|\bcredi gel|\bcremirca|\bcaravella|\bkorpus beza|\bsyrop cukrowy|\bmiodek|\bselt?re|\bbabka cytryn|\bgalaretka (\w+ )*(5 ?kg|5kg)|\bgalaretka bezbarwn|\bgalaretka ow|\b(rodzynki|cukier|maka) (\w+ )*(12 5 kg|25 kg|25kg|luz)|\bpc cukier|\bnadzieni|\bposypk|\bkakao|\bpolew|\bdrozdze|\bproszek do piecz|\bspulchniacz|\bzelatyn|\bbackaldrin|\bzeelandia|\bmasa (marcepan|cukrow)|\bmarcepan|\blukier|\bmieszank\w* piekar|\bulepszacz/,
  ],
  [
    'Lody i mrożonki',
    /\blody\b|\blod\w* nestle|\brozek|\bmrozon|\bpierogi|\bknedle|\bkopytka|\bkartacze|\buszka z|\bfrytki|\bbambino|\bkaktus|\bmilenijne|\bsniezki wanil|\bcieple lody|\bbambo mix/,
  ],
  [
    'Pieczywo i wyroby cukiernicze',
    /\bchleb|\bbulk[ai]\b|\bbulka (zwykl|maslan|grah)|\bkajzerk|\bchalk|\bdrozdzowk|\brogal|\bbagietk|\brazowy\b|\bciasto wiedens|\bpaczk[ia]|\bsernik|\bszarlotk|\bjagodnik|\bangielka\b|\bpodplomyk|\bgofry|\btort\b/,
  ],
  [
    'Nabiał i jaja',
    /\bmleko|\bmleczko|\bjogurt|\bkefir|\bmaslank|\bser\b|\bsera\b|\bserek|\btwarog|\btwarozek|\bsmietan|\bmaslo|\bmasl\w* (ekstra|polskie|osel)|\bjaj[ae]?\b|\bskyr|\bmaskarpon|\bmozzarell|\bbudyn mleczn|\bmargaryna|\bdanone|\bpiatnica|\bzott|\bhochland/,
  ],
  [
    'Mięso, wędliny i ryby',
    /\bkielbas|\bkiel\b|\bszynk|\bparow|\bboczek|\bpasztet|\bkabanos|\bmortadel|\bpoledwic|\bkarczek|\bmieso|\bfilet|\bsledz|\bmakrel|\bszprot|\bryb[ay]\b|\bsmalec|\bmielonk|\bflaki|\brolad|\bsalceson|\bkaszank|\bschab|\budziec|\bkurczak|\bindyk|\bgulasz|\bgul angiel|\bmir\b|\bmiru\b|\bpaprykarz|\btunczyk|\bkrakowsk|\bzywieck|\bparowkow/,
  ],
  [
    'Owoce i warzywa',
    /\bjablk\w* (ligol|delikates|sander|gala|polsk|kl)|\bjablko\b|\bcytryn\w* kl|\bcytryna\b|\bziemniak|\bpomidor (polski|malinow|kl)|\bpomidor\b|\bwloszczyzn|\bsliwk\w* polsk|\bogorek|\bbanan|\bcebul\w* (polsk|kl)|\bmarchew\b|\bkapust|\bpieczark|\bpapryka (czerw|zolt|ziel)|\bsalata|\bkoperek|\bpietruszk|\bmandaryn\w* kl|\bpomarancz\w* kl|\bwinogron|\bgruszk|\bczosnek\b|\bburak|\bseler|\bpor\b/,
  ],
  [
    'Napoje',
    /\bwoda\b|\bwody\b|\bsok\b|\bsoki\b|\bnapoj|\bnektar|\bcola\b|\bcoca|\bpepsi|\bred bul|\btiger|\bmonster|\boranzad|\btymbark|\blptn|\blipton|\bfanta|\bsprite|\b7up|\bkubus|\bhellena|\bhelena|\benergy|\bizoton|\bpiwo|\bzbyszko|\bkuracjusz|\bcisowian|\bmuszynian|\bselenka|\bswiecick|\bzywiec|\bsyrop z/,
  ],
  ['Kawa i herbata', /\bkawa|\bnesca|\bjacobs|\btchibo|\bherbat|\binka\b|\bcappuccino|\bexpr bio/],
  [
    'Słodycze i przekąski',
    /\bbaton|\bczekolad|\bcukierk|\blandryn|\bchrup|\bpaluszk|\blay\b|\bchips|\bwafl|\bdraz|\bdosfarm|\borbit|\bwrigley|\bhalls|\bbombonier|\bmerci|\brafaello|\bgrzeski|\bprince polo|\bciastk|\bmarkiza|\bpetit beur|\bkrowk|\bzelki|\bmichaszk|\bpszczolk|\bpaluszek franc|\bsnickers|\btwix|\bm m\b|\bmars|\bkinder|\bnutella|\bkrem nutella|\bpopcorn|\borzeszk|\bgumy?\b|\bmentos|\btic tac|\bjogusie|\bslodkie serca|\bwulkan|\bgofry/,
  ],
  [
    'Artykuły spożywcze suche',
    /\bmakaron|\bkasza|\bryz\b|\bmaka\b|\bcukier\b|\bsol\b|\bolej\b|\boleo\b|\bocet|\bprzypraw|\bsos\b|\bzupa|\bkubek|\brosol|\bmajonez|\bketchup|\bmusztard|\bchrzan|\bdzem|\bkonfitur|\bkonserw|\bpuszk|\bplatki|\bbudyn|\bgalaretk|\bmiod\b|\bbulka tarta|\bpassata|\bkoncentrat|\bkukurydz|\bfasola|\bgroch|\bmus owoc|\bzur\b|\bbarszcz|\bmaggi|\bknorr|\bwiniary|\binterjarek|\bprymat|\bcynamon|\bkurkum|\bgorczyc|\bpieprz|\bpapryka (slodka|ostra|mielona)|\bziola|\bliscie|\blutenic|\bajvar|\bslo[ij]k|\bogorki konserw|\bbrzoskwinie|\bananas|\bpomidory (cale|krojone)|\bsmietan fix|\bsuchar|\bkrakers|\bamino|\bpasztet/,
  ],
]

/** Drugi przebieg dla nazw, których nie złapały reguły główne. */
const EXTRA: [FoodWarehouseCategory, RegExp][] = [
  [
    'Usługi (nie towar)',
    /\bdostaw|\bwysylk|\bpaczkomat|\benergia elektr|\bfinansowanie|\bczyszczenie|\bkoszt\b|\bmaterialy\b/,
  ],
  ['Napoje', /\brockstar|\bmtn dew|\bmirinda|\bwhisky|\bwodk|\bjalowiec|\bwino\b|\blikier|\bluczniczka|\bshake\b/],
  [
    'Surowce cukiernicze i piekarskie',
    /\bstabilizator|\baromat|\bbaza mleczna|\bchockex|\bcredi|\bpremix|\bglazura|\bfruzelin|\bkrem (eden|toffi|cremolux|karpatka)|\bkrokant|\bmarmolada|\bmieszanka keks|\bdaktyle|\bbakels|\bbraun|\bprospon|\bjabex|\bkajmak|\bic \w+ wo|\bwo \d+ kg|\bhostia|\bbuciki cukrow|\balfabet/,
  ],
  ['Opakowania i dekoracje cukiernicze', /\barkusz|\bfolia|\bkub\b|\bkubki/],
  [
    'Chemia i higiena',
    /\bbalsam do naczyn|\bbrudpur|\bdruciak|\bchust|\bgillette|\bgranulat na mrowk|\bclipper|\bplyn\b/,
  ],
  ['Leki i suplementy', /\bibum|\bkapsulk/],
  ['Kwiaty i znicze', /\beustoma|\bkora sciolk|\bstorczyk|\bhortensj/],
  ['Wyposażenie i sprzęt', /\bfrytkownic|\bgrunt akryl/],
  ['Lody i mrożonki', /\bal (originals|zapp)|\bfamilijne|\bkrokiety|\bpyzy|\bkluski? sl/],
  [
    'Słodycze i przekąski',
    /\bprecl|\bbiszkopt|\bchupa|\bcheetos|\bcht |\bgoplana|\bjezyki|\bdelicje|\bpiernik|\brurka z kremem|\bjogus|\blger|\bpasja|\bzwierzaki|\bmads\b|\bbaton/,
  ],
  [
    'Mięso, wędliny i ryby',
    /\bpieczen|\bsalami|\bluncheon|\bkrolewsk|\bgolonk|\bgalareta drob|\bzawijaniec|\bbiala surowa|\bczarne\b/,
  ],
  ['Pieczywo i wyroby cukiernicze', /\bcannolo|\bkanapka|\bdrozdzowe|\bbabeczki|\bkorpus/],
  ['Nabiał i jaja', /\bdeser laciat|\bdeser\b/],
  ['Owoce i warzywa', /\bmalin|\bkoper|\btruskawk\w* \d+g|\bborowk|\bjagod\w* \d+g/],
  [
    'Artykuły spożywcze suche',
    /\bgroszek|\bmieszanka \d|\bdania gotowe|\bogorki|\bsalatka|\bpowidl|\bzurawin|\bmanna|\brodzynki|\bkluska|\bprzysmak/,
  ],
  ['Usługi (nie towar)', /odbior odpadow|pobieranie probek|przedplata|okulary korekc/],
  ['Napoje', /napoj|nfc\d|sok z /],
  ['Lody i mrożonki', /\bnor |\bojcowizna|\bpizza|\bposilki gotowe|\bkoreczki/],
  [
    'Surowce cukiernicze i piekarskie',
    /\borzech|\bwiorki|\bskrobia|\bsyrop gluk|\bsaftbinder|\bvankrem|\bsoda\b|\bpolcukier|\btylki|\bmisie cukrow|\bzestaw cukrow/,
  ],
  [
    'Opakowania i dekoracje cukiernicze',
    /\bpolpergamin|\bpapier pakow|\bwor\b|\bworek|\brek ld|\bserweta|\btorebka|\broll dekor|\btasma dekor|\bszampanka ps|\bperfectbig/,
  ],
  ['Chemia i higiena', /\brecznik|\brekawic|\bmikrofibr|\bmyjnia/],
  ['Owoce i warzywa', /\bszczypior|\bnatka|\bsurowka|\bziel\w* ciet/],
  ['Pieczywo i wyroby cukiernicze', /\bpaluch/],
  [
    'Słodycze i przekąski',
    /\bsunny family|\broshen|\bmichalki|\bmister ron|\bvobro|\btalarki|\bprazynki|\bhalss|\bwawel|\bmieszko|\bczokowafle/,
  ],
  ['Kawa i herbata', /\bherb\b|\btymian/],
  ['Artykuły spożywcze suche', /\bvegat|\bvegeta|\boliwa|\bprzecier|\bprzypr|\bzelfix|\bsyrop lowicz|\bt goo|\bsm lis/],
  ['Wyposażenie i sprzęt', /\bzestaw komputer|\bups\b|\bzestaw kl i mysz/],
]

export function foodWarehouseCategory(name: string): FoodWarehouseCategory {
  const n = norm(name)
  for (const [cat, re] of RULES) if (re.test(n)) return cat
  for (const [cat, re] of EXTRA) if (re.test(n)) return cat
  return 'Pozostałe'
}

/** Pozycje, których nie trzymamy na stanie (usługi) — ukrywamy je w magazynie. */
export function isFoodNonStock(cat: string): boolean {
  return cat === 'Usługi (nie towar)'
}
