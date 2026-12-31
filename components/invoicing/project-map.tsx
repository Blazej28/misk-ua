'use client'

import { ExternalLink, MapPin, Navigation } from 'lucide-react'
import { BUDGET_T } from '@/lib/invoicing/project-budget-texts'

/** Mapa miejsca realizacji projektu (adres z „Edytuj” → „Adres realizacji”). */
export function ProjectMap({ address }: { address: string }) {
  const q = encodeURIComponent(address)
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-semibold">
          <MapPin className="h-4 w-4" /> {BUDGET_T.mapTitle}
        </h2>
        <div className="flex gap-3 text-sm">
          <a
            className="flex items-center gap-1 text-primary hover:underline"
            href={`https://www.google.com/maps/search/?api=1&query=${q}`}
            target="_blank"
            rel="noreferrer"
          >
            <ExternalLink className="h-3.5 w-3.5" /> {BUDGET_T.mapOpen}
          </a>
          <a
            className="flex items-center gap-1 text-primary hover:underline"
            href={`https://www.google.com/maps/dir/?api=1&destination=${q}`}
            target="_blank"
            rel="noreferrer"
          >
            <Navigation className="h-3.5 w-3.5" /> {BUDGET_T.mapRoute}
          </a>
        </div>
      </div>
      <p className="text-sm text-muted-foreground">{address}</p>
      <iframe
        title={BUDGET_T.mapTitle}
        className="h-64 w-full rounded-lg border"
        loading="lazy"
        referrerPolicy="no-referrer-when-downgrade"
        src={`https://maps.google.com/maps?q=${q}&z=15&output=embed`}
      />
    </div>
  )
}
