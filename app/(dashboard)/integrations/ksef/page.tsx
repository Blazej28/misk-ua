'use client'

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { 
  FileText, 
  ArrowLeft, 
  Clock, 
  CheckCircle2, 
  AlertCircle,
  Download,
  Upload,
  Key,
  Building2,
  Shield,
  Info
} from 'lucide-react'
import Link from 'next/link'
import { useApp } from '@/lib/context'

export default function KsefIntegrationPage() {
  const { activeCompany } = useApp()

  if (!activeCompany) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[400px] text-center">
        <FileText className="h-12 w-12 text-muted-foreground mb-4" />
        <h2 className="text-xl font-semibold mb-2">Wybierz firme</h2>
        <p className="text-muted-foreground">
          Aby skonfigurowac KSeF, najpierw wybierz firme z listy.
        </p>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {/* Header with back button */}
      <div className="flex items-center gap-4">
        <Button variant="ghost" size="icon" asChild>
          <Link href="/integrations">
            <ArrowLeft className="h-4 w-4" />
          </Link>
        </Button>
        <div className="flex-1">
          <div className="flex items-center gap-3">
            <FileText className="h-8 w-8 text-blue-600" />
            <div>
              <h1 className="text-2xl font-bold tracking-tight">KSeF</h1>
              <p className="text-muted-foreground">
                Krajowy System e-Faktur dla {activeCompany.name}
              </p>
            </div>
          </div>
        </div>
        <Badge variant="outline" className="flex items-center gap-1">
          <Clock className="h-3 w-3" />
          W przygotowaniu
        </Badge>
      </div>

      {/* Coming Soon Alert */}
      <Alert>
        <Info className="h-4 w-4" />
        <AlertTitle>Integracja w przygotowaniu</AlertTitle>
        <AlertDescription>
          Integracja z KSeF jest obecnie w fazie rozwoju. Ponizej znajdziesz podglad planowanych funkcji.
          Powiadomimy Cie, gdy integracja bedzie gotowa do uzycia.
        </AlertDescription>
      </Alert>

      {/* Main Content */}
      <Tabs defaultValue="overview" className="space-y-6">
        <TabsList>
          <TabsTrigger value="overview">Przeglad</TabsTrigger>
          <TabsTrigger value="config" disabled>Konfiguracja</TabsTrigger>
          <TabsTrigger value="invoices" disabled>Faktury</TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="space-y-6">
          {/* Features Grid */}
          <div className="grid gap-4 md:grid-cols-2">
            <Card>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <Download className="h-5 w-5 text-green-600" />
                  <CardTitle className="text-base">Pobieranie faktur kosztowych</CardTitle>
                </div>
              </CardHeader>
              <CardContent>
                <CardDescription>
                  Automatyczne pobieranie faktur kosztowych z KSeF. 
                  Faktury beda automatycznie importowane do systemu i gotowe do ksiegowania.
                </CardDescription>
                <div className="mt-4">
                  <Badge variant="secondary">Planowane</Badge>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <Upload className="h-5 w-5 text-blue-600" />
                  <CardTitle className="text-base">Wysylanie faktur sprzedazowych</CardTitle>
                </div>
              </CardHeader>
              <CardContent>
                <CardDescription>
                  Wysylanie faktur sprzedazowych do KSeF bezposrednio z systemu.
                  Automatyczna walidacja i potwierdzenie wyslania.
                </CardDescription>
                <div className="mt-4">
                  <Badge variant="outline">W przyszlosci</Badge>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <Shield className="h-5 w-5 text-purple-600" />
                  <CardTitle className="text-base">Bezpieczna autoryzacja</CardTitle>
                </div>
              </CardHeader>
              <CardContent>
                <CardDescription>
                  Autoryzacja przez token lub podpis kwalifikowany.
                  Pelna zgodnosc z wymaganiami Ministerstwa Finansow.
                </CardDescription>
                <div className="mt-4">
                  <Badge variant="secondary">Planowane</Badge>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                  <CardTitle className="text-base">Automatyczna synchronizacja</CardTitle>
                </div>
              </CardHeader>
              <CardContent>
                <CardDescription>
                  Cykliczne sprawdzanie nowych faktur w KSeF.
                  Powiadomienia o nowych dokumentach wymagajacych uwagi.
                </CardDescription>
                <div className="mt-4">
                  <Badge variant="secondary">Planowane</Badge>
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Company Info Preview */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2">
                <Building2 className="h-5 w-5" />
                Dane firmy do integracji
              </CardTitle>
              <CardDescription>
                Te dane beda uzyte do polaczenia z KSeF
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <Label className="text-muted-foreground">Nazwa firmy</Label>
                  <p className="font-medium">{activeCompany.name}</p>
                </div>
                <div className="space-y-2">
                  <Label className="text-muted-foreground">NIP</Label>
                  <p className="font-medium">{activeCompany.nip || 'Nie podano'}</p>
                </div>
              </div>
              
              {!activeCompany.nip && (
                <Alert variant="destructive">
                  <AlertCircle className="h-4 w-4" />
                  <AlertTitle>Brak NIP</AlertTitle>
                  <AlertDescription>
                    Do integracji z KSeF wymagany jest NIP firmy. 
                    Uzupelnij dane firmy przed aktywacja integracji.
                  </AlertDescription>
                </Alert>
              )}
            </CardContent>
          </Card>

          {/* Configuration Preview (Disabled) */}
          <Card className="opacity-60">
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2">
                <Key className="h-5 w-5" />
                Token autoryzacyjny
              </CardTitle>
              <CardDescription>
                Token zostanie wygenerowany w Ministerstwie Finansow
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="token">Token KSeF</Label>
                <Input 
                  id="token" 
                  placeholder="Wprowadz token autoryzacyjny..." 
                  disabled 
                />
              </div>
              <Button disabled className="w-full">
                <Shield className="h-4 w-4 mr-2" />
                Polacz z KSeF
              </Button>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="config">
          {/* Placeholder - will be enabled when integration is ready */}
        </TabsContent>

        <TabsContent value="invoices">
          {/* Placeholder - will be enabled when integration is ready */}
        </TabsContent>
      </Tabs>
    </div>
  )
}
