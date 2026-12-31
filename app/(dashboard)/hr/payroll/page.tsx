'use client'

import { useApp } from '@/lib/context'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Link as LinkIcon, FileText, Calculator, FileCheck, FileCode2 } from 'lucide-react'
import Link from 'next/link'

export default function PayrollPage() {
  const { activeCompany } = useApp()

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Kadry i Płace</h1>
        <p className="text-gray-600 mt-2">
          Zaawansowany system zarządzania wynagro​dzeniami z kalkulacją ZUS, PIT, PPK i PFRON
        </p>
      </div>

      <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
        <Link href="/hr/payroll/calculator">
          <Card className="cursor-pointer hover:shadow-md transition-shadow h-full">
            <CardHeader>
              <div className="flex items-center gap-2">
                <Calculator className="w-5 h-5 text-blue-600" />
                <CardTitle>Kalkulator wynagrodzeń</CardTitle>
              </div>
              <CardDescription>Obliczaj wynagrodzenia dla każdego typu umowy</CardDescription>
            </CardHeader>
            <CardContent>
              <p className="text-sm text-gray-600">
                Natychmiastowe obliczenia brutto → netto z uwzględnieniem wszystkich składek ZUS, PIT i PPK.
              </p>
            </CardContent>
          </Card>
        </Link>

        <Link href="/hr/payroll/lists">
          <Card className="cursor-pointer hover:shadow-md transition-shadow h-full">
            <CardHeader>
              <div className="flex items-center gap-2">
                <FileText className="w-5 h-5 text-green-700 dark:text-green-400" />
                <CardTitle>Listy wynagrodzeń</CardTitle>
              </div>
              <CardDescription>Zarządzaj listami wynagrodzeń i pracownikami</CardDescription>
            </CardHeader>
            <CardContent>
              <p className="text-sm text-gray-600">
                Twórz, edytuj i zatwierdza​j listy wynagrodzeń. Pełny workflow od projektu do wypłaty.
              </p>
            </CardContent>
          </Card>
        </Link>

        <Link href="/hr/deklaracje">
          <Card className="cursor-pointer hover:shadow-md transition-shadow h-full">
            <CardHeader>
              <div className="flex items-center gap-2">
                <FileCheck className="w-5 h-5 text-orange-700 dark:text-orange-400" />
                <CardTitle>Deklaracje PIT-11, PIT-4R</CardTitle>
              </div>
              <CardDescription>Roczne deklaracje z list płac i rachunków</CardDescription>
            </CardHeader>
            <CardContent>
              <p className="text-sm text-gray-600">
                PIT-11 dla każdej osoby, PIT-4R i PIT-8AR. Pliki ZUS (DRA, RCA, RSA w KEDU) są w ZUS klientów.
              </p>
            </CardContent>
          </Card>
        </Link>

        <Link href="/hr/kedu">
          <Card className="cursor-pointer hover:shadow-md transition-shadow h-full">
            <CardHeader>
              <div className="flex items-center gap-2">
                <FileCode2 className="w-5 h-5 text-sky-700 dark:text-sky-400" />
                <CardTitle>Podgląd pliku KEDU</CardTitle>
              </div>
              <CardDescription>Deklaracje ZUS z pliku czytelnie, jak w Płatniku</CardDescription>
            </CardHeader>
            <CardContent>
              <p className="text-sm text-gray-600">
                Otwórz plik KEDU (z MiSK, Płatnika lub innego programu): DRA, RCA, RSA i zgłoszenia z kwotami, kontrola
                sum i wydruk. Plik wgrywasz potem w eZUS: Dokumenty → „Import KEDU”.
              </p>
            </CardContent>
          </Card>
        </Link>

        <Link href="/hr/payroll/settings">
          <Card className="cursor-pointer hover:shadow-md transition-shadow h-full">
            <CardHeader>
              <div className="flex items-center gap-2">
                <LinkIcon className="w-5 h-5 text-purple-600" />
                <CardTitle>Ustawienia wynagrodzeń</CardTitle>
              </div>
              <CardDescription>Skonfiguruj stawki ZUS i progi podatkowe</CardDescription>
            </CardHeader>
            <CardContent>
              <p className="text-sm text-gray-600">Zdefiniuj stawki składek, progi PIT i warunki dla każdego roku.</p>
            </CardContent>
          </Card>
        </Link>
      </div>

      <Card className="bg-blue-50 border-blue-200">
        <CardHeader>
          <CardTitle className="text-blue-900">Ważna uwaga</CardTitle>
        </CardHeader>
        <CardContent className="text-blue-800">
          <p>
            Deklaracje ZUS/PIT wygenerowane w tym systemie są tylko projektami do weryfikacji. Nie zostają automatycznie
            wysłane do urzędów. Pełna integracja z Płatnikiem wymaga dodatkowej konfiguracji i wdrożenia bezpieczeństwa
            e-podpisu.
          </p>
        </CardContent>
      </Card>
    </div>
  )
}
