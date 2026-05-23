'use client'

import { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { 
  Building2,
  Plus,
  Search,
  MoreHorizontal,
  Eye,
  Pencil,
  Users,
  FileText,
  CheckCircle2,
  XCircle,
  Loader2,
  Download,
  AlertCircle,
} from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { useApp } from '@/lib/context'
import { useDataStore } from '@/lib/store'
import { useAuth } from '@/lib/auth'
import { getUserCompanies, mockCompanyUsers } from '@/lib/mock-data'

interface NipLookupResult {
  name: string
  nip: string
  regon?: string
  krs?: string
  address?: string
  city?: string
  postalCode?: string
  street?: string
  voivodeship?: string
  legalForm?: string
}

export default function CompaniesPage() {
  const router = useRouter()
  const { viewMode, setActiveCompany } = useApp()
  const { companies, addCompany, updateCompany } = useDataStore()
  const { currentUser } = useAuth()
  const [searchQuery, setSearchQuery] = useState('')
  const [isAddDialogOpen, setIsAddDialogOpen] = useState(false)
  const [isLoadingNip, setIsLoadingNip] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [nipError, setNipError] = useState<string | null>(null)
  const [nipSuccess, setNipSuccess] = useState<string | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)
  
  const [newCompany, setNewCompany] = useState({
    name: '',
    nip: '',
    regon: '',
    krs: '',
    address: '',
    street: '',
    city: '',
    postal_code: '',
    voivodeship: '',
    tax_form: 'vat' as 'vat' | 'ryczalt' | 'kpir',
    vat_payer: true,
  })

  // Reset błędów przy otwieraniu dialogu
  useEffect(() => {
    if (isAddDialogOpen) {
      setNipError(null)
      setNipSuccess(null)
      setSaveError(null)
    }
  }, [isAddDialogOpen])

  // Pobierz dane firmy po NIP z CEIDG/GUS
  const handleLookupNip = async () => {
    if (!newCompany.nip || newCompany.nip.replace(/[-\s]/g, '').length < 10) {
      setNipError('Wprowadź pełny numer NIP (10 cyfr)')
      return
    }

    setIsLoadingNip(true)
    setNipError(null)
    setNipSuccess(null)

    try {
      const response = await fetch(`/api/company/lookup-nip?nip=${newCompany.nip}`)
      const data = await response.json()

      if (response.ok && data.success) {
        const result: NipLookupResult = data.data
        setNewCompany(prev => ({
          ...prev,
          name: result.name || prev.name,
          regon: result.regon || '',
          krs: result.krs || '',
          address: result.address || '',
          street: result.street || '',
          city: result.city || '',
          postal_code: result.postalCode || '',
          voivodeship: result.voivodeship || '',
        }))
        setNipSuccess(`Pobrano dane firmy: ${result.name}`)
      } else {
        setNipError(data.error || 'Nie znaleziono firmy o podanym NIP')
      }
    } catch (error) {
      console.error('[v0] NIP lookup error:', error)
      setNipError('Błąd podczas pobierania danych. Wprowadź dane ręcznie.')
    } finally {
      setIsLoadingNip(false)
    }
  }

  // Dodaj firmę - zapis do Supabase + lokalny store
  const handleAddCompany = async () => {
    if (!newCompany.name || !newCompany.nip) return
    if (!currentUser) {
      setSaveError('Musisz być zalogowany, aby dodać firmę')
      return
    }

    setIsSaving(true)
    setSaveError(null)

    try {
      // Zapisz do Supabase
      const response = await fetch('/api/company', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: newCompany.name,
          nip: newCompany.nip,
          regon: newCompany.regon,
          krs: newCompany.krs,
          address: newCompany.address,
          street: newCompany.street,
          city: newCompany.city,
          postalCode: newCompany.postal_code,
          voivodeship: newCompany.voivodeship,
          taxForm: newCompany.tax_form,
          vatPayer: newCompany.vat_payer,
          userId: currentUser.id,
          role: 'company_owner', // Twórca firmy jest jej właścicielem
        }),
      })

      const data = await response.json()

      if (response.ok && data.success) {
        // Dodaj też do lokalnego store (dla natychmiastowego UI)
        addCompany({
          ...newCompany,
          id: data.company.id,
          status: 'active',
        })

        // Reset formularza
        setNewCompany({
          name: '',
          nip: '',
          regon: '',
          krs: '',
          address: '',
          street: '',
          city: '',
          postal_code: '',
          voivodeship: '',
          tax_form: 'vat',
          vat_payer: true,
        })
        setIsAddDialogOpen(false)
      } else {
        setSaveError(data.error || 'Błąd podczas dodawania firmy')
      }
    } catch (error) {
      console.error('[v0] Error adding company:', error)
      setSaveError('Wystąpił błąd podczas dodawania firmy')
    } finally {
      setIsSaving(false)
    }
  }

  const handleSelectCompany = (company: typeof companies[0]) => {
    setActiveCompany(company)
    router.push('/')
  }

  // Formatuj NIP podczas wpisywania
  const handleNipChange = (value: string) => {
    // Usuń wszystko poza cyframi
    const digits = value.replace(/\D/g, '').slice(0, 10)
    setNewCompany({ ...newCompany, nip: digits })
    setNipError(null)
    setNipSuccess(null)
  }

  // Sprawdź czy użytkownik ma uprawnienia do zarządzania firmami
  // Pobierz role użytkownika ze wszystkich firm
  const userRoles = currentUser 
    ? mockCompanyUsers.filter(cu => cu.user_id === currentUser.id).map(cu => cu.role)
    : []
  
  const canManageCompanies = userRoles.some(role => 
    role === 'accountant' || 
    role === 'company_owner' || 
    role === 'company_admin' || 
    role === 'super_admin'
  )
  
  // Pobierz tylko firmy użytkownika (nie wszystkie)
  const userCompanies = currentUser ? getUserCompanies(currentUser.id) : []
  
  // Filtruj firmy użytkownika po wyszukiwaniu
  const filteredCompanies = userCompanies.filter(company =>
    company.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
    company.nip.includes(searchQuery)
  )
  
  if (!currentUser || !canManageCompanies) {
    return (
      <div className="flex items-center justify-center h-64">
        <p className="text-muted-foreground">Brak dostępu do tej strony.</p>
      </div>
    )
  }

  // Dla klientów pokazuj tylko ich firmy, dla księgowych wszystkie
  const isAccountantView = viewMode === 'accountant'

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{isAccountantView ? 'Firmy' : 'Moje firmy'}</h1>
          <p className="text-muted-foreground">
            {isAccountantView ? 'Zarządzaj firmami obsługiwanymi przez biuro' : 'Zarządzaj swoimi firmami'}
          </p>
        </div>
        <Button onClick={() => setIsAddDialogOpen(true)}>
          <Plus className="h-4 w-4 mr-2" />
          Dodaj firmę
        </Button>
      </div>

      <Card>
        <CardHeader>
          <div className="flex items-center gap-4">
            <div className="relative flex-1 max-w-sm">
              <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Szukaj firmy..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-9"
              />
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Nazwa firmy</TableHead>
                <TableHead>NIP</TableHead>
                <TableHead>Forma opodatkowania</TableHead>
                <TableHead>VAT</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="w-[70px]"></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredCompanies.map((company) => (
                <TableRow 
                  key={company.id} 
                  className="cursor-pointer hover:bg-muted/50"
                  onClick={() => handleSelectCompany(company)}
                >
                  <TableCell>
                    <div className="flex items-center gap-3">
                      <div className="p-2 rounded-lg bg-primary/10">
                        <Building2 className="h-4 w-4 text-primary" />
                      </div>
                      <div>
                        <p className="font-medium">{company.name}</p>
                        <p className="text-xs text-muted-foreground">{company.city}</p>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="font-mono text-sm">{company.nip}</TableCell>
                  <TableCell>
                    <Badge variant="outline">
                      {company.tax_form === 'vat' && 'VAT'}
                      {company.tax_form === 'ryczalt' && 'Ryczałt'}
                      {company.tax_form === 'kpir' && 'KPiR'}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    {company.vat_payer ? (
                      <Badge className="bg-emerald-500/10 text-emerald-600 border-emerald-200">
                        <CheckCircle2 className="h-3 w-3 mr-1" />
                        Tak
                      </Badge>
                    ) : (
                      <Badge variant="secondary">
                        <XCircle className="h-3 w-3 mr-1" />
                        Nie
                      </Badge>
                    )}
                  </TableCell>
                  <TableCell>
                    <Badge 
                      className={
                        company.status === 'active' 
                          ? 'bg-emerald-500/10 text-emerald-600 border-emerald-200'
                          : 'bg-gray-500/10 text-gray-600 border-gray-200'
                      }
                    >
                      {company.status === 'active' ? 'Aktywna' : 'Nieaktywna'}
                    </Badge>
                  </TableCell>
                  <TableCell onClick={(e) => e.stopPropagation()}>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon">
                          <MoreHorizontal className="h-4 w-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuLabel>Akcje</DropdownMenuLabel>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem onClick={() => router.push(`/companies/${company.id}`)}>
                          <Eye className="h-4 w-4 mr-2" />
                          Szczegóły
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => handleSelectCompany(company)}>
                          <Building2 className="h-4 w-4 mr-2" />
                          Wybierz jako aktywną
                        </DropdownMenuItem>
                        <DropdownMenuItem>
                          <Pencil className="h-4 w-4 mr-2" />
                          Edytuj
                        </DropdownMenuItem>
                        <DropdownMenuItem>
                          <Users className="h-4 w-4 mr-2" />
                          Użytkownicy
                        </DropdownMenuItem>
                        <DropdownMenuItem>
                          <FileText className="h-4 w-4 mr-2" />
                          Dokumenty
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {/* Add Company Dialog - z pobieraniem danych po NIP */}
      <Dialog open={isAddDialogOpen} onOpenChange={setIsAddDialogOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Dodaj nową firmę</DialogTitle>
            <DialogDescription>
              Wprowadź NIP, aby automatycznie pobrać dane z CEIDG/GUS lub wypełnij formularz ręcznie
            </DialogDescription>
          </DialogHeader>
          
          <div className="space-y-4">
            {/* NIP z przyciskiem pobierania */}
            <div className="space-y-2">
              <Label htmlFor="nip">NIP *</Label>
              <div className="flex gap-2">
                <Input
                  id="nip"
                  value={newCompany.nip}
                  onChange={(e) => handleNipChange(e.target.value)}
                  placeholder="Wprowadź 10 cyfr NIP"
                  className="font-mono"
                  maxLength={10}
                />
                <Button 
                  type="button" 
                  variant="outline"
                  onClick={handleLookupNip}
                  disabled={isLoadingNip || newCompany.nip.length < 10}
                >
                  {isLoadingNip ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Download className="h-4 w-4" />
                  )}
                  <span className="ml-2 hidden sm:inline">Pobierz dane</span>
                </Button>
              </div>
              {nipError && (
                <Alert variant="destructive" className="py-2">
                  <AlertCircle className="h-4 w-4" />
                  <AlertDescription>{nipError}</AlertDescription>
                </Alert>
              )}
              {nipSuccess && (
                <Alert className="py-2 border-emerald-200 bg-emerald-50 text-emerald-800">
                  <CheckCircle2 className="h-4 w-4" />
                  <AlertDescription>{nipSuccess}</AlertDescription>
                </Alert>
              )}
            </div>

            {/* Nazwa firmy */}
            <div className="space-y-2">
              <Label htmlFor="name">Nazwa firmy *</Label>
              <Input
                id="name"
                value={newCompany.name}
                onChange={(e) => setNewCompany({ ...newCompany, name: e.target.value })}
                placeholder="np. ABC Sp. z o.o."
              />
            </div>

            {/* REGON i KRS w jednym wierszu */}
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="regon">REGON</Label>
                <Input
                  id="regon"
                  value={newCompany.regon}
                  onChange={(e) => setNewCompany({ ...newCompany, regon: e.target.value })}
                  placeholder="np. 123456789"
                  className="font-mono"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="krs">KRS</Label>
                <Input
                  id="krs"
                  value={newCompany.krs}
                  onChange={(e) => setNewCompany({ ...newCompany, krs: e.target.value })}
                  placeholder="np. 0000123456"
                  className="font-mono"
                />
              </div>
            </div>

            {/* Adres */}
            <div className="space-y-2">
              <Label htmlFor="street">Ulica i numer</Label>
              <Input
                id="street"
                value={newCompany.street}
                onChange={(e) => setNewCompany({ ...newCompany, street: e.target.value })}
                placeholder="np. ul. Przykładowa 1/2"
              />
            </div>

            {/* Kod pocztowy, miasto, województwo */}
            <div className="grid grid-cols-3 gap-4">
              <div className="space-y-2">
                <Label htmlFor="postal_code">Kod pocztowy</Label>
                <Input
                  id="postal_code"
                  value={newCompany.postal_code}
                  onChange={(e) => setNewCompany({ ...newCompany, postal_code: e.target.value })}
                  placeholder="00-000"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="city">Miasto</Label>
                <Input
                  id="city"
                  value={newCompany.city}
                  onChange={(e) => setNewCompany({ ...newCompany, city: e.target.value })}
                  placeholder="Warszawa"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="voivodeship">Województwo</Label>
                <Input
                  id="voivodeship"
                  value={newCompany.voivodeship}
                  onChange={(e) => setNewCompany({ ...newCompany, voivodeship: e.target.value })}
                  placeholder="mazowieckie"
                />
              </div>
            </div>

            {/* Forma opodatkowania i VAT */}
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="tax_form">Forma opodatkowania</Label>
                <Select
                  value={newCompany.tax_form}
                  onValueChange={(value: 'vat' | 'ryczalt' | 'kpir') => 
                    setNewCompany({ ...newCompany, tax_form: value })
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="vat">VAT</SelectItem>
                    <SelectItem value="ryczalt">Ryczałt</SelectItem>
                    <SelectItem value="kpir">KPiR</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Płatnik VAT</Label>
                <div className="flex items-center h-10 gap-2">
                  <input
                    type="checkbox"
                    id="vat_payer"
                    checked={newCompany.vat_payer}
                    onChange={(e) => setNewCompany({ ...newCompany, vat_payer: e.target.checked })}
                    className="rounded border-gray-300 h-4 w-4"
                  />
                  <Label htmlFor="vat_payer" className="font-normal">Tak, firma jest płatnikiem VAT</Label>
                </div>
              </div>
            </div>

            {/* Błąd zapisu */}
            {saveError && (
              <Alert variant="destructive">
                <AlertCircle className="h-4 w-4" />
                <AlertDescription>{saveError}</AlertDescription>
              </Alert>
            )}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setIsAddDialogOpen(false)} disabled={isSaving}>
              Anuluj
            </Button>
            <Button 
              onClick={handleAddCompany} 
              disabled={!newCompany.name || !newCompany.nip || isSaving}
            >
              {isSaving ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  Zapisuję...
                </>
              ) : (
                <>
                  <Plus className="h-4 w-4 mr-2" />
                  Dodaj firmę
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
