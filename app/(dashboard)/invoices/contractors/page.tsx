'use client'

import { AddressAutocomplete } from '@/components/ui/address-autocomplete'
import { useState, useMemo } from 'react'
import { useRouter } from 'next/navigation'
import {
  Plus,
  Search,
  Edit2,
  Trash2,
  Phone,
  Mail,
  MapPin,
  Building2,
  AlertTriangle,
  ChevronRight,
  Filter,
  Loader2,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Card } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Checkbox } from '@/components/ui/checkbox'
import { Separator } from '@/components/ui/separator'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'
import { useDataStore } from '@/lib/store'
import type { Contractor } from '@/lib/types'
import {
  validateNip,
  formatNip,
  canDeleteContractor,
  filterContractorsByType,
  searchContractors,
  getContractorInvoiceCount,
  sortContractors,
  getContractorTypeLabel,
} from '@/lib/contractor-utils'

export default function ContractorsPage() {
  const router = useRouter()
  const { activeCompany } = useApp()
  const {
    contractors,
    invoices,
    addContractor,
    updateContractor,
    deleteContractor,
    getCompanyContractors,
    addActivityLog,
  } = useDataStore()

  const [isAddOpen, setIsAddOpen] = useState(false)
  const [isEditOpen, setIsEditOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [filterType, setFilterType] = useState<'all' | 'customer' | 'supplier'>('all')
  const [isFetchingGUS, setIsFetchingGUS] = useState(false)
  const [gusSource, setGusSource] = useState<string | null>(null)

  const [formData, setFormData] = useState({
    name: '',
    nip: '',
    regon: '',
    address: '',
    city: '',
    postal_code: '',
    country: 'Polska',
    email: '',
    phone: '',
    contact_person: '',
    default_payment_days: '14',
    default_currency: 'PLN',
    notes: '',
    is_customer: true,
    is_supplier: false,
  })

  // Get company contractors
  const companyContractors = useMemo(() => {
    if (!activeCompany) return []
    return getCompanyContractors(activeCompany.id)
  }, [activeCompany, contractors, getCompanyContractors])

  // Filter and search
  const filteredContractors = useMemo(() => {
    let result = companyContractors
    
    // Apply type filter
    result = filterContractorsByType(result, filterType)
    
    // Apply search
    result = searchContractors(result, searchQuery)
    
    // Sort
    return sortContractors(result)
  }, [companyContractors, filterType, searchQuery])

  const handleAddContractor = () => {
    if (!formData.name.trim()) {
      toast.error('Podaj nazwę kontrahenta')
      return
    }

    // Validate NIP if provided
    if (formData.nip) {
      const cleanNip = formData.nip.replace(/[\s-]/g, '')
      if (cleanNip.length > 0 && !validateNip(cleanNip)) {
        toast.error('Nieprawidłowy NIP')
        return
      }
    }

    // Validate that at least one type is selected
    if (!formData.is_customer && !formData.is_supplier) {
      toast.error('Wybierz typ kontrahenta (klient i/lub dostawca)')
      return
    }

    const contractor = addContractor({
      company_id: activeCompany!.id,
      name: formData.name,
      nip: formData.nip || undefined,
      regon: formData.regon || undefined,
      address: formData.address || undefined,
      city: formData.city || undefined,
      postal_code: formData.postal_code || undefined,
      country: formData.country || 'Polska',
      email: formData.email || undefined,
      phone: formData.phone || undefined,
      contact_person: formData.contact_person || undefined,
      default_payment_days: parseInt(formData.default_payment_days) || 14,
      default_currency: formData.default_currency || 'PLN',
      notes: formData.notes || undefined,
      is_customer: formData.is_customer,
      is_supplier: formData.is_supplier,
    })

    addActivityLog({
      company_id: activeCompany!.id,
      action: 'contractor_created',
      description: `Dodano kontrahenta ${contractor.name}`,
      related_entity_type: 'contractor',
      related_entity_id: contractor.id,
    })

    toast.success(`Dodano kontrahenta ${contractor.name}`)
    resetForm()
    setIsAddOpen(false)
  }

  const handleUpdateContractor = () => {
    if (!editingId) return

    if (!formData.name.trim()) {
      toast.error('Podaj nazwę kontrahenta')
      return
    }

    if (formData.nip) {
      const cleanNip = formData.nip.replace(/[\s-]/g, '')
      if (cleanNip.length > 0 && !validateNip(cleanNip)) {
        toast.error('Nieprawidłowy NIP')
        return
      }
    }

    if (!formData.is_customer && !formData.is_supplier) {
      toast.error('Wybierz typ kontrahenta')
      return
    }

    updateContractor(editingId, {
      name: formData.name,
      nip: formData.nip || undefined,
      regon: formData.regon || undefined,
      address: formData.address || undefined,
      city: formData.city || undefined,
      postal_code: formData.postal_code || undefined,
      country: formData.country || 'Polska',
      email: formData.email || undefined,
      phone: formData.phone || undefined,
      contact_person: formData.contact_person || undefined,
      default_payment_days: parseInt(formData.default_payment_days) || 14,
      default_currency: formData.default_currency || 'PLN',
      notes: formData.notes || undefined,
      is_customer: formData.is_customer,
      is_supplier: formData.is_supplier,
      updated_at: new Date().toISOString(),
    })

    toast.success('Zaktualizowano kontrahenta')
    resetForm()
    setIsEditOpen(false)
  }

  const handleDeleteContractor = (contractor: Contractor) => {
    if (!canDeleteContractor(contractor, invoices.filter(i => i.company_id === activeCompany?.id))) {
      toast.error('Nie można usunąć kontrahenta, który ma faktury')
      return
    }

    deleteContractor(contractor.id)
    addActivityLog({
      company_id: activeCompany!.id,
      action: 'contractor_deleted',
      description: `Usunięto kontrahenta ${contractor.name}`,
      related_entity_type: 'contractor',
      related_entity_id: contractor.id,
    })

    toast.success(`Usunięto kontrahenta ${contractor.name}`)
  }

  const handleFetchGUS = async () => {
    const cleanNip = formData.nip.replace(/[\s-]/g, '')
    if (cleanNip.length !== 10) {
      toast.error('Wprowadź poprawny NIP (10 cyfr)')
      return
    }

    setIsFetchingGUS(true)
    setGusSource(null)

    try {
      const response = await fetch(`/api/company/lookup-nip?nip=${cleanNip}`)
      const data = await response.json()

      if (response.ok && data) {
        setFormData(prev => ({
          ...prev,
          name: data.name || prev.name,
          address: data.address || prev.address,
          city: data.city || prev.city,
          postal_code: data.postalCode || prev.postal_code,
          regon: data.regon || prev.regon,
        }))

        const sourceLabels: Record<string, string> = {
          'CEIDG': 'CEIDG',
          'GUS': 'GUS REGON',
          'VAT_WHITELIST': 'Biała Lista VAT',
        }
        setGusSource(sourceLabels[data.source] || data.source)
        toast.success('Pobrano dane z rejestru')
      } else {
        toast.error(data.error || 'Nie znaleziono danych dla podanego NIP')
      }
    } catch (error) {
      console.error('Error fetching GUS:', error)
      toast.error('Błąd podczas pobierania danych')
    } finally {
      setIsFetchingGUS(false)
    }
  }

  const handleEditContractor = (contractor: Contractor) => {
    setFormData({
      name: contractor.name,
      nip: contractor.nip || '',
      regon: contractor.regon || '',
      address: contractor.address || '',
      city: contractor.city || '',
      postal_code: contractor.postal_code || '',
      country: contractor.country || 'Polska',
      email: contractor.email || '',
      phone: contractor.phone || '',
      contact_person: contractor.contact_person || '',
      default_payment_days: contractor.default_payment_days?.toString() || '14',
      default_currency: contractor.default_currency || 'PLN',
      notes: contractor.notes || '',
      is_customer: contractor.is_customer ?? true,
      is_supplier: contractor.is_supplier ?? false,
    })
    setEditingId(contractor.id)
    setGusSource(null)
    setIsEditOpen(true)
  }

  const resetForm = () => {
    setFormData({
      name: '',
      nip: '',
      regon: '',
      address: '',
      city: '',
      postal_code: '',
      country: 'Polska',
      email: '',
      phone: '',
      contact_person: '',
      default_payment_days: '14',
      default_currency: 'PLN',
      notes: '',
      is_customer: true,
      is_supplier: false,
    })
    setEditingId(null)
    setGusSource(null)
  }

  if (!activeCompany) {
    return <div className="p-8 text-center text-muted-foreground">Brak aktywnej firmy</div>
  }

  return (
    <div className="space-y-6 p-8">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Moi klienci</h1>
          <p className="text-muted-foreground">Lista firm obsługiwanych przez tę księgową</p>
        </div>
        <Button onClick={() => { resetForm(); setIsAddOpen(true) }}>
          <Plus className="h-4 w-4 mr-2" />
          Dodaj kontrahenta
        </Button>
      </div>

      {/* Filters and Search */}
      <Card className="p-4">
        <div className="space-y-4">
          <div className="flex flex-col md:flex-row gap-4 items-end">
            <div className="flex-1 space-y-2">
              <Label>Szukaj po nazwie, NIP, email, mieście</Label>
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  placeholder="Wpisz zapytanie..."
                  className="pl-10"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label>Typ kontrahenta</Label>
              <Select value={filterType} onValueChange={(value: any) => setFilterType(value)}>
                <SelectTrigger className="w-48">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Wszyscy</SelectItem>
                  <SelectItem value="customer">Klienci</SelectItem>
                  <SelectItem value="supplier">Dostawcy</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="text-sm text-muted-foreground">
            Znaleziono {filteredContractors.length} kontrahentów
          </div>
        </div>
      </Card>

      {/* Contractors List */}
      <div className="space-y-3">
        {filteredContractors.length === 0 ? (
          <Card className="p-8 text-center">
            <p className="text-muted-foreground">Brak kontrahentów</p>
            <Button
              variant="outline"
              className="mt-4"
              onClick={() => { resetForm(); setIsAddOpen(true) }}
            >
              <Plus className="h-4 w-4 mr-2" />
              Dodaj pierwszego kontrahenta
            </Button>
          </Card>
        ) : (
          filteredContractors.map((contractor) => {
            const invoiceCount = getContractorInvoiceCount(contractor, invoices)
            const canDelete = canDeleteContractor(contractor, invoices)

            return (
              <Card key={contractor.id} className="p-4 hover:bg-accent/50 transition-colors">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div className="flex-1 cursor-pointer" onClick={() => router.push(`/invoices/contractors/${contractor.id}`)}>
                    <div className="flex items-start gap-3">
                      <div className="bg-primary/10 p-2 rounded">
                        <Building2 className="h-5 w-5 text-primary" />
                      </div>
                      <div className="flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="font-semibold">{contractor.name}</h3>
                          <Badge variant="secondary" className="text-xs">
                            {getContractorTypeLabel(contractor)}
                          </Badge>
                          {invoiceCount > 0 && (
                            <Badge variant="outline" className="text-xs">
                              {invoiceCount} faktur
                            </Badge>
                          )}
                        </div>
                        <div className="flex flex-wrap gap-4 mt-2 text-sm text-muted-foreground">
                          {contractor.nip && (
                            <div className="flex items-center gap-1">
                              <span>NIP:</span>
                              <span className="font-mono">{formatNip(contractor.nip)}</span>
                            </div>
                          )}
                          {contractor.email && (
                            <div className="flex items-center gap-1">
                              <Mail className="h-3.5 w-3.5" />
                              <span>{contractor.email}</span>
                            </div>
                          )}
                          {contractor.phone && (
                            <div className="flex items-center gap-1">
                              <Phone className="h-3.5 w-3.5" />
                              <span>{contractor.phone}</span>
                            </div>
                          )}
                          {contractor.city && (
                            <div className="flex items-center gap-1">
                              <MapPin className="h-3.5 w-3.5" />
                              <span>{contractor.city}</span>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => handleEditContractor(contractor)}
                    >
                      <Edit2 className="h-4 w-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => handleDeleteContractor(contractor)}
                      disabled={!canDelete}
                      className={!canDelete ? 'cursor-not-allowed opacity-50' : ''}
                      title={!canDelete ? 'Kontrahent ma faktury - nie można usunąć' : ''}
                    >
                      <Trash2 className="h-4 w-4 text-destructive" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => router.push(`/invoices/contractors/${contractor.id}`)}
                    >
                      <ChevronRight className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              </Card>
            )
          })
        )}
      </div>

      {/* Add/Edit Dialog */}
      <Dialog open={isAddOpen || isEditOpen} onOpenChange={(open) => {
        if (!open) resetForm()
        if (isAddOpen) setIsAddOpen(false)
        if (isEditOpen) setIsEditOpen(false)
      }}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {editingId ? 'Edytuj kontrahenta' : 'Dodaj nowego kontrahenta'}
            </DialogTitle>
            <DialogDescription>
              Uzupełnij dane kontrahenta
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-6 py-4">
            {/* Basic Info */}
            <div className="space-y-4">
              <h3 className="font-semibold text-sm">Dane podstawowe</h3>
              
              <div className="space-y-2">
                <Label>Nazwa firmy *</Label>
                <Input
                  value={formData.name}
                  onChange={(e) => setFormData(prev => ({ ...prev, name: e.target.value }))}
                  placeholder="ABC Sp. z o.o."
                />
              </div>

              <div className="space-y-2">
                <Label>NIP</Label>
                <div className="flex gap-2">
                  <Input
                    value={formData.nip}
                    onChange={(e) => {
                      setFormData(prev => ({ ...prev, nip: e.target.value }))
                      setGusSource(null)
                    }}
                    placeholder="1234567890"
                  />
                  <Button
                    variant="outline"
                    onClick={handleFetchGUS}
                    disabled={isFetchingGUS || !formData.nip}
                  >
                    {isFetchingGUS ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Search className="h-4 w-4" />
                    )}
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">
                  Wpisz NIP i kliknij szukaj, aby pobrać dane z rejestru
                </p>
                {gusSource && (
                  <Badge variant="secondary" className="text-xs mt-2">
                    ✓ Dane pobrane z: {gusSource}
                  </Badge>
                )}
              </div>

              <div className="space-y-2">
                <Label>REGON</Label>
                <Input
                  value={formData.regon}
                  onChange={(e) => setFormData(prev => ({ ...prev, regon: e.target.value }))}
                  placeholder="123456789"
                />
              </div>
            </div>

            <Separator />

            {/* Address */}
            <div className="space-y-4">
              <h3 className="font-semibold text-sm">Adres</h3>
              
              <div className="space-y-2">
                <Label>Adres</Label>
                <AddressAutocomplete
                  value={formData.address}
                  onChange={(v) => setFormData(prev => ({ ...prev, address: v }))}
                  fill="line1"
                  onPick={(s) => setFormData(prev => ({ ...prev, address: s.line1 || s.city, postal_code: s.postalCode || prev.postal_code, city: s.city || prev.city }))}
                  placeholder="ul. Przykładowa 1"
                />
              </div>

              <div className="grid grid-cols-3 gap-4">
                <div className="space-y-2">
                  <Label>Kod pocztowy</Label>
                  <Input
                    value={formData.postal_code}
                    onChange={(e) => setFormData(prev => ({ ...prev, postal_code: e.target.value }))}
                    placeholder="00-000"
                  />
                </div>
                <div className="space-y-2">
                  <Label>Miasto</Label>
                  <Input
                    value={formData.city}
                    onChange={(e) => setFormData(prev => ({ ...prev, city: e.target.value }))}
                    placeholder="Warszawa"
                  />
                </div>
                <div className="space-y-2">
                  <Label>Kraj</Label>
                  <Input
                    value={formData.country}
                    onChange={(e) => setFormData(prev => ({ ...prev, country: e.target.value }))}
                    placeholder="Polska"
                  />
                </div>
              </div>
            </div>

            <Separator />

            {/* Contact */}
            <div className="space-y-4">
              <h3 className="font-semibold text-sm">Kontakt</h3>
              
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>E-mail</Label>
                  <Input
                    type="email"
                    value={formData.email}
                    onChange={(e) => setFormData(prev => ({ ...prev, email: e.target.value }))}
                    placeholder="kontakt@firma.pl"
                  />
                </div>
                <div className="space-y-2">
                  <Label>Telefon</Label>
                  <Input
                    value={formData.phone}
                    onChange={(e) => setFormData(prev => ({ ...prev, phone: e.target.value }))}
                    placeholder="+48 123 456 789"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <Label>Osoba kontaktowa</Label>
                <Input
                  value={formData.contact_person}
                  onChange={(e) => setFormData(prev => ({ ...prev, contact_person: e.target.value }))}
                  placeholder="Jan Kowalski"
                />
              </div>
            </div>

            <Separator />

            {/* Type and Defaults */}
            <div className="space-y-4">
              <h3 className="font-semibold text-sm">Typ i ustawienia</h3>
              
              <div className="space-y-3">
                <div className="flex items-center space-x-2">
                  <Checkbox
                    id="is_customer"
                    checked={formData.is_customer}
                    onCheckedChange={(checked) => setFormData(prev => ({ ...prev, is_customer: checked as boolean }))}
                  />
                  <Label htmlFor="is_customer" className="cursor-pointer font-normal">Klient</Label>
                </div>
                <div className="flex items-center space-x-2">
                  <Checkbox
                    id="is_supplier"
                    checked={formData.is_supplier}
                    onCheckedChange={(checked) => setFormData(prev => ({ ...prev, is_supplier: checked as boolean }))}
                  />
                  <Label htmlFor="is_supplier" className="cursor-pointer font-normal">Dostawca</Label>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>Domyślny termin płatności (dni)</Label>
                  <Input
                    type="number"
                    value={formData.default_payment_days}
                    onChange={(e) => setFormData(prev => ({ ...prev, default_payment_days: e.target.value }))}
                  />
                </div>
                <div className="space-y-2">
                  <Label>Domyślna waluta</Label>
                  <Input
                    value={formData.default_currency}
                    onChange={(e) => setFormData(prev => ({ ...prev, default_currency: e.target.value }))}
                    placeholder="PLN"
                  />
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <Label>Notatki</Label>
              <Textarea
                value={formData.notes}
                onChange={(e) => setFormData(prev => ({ ...prev, notes: e.target.value }))}
                placeholder="Dodatkowe informacje o kontrahentcie..."
                rows={3}
              />
            </div>
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                if (isAddOpen) setIsAddOpen(false)
                if (isEditOpen) setIsEditOpen(false)
                resetForm()
              }}
            >
              Anuluj
            </Button>
            <Button
              onClick={editingId ? handleUpdateContractor : handleAddContractor}
            >
              {editingId ? 'Zaktualizuj' : 'Dodaj'} kontrahenta
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
