'use client'

import { useApp } from '@/lib/context'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { toast } from 'sonner'
import { useState } from 'react'

export default function DeclarationsPage() {
  const { activeCompany } = useApp()
  const [declarationType, setDeclarationType] = useState('rca')
  const [year, setYear] = useState(new Date().getFullYear().toString())
  const [month, setMonth] = useState((new Date().getMonth() + 1).toString())

  const handleGenerateDeclaration = async () => {
    try {
      toast.loading('Generowanie projektu deklaracji...')
      // API call would go here
      toast.success('Projekt deklaracji wygenerowany (demo)')
    } catch (error) {
      toast.error('Błąd podczas generowania deklaracji')
    }
  }

  const declarationInfo: Record<string, { label: string; desc: string }> = {
    rca: { label: 'RCA - Rejestracja do ZUS', desc: 'Rejestracja pracownika w ZUS' },
    rza: { label: 'RZA - Zmiana danych', desc: 'Zmiana danych w rejestracji ZUS' },
    rsa: { label: 'RSA - Skreślenie', desc: 'Skreślenie z ubezpieczenia ZUS' },
    dra: { label: 'DRA - Wniosek dochodowy', desc: 'Wniosek dochodowy do ZUS' },
    pit_4r: { label: 'PIT-4R - Zeznanie pracownika', desc: 'Roczne zeznanie podatkowe pracownika' },
    pit_11: { label: 'PIT-11 - Informacja o przychodach', desc: 'Informacja o przychodach i potrąceniach' },
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Deklaracje i zeznania</h1>
        <p className="text-gray-600 mt-2">Generuj projekty deklaracji ZUS, PIT, PPK i PFRON do weryfikacji</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Generator deklaracji</CardTitle>
          <CardDescription>Wybierz typ deklaracji i okres</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid md:grid-cols-2 gap-4">
            <div>
              <Label>Typ deklaracji</Label>
              <Select value={declarationType} onValueChange={setDeclarationType}>
                <SelectTrigger className="mt-1">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="rca">RCA - Rejestracja</SelectItem>
                  <SelectItem value="rza">RZA - Zmiana danych</SelectItem>
                  <SelectItem value="rsa">RSA - Skreślenie</SelectItem>
                  <SelectItem value="dra">DRA - Wniosek dochodowy</SelectItem>
                  <SelectItem value="pit_4r">PIT-4R - Zeznanie</SelectItem>
                  <SelectItem value="pit_11">PIT-11 - Informacja</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div>
              <Label>Rok</Label>
              <Input
                type="number"
                value={year}
                onChange={(e) => setYear(e.target.value)}
                className="mt-1"
              />
            </div>
          </div>

          {['rca', 'rza', 'rsa', 'dra'].includes(declarationType) && (
            <div>
              <Label>Miesiąc</Label>
              <Select value={month} onValueChange={setMonth}>
                <SelectTrigger className="mt-1">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Array.from({ length: 12 }, (_, i) => (
                    <SelectItem key={i + 1} value={(i + 1).toString()}>
                      {new Date(2026, i, 1).toLocaleDateString('pl-PL', { month: 'long' })}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          <Button onClick={handleGenerateDeclaration} className="w-full">
            Generuj projekt
          </Button>
        </CardContent>
      </Card>

      <div className="grid md:grid-cols-2 gap-4">
        {Object.entries(declarationInfo).map(([key, info]) => (
          <Card key={key}>
            <CardHeader>
              <CardTitle className="text-base">{info.label}</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-sm text-gray-600 mb-4">{info.desc}</p>
              <Button variant="outline" size="sm" className="w-full">
                Podgląd projektu
              </Button>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card className="bg-amber-50 border-amber-200">
        <CardHeader>
          <CardTitle className="text-amber-900">Status: Projekty do weryfikacji</CardTitle>
        </CardHeader>
        <CardContent className="text-amber-800">
          <p className="text-sm">Wszystkie wygenerowane deklaracje są tylko projektami. Nie są automatycznie wysyłane do ZUS/urzędów skarbowych. Wymagają ręcznej weryfikacji i zatwierdzenia przez uprawnioną osobę. Pełna integracja z systemami rządowymi wymaga konfiguracji e-podpisu i certyfikatów.</p>
        </CardContent>
      </Card>
    </div>
  )
}
