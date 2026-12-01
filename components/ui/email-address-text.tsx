/**
 * Adres e-mail, który łamie się tylko przed „@” (nigdy w środku nazwy, np. „the-” / „goldfish@…”).
 * Na wąskim ekranie: „the-goldfish” w jednej linii, „@dokumenty.mojasuperksiegowa.pl” w następnej.
 */
export function EmailAddressText({ address, className = '' }: { address: string; className?: string }) {
  const at = address.lastIndexOf('@')
  if (at < 1) return <span className={`whitespace-nowrap ${className}`}>{address}</span>
  return (
    <span className={className}>
      <span className="whitespace-nowrap">{address.slice(0, at)}</span>
      <wbr />
      <span className="whitespace-nowrap">{address.slice(at)}</span>
    </span>
  )
}
