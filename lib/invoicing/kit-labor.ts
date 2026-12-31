/**
 * Propozycja robocizny (zł netto za j.m.) dla zestawów systemów suchej zabudowy (Rigips),
 * gdy zestaw trafia do cennika usług. Wartość zapisuje się jako propozycja (na czerwono, do zatwierdzenia).
 * Stawki: montaż rusztu, płyt i izolacji ze szpachlowaniem spoin, bez malowania (rynek 2026, ok. ±20%).
 * Dla innych zestawów zwraca null: robociznę zaproponuje AI albo wpisze użytkownik.
 */
export function kitLaborProposal(name: string, category?: string | null): { labor: number; note: string } | null {
  const s = `${category ?? ''} ${name}`.toLowerCase()
  if (!/rigips|\bgk|karton|sucha zabudowa|ściana działowa|sufit podwieszany|okładzina|przedścianka|suchy tynk/.test(s))
    return null
  const note = (what: string) =>
    `Propozycja: typowa robocizna dla ${what} (montaż rusztu, płyt, izolacji i spoinowanie, bez malowania). Sprawdź i zatwierdź.`
  if (/suchy tynk/.test(s)) return { labor: 35, note: note('suchego tynku na kleju') }
  if (/sufit/.test(s)) {
    const two = /2\s*×\s*12,5|2\s*x\s*12,5/.test(s)
    const lvl2 = /dwupoziom/.test(s)
    return {
      labor: (lvl2 ? 75 : 65) + (two ? 15 : 0),
      note: note(
        `sufitu podwieszanego (${lvl2 ? 'ruszt dwupoziomowy' : 'ruszt jednopoziomowy'}, ${two ? '2 warstwy' : '1 warstwa'} płyt)`,
      ),
    }
  }
  if (/przedścianka/.test(s)) return { labor: 70, note: note('przedścianki wolnostojącej') }
  if (/okładzina/.test(s)) {
    const two = /2\s*×\s*12,5/.test(s)
    return { labor: two ? 65 : 50, note: note(`okładziny ściany na ruszcie (${two ? '2 warstwy' : '1 warstwa'} płyt)`) }
  }
  if (/ściana wysoka/.test(s)) {
    const labor = /4\s*×\s*cw/.test(s) ? 140 : /2\s*×\s*cw/.test(s) ? 110 : 100
    return { labor, note: note('ściany wysokiej (duża wysokość, rusztowanie)') }
  }
  // ściany działowe
  let labor = 60
  let what = 'ściany działowej, 1 warstwa płyt z każdej strony'
  if (/2\s*×\s*12,5|2\s*×\s*15|2\s*×\s*pro|pro \+ rigidur|\+ płyta środkowa/.test(s)) {
    labor = 80
    what = 'ściany działowej, 2 warstwy płyt z każdej strony'
  } else if (/rigidur h obustronnie|glasroc|aquaroc/.test(s)) {
    labor = 72
    what = 'ściany działowej z płyt specjalnych (gipsowo-włóknowe / cementowe)'
  }
  if (/podwójny ruszt/.test(s)) {
    labor += 20
    what += ', podwójny ruszt'
  } else if (/2\s*×\s*cw/.test(s)) {
    labor += 8
    what += ', skręcone profile'
  } else if (/zagęszcz|co 40 cm/.test(s)) {
    labor += 4
    what += ', zagęszczony ruszt'
  }
  return { labor, note: note(what) }
}
