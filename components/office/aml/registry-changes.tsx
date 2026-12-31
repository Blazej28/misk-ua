import { AML_COUNTRY, AML_T } from '@/lib/aml/texts'
import type { RegistryHistory } from '@/lib/registry/registry-history'

const T = AML_T.card
const at = (iso: string) => new Date(iso).toLocaleString(AML_COUNTRY.locale, { dateStyle: 'short', timeStyle: 'short' })

/** Karta AML: stan firmy w wykazie VAT i CEIDG oraz historia zmian w rejestrach (codzienne sprawdzanie). */
export function RegistryChanges({ registry }: { registry: RegistryHistory | null }) {
  return (
    <section className="space-y-2 rounded-md border p-3">
      <h3 className="font-semibold">{T.watchTitle}</h3>
      <p className="text-xs text-muted-foreground">{T.watchHint}</p>
      {!registry ? (
        <p className="text-red-700 dark:text-red-300">{T.watchError}</p>
      ) : (
        <>
          {registry.states.length === 0 && <p className="text-muted-foreground">{T.watchPending}</p>}
          {registry.states.map(s => (
            <p key={s.source}>
              {T.watchNames[s.source]}: <b>{s.status}</b>{' '}
              <span className="text-xs text-muted-foreground">
                ({T.watchChecked} {at(s.checked_at)}, {T.watchSince} {at(s.first_checked_at)})
              </span>
            </p>
          ))}
          {registry.changes.length > 0 ? (
            <ul className="max-h-64 space-y-1 overflow-y-auto">
              {registry.changes.map(c => (
                <li key={c.id} className={c.important ? 'text-red-700 dark:text-red-300' : undefined}>
                  <span className="text-xs text-muted-foreground">{at(c.detected_at)}</span> · {T.watchNames[c.source]}:{' '}
                  {c.changes.map(x => x.text).join('; ')}
                </li>
              ))}
            </ul>
          ) : (
            registry.states.length > 0 && <p className="text-muted-foreground">{T.watchNone}</p>
          )}
        </>
      )}
    </section>
  )
}
