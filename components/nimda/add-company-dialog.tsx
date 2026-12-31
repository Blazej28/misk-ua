'use client'

import { COMPANY_REGISTRY_LOOKUP, TAX_ID_T, isValidUaCompanyCode } from '@/lib/country/ua/ids'

import { useState, useEffect, useMemo } from 'react'
import {
  Building2,
  Search,
  Loader2,
  User as UserIcon,
  Mail,
  Phone,
  MapPin,
  Calculator,
  CheckCircle2,
  AlertTriangle,
  ChevronRight,
  ChevronLeft,
  Plus,
  X,
} from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Checkbox } from '@/components/ui/checkbox'
import { Badge } from '@/components/ui/badge'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Separator } from '@/components/ui/separator'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Textarea } from '@/components/ui/textarea'
import { Card, CardContent } from '@/components/ui/card'
import { toast } from 'sonner'
import {
  USER_ROLE_LABELS,
  TaxationForm,
  VatStatus,
  BusinessType,
  TAXATION_FORM_LABELS,
  VAT_STATUS_LABELS,
  BUSINESS_TYPE_LABELS,
} from '@/lib/types'
import type { User } from '@/lib/types'

interface AddCompanyDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  accountants: User[]
  onSuccess: () => void
}

interface CompanyFormData {
  // Basic info
  nip: string
  name: string
  regon: string
  krs: string
  // Address
  street: string
  buildingNumber: string
  apartmentNumber: string
  postalCode: string
  city: string
  voivodeship: string
  country: string
  // Legal info
  legalForm: string
  status: string
  startDate: string
  // Contact
  email: string
  phone: string
  // Accounting profile
  taxationForm: TaxationForm
  vatStatus: VatStatus
  businessType: BusinessType
  hasLeasing: boolean
  hasCar: boolean
  hasCompanyPhone: boolean
  hasForeignSubscriptions: boolean
  hasInsurancePolicies: boolean
  accountantNotes: string
}

interface OwnerData {
  mode: 'existing' | 'new'
  existingUserId: string
  name: string
  email: string
  phone: string
  globalRole: string
  companyRole: 'company_owner' | 'company_admin'
}

const STEPS = [
  { id: 1, label: 'NIP', description: 'Pobierz dane po NIP' },
  { id: 2, label: 'Dane firmy', description: 'Informacje o firmie' },
  { id: 3, label: 'Profil księgowy', description: 'Forma opodatkowania i cechy' },
  { id: 4, label: 'Właściciel', description: 'Właściciel / administrator' },
  { id: 5, label: 'Księgowa', description: 'Przypisz księgową' },
  { id: 6, label: 'Podsumowanie', description: 'Weryfikacja i zapis' },
]

const initialFormData: CompanyFormData = {
  nip: '',
  name: '',
  regon: '',
  krs: '',
  street: '',
  buildingNumber: '',
  apartmentNumber: '',
  postalCode: '',
  city: '',
  voivodeship: '',
  country: 'Polska',
  legalForm: '',
  status: 'active',
  startDate: '',
  email: '',
  phone: '',
  taxationForm: 'not_set',
  vatStatus: 'no_vat',
  businessType: 'services',
  hasLeasing: false,
  hasCar: false,
  hasCompanyPhone: false,
  hasForeignSubscriptions: false,
  hasInsurancePolicies: false,
  accountantNotes: '',
}

const initialOwnerData: OwnerData = {
  mode: 'new',
  existingUserId: '',
  name: '',
  email: '',
  phone: '',
  globalRole: 'company_owner',
  companyRole: 'company_owner',
}

export function AddCompanyDialog({ open, onOpenChange, accountants, onSuccess }: AddCompanyDialogProps) {
  const [currentStep, setCurrentStep] = useState(1)
  const [formData, setFormData] = useState<CompanyFormData>(initialFormData)
  const [ownerData, setOwnerData] = useState<OwnerData>(initialOwnerData)
  const [selectedAccountantIds, setSelectedAccountantIds] = useState<string[]>([])

  // Loading states
  const [isFetchingNip, setIsFetchingNip] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [isSearchingUsers, setIsSearchingUsers] = useState(false)

  // Data fetched from NIP
  const [nipFetched, setNipFetched] = useState(false)
  const [nipError, setNipError] = useState<string | null>(null)
  const [nipSource, setNipSource] = useState<string | null>(null)

  // User search
  const [userSearchQuery, setUserSearchQuery] = useState('')
  const [userSearchResults, setUserSearchResults] = useState<
    Array<{ id: string; name: string; email: string; role: string }>
  >([])

  // Existing companies check
  const [existingCompanyWarning, setExistingCompanyWarning] = useState<string | null>(null)

  // Reset form when dialog closes
  useEffect(() => {
    if (!open) {
      setCurrentStep(1)
      setFormData(initialFormData)
      setOwnerData(initialOwnerData)
      setSelectedAccountantIds([])
      setNipFetched(false)
      setNipError(null)
      setNipSource(null)
      setExistingCompanyWarning(null)
      setUserSearchQuery('')
      setUserSearchResults([])
    }
  }, [open])

  // Fetch company data by NIP
  const handleFetchNip = async () => {
    const cleanNip = formData.nip.replace(/[\s-]/g, '')

    if (!isValidUaCompanyCode(cleanNip)) {
      toast.error(TAX_ID_T.format)
      return
    }

    setIsFetchingNip(true)
    setNipError(null)
    setNipSource(null)
    setExistingCompanyWarning(null)

    try {
      // First check if company with this NIP already exists
      const checkRes = await fetch(`/api/nimda?type=check-nip&nip=${cleanNip}`)
      const checkData = await checkRes.json()

      if (checkData.exists) {
        setExistingCompanyWarning(`Firma z tym NIP już istnieje w systemie: ${checkData.companyName}`)
        setIsFetchingNip(false)
        return
      }

      // Fetch company data from external API
      const response = await fetch(`/api/company-by-nip?nip=${cleanNip}`)
      const data = await response.json()

      if (response.ok && data.name) {
        // Parse street into components if possible
        let street = data.street || ''
        let buildingNumber = ''
        let apartmentNumber = ''

        // Try to extract building/apartment numbers from street
        const streetMatch = street.match(/^(.+?)\s+(\d+[A-Za-z]?)(?:\/(\d+[A-Za-z]?))?$/)
        if (streetMatch) {
          street = streetMatch[1]
          buildingNumber = streetMatch[2] || ''
          apartmentNumber = streetMatch[3] || ''
        }

        setFormData(prev => ({
          ...prev,
          nip: cleanNip,
          name: data.name || prev.name,
          regon: data.regon || prev.regon,
          krs: data.krs || prev.krs,
          street: street,
          buildingNumber: buildingNumber,
          apartmentNumber: apartmentNumber,
          postalCode: data.postalCode || prev.postalCode,
          city: data.city || prev.city,
          voivodeship: data.voivodeship || prev.voivodeship,
          legalForm: data.legalForm || prev.legalForm,
          status: data.status === 'inactive' ? 'inactive' : 'active',
        }))

        // Determine VAT status from response
        if (data.isVatPayer === true || data.vatStatus === 'Czynny') {
          setFormData(prev => ({ ...prev, vatStatus: 'vat_active' }))
        } else if (typeof data.isVatPayer !== 'boolean') {
          toast.warning('Nie udało się sprawdzić statusu VAT w wykazie MF. Wybierz go sam.')
        }

        const sourceLabels: Record<string, string> = {
          CEIDG: 'CEIDG',
          GUS: 'GUS REGON',
          VAT_WHITELIST: 'Biała Lista VAT',
        }
        setNipSource(sourceLabels[data.source] || data.source || 'API')
        setNipFetched(true)
        toast.success(`Dane firmy zostały pobrane z ${sourceLabels[data.source] || 'rejestru'}`)
      } else {
        setNipError(data.error || 'Nie znaleziono firmy w rejestrze')
        toast.error('Nie udało się pobrać danych firmy. Możesz uzupełnić dane ręcznie.')
      }
    } catch (error) {
      console.error('Error fetching NIP:', error)
      setNipError('Błąd podczas pobierania danych')
      toast.error('Błąd podczas pobierania danych')
    } finally {
      setIsFetchingNip(false)
    }
  }

  // Search users for owner selection
  const handleSearchUsers = async () => {
    if (!userSearchQuery || userSearchQuery.length < 2) {
      setUserSearchResults([])
      return
    }

    setIsSearchingUsers(true)
    try {
      const res = await fetch(`/api/nimda?type=search-users&query=${encodeURIComponent(userSearchQuery)}`)
      const data = await res.json()

      if (data.success) {
        setUserSearchResults(data.users || [])
      }
    } catch (error) {
      console.error('Error searching users:', error)
    } finally {
      setIsSearchingUsers(false)
    }
  }

  // Debounced user search
  useEffect(() => {
    const timer = setTimeout(() => {
      if (ownerData.mode === 'existing' && userSearchQuery.length >= 2) {
        handleSearchUsers()
      }
    }, 300)
    return () => clearTimeout(timer)
  }, [userSearchQuery, ownerData.mode])

  // Handle save
  const handleSave = async () => {
    // Validation
    if (!formData.nip) {
      toast.error(TAX_ID_T.format)
      setCurrentStep(1)
      return
    }
    if (!isValidUaCompanyCode(formData.nip)) {
      toast.error(TAX_ID_T.invalid)
      setCurrentStep(1)
      return
    }

    if (!formData.name) {
      toast.error('Nazwa firmy jest wymagana')
      setCurrentStep(2)
      return
    }

    if (ownerData.mode === 'new' && (!ownerData.name || !ownerData.email)) {
      toast.error('Właściciel/administrator jest wymagany')
      setCurrentStep(4)
      return
    }

    if (ownerData.mode === 'existing' && !ownerData.existingUserId) {
      toast.error('Wybierz istniejącego użytkownika jako właściciela')
      setCurrentStep(4)
      return
    }

    setIsSaving(true)

    try {
      const payload = {
        action: 'create-company-full',
        // Company data
        company: {
          name: formData.name,
          nip: formData.nip.replace(/[\s-]/g, ''),
          regon: formData.regon,
          krs: formData.krs,
          address: [
            formData.street,
            formData.buildingNumber,
            formData.apartmentNumber ? `/${formData.apartmentNumber}` : '',
          ]
            .filter(Boolean)
            .join(' ')
            .trim(),
          postal_code: formData.postalCode,
          city: formData.city,
          voivodeship: formData.voivodeship,
          country: formData.country,
          legal_form: formData.legalForm,
          status: formData.status,
          email: formData.email,
          phone: formData.phone,
        },
        // Accounting profile
        accountingProfile: {
          taxation_form: formData.taxationForm,
          vat_status: formData.vatStatus,
          business_type: formData.businessType,
          has_leasing: formData.hasLeasing,
          has_car: formData.hasCar,
          has_company_phone: formData.hasCompanyPhone,
          has_foreign_subscriptions: formData.hasForeignSubscriptions,
          has_insurance_policies: formData.hasInsurancePolicies,
          accountant_notes: formData.accountantNotes,
        },
        // Owner
        owner: {
          mode: ownerData.mode,
          existingUserId: ownerData.existingUserId,
          name: ownerData.name,
          email: ownerData.email,
          phone: ownerData.phone,
          globalRole: ownerData.globalRole,
          companyRole: ownerData.companyRole,
        },
        // Accountants
        accountantIds: selectedAccountantIds,
      }

      const res = await fetch('/api/nimda', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })

      const data = await res.json()

      if (data.success) {
        toast.success('Firma została dodana pomyślnie')
        onSuccess()
        onOpenChange(false)
      } else {
        toast.error(data.error || 'Błąd podczas dodawania firmy')
      }
    } catch (error) {
      console.error('Error saving company:', error)
      toast.error('Błąd podczas zapisywania firmy')
    } finally {
      setIsSaving(false)
    }
  }

  // Toggle accountant selection
  const toggleAccountant = (accountantId: string) => {
    setSelectedAccountantIds(prev =>
      prev.includes(accountantId) ? prev.filter(id => id !== accountantId) : [...prev, accountantId],
    )
  }

  // Select existing user as owner
  const selectExistingUser = (user: { id: string; name: string; email: string }) => {
    setOwnerData(prev => ({
      ...prev,
      existingUserId: user.id,
      name: user.name,
      email: user.email,
    }))
    setUserSearchQuery('')
    setUserSearchResults([])
  }

  // Navigate between steps
  const goToStep = (step: number) => {
    if (step >= 1 && step <= 6) {
      setCurrentStep(step)
    }
  }

  const nextStep = () => goToStep(currentStep + 1)
  const prevStep = () => goToStep(currentStep - 1)

  // Build full address for display
  const fullAddress = useMemo(() => {
    const parts = [
      formData.street,
      formData.buildingNumber,
      formData.apartmentNumber ? `/${formData.apartmentNumber}` : '',
    ]
      .filter(Boolean)
      .join(' ')

    const cityPart = [formData.postalCode, formData.city].filter(Boolean).join(' ')

    return [parts, cityPart].filter(Boolean).join(', ')
  }, [formData])

  // Selected accountants for display
  const selectedAccountantsDisplay = useMemo(() => {
    return accountants.filter(a => selectedAccountantIds.includes(a.id))
  }, [accountants, selectedAccountantIds])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bg-zinc-900 border-zinc-700 text-white max-w-3xl max-h-[90vh] overflow-hidden flex flex-col">
        <DialogHeader>
          <DialogTitle className="text-white flex items-center gap-2">
            <Building2 className="h-5 w-5" />
            Dodaj firmę
          </DialogTitle>
          <DialogDescription className="text-zinc-400">
            Krok {currentStep} z 6: {STEPS[currentStep - 1].description}
          </DialogDescription>
        </DialogHeader>

        {/* Step indicator */}
        <div className="flex items-center gap-1 py-2">
          {STEPS.map((step, idx) => (
            <div key={step.id} className="flex items-center">
              <button
                onClick={() => goToStep(step.id)}
                className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-medium transition-colors
                  ${
                    currentStep === step.id
                      ? 'bg-blue-600 text-white'
                      : currentStep > step.id
                        ? 'bg-emerald-700 text-white'
                        : 'bg-zinc-800 text-zinc-400 hover:bg-zinc-700'
                  }`}
              >
                {currentStep > step.id ? <CheckCircle2 className="h-4 w-4" /> : step.id}
              </button>
              {idx < STEPS.length - 1 && (
                <div className={`w-8 h-0.5 ${currentStep > step.id ? 'bg-emerald-600' : 'bg-zinc-700'}`} />
              )}
            </div>
          ))}
        </div>

        <ScrollArea className="flex-1 pr-4">
          {/* Step 1: NIP */}
          {currentStep === 1 && (
            <div className="space-y-4">
              <div className="space-y-2">
                <Label className="text-zinc-300">Код ЄДРПОУ або РНОКПП *</Label>
                <div className="flex gap-2">
                  <Input
                    aria-label="NIP firmy"
                    value={formData.nip}
                    onChange={e => setFormData(prev => ({ ...prev, nip: e.target.value }))}
                    placeholder="0000000000"
                    className="bg-zinc-800 border-zinc-700 text-white placeholder:text-zinc-500"
                  />
                  {COMPANY_REGISTRY_LOOKUP && (
                    <Button
                      onClick={handleFetchNip}
                      disabled={isFetchingNip || !formData.nip}
                      className="bg-blue-600 hover:bg-blue-700 whitespace-nowrap"
                    >
                      {isFetchingNip ? (
                        <Loader2 className="h-4 w-4 animate-spin mr-2" />
                      ) : (
                        <Search className="h-4 w-4 mr-2" />
                      )}
                      Pobierz dane
                    </Button>
                  )}
                </div>
                <p className="text-xs text-zinc-500">
                  {COMPANY_REGISTRY_LOOKUP
                    ? 'Wpisz NIP i kliknij przycisk, aby automatycznie pobrać dane firmy z rejestru'
                    : TAX_ID_T.manualHint}
                </p>
              </div>

              {existingCompanyWarning && (
                <Alert className="bg-red-900/20 border-red-500/50">
                  <AlertTriangle className="h-4 w-4 text-red-400" />
                  <AlertDescription className="text-red-300">{existingCompanyWarning}</AlertDescription>
                </Alert>
              )}

              {nipFetched && nipSource && (
                <Alert className="bg-emerald-900/20 border-emerald-500/50">
                  <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                  <AlertDescription className="text-emerald-300">
                    Dane firmy zostały pobrane z rejestru{' '}
                    <Badge variant="secondary" className="ml-1 bg-emerald-800 text-emerald-200">
                      {nipSource}
                    </Badge>
                    <br />
                    <span className="text-sm">Sprawdź i uzupełnij brakujące pola w kolejnych krokach.</span>
                  </AlertDescription>
                </Alert>
              )}

              {nipError && (
                <Alert className="bg-amber-900/20 border-amber-500/50">
                  <AlertTriangle className="h-4 w-4 text-amber-400" />
                  <AlertDescription className="text-amber-300">
                    {nipError}
                    <br />
                    <span className="text-sm">Możesz uzupełnić dane firmy ręcznie w kolejnych krokach.</span>
                  </AlertDescription>
                </Alert>
              )}
            </div>
          )}

          {/* Step 2: Company Data */}
          {currentStep === 2 && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2 col-span-2">
                  <Label className="text-zinc-300">Nazwa firmy *</Label>
                  <Input
                    aria-label="Nazwa firmy"
                    value={formData.name}
                    onChange={e => setFormData(prev => ({ ...prev, name: e.target.value }))}
                    placeholder="Firma XYZ Sp. z o.o."
                    className="bg-zinc-800 border-zinc-700 text-white placeholder:text-zinc-500"
                  />
                </div>

                <div className="space-y-2">
                  <Label className="text-zinc-300">NIP</Label>
                  <Input
                    aria-label="NIP"
                    value={formData.nip}
                    onChange={e => setFormData(prev => ({ ...prev, nip: e.target.value }))}
                    placeholder="0000000000"
                    className="bg-zinc-800 border-zinc-700 text-white placeholder:text-zinc-500"
                  />
                </div>

                <div className="space-y-2">
                  <Label className="text-zinc-300">REGON</Label>
                  <Input
                    aria-label="REGON"
                    value={formData.regon}
                    onChange={e => setFormData(prev => ({ ...prev, regon: e.target.value }))}
                    placeholder="000000000"
                    className="bg-zinc-800 border-zinc-700 text-white placeholder:text-zinc-500"
                  />
                </div>

                <div className="space-y-2">
                  <Label className="text-zinc-300">KRS (dla spółek)</Label>
                  <Input
                    aria-label="KRS (dla spółek)"
                    value={formData.krs}
                    onChange={e => setFormData(prev => ({ ...prev, krs: e.target.value }))}
                    placeholder="0000000000"
                    className="bg-zinc-800 border-zinc-700 text-white placeholder:text-zinc-500"
                  />
                </div>

                <div className="space-y-2">
                  <Label className="text-zinc-300">Forma prawna</Label>
                  <Input
                    aria-label="Forma prawna"
                    value={formData.legalForm}
                    onChange={e => setFormData(prev => ({ ...prev, legalForm: e.target.value }))}
                    placeholder="JDG / Sp. z o.o. / S.A."
                    className="bg-zinc-800 border-zinc-700 text-white placeholder:text-zinc-500"
                  />
                </div>
              </div>

              <Separator className="bg-zinc-700" />

              <h4 className="text-sm font-medium text-zinc-300 flex items-center gap-2">
                <MapPin className="h-4 w-4" /> Adres
              </h4>

              <div className="grid grid-cols-3 gap-4">
                <div className="space-y-2 col-span-2">
                  <Label className="text-zinc-300">Ulica</Label>
                  <Input
                    aria-label="Ulica"
                    value={formData.street}
                    onChange={e => setFormData(prev => ({ ...prev, street: e.target.value }))}
                    placeholder="ul. Przykładowa"
                    className="bg-zinc-800 border-zinc-700 text-white placeholder:text-zinc-500"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-2">
                    <Label className="text-zinc-300">Nr bud.</Label>
                    <Input
                      aria-label="Nr bud."
                      value={formData.buildingNumber}
                      onChange={e => setFormData(prev => ({ ...prev, buildingNumber: e.target.value }))}
                      placeholder="1"
                      className="bg-zinc-800 border-zinc-700 text-white placeholder:text-zinc-500"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label className="text-zinc-300">Nr lok.</Label>
                    <Input
                      aria-label="Nr lok."
                      value={formData.apartmentNumber}
                      onChange={e => setFormData(prev => ({ ...prev, apartmentNumber: e.target.value }))}
                      placeholder="2"
                      className="bg-zinc-800 border-zinc-700 text-white placeholder:text-zinc-500"
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <Label className="text-zinc-300">Kod pocztowy</Label>
                  <Input
                    aria-label="Kod pocztowy"
                    value={formData.postalCode}
                    onChange={e => setFormData(prev => ({ ...prev, postalCode: e.target.value }))}
                    placeholder="00-000"
                    className="bg-zinc-800 border-zinc-700 text-white placeholder:text-zinc-500"
                  />
                </div>

                <div className="space-y-2">
                  <Label className="text-zinc-300">Miasto</Label>
                  <Input
                    aria-label="Miasto"
                    value={formData.city}
                    onChange={e => setFormData(prev => ({ ...prev, city: e.target.value }))}
                    placeholder="Warszawa"
                    className="bg-zinc-800 border-zinc-700 text-white placeholder:text-zinc-500"
                  />
                </div>

                <div className="space-y-2">
                  <Label className="text-zinc-300">Województwo</Label>
                  <Input
                    aria-label="Województwo"
                    value={formData.voivodeship}
                    onChange={e => setFormData(prev => ({ ...prev, voivodeship: e.target.value }))}
                    placeholder="Mazowieckie"
                    className="bg-zinc-800 border-zinc-700 text-white placeholder:text-zinc-500"
                  />
                </div>
              </div>

              <Separator className="bg-zinc-700" />

              <h4 className="text-sm font-medium text-zinc-300 flex items-center gap-2">
                <Mail className="h-4 w-4" /> Kontakt (opcjonalnie)
              </h4>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label className="text-zinc-300">E-mail firmy</Label>
                  <Input
                    aria-label="E-mail firmy"
                    type="email"
                    value={formData.email}
                    onChange={e => setFormData(prev => ({ ...prev, email: e.target.value }))}
                    placeholder="kontakt@firma.pl"
                    className="bg-zinc-800 border-zinc-700 text-white placeholder:text-zinc-500"
                  />
                </div>

                <div className="space-y-2">
                  <Label className="text-zinc-300">Telefon firmy</Label>
                  <Input
                    aria-label="Telefon firmy"
                    value={formData.phone}
                    onChange={e => setFormData(prev => ({ ...prev, phone: e.target.value }))}
                    placeholder="+48 000 000 000"
                    className="bg-zinc-800 border-zinc-700 text-white placeholder:text-zinc-500"
                  />
                </div>
              </div>
            </div>
          )}

          {/* Step 3: Accounting Profile */}
          {currentStep === 3 && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label className="text-zinc-300">Forma opodatkowania</Label>
                  <Select
                    value={formData.taxationForm}
                    onValueChange={(v: TaxationForm) => setFormData(prev => ({ ...prev, taxationForm: v }))}
                  >
                    <SelectTrigger aria-label="Forma opodatkowania" className="bg-zinc-800 border-zinc-700 text-white">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="bg-zinc-800 border-zinc-700">
                      {Object.entries(TAXATION_FORM_LABELS).map(([value, label]) => (
                        <SelectItem key={value} value={value} className="text-white hover:bg-zinc-700">
                          {label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label className="text-zinc-300">Status VAT</Label>
                  <Select
                    value={formData.vatStatus}
                    onValueChange={(v: VatStatus) => setFormData(prev => ({ ...prev, vatStatus: v }))}
                  >
                    <SelectTrigger aria-label="Status VAT" className="bg-zinc-800 border-zinc-700 text-white">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="bg-zinc-800 border-zinc-700">
                      {Object.entries(VAT_STATUS_LABELS).map(([value, label]) => (
                        <SelectItem key={value} value={value} className="text-white hover:bg-zinc-700">
                          {label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2 col-span-2">
                  <Label className="text-zinc-300">Typ działalności</Label>
                  <Select
                    value={formData.businessType}
                    onValueChange={(v: BusinessType) => setFormData(prev => ({ ...prev, businessType: v }))}
                  >
                    <SelectTrigger aria-label="Typ działalności" className="bg-zinc-800 border-zinc-700 text-white">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="bg-zinc-800 border-zinc-700">
                      {Object.entries(BUSINESS_TYPE_LABELS).map(([value, label]) => (
                        <SelectItem key={value} value={value} className="text-white hover:bg-zinc-700">
                          {label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <Separator className="bg-zinc-700" />

              <h4 className="text-sm font-medium text-zinc-300">Cechy firmy</h4>
              <p className="text-xs text-zinc-400">
                Zaznacz cechy firmy, które będą generować automatyczne pozycje na miesięcznej checkliście.
              </p>

              <div className="grid grid-cols-2 gap-3">
                {[
                  { key: 'hasLeasing', label: 'Firma ma leasing' },
                  { key: 'hasCar', label: 'Firma ma samochód' },
                  { key: 'hasCompanyPhone', label: 'Firma ma telefon firmowy' },
                  { key: 'hasForeignSubscriptions', label: 'Firma ma subskrypcje zagraniczne' },
                  { key: 'hasInsurancePolicies', label: 'Firma ma polisy/ubezpieczenia' },
                ].map(({ key, label }) => (
                  <div key={key} className="flex items-center space-x-2">
                    <Checkbox
                      id={key}
                      checked={formData[key as keyof CompanyFormData] as boolean}
                      onCheckedChange={checked => setFormData(prev => ({ ...prev, [key]: checked }))}
                      className="border-zinc-600 data-[state=checked]:bg-blue-600"
                    />
                    <Label htmlFor={key} className="text-zinc-300 text-sm cursor-pointer">
                      {label}
                    </Label>
                  </div>
                ))}
              </div>

              <Separator className="bg-zinc-700" />

              <div className="space-y-2">
                <Label className="text-zinc-300">Uwagi księgowej / admina</Label>
                <Textarea
                  aria-label="Uwagi księgowej / admina"
                  value={formData.accountantNotes}
                  onChange={e => setFormData(prev => ({ ...prev, accountantNotes: e.target.value }))}
                  placeholder="Dodatkowe informacje o firmie, specyficzne wymagania..."
                  className="bg-zinc-800 border-zinc-700 text-white placeholder:text-zinc-500 min-h-[100px]"
                />
              </div>
            </div>
          )}

          {/* Step 4: Owner */}
          {currentStep === 4 && (
            <div className="space-y-4">
              <div className="space-y-2">
                <Label className="text-zinc-300">Wybierz opcję</Label>
                <div className="grid grid-cols-2 gap-2">
                  <Button
                    type="button"
                    variant={ownerData.mode === 'existing' ? 'default' : 'outline'}
                    onClick={() => setOwnerData(prev => ({ ...prev, mode: 'existing' }))}
                    className={
                      ownerData.mode === 'existing'
                        ? 'bg-blue-600 hover:bg-blue-700'
                        : 'border-zinc-700 bg-zinc-800 text-zinc-300 hover:bg-zinc-700'
                    }
                  >
                    Wybierz istniejącego
                  </Button>
                  <Button
                    type="button"
                    variant={ownerData.mode === 'new' ? 'default' : 'outline'}
                    onClick={() => setOwnerData(prev => ({ ...prev, mode: 'new', existingUserId: '' }))}
                    className={
                      ownerData.mode === 'new'
                        ? 'bg-blue-600 hover:bg-blue-700'
                        : 'border-zinc-700 bg-zinc-800 text-zinc-300 hover:bg-zinc-700'
                    }
                  >
                    Dodaj nowego
                  </Button>
                </div>
              </div>

              {ownerData.mode === 'existing' && (
                <div className="space-y-4">
                  <div className="space-y-2">
                    <Label className="text-zinc-300">Szukaj użytkownika</Label>
                    <div className="relative">
                      <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-400" />
                      <Input
                        value={userSearchQuery}
                        onChange={e => setUserSearchQuery(e.target.value)}
                        placeholder="Wpisz imię, nazwisko lub e-mail..."
                        className="bg-zinc-800 border-zinc-700 text-white placeholder:text-zinc-500 pl-10"
                      />
                    </div>
                  </div>

                  {isSearchingUsers && (
                    <div className="flex items-center gap-2 text-zinc-400">
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span className="text-sm">Szukam...</span>
                    </div>
                  )}

                  {userSearchResults.length > 0 && (
                    <div className="space-y-2 max-h-[200px] overflow-y-auto">
                      {userSearchResults.map(user => (
                        <Card
                          key={user.id}
                          className={`bg-zinc-800 border-zinc-700 cursor-pointer hover:bg-zinc-700 transition-colors ${
                            ownerData.existingUserId === user.id ? 'ring-2 ring-blue-500' : ''
                          }`}
                          onClick={() => selectExistingUser(user)}
                        >
                          <CardContent className="p-3 flex items-center justify-between">
                            <div>
                              <p className="font-medium text-white">{user.name}</p>
                              <p className="text-sm text-zinc-400">{user.email}</p>
                            </div>
                            <Badge variant="outline" className="border-zinc-600 text-zinc-400">
                              {USER_ROLE_LABELS[user.role as keyof typeof USER_ROLE_LABELS] || user.role}
                            </Badge>
                          </CardContent>
                        </Card>
                      ))}
                    </div>
                  )}

                  {ownerData.existingUserId && (
                    <Alert className="bg-emerald-900/20 border-emerald-500/50">
                      <UserIcon className="h-4 w-4 text-emerald-400" />
                      <AlertDescription className="text-emerald-300">
                        Wybrany użytkownik: <strong>{ownerData.name}</strong> ({ownerData.email})
                      </AlertDescription>
                    </Alert>
                  )}
                </div>
              )}

              {ownerData.mode === 'new' && (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-2 col-span-2">
                      <Label className="text-zinc-300">Imię i nazwisko *</Label>
                      <Input
                        aria-label="Imię i nazwisko"
                        value={ownerData.name}
                        onChange={e => setOwnerData(prev => ({ ...prev, name: e.target.value }))}
                        placeholder="Jan Kowalski"
                        className="bg-zinc-800 border-zinc-700 text-white placeholder:text-zinc-500"
                      />
                    </div>

                    <div className="space-y-2">
                      <Label className="text-zinc-300">E-mail *</Label>
                      <Input
                        aria-label="E-mail"
                        type="email"
                        value={ownerData.email}
                        onChange={e => setOwnerData(prev => ({ ...prev, email: e.target.value }))}
                        placeholder="jan@example.com"
                        className="bg-zinc-800 border-zinc-700 text-white placeholder:text-zinc-500"
                      />
                    </div>

                    <div className="space-y-2">
                      <Label className="text-zinc-300">Telefon</Label>
                      <Input
                        aria-label="Telefon"
                        value={ownerData.phone}
                        onChange={e => setOwnerData(prev => ({ ...prev, phone: e.target.value }))}
                        placeholder="+48 000 000 000"
                        className="bg-zinc-800 border-zinc-700 text-white placeholder:text-zinc-500"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label className="text-zinc-300">Rola globalna</Label>
                      <Select
                        value={ownerData.globalRole}
                        onValueChange={v => setOwnerData(prev => ({ ...prev, globalRole: v }))}
                      >
                        <SelectTrigger aria-label="Rola globalna" className="bg-zinc-800 border-zinc-700 text-white">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent className="bg-zinc-800 border-zinc-700">
                          <SelectItem value="company_owner" className="text-white hover:bg-zinc-700">
                            Właściciel firmy
                          </SelectItem>
                          <SelectItem value="company_admin" className="text-white hover:bg-zinc-700">
                            Administrator firmy
                          </SelectItem>
                          <SelectItem value="company_employee" className="text-white hover:bg-zinc-700">
                            Pracownik firmy
                          </SelectItem>
                          <SelectItem value="client" className="text-white hover:bg-zinc-700">
                            Klient
                          </SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="space-y-2">
                      <Label className="text-zinc-300">Rola w firmie</Label>
                      <Select
                        value={ownerData.companyRole}
                        onValueChange={(v: 'company_owner' | 'company_admin') =>
                          setOwnerData(prev => ({ ...prev, companyRole: v }))
                        }
                      >
                        <SelectTrigger aria-label="Rola w firmie" className="bg-zinc-800 border-zinc-700 text-white">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent className="bg-zinc-800 border-zinc-700">
                          <SelectItem value="company_owner" className="text-white hover:bg-zinc-700">
                            Właściciel
                          </SelectItem>
                          <SelectItem value="company_admin" className="text-white hover:bg-zinc-700">
                            Administrator
                          </SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Step 5: Accountants */}
          {currentStep === 5 && (
            <div className="space-y-4">
              <p className="text-sm text-zinc-400">
                Wybierz jedną lub więcej księgowych do przypisania. Możesz też pominąć ten krok.
              </p>

              {selectedAccountantIds.length === 0 && (
                <Alert className="bg-amber-900/20 border-amber-500/50">
                  <AlertTriangle className="h-4 w-4 text-amber-400" />
                  <AlertDescription className="text-amber-300">
                    Nie wybrano żadnej księgowej. Firma zostanie dodana bez przypisanej księgowej.
                  </AlertDescription>
                </Alert>
              )}

              <div className="space-y-2 max-h-[300px] overflow-y-auto">
                {accountants.map(accountant => (
                  <Card
                    key={accountant.id}
                    className={`bg-zinc-800 border-zinc-700 cursor-pointer hover:bg-zinc-700 transition-colors ${
                      selectedAccountantIds.includes(accountant.id) ? 'ring-2 ring-blue-500' : ''
                    }`}
                    onClick={() => toggleAccountant(accountant.id)}
                  >
                    <CardContent className="p-3 flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        <Checkbox
                          checked={selectedAccountantIds.includes(accountant.id)}
                          onCheckedChange={() => toggleAccountant(accountant.id)}
                          className="border-zinc-600 data-[state=checked]:bg-blue-600"
                        />
                        <div>
                          <p className="font-medium text-white">{accountant.name}</p>
                          <p className="text-sm text-zinc-400">{accountant.email}</p>
                        </div>
                      </div>
                      <Badge
                        variant="outline"
                        className={
                          accountant.role === 'super_admin'
                            ? 'bg-red-500/20 text-red-400 border-red-500/30'
                            : accountant.role === 'accountant_admin'
                              ? 'bg-purple-500/20 text-purple-400 border-purple-500/30'
                              : 'bg-blue-500/20 text-blue-400 border-blue-500/30'
                        }
                      >
                        {USER_ROLE_LABELS[accountant.role as keyof typeof USER_ROLE_LABELS] || accountant.role}
                      </Badge>
                    </CardContent>
                  </Card>
                ))}

                {accountants.length === 0 && (
                  <p className="text-sm text-zinc-400 text-center py-4">Brak dostępnych księgowych do przypisania</p>
                )}
              </div>
            </div>
          )}

          {/* Step 6: Summary */}
          {currentStep === 6 && (
            <div className="space-y-4">
              <Card className="bg-zinc-800 border-zinc-700">
                <CardContent className="p-4 space-y-3">
                  <h4 className="font-medium text-white flex items-center gap-2">
                    <Building2 className="h-4 w-4" /> Dane firmy
                  </h4>
                  <div className="grid grid-cols-2 gap-2 text-sm">
                    <span className="text-zinc-400">Nazwa:</span>
                    <span className="text-white">{formData.name || '-'}</span>
                    <span className="text-zinc-400">NIP:</span>
                    <span className="text-white">{formData.nip || '-'}</span>
                    <span className="text-zinc-400">REGON:</span>
                    <span className="text-white">{formData.regon || '-'}</span>
                    <span className="text-zinc-400">Adres:</span>
                    <span className="text-white">{fullAddress || '-'}</span>
                  </div>
                </CardContent>
              </Card>

              <Card className="bg-zinc-800 border-zinc-700">
                <CardContent className="p-4 space-y-3">
                  <h4 className="font-medium text-white flex items-center gap-2">
                    <Calculator className="h-4 w-4" /> Profil księgowy
                  </h4>
                  <div className="grid grid-cols-2 gap-2 text-sm">
                    <span className="text-zinc-400">Forma opodatkowania:</span>
                    <span className="text-white">{TAXATION_FORM_LABELS[formData.taxationForm]}</span>
                    <span className="text-zinc-400">VAT:</span>
                    <span className="text-white">{VAT_STATUS_LABELS[formData.vatStatus]}</span>
                    <span className="text-zinc-400">Typ działalności:</span>
                    <span className="text-white">{BUSINESS_TYPE_LABELS[formData.businessType]}</span>
                  </div>
                  <div className="flex flex-wrap gap-2 pt-2">
                    {formData.hasLeasing && <Badge className="bg-zinc-700">Leasing</Badge>}
                    {formData.hasCar && <Badge className="bg-zinc-700">Samochód</Badge>}
                    {formData.hasCompanyPhone && <Badge className="bg-zinc-700">Telefon firmowy</Badge>}
                    {formData.hasForeignSubscriptions && <Badge className="bg-zinc-700">Subskrypcje zagraniczne</Badge>}
                    {formData.hasInsurancePolicies && <Badge className="bg-zinc-700">Polisy/ubezpieczenia</Badge>}
                  </div>
                </CardContent>
              </Card>

              <Card className="bg-zinc-800 border-zinc-700">
                <CardContent className="p-4 space-y-3">
                  <h4 className="font-medium text-white flex items-center gap-2">
                    <UserIcon className="h-4 w-4" /> Właściciel / Administrator
                  </h4>
                  <div className="grid grid-cols-2 gap-2 text-sm">
                    <span className="text-zinc-400">Tryb:</span>
                    <span className="text-white">
                      {ownerData.mode === 'new' ? 'Nowy użytkownik' : 'Istniejący użytkownik'}
                    </span>
                    <span className="text-zinc-400">Imię i nazwisko:</span>
                    <span className="text-white">{ownerData.name || '-'}</span>
                    <span className="text-zinc-400">E-mail:</span>
                    <span className="text-white">{ownerData.email || '-'}</span>
                  </div>
                </CardContent>
              </Card>

              <Card className="bg-zinc-800 border-zinc-700">
                <CardContent className="p-4 space-y-3">
                  <h4 className="font-medium text-white">Księgowe ({selectedAccountantsDisplay.length})</h4>
                  {selectedAccountantsDisplay.length === 0 ? (
                    <p className="text-sm text-amber-400">Brak przypisanych księgowych</p>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {selectedAccountantsDisplay.map(acc => (
                        <Badge key={acc.id} variant="secondary" className="bg-purple-500/20 text-purple-300">
                          {acc.name}
                        </Badge>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          )}
        </ScrollArea>

        {/* Footer with navigation */}
        <div className="flex items-center justify-between pt-4 border-t border-zinc-700">
          <Button
            variant="outline"
            onClick={prevStep}
            disabled={currentStep === 1}
            className="border-zinc-700 bg-zinc-800 text-zinc-300 hover:bg-zinc-700"
          >
            <ChevronLeft className="h-4 w-4 mr-1" />
            Wstecz
          </Button>

          <div className="flex gap-2">
            <Button
              variant="outline"
              onClick={() => onOpenChange(false)}
              className="border-zinc-700 bg-zinc-800 text-zinc-300 hover:bg-zinc-700"
            >
              Anuluj
            </Button>

            {currentStep < 6 ? (
              <Button onClick={nextStep} className="bg-blue-600 hover:bg-blue-700">
                Dalej
                <ChevronRight className="h-4 w-4 ml-1" />
              </Button>
            ) : (
              <Button
                onClick={handleSave}
                disabled={isSaving || existingCompanyWarning !== null}
                className="bg-emerald-700 hover:bg-emerald-800"
              >
                {isSaving && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                Dodaj firmę
              </Button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
