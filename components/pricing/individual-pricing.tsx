import { MessageCircle, Phone } from 'lucide-react'
import { cn } from '@/lib/utils'
import { INDIVIDUAL_PRICE_LABEL, PRICING_PHONE, PRICING_PHONE_HREF, PRICING_WHATSAPP_HREF } from '@/lib/pricing/visibility'

const AUDIENCES = [
  { id: 'cennik-firmy', title: 'Dla firm', text: 'JDG i spółki: faktury i KSeF, dokumenty kosztowe, podatki, ZUS, kadry i asystentka MiSKA na WhatsApp.' },
  { id: 'cennik-biura', title: 'Dla biur rachunkowych', text: 'Panel księgowej i wszyscy klienci biura w jednym miejscu, KSeF klientów pobierany codziennie.' },
  { id: 'cennik-prywatnie', title: 'Prywatnie', text: 'Własny PIT-37, PIT-36, PIT-38 lub PIT-28, odczyt PIT-11 przez AI i pytania do MiSKI.' },
]

/** Zamiast cennika: informacja, że cena jest ustalana indywidualnie, z telefonem i WhatsApp. */
export function IndividualPricing({ className }: { className?: string }) {
  return (
    <div className={cn('space-y-5', className)}>
      <div className="grid gap-3 md:grid-cols-3">
        {AUDIENCES.map(a => (
          <div key={a.id} id={a.id} className="flex flex-col gap-2 rounded-2xl border bg-card p-4 text-left">
            <p className="font-semibold">{a.title}</p>
            <p className="text-lg font-bold leading-tight text-primary">{INDIVIDUAL_PRICE_LABEL}</p>
            <p className="text-sm text-muted-foreground">{a.text}</p>
          </div>
        ))}
      </div>
      <div className="mx-auto flex max-w-2xl flex-col items-center gap-3 rounded-2xl border bg-card p-5 text-center">
        <p className="text-sm text-muted-foreground">
          Cenę dopasowujemy do wielkości firmy, liczby dokumentów i potrzebnych modułów. Zadzwoń albo napisz, a przygotujemy propozycję.
        </p>
        <div className="flex flex-wrap justify-center gap-2">
          <a href={PRICING_PHONE_HREF} className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold !text-primary-foreground transition hover:brightness-110">
            <Phone className="h-4 w-4" /> Zadzwoń: {PRICING_PHONE}
          </a>
          <a href={PRICING_WHATSAPP_HREF} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 rounded-lg border px-4 py-2 text-sm font-semibold !text-foreground transition hover:border-primary">
            <MessageCircle className="h-4 w-4" /> Napisz na WhatsApp
          </a>
        </div>
      </div>
    </div>
  )
}
