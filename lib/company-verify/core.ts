/**
 * Potwierdzenie, że firma (NIP) należy do osoby, która ją założyła w MiSK – logika bez bazy (testy).
 * Dowody: połączenie z KSeF dla tego NIP (tylko PL), rachunek z połączenia z bankiem, którego właścicielem
 * wg banku jest ta firma (nazwa posiadacza) albo – w PL – rachunek z białej listy VAT dla tego NIP,
 * albo ręczne potwierdzenie superadmina.
 */

export type VerifyMethod =
  | "legacy"
  | "ksef"
  | "bank_whitelist"
  | "bank_holder"
  | "admin"
  | "demo";

export interface CompanyVerifyRow {
  nip: string | null;
  is_demo?: boolean | null;
  owner_verified_at?: string | null;
}

/** Firma wymaga potwierdzenia: ma NIP, nie jest demo i nie ma jeszcze daty potwierdzenia. */
export function needsVerification(c: CompanyVerifyRow): boolean {
  if (c.is_demo) return false;
  if (c.owner_verified_at) return false;
  return digits(c.nip).length > 0;
}

export const digits = (s: string | null | undefined) =>
  (s ?? "").replace(/\D/g, "");

/** Słowa form prawnych i ogólne (po normalizacji), pomijane przy porównaniu nazw. */
const STOP = new Set(
  (
    "sp spolka z o oo zoo s a sa k ska sj spk psa sro s r o as ks vos v o s tov тов пп фоп ltd gmbh inc llc " +
    "komandytowa komandytowo akcyjna jawna cywilna partnerska ograniczona ograniczonej odpowiedzialnoscia " +
    "fhu phu ppuh phu zaklad firma przedsiebiorstwo spol spoločnosť spolocnost"
  ).split(" "),
);

/** Nazwa do porównania: małe litery bez ogonków, bez form prawnych, cudzysłowów i znaków. */
export function normalizeName(s: string | null | undefined): string {
  return (s ?? "")
    .toLowerCase()
    .replace(/ł/g, "l")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .split(" ")
    .filter((w) => w && !STOP.has(w))
    .join(" ");
}

/**
 * Posiadacz rachunku (wg banku) to ta firma: po odrzuceniu form prawnych nazwy są równe albo wszystkie znaczące
 * słowa (≥3 znaki, co najmniej 2) krótszej nazwy są w dłuższej. Np. „PICO BELLO SP. Z O.O.” ↔ „Pico Bello sp. z o.o.”.
 */
export function holderMatchesCompany(
  holder: string | null | undefined,
  company: string | null | undefined,
): boolean {
  const a = normalizeName(holder);
  const b = normalizeName(company);
  if (!a || !b) return false;
  if (a === b) return a.length >= 4;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  if (short.replace(/\s/g, "").length < 4) return false;
  const words = short.split(" ").filter((w) => w.length >= 3);
  // Jedno słowo musi zgadzać się w całości (wyżej); częściowe dopasowanie tylko przy co najmniej 2 słowach
  if (words.length < 2) return false;
  const longWords = new Set(long.split(" "));
  return words.every((w) => longWords.has(w));
}
