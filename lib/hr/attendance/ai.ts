import { generateTextTracked } from '@/lib/ai/tracked'
import { matchWorker, parseSimple, type MonthRow, type WorkerLite } from './rows'
import { monthRowSchema } from './rows-schema'
import { AI_MODELS } from '@/lib/ai/models'

const MODEL = process.env.ATTENDANCE_AI_MODEL || AI_MODELS.fast

const PROMPT = `Jesteś asystentem kadrowym. Użytkownik podał (często dyktując, z literówkami) listę zleceniobiorców
i liczbę godzin na dany miesiąc, czasem z urlopami lub dniami wolnymi. Dopasuj każdą osobę do kartoteki
(po nazwisku, uwzględniając literówki i odmianę) i zwróć WYŁĄCZNIE linie w formacie:

ID|godziny|tryb|nieobecności

- ID: identyfikator z kartoteki (dokładnie jak w liście). Jeśli osoby nie ma w kartotece, napisz BRAK|<tekst z wiadomości>.
- godziny: liczba godzin w miesiącu (kropka dziesiętna). Gdy podano „pełny etat”/„cały miesiąc”, wpisz PELNY.
- tryb: "even" gdy użytkownik chce godziny rozłożone równo / po tyle samo godzin dziennie, "full" gdy chce pełne dni po 8 h od początku miesiąca, w przeciwnym razie "random" (losowo 2–10 h dziennie).
- nieobecności: dni miesiąca z typem, np. "5-9 urlop, 12 wolne, 20-21 choroba" (typy: urlop, wolne, choroba, nieobecnosc). Puste, gdy brak.
  Gdy podano datę rozpoczęcia pracy w trakcie miesiąca („od 15-go”), oznacz dni wcześniejsze jako "1-14 wolne".
Jeśli użytkownik napisał coś w stylu „wszyscy 160” albo „reszta 80”, zastosuj to do pozostałych osób z kartoteki, które nie zostały wymienione osobno.
Nie dodawaj żadnych komentarzy.`

export async function parseWithAi(
  text: string,
  workers: WorkerLite[],
  fullHours: number,
): Promise<{ rows: MonthRow[]; unmatched: string[]; usedAi: boolean }> {
  const list = workers.map(w => `${w.id} – ${w.last_name} ${w.first_name}`).join('\n')
  try {
    const { text: out } = await generateTextTracked(
      { source: 'hr_attendance_parse' },
      {
        model: MODEL,
        maxOutputTokens: 4000,
        abortSignal: AbortSignal.timeout(45_000),
        messages: [
          {
            role: 'user',
            content: `${PROMPT}\n\nKartoteka:\n${list}\n\nWiadomość użytkownika:\n${text.slice(0, 8000)}`,
          },
        ],
      },
    )
    const rows: MonthRow[] = []
    const unmatched: string[] = []
    const ids = new Set(workers.map(w => w.id))
    for (const line of out.split('\n')) {
      const f = line.split('|').map(s => s.trim())
      if (f.length < 2) continue
      if (f[0] === 'BRAK') {
        unmatched.push(f.slice(1).join(' '))
        continue
      }
      if (!ids.has(f[0])) {
        const w = matchWorker(f[0], workers)
        if (!w) continue
        f[0] = w.id
      }
      const hours = /^pe/i.test(f[1]) ? fullHours : Number(f[1].replace(',', '.'))
      const r = monthRowSchema.safeParse({
        worker_id: f[0],
        hours,
        mode: f[2] === 'even' || f[2] === 'full' ? f[2] : 'random',
        absences: f[3] ?? '',
      })
      if (r.success && !rows.some(x => x.worker_id === r.data.worker_id)) rows.push(r.data)
    }
    if (rows.length > 0 || unmatched.length > 0) return { rows, unmatched, usedAi: true }
  } catch (e) {
    console.error('[attendance] AI parse failed', (e as Error).message)
  }
  const simple = parseSimple(text, workers)
  return {
    rows: simple.rows.map(r => monthRowSchema.parse(r)),
    unmatched: simple.unmatched,
    usedAi: false,
  }
}
