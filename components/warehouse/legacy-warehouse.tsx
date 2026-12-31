'use client'

import { Package } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'

/**
 * Zastępczy ekran Magazynu, gdy magazyn z faktur zakupu nie jest dostępny (brak skryptu SQL albo błąd wczytywania).
 * Dawniej pokazywał przykładowe dane testowe; teraz tylko wyjaśnia, co zrobić.
 */
export function LegacyWarehouse() {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2 text-base">
          <Package className="h-4 w-4" /> Magazyn
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-2 text-sm text-muted-foreground">
        <p>
          Magazyn liczy stany z pozycji faktur zakupu (KSeF i zdjęcia) i z faktur sprzedaży. Nie udało się go teraz
          wczytać.
        </p>
        <p>
          Jeśli wyżej jest komunikat o skrypcie SQL, uruchom go w Supabase. W innym wypadku odśwież stronę za chwilę.
        </p>
      </CardContent>
    </Card>
  )
}
