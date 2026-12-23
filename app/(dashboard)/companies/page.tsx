'use client'

import { COMPANY_REGISTRY_LOOKUP, TAX_ID_T, isValidUaCompanyCode } from '@/lib/country/ua/ids'
import { createEditGuard, handleEditConflict, serverNowIso } from '@/lib/edit-conflict'
import { useState, useEffect, useRef } from 'react'
import Link from 'next/link'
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
  ArrowLeft,
  UserPlus,
  Mail,
  Phone,
  Shield,
  Trash2,
  Crown,
  UserCog,
  Check,
  Users2,
  Repeat,
  Sparkles,
  Home,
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
import { DeleteCompanyButton } from '@/components/company/delete-company-button'
import { TeamManager } from '@/components/team/team-manager'
import { AccountantShare } from '@/components/team/accountant-share'
import { ServiceFeeDialog } from '@/components/invoicing/service-fee-dialog'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { useApp } from '@/lib/context'
import { useAuth } from '@/lib/auth'
import { toast } from 'sonner'
import type { Company, CompanyUserRole } from '@/lib/types'
import { COMPANY_USER_ROLE_LABELS } from '@/lib/types'
import { ASSIGNABLE_ROLES, TEAM_ROLES } from '@/lib/team'
import { TaxFormFields } from '@/components/company/tax-form-fields'
import { PL_TAX_ANALYSIS_ENABLED } from '@/lib/country/ua/pl-only'
import { TaxFormAnalysisDialog } from '@/components/company/tax-form-analysis'
import { PkdPanel } from '@/components/company/pkd-panel'
import {
  companyFormSummary,
  guessLegalForm,
  isAccountingRecords,
  isLegalForm,
  normalizeTaxForm,
  noKrs,
  taxFieldsFromRegistry,
  type AccountingRecords,
  type CompanyTaxForm,
  type LegalForm,
} from '@/lib/tax-forms'
import { InfoTip } from '@/components/personal/info-tip'
import { writeViewMode } from '@/lib/view-mode'

/** Ustawia rozpoznaną formę prawną, gdy jeszcze jej nie ma, i zeruje formę opodatkowania, jeśli do niej nie pasuje. */
interface CompanyWithRole extends Company {
  user_role: CompanyUserRole
}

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

// Role labels and icons
// Nazwy ról z jednego źródła (lib/team), te same co w Dostępach firmy i superadminie
const roleLabels: Record<CompanyUserRole, string> = COMPANY_USER_ROLE_LABELS

const roleIcons: Record<CompanyUserRole, any> = {
  company_owner: Crown,
  company_admin: UserCog,
  accountant: Shield,
  hr: Users2,
  invoicer: FileText,
  document_uploader: FileText,
  viewer: Eye,
  employee: FileText,
  notification_contact: Mail,
}

const roleColors: Record<CompanyUserRole, string> = {
  company_owner: 'bg-amber-100 text-amber-700 border-amber-200',
  company_admin: 'bg-blue-100 text-blue-700 border-blue-200',
  accountant: 'bg-emerald-100 text-emerald-700 border-emerald-200',
  hr: 'bg-teal-100 text-teal-700 border-teal-200',
  invoicer: 'bg-purple-100 text-purple-700 border-purple-200',
  document_uploader: 'bg-indigo-100 text-indigo-700 border-indigo-200',
  viewer: 'bg-gray-100 text-gray-700 border-gray-200',
  employee: 'bg-amber-50 text-amber-800 border-amber-200',
  notification_contact: 'bg-pink-100 text-pink-700 border-pink-200',
}

export default function CompaniesPage() {
  const router = useRouter()
  const { viewMode, setViewMode, setActiveCompany, activeCompany, refreshCompanies, userCompanies: contextCompanies } = useApp()
  const { currentUser } = useAuth()
  
  // State
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedCompany, setSelectedCompany] = useState<Company | null>(null)
  const [isAddDialogOpen, setIsAddDialogOpen] = useState(false)
  // „Dodaj własną firmę” (Tryb księgowej): firma księgowej jako Właściciel, nie tylko klient biura
  const [ownCompanyMode, setOwnCompanyMode] = useState(false)
  const [alsoAccountant, setAlsoAccountant] = useState(true)
  // /companies?add=1 (np. „Dodaj firmę” w przełączniku firm w nagłówku): od razu okno dodawania
  useEffect(() => {
    const sp = new URLSearchParams(window.location.search)
    const add = sp.get('add')
    if (add !== '1' && add !== 'own') return
    // add=own: „Dodaj własną firmę” (Tryb księgowej)
    setOwnCompanyMode(add === 'own')
    setIsAddDialogOpen(true)
    sp.delete('add')
    const q = sp.toString()
    window.history.replaceState(window.history.state, '', `${window.location.pathname}${q ? `?${q}` : ''}`)
  }, [])
  const [isEditCompanyDialogOpen, setIsEditCompanyDialogOpen] = useState(false)
  const [serviceFeeCompany, setServiceFeeCompany] = useState<CompanyWithRole | null>(null)
  const [isLoadingNip, setIsLoadingNip] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [isLoadingCompanies, setIsLoadingCompanies] = useState(true)
  const [nipError, setNipError] = useState<string | null>(null)
  const [nipSuccess, setNipSuccess] = useState<string | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [userCompanies, setUserCompanies] = useState<CompanyWithRole[]>([])
  
  // NIP ostatnio pobranej firmy w „Dodaj firmę”: inna firma = czyścimy formę opodatkowania
  const lastNewLookupNip = useRef<string | null>(null)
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
    legal_form: null as LegalForm | null,
    tax_form: 'not_set' as CompanyTaxForm,
    ryczalt_rate: null as number | null,
    accounting_records: null as AccountingRecords | null,
    pkd_main: null as string | null,
    ip_box: false,
    vat_payer: true,
  })
  
  const [analysisOpen, setAnalysisOpen] = useState(false)
  // State dla edycji firmy
  const [editingCompany, setEditingCompany] = useState({
    name: '',
    regon: '',
    krs: '',
    address: '',
    street: '',
    city: '',
    postal_code: '',
    voivodeship: '',
    legal_form: null as LegalForm | null,
    tax_form: 'not_set' as CompanyTaxForm,
    ryczalt_rate: null as number | null,
    accounting_records: null as AccountingRecords | null,
    pkd_main: null as string | null,
    ip_box: false,
    vat_payer: true,
  })

  // Pobierz firmy użytkownika z bazy danych przy ładowaniu
  useEffect(() => {
    const loadCompanies = async () => {
      if (!currentUser?.id) return
      
      setIsLoadingCompanies(true)
      try {
        const response = await fetch(`/api/companies?userId=${currentUser.id}`)
        const data = await response.json()
        
        if (data.success) {
          setUserCompanies(data.companies)
        } else {
          console.error('Error loading companies:', data.error)
        }
      } catch (error) {
        console.error('Error fetching companies:', error)
      } finally {
        setIsLoadingCompanies(false)
      }
    }
    
    loadCompanies()
  }, [currentUser?.id])

  // Kliknięcie kafelka: ta firma staje się aktywna (jak wybór w nagłówku). Bierzemy obiekt z kontekstu,
  // żeby zachować jego pola (np. dostęp superadmina); gdy go tam jeszcze nie ma, wystarczy dane z karty.
  // Firma spoza listy w nagłówku (np. właśnie dodana) byłaby od razu cofnięta przez kontekst,
  // więc najpierw odświeżamy listę firm z bazy, a dopiero potem przełączamy.
  const selectCompany = async (company: CompanyWithRole) => {
    if (activeCompany?.id === company.id) return
    if (!contextCompanies.some(c => c.id === company.id)) await refreshCompanies()
    setActiveCompany(contextCompanies.find(c => c.id === company.id) ?? company)
    toast.success(`Pracujesz teraz na firmie ${company.name}`)
  }

  // Po usunięciu firmy: zdejmij ją z kart od razu i odśwież przełącznik firm w nagłówku z bazy.
  // Jeśli usunięto aktualnie wybraną firmę, kontekst sam przełączy na pierwszą z pozostałych.
  const handleCompanyDeleted = async (companyId: string) => {
    setUserCompanies(prev => prev.filter(c => c.id !== companyId))
    if (selectedCompany?.id === companyId) setSelectedCompany(null)
    await refreshCompanies()
  }

  const hasOneCompany = userCompanies.length === 1
  
  // Widok szczegółów pokazuje firmę wybraną w przełączniku w nagłówku. Wcześniej przy jednej „własnej”
  // firmie strona brała zawsze ją (np. superadmin w firmie klienta widział swoją firmę testową).
  // Synchronizujemy tylko przy zmianie firmy w nagłówku, żeby „Powrót do listy firm” działał.
  const syncedActiveId = useRef<string | null>(null)
  useEffect(() => {
    if (isLoadingCompanies || !activeCompany) return
    if (syncedActiveId.current === activeCompany.id) return
    syncedActiveId.current = activeCompany.id
    const own = userCompanies.find(c => c.id === activeCompany.id)
    // Lista „Moi klienci” zostaje listą; poza nią (szczegóły, jedna firma, firma spoza listy) – wybrana firma
    if (selectedCompany || hasOneCompany || !own) setSelectedCompany(own ?? activeCompany)
  }, [isLoadingCompanies, activeCompany, userCompanies, selectedCompany, hasOneCompany])

  // Brak firmy w nagłówku, a użytkownik ma jedną firmę: pokaż ją
  useEffect(() => {
    if (hasOneCompany && !selectedCompany && !activeCompany) {
      setSelectedCompany(userCompanies[0])
    }
  }, [hasOneCompany, userCompanies, selectedCompany, activeCompany])

  // Sprawdź uprawnienia - na podstawie globalnej roli użytkownika
  const canManageCompanies = currentUser?.role === 'accountant' || 
    currentUser?.role === 'accountant_admin' || 
    currentUser?.role === 'super_admin' ||
    currentUser?.role === 'company_owner' ||
    currentUser?.role === 'company_admin' ||
    currentUser?.role === 'client'

  // Rola w wybranej firmie (z bazy). Superadmin zarządza każdą firmą.
  const currentUserCompanyRole = (selectedCompany as { user_role?: string } | null)?.user_role ?? null
  const canManageRoles = currentUserCompanyRole === 'company_owner' || currentUserCompanyRole === 'company_admin' ||
    currentUser?.role === 'super_admin'

  // Filtruj firmy
  const filteredCompanies = userCompanies.filter(company =>
    company.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
    company.nip.includes(searchQuery)
  )

  // Reset błędów przy otwieraniu dialogu
  useEffect(() => {
    if (isAddDialogOpen) {
      setNipError(null)
      setNipSuccess(null)
      setSaveError(null)
    }
  }, [isAddDialogOpen])

  // Pobierz dane firmy po NIP
  const handleLookupNip = async () => {
    if (!isValidUaCompanyCode(newCompany.nip)) {
      setNipError(TAX_ID_T.format)
      return
    }

    setIsLoadingNip(true)
    setNipError(null)
    setNipSuccess(null)

    try {
      const nipDigits = newCompany.nip.replace(/\D/g, '')
      const response = await fetch(`/api/company-by-nip?nip=${nipDigits}&pkd=1`)
      const data = await response.json()

      if (response.ok && data.name) {
        setNewCompany(prev => ({
          ...prev,
          name: data.name || prev.name,
          regon: data.regon || '',
          krs: data.krs || '',
          address: data.address || '',
          street: data.street || '',
          city: data.city || '',
          postal_code: data.postalCode || '',
          voivodeship: data.voivodeship || '',
          vat_payer: data.isVatPayer ?? false,
          // Forma prawna i PKD z rejestru; opodatkowanie czyszczone, gdy to inna firma niż poprzednio pobrana
          ...taxFieldsFromRegistry(prev, data, { sameEntity: lastNewLookupNip.current === nipDigits }),
        }))
        lastNewLookupNip.current = nipDigits
        
        const sourceLabels: Record<string, string> = {
          'CEIDG': 'CEIDG',
          'GUS': 'GUS REGON',
          'VAT_WHITELIST': 'rejestru VAT',
        }
        const sourceLabel = sourceLabels[data.source] || data.source
        
        const vatInfo = data.isVatPayer 
          ? ' (czynny płatnik VAT)' 
          : ' (nie jest czynnym płatnikiem VAT)'
        
        // Brak PKD z rejestru (np. przerwa techniczna KRS): firma dostanie je automatycznie w ciągu godziny po dodaniu
        const pkdInfo =
          !data.pkd && data.pkdError
            ? /przerwa techniczna|niedostępny|nieprawidłową odpowiedź|błędem 5/i.test(data.pkdError)
              ? '. PKD: rejestr KRS jest chwilowo niedostępny, uzupełnimy je automatycznie po dodaniu firmy'
              : '. PKD: rejestr nie podał kodów, wpisz główne PKD ręcznie'
            : ''
        setNipSuccess(`Pobrano dane z ${sourceLabel}: ${data.name}${vatInfo}${pkdInfo}`)
        toast.success(`Dane pobrane z ${sourceLabel}`)
      } else {
        setNewCompany(prev => ({
          ...prev,
          name: '',
          regon: '',
          krs: '',
          address: '',
          street: '',
          city: '',
          postal_code: '',
          voivodeship: '',
          vat_payer: false,
          legal_form: null,
          tax_form: 'not_set' as CompanyTaxForm,
          ryczalt_rate: null,
          accounting_records: null,
          pkd_main: null,
          ip_box: false,
        }))
        lastNewLookupNip.current = null
        toast.error(
          'Firma nie znaleziona. Wyszukaj na CEIDG.gov.pl i wpisz dane ręcznie.',
          {
            duration: 8000,
            action: {
              label: 'Otwórz CEIDG',
              onClick: () => window.open('https://aplikacja.ceidg.gov.pl/CEIDG/CEIDG.Public.UI/Search.aspx', '_blank'),
            },
          }
        )
      }
    } catch (error) {
      setNipError('Błąd podczas pobierania danych. Wprowadź dane ręcznie.')
    } finally {
      setIsLoadingNip(false)
    }
  }

  // Dodaj firmę
  const handleAddCompany = async () => {
    if (!newCompany.name || !newCompany.nip) return
    if (!isValidUaCompanyCode(newCompany.nip)) {
      setNipError(TAX_ID_T.invalid)
      return
    }
    if (!currentUser) {
      setSaveError('Musisz być zalogowany, aby dodać firmę')
      return
    }

    setIsSaving(true)
    setSaveError(null)

    try {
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
          legalForm: newCompany.legal_form,
          ryczaltRate: newCompany.ryczalt_rate,
          accountingRecords: newCompany.accounting_records,
          pkdMain: newCompany.pkd_main,
          ipBox: newCompany.ip_box,
          vatPayer: newCompany.vat_payer,
          userId: currentUser.id,
          role: 'company_owner',
          alsoAccountant: ownCompanyMode && alsoAccountant,
        }),
      })

      const data = await response.json()

      if (data.nipExists) {
        // NIP należy do firmy, która już jest w systemie: bez dostępu do jej danych.
        // Prośbę o dołączenie wysyłamy tylko na świadome kliknięcie.
        const existingNip = String(data.nip || newCompany.nip)
        setSaveError(data.error || `Firma o NIP ${existingNip} jest już zarejestrowana.`)
        toast.warning(`Firma o NIP ${existingNip} jest już zarejestrowana`, {
          description: 'Możesz wysłać administratorowi tej firmy prośbę o dołączenie albo dodać firmę z innym NIP.',
          duration: 20000,
          action: {
            label: 'Wyślij prośbę',
            onClick: async () => {
              const r = await fetch('/api/join', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action: 'request', nip: existingNip }),
              })
              const j = await r.json().catch(() => ({}))
              if (r.ok && j.success) {
                setIsAddDialogOpen(false)
                toast.success(
                  j.alreadyPending
                    ? 'Prośba do administratora już czeka na akceptację'
                    : 'Wysłano prośbę do administratora firmy. Do czasu akceptacji nie widzisz jej danych.',
                )
              } else toast.error(j.error || 'Nie udało się wysłać prośby')
            },
          },
        })
      } else if (response.ok && data.success) {
        // Dodaj nową firmę do listy
        setUserCompanies([
          ...userCompanies,
          {
            ...newCompany,
            id: data.company.id,
            status: 'active',
            user_role: 'company_owner',
            users: [],
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          } as unknown as typeof userCompanies[0]
        ])

        setNewCompany({
          name: '', nip: '', regon: '', krs: '', address: '', street: '',
          city: '', postal_code: '', voivodeship: '', legal_form: null, tax_form: 'not_set', ryczalt_rate: null, accounting_records: null, pkd_main: null, ip_box: false, vat_payer: true,
        })
        setIsAddDialogOpen(false)
        // Nowa firma od razu w rozwijanym menu firm w nagłówku
        await refreshCompanies()
        if (ownCompanyMode) {
          const created = { ...newCompany, id: data.company.id, status: 'active' } as unknown as Company
          toast.success('Dodano Twoją własną firmę', {
            description: 'Pracujesz w niej w Trybie użytkownika (przełącznik trybów w menu bocznym).',
            duration: 12000,
            action: {
              label: 'Przejdź do Trybu użytkownika',
              onClick: () => {
                writeViewMode('client')
                setViewMode('client')
                setActiveCompany(created)
                router.push('/client')
              },
            },
          })
        } else {
          toast.success('Firma została dodana')
        }
      } else {
        setSaveError(data.error || 'Błąd podczas dodawania firmy')
      }
    } catch (error) {
      console.error('Error adding company:', error)
      setSaveError('Wystąpił błąd podczas dodawania firmy')
    } finally {
      setIsSaving(false)
    }
  }

  const openEditCompanyDialog = (company?: typeof selectedCompany) => {
    const companyToEdit = company || selectedCompany
    if (!companyToEdit) return
    
    setSelectedCompany(companyToEdit)
    setEditingCompany({
      name: companyToEdit.name,
      regon: companyToEdit.regon || '',
      krs: companyToEdit.krs || '',
      address: companyToEdit.address || '',
      street: companyToEdit.street || '',
      city: companyToEdit.city || '',
      postal_code: companyToEdit.postal_code || '',
      voivodeship: companyToEdit.voivodeship || '',
      legal_form: isLegalForm(companyToEdit.legal_form) ? companyToEdit.legal_form : guessLegalForm(companyToEdit.name),
      tax_form: normalizeTaxForm(companyToEdit.tax_form),
      ryczalt_rate: companyToEdit.ryczalt_rate != null ? Number(companyToEdit.ryczalt_rate) : null,
      accounting_records: isAccountingRecords(companyToEdit.accounting_records)
        ? companyToEdit.accounting_records
        : companyToEdit.tax_form === 'kpir' ? 'kpir' : null,
      pkd_main: companyToEdit.pkd_main ?? null,
      ip_box: companyToEdit.ip_box === true,
      vat_payer: companyToEdit.vat_payer ?? true,
    })
    setIsEditCompanyDialogOpen(true)
    setSaveError(null)
  }
  
  const handleUpdateLookupNip = async () => {
    if (!selectedCompany || !isValidUaCompanyCode(selectedCompany.nip)) {
      setSaveError('Brak numeru NIP do pobrania danych')
      return
    }

    setIsLoadingNip(true)
    setSaveError(null)

    try {
      const response = await fetch(`/api/company-by-nip?nip=${selectedCompany.nip}&pkd=1`)
      const data = await response.json()

      if (response.ok && data.name) {
        setEditingCompany(prev => ({
          ...prev,
          name: data.name || prev.name,
          regon: data.regon || '',
          krs: data.krs || '',
          address: data.address || '',
          street: data.street || '',
          city: data.city || '',
          postal_code: data.postalCode || '',
          voivodeship: data.voivodeship || '',
          vat_payer: data.isVatPayer ?? false,
          // Ten sam podmiot: forma prawna i PKD z rejestru, opodatkowanie zostaje, jeśli pasuje do formy prawnej
          ...taxFieldsFromRegistry(prev, data, { sameEntity: true }),
        }))
        toast.success('Dane zostały pobrane z rejestru')
        // Pełna lista PKD do panelu „Kody PKD” (zapis w tle)
        if (Array.isArray(data.pkdCodes) && data.pkdCodes.length) {
          fetch(`/api/company/${selectedCompany.id}/pkd`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'refresh' }),
          }).catch(() => {})
        }
      } else {
        setSaveError('Nie udało się pobrać danych dla tego NIP')
      }
    } catch (error) {
      setSaveError('Błąd podczas pobierania danych')
    } finally {
      setIsLoadingNip(false)
    }
  }

  const companiesLoadedAt = useRef(serverNowIso())
  const handleSaveCompanyUpdate = async (force = false) => {
    if (!selectedCompany || !editingCompany.name) return
    
    setIsSaving(true)
    setSaveError(null)
    
    try {
      const response = await fetch(`/api/company/${selectedCompany.id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          // „Ktoś zmienił to w międzyczasie”: liczymy od wczytania danych firm na tej stronie
          ...(force ? {} : createEditGuard('companies', selectedCompany.id, companiesLoadedAt.current).headers()),
        },
        body: JSON.stringify(editingCompany),
      })
      
      const data = await response.json()
      if (handleEditConflict(new Error(String(data?.error ?? '')), { onForce: () => void handleSaveCompanyUpdate(true) })) return
      
      if (response.ok && data.success) {
        companiesLoadedAt.current = serverNowIso()
        // Aktualizuj lokalny stan
        setSelectedCompany({ ...selectedCompany, ...editingCompany })
        setUserCompanies(userCompanies.map(c => c.id === selectedCompany.id ? { ...c, ...editingCompany } : c))
        // Menu i kafelki księgowości zależą od formy prawnej i opodatkowania – odśwież firmy w aplikacji
        refreshCompanies?.().catch(() => {})
        
        setIsEditCompanyDialogOpen(false)
        toast.success('Dane firmy zostały zaktualizowane')
      } else {
        setSaveError(data.error || 'Błąd podczas aktualizacji danych')
      }
    } catch (error) {
      setSaveError('Wystąpił błąd podczas aktualizacji danych')
    } finally {
      setIsSaving(false)
    }
  }

  const handleNipChange = (value: string) => {
    const digits = value.replace(/\D/g, '').slice(0, 10)
    setNewCompany({ ...newCompany, nip: digits })
    setNipError(null)
    setNipSuccess(null)
  }

  const getInitials = (name: string) => {
    return name.split(' ').map(n => n[0]).join('').toUpperCase()
  }

  const openAddCompanyDialog = (own?: unknown) => {
    setOwnCompanyMode(own === true)
    setAlsoAccountant(true)
    setNewCompany({
      name: '', nip: '', regon: '', krs: '', address: '', street: '',
      city: '', postal_code: '', voivodeship: '', legal_form: null, tax_form: 'not_set', ryczalt_rate: null, accounting_records: null, pkd_main: null, ip_box: false, vat_payer: true,
    })
    setNipError(null)
    setSaveError(null)
    setIsAddDialogOpen(true)
  }

  // Okno „Dodaj firmę”: w widoku listy i w widoku jednej firmy (klient z jedną firmą trafia od razu do jej szczegółów)
  const addCompanyDialog = (
      <Dialog open={isAddDialogOpen} onOpenChange={setIsAddDialogOpen}>
        <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto overflow-x-hidden [&>*]:min-w-0">
          <DialogHeader>
            <DialogTitle>{ownCompanyMode ? 'Dodaj własną firmę' : 'Dodaj nową firmę'}</DialogTitle>
            <DialogDescription>
              {ownCompanyMode
                ? 'Twoja firma (nie klient biura): będziesz w niej Właścicielem i przełączysz się do niej w Trybie użytkownika na tym samym koncie.'
                : TAX_ID_T.manualHint}
            </DialogDescription>
          </DialogHeader>
          
          <div className="space-y-4">
            {/* NIP z przyciskiem */}
            <div className="space-y-2">
              <Label htmlFor="nip">Код ЄДРПОУ або РНОКПП *</Label>
              <div className="flex gap-2">
                <Input
                  id="nip"
                  value={newCompany.nip}
                  onChange={(e) => handleNipChange(e.target.value)}
                  inputMode="numeric"
                  placeholder="8 або 10 цифр"
                  className="font-mono"
                  maxLength={10}
                />
                {COMPANY_REGISTRY_LOOKUP && (
                <Button 
                  type="button" 
                  variant="outline"
                  onClick={handleLookupNip}
                  disabled={isLoadingNip || !isValidUaCompanyCode(newCompany.nip)}
                >
                  {isLoadingNip ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Download className="h-4 w-4" />
                  )}
                  <span className="ml-2">Pobierz dane</span>
                </Button>
                )}
              </div>
              {nipError && <p className="text-sm text-red-500">{nipError}</p>}
              {nipSuccess && <p className="text-sm text-emerald-600">{nipSuccess}</p>}
            </div>

            <div className="space-y-2">
              <Label htmlFor="name">Nazwa firmy *</Label>
              <Input
                id="name"
                value={newCompany.name}
                onChange={(e) => setNewCompany({ ...newCompany, name: e.target.value })}
              />
            </div>

            <div className={noKrs(newCompany.legal_form) ? 'grid gap-4' : 'grid grid-cols-2 gap-4'}>
              <div className="space-y-2">
                <Label>REGON</Label>
                <Input value={newCompany.regon} onChange={(e) => setNewCompany({ ...newCompany, regon: e.target.value })} />
              </div>
              {!noKrs(newCompany.legal_form) && (
                <div className="space-y-2">
                  <Label>KRS (dla spółek)</Label>
                  <Input value={newCompany.krs} onChange={(e) => setNewCompany({ ...newCompany, krs: e.target.value })} />
                </div>
              )}
            </div>

            <div className="space-y-2">
              <Label>Ulica</Label>
              <Input value={newCompany.street} onChange={(e) => setNewCompany({ ...newCompany, street: e.target.value })} />
            </div>

            <div className="grid grid-cols-3 gap-4">
              <div className="space-y-2">
                <Label>Kod pocztowy</Label>
                <Input value={newCompany.postal_code} onChange={(e) => setNewCompany({ ...newCompany, postal_code: e.target.value })} />
              </div>
              <div className="space-y-2">
                <Label>Miasto</Label>
                <Input value={newCompany.city} onChange={(e) => setNewCompany({ ...newCompany, city: e.target.value })} />
              </div>
              <div className="space-y-2">
                <Label>Województwo</Label>
                <Input value={newCompany.voivodeship} onChange={(e) => setNewCompany({ ...newCompany, voivodeship: e.target.value })} />
              </div>
            </div>

            <TaxFormFields
              idPrefix="new-tax"
              value={newCompany}
              onChange={(v) => setNewCompany({ ...newCompany, ...v })}
            />

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Płatnik VAT</Label>
                <div className="flex items-center h-10 gap-2">
                  <input type="checkbox" id="vat_payer" checked={newCompany.vat_payer} onChange={(e) => setNewCompany({ ...newCompany, vat_payer: e.target.checked })} className="rounded" />
                  <Label htmlFor="vat_payer" className="font-normal">Tak</Label>
                </div>
              </div>
            </div>

            {ownCompanyMode && (
              <div className="flex items-start gap-2 rounded-lg border bg-muted/40 p-3">
                <input type="checkbox" id="own_also_accountant" checked={alsoAccountant} onChange={(e) => setAlsoAccountant(e.target.checked)} className="mt-1 rounded" />
                <Label htmlFor="own_also_accountant" className="font-normal leading-snug">
                  Sam(a) prowadzę księgowość tej firmy – pokaż ją też w Trybie księgowej
                </Label>
              </div>
            )}

            {saveError && <Alert variant="destructive"><AlertCircle className="h-4 w-4" /><AlertDescription>{saveError}</AlertDescription></Alert>}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setIsAddDialogOpen(false)}>Anuluj</Button>
            <Button onClick={handleAddCompany} disabled={!newCompany.name || !newCompany.nip || isSaving}>
              {isSaving ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <Building2 className="h-4 w-4 mr-2" />}
              Dodaj firmę
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
  )

  if (!currentUser || !canManageCompanies) {
    return (
      <div className="flex items-center justify-center h-64">
        <p className="text-muted-foreground">Brak dostępu do tej strony.</p>
      </div>
    )
  }

  // WIDOK UŻYTKOWNIKÓW FIRMY
  if (selectedCompany) {
    return (
      <div className="space-y-6">
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            {!hasOneCompany && (
              <Button variant="ghost" size="sm" className="mb-2 -ml-2" onClick={() => setSelectedCompany(null)}>
                <ArrowLeft className="h-4 w-4 mr-2" />
                Powrót do listy firm
              </Button>
            )}
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-lg bg-primary/10">
                <Building2 className="h-5 w-5 text-primary" />
              </div>
              <div>
                {hasOneCompany && userCompanies[0]?.id === selectedCompany.id && (
                  <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Moja firma</p>
                )}
                <h1 className="text-2xl font-bold tracking-tight">{selectedCompany.name}</h1>
                <p className="text-muted-foreground">
                  {[
                    selectedCompany.nip ? `NIP: ${selectedCompany.nip}` : null,
                    [selectedCompany.street || selectedCompany.address, [selectedCompany.postal_code, selectedCompany.city].filter(Boolean).join(' ')]
                      .filter(Boolean).join(', ') || null,
                  ].filter(Boolean).join(' • ')}
                </p>
              </div>
            </div>
          </div>
          
          {viewMode === 'accountant' && !canManageRoles && (
            <Button variant="outline" onClick={() => openAddCompanyDialog(true)}>
              <Home className="h-4 w-4 mr-2" />
              Dodaj własną firmę
            </Button>
          )}
          {canManageRoles && (
            <div className="flex flex-wrap items-center gap-2">
              {viewMode === 'accountant' && (
                <Button variant="outline" onClick={() => openAddCompanyDialog(true)}>
                  <Home className="h-4 w-4 mr-2" />
                  Dodaj własną firmę
                </Button>
              )}
              {/* Kolejna firma, np. własna JDG obok spółki */}
              <Button variant="outline" onClick={openAddCompanyDialog}>
                <Plus className="h-4 w-4 mr-2" />
                Dodaj firmę
              </Button>
              {/* Przycisk przełączenia firmy */}
              {activeCompany?.id !== selectedCompany.id && (
                <Button 
                  variant="outline" 
                  onClick={() => {
                    setActiveCompany(selectedCompany)
                    toast.success(`Przełączono na firmę: ${selectedCompany.name}`)
                  }}
                >
                  <Building2 className="h-4 w-4 mr-2" />
                  Przełącz na tę firmę
                </Button>
              )}
              {activeCompany?.id === selectedCompany.id && (
                <Badge variant="secondary" className="h-9 px-3 flex items-center gap-2">
                  <Check className="h-4 w-4" />
                  Aktywna firma
                </Badge>
              )}
              <Button variant="outline" onClick={() => openEditCompanyDialog()}>
                <Pencil className="h-4 w-4 mr-2" />
                Edytuj dane
              </Button>
              {PL_TAX_ANALYSIS_ENABLED && (
                <Button variant="outline" onClick={() => setAnalysisOpen(true)}>
                  <Sparkles className="h-4 w-4 mr-2" />
                  Forma opodatkowania: analiza AI
                </Button>
              )}
              {(['company_owner', 'company_admin'].includes((selectedCompany as { user_role?: string }).user_role ?? '') || currentUser?.role === 'super_admin') && (
                <DeleteCompanyButton
                  company={selectedCompany}
                  variant="full"
                  onDeleted={() => handleCompanyDeleted(selectedCompany.id)}
                />
              )}
            </div>
          )}
        </div>

        <PkdPanel
          key={selectedCompany.id}
          companyId={selectedCompany.id}
          onMainChange={(pkd) => {
            if (!pkd) return
            setSelectedCompany({ ...selectedCompany, pkd_main: pkd })
            setUserCompanies(userCompanies.map(c => c.id === selectedCompany.id ? { ...c, pkd_main: pkd } : c))
            refreshCompanies?.().catch(() => {})
          }}
        />

        {/* Użytkownicy wybranej firmy z bazy (zapraszanie, role, usuwanie) */}
        {/* Księgowa tej firmy: „Udostępnij innej księgowej” (tylko główna księgowa, zaproszona przez właściciela) */}
        <AccountantShare key={`share-${selectedCompany.id}`} companyId={selectedCompany.id} />
        <TeamManager key={selectedCompany.id} companyId={selectedCompany.id} />

        {/* Edit Company Dialog */}
        <Dialog open={isEditCompanyDialogOpen} onOpenChange={setIsEditCompanyDialogOpen}>
          <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto overflow-x-hidden [&>*]:min-w-0">
            <DialogHeader>
              <DialogTitle>Uaktualnij firmę</DialogTitle>
              <DialogDescription>
                Zmień informacje o {selectedCompany?.name}
              </DialogDescription>
            </DialogHeader>
            
            {saveError && (
              <Alert variant="destructive">
                <AlertCircle className="h-4 w-4" />
                <AlertDescription>{saveError}</AlertDescription>
              </Alert>
            )}
            
            {/* Section: Update data from NIP */}
            {COMPANY_REGISTRY_LOOKUP && (
            <div className="bg-muted p-4 rounded-lg space-y-3">
              <p className="text-sm font-medium">Zaktualizuj dane z rejestru</p>
              <p className="text-xs text-muted-foreground">
                NIP firmy: <span className="font-mono font-semibold">{selectedCompany?.nip}</span>
              </p>
              <Button 
                variant="outline" 
                className="w-full"
                onClick={handleUpdateLookupNip}
                disabled={isLoadingNip || !selectedCompany?.nip}
              >
                {isLoadingNip ? (
                  <>
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    Pobieranie danych...
                  </>
                ) : (
                  <>
                    <Check className="h-4 w-4 mr-2" />
                    Pobierz dane po NIP
                  </>
                )}
              </Button>
            </div>
            )}
            
            <div className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="edit_name">Nazwa firmy *</Label>
                <Input
                  id="edit_name"
                  value={editingCompany.name}
                  onChange={(e) => setEditingCompany({ ...editingCompany, name: e.target.value })}
                />
              </div>

              <div className={noKrs(editingCompany.legal_form) ? 'grid gap-4' : 'grid grid-cols-2 gap-4'}>
                <div className="space-y-2">
                  <Label>REGON</Label>
                  <Input value={editingCompany.regon} onChange={(e) => setEditingCompany({ ...editingCompany, regon: e.target.value })} />
                </div>
                {!noKrs(editingCompany.legal_form) && (
                  <div className="space-y-2">
                    <Label>KRS (dla spółek)</Label>
                    <Input value={editingCompany.krs} onChange={(e) => setEditingCompany({ ...editingCompany, krs: e.target.value })} />
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <Label>Ulica</Label>
                <Input value={editingCompany.street} onChange={(e) => setEditingCompany({ ...editingCompany, street: e.target.value })} />
              </div>

              <div className="grid grid-cols-3 gap-4">
                <div className="space-y-2">
                  <Label>Kod pocztowy</Label>
                  <Input value={editingCompany.postal_code} onChange={(e) => setEditingCompany({ ...editingCompany, postal_code: e.target.value })} />
                </div>
                <div className="space-y-2">
                  <Label>Miasto</Label>
                  <Input value={editingCompany.city} onChange={(e) => setEditingCompany({ ...editingCompany, city: e.target.value })} />
                </div>
                <div className="space-y-2">
                  <Label>Województwo</Label>
                  <Input value={editingCompany.voivodeship} onChange={(e) => setEditingCompany({ ...editingCompany, voivodeship: e.target.value })} />
                </div>
              </div>

              <div className="space-y-2">
                <Label>Pełny adres</Label>
                <Input value={editingCompany.address} onChange={(e) => setEditingCompany({ ...editingCompany, address: e.target.value })} />
              </div>

              <TaxFormFields
                idPrefix="edit-tax"
                value={editingCompany}
                onChange={(v) => setEditingCompany({ ...editingCompany, ...v })}
              />

              {PL_TAX_ANALYSIS_ENABLED && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="gap-2"
                  onClick={() => setAnalysisOpen(true)}
                >
                  <Sparkles className="h-4 w-4" />
                  Sprawdź najlepszą formę opodatkowania (AI)
                </Button>
              )}

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={editingCompany.vat_payer}
                      onChange={(e) => setEditingCompany({ ...editingCompany, vat_payer: e.target.checked })}
                      className="rounded"
                    />
                    Czynny płatnik VAT
                  </Label>
                </div>
              </div>
            </div>
            
            <DialogFooter>
              <Button variant="outline" onClick={() => setIsEditCompanyDialogOpen(false)}>
                Anuluj
              </Button>
              <Button onClick={() => void handleSaveCompanyUpdate()} disabled={isSaving || !editingCompany.name}>
                {isSaving ? (
                  <>
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    Aktualizowanie...
                  </>
                ) : (
                  <>
                    <Check className="h-4 w-4 mr-2" />
                    Uaktualnij
                  </>
                )}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {PL_TAX_ANALYSIS_ENABLED && <TaxFormAnalysisDialog
          companyId={selectedCompany.id}
          companyName={selectedCompany.name}
          open={analysisOpen}
          onOpenChange={setAnalysisOpen}
        />}
        {addCompanyDialog}
      </div>
    )
  }

  // WIDOK LISTY FIRM (gdy użytkownik ma więcej niż 1 firmę)
  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{viewMode === 'accountant' ? 'Moi klienci' : 'Moje firmy'} <InfoTip icon="help" label="Co tu widać?">{viewMode === 'accountant' ? 'Firmy obsługiwane przez biuro i osoby z dostępem' : 'Zarządzaj firmami i użytkownikami'}</InfoTip></h1>
        </div>
        <div className="flex flex-wrap gap-2">
          {viewMode === 'accountant' && (
            <>
              <Button variant="outline" asChild>
                <Link href="/companies/statusy">Tablica statusów</Link>
              </Button>
              <Button variant="outline" asChild>
                <Link href="/tax-obligations/klienci">Składki i podatki klientów</Link>
              </Button>
              {/* Księgowa / biuro z własną firmą: ta sama osoba, przełączanie w Tryb użytkownika */}
              <Button variant="outline" onClick={() => openAddCompanyDialog(true)}>
                <Home className="h-4 w-4 mr-2" />
                Dodaj własną firmę
              </Button>
            </>
          )}
          <Button onClick={openAddCompanyDialog}>
            <Plus className="h-4 w-4 mr-2" />
            Dodaj firmę
          </Button>
        </div>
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
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {filteredCompanies.map((company) => {
              const userRole = company.user_role
              const RoleIcon = roleIcons[userRole] || Users
              
              return (
                <Card 
                  key={company.id} 
                  role="button"
                  tabIndex={0}
                  aria-pressed={activeCompany?.id === company.id}
                  title={activeCompany?.id === company.id ? 'Ta firma jest wybrana' : 'Kliknij, aby pracować na tej firmie'}
                  onClick={() => selectCompany(company)}
                  onKeyDown={(e) => {
                    if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                      e.preventDefault()
                      selectCompany(company)
                    }
                  }}
                  className={`cursor-pointer hover:shadow-md transition-shadow focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${activeCompany?.id === company.id ? 'ring-2 ring-primary border-primary' : 'hover:border-primary/50'}`}
                >
                  <CardContent className="p-6 space-y-4">
                    {/* Header z nazwą i ikoną edycji */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-3 flex-1 min-w-0">
                        <div className="p-2 rounded-lg bg-primary/10 flex-shrink-0">
                          <Building2 className="h-5 w-5 text-primary" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <h3 className="font-semibold truncate">{company.name}</h3>
                          <p className="text-xs text-muted-foreground">NIP: {company.nip}</p>
                        </div>
                      </div>
                      <div className="flex items-center" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                        {viewMode === 'accountant' && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => setServiceFeeCompany(company)}
                            className="flex-shrink-0"
                            title="Faktura cykliczna za usługi dla tej firmy"
                            aria-label="Faktura cykliczna za usługi"
                          >
                            <Repeat className="h-4 w-4" />
                          </Button>
                        )}
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => openEditCompanyDialog(company)}
                          className="flex-shrink-0"
                          title="Uaktualnij dane firmy"
                        >
                          <Pencil className="h-4 w-4" />
                        </Button>
                        {(userRole === 'company_owner' || userRole === 'company_admin' || currentUser?.role === 'super_admin') && (
                          <DeleteCompanyButton
                            company={company}
                            onDeleted={() => handleCompanyDeleted(company.id)}
                          />
                        )}
                      </div>
                    </div>

                    {/* Dane firmy */}
                    <div className="space-y-2 text-sm">
                      {company.regon && (
                        <div className="flex justify-between">
                          <span className="text-muted-foreground">REGON:</span>
                          <span className="font-medium">{company.regon}</span>
                        </div>
                      )}
                      {company.krs && (
                        <div className="flex justify-between">
                          <span className="text-muted-foreground">KRS:</span>
                          <span className="font-medium">{company.krs}</span>
                        </div>
                      )}
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">Miasto:</span>
                        <span className="font-medium">{company.city || '-'}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">Kod:</span>
                        <span className="font-medium">{company.postal_code || '-'}</span>
                      </div>
                      {company.address && (
                        <div className="flex justify-between">
                          <span className="text-muted-foreground">Adres:</span>
                          <span className="font-medium text-right truncate">{company.address}</span>
                        </div>
                      )}
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">Forma:</span>
                        <span className="font-medium">
                          {companyFormSummary(company)}
                        </span>
                      </div>
                    </div>

                    {/* Role i status */}
                    <div className="flex items-center gap-2 flex-wrap pt-2 border-t">
                      {activeCompany?.id === company.id && (
                        <Badge className="text-xs gap-1">
                          <Check className="h-3 w-3" />
                          Wybrana
                        </Badge>
                      )}
                      <Badge variant="secondary" className="text-xs gap-1">
                        <RoleIcon className="h-3 w-3" />
                        {roleLabels[userRole]}
                      </Badge>
                      {company.vat_payer && (
                        <Badge variant="outline" className="text-xs">
                          Czynny VAT
                        </Badge>
                      )}
                    </div>
                  </CardContent>
                </Card>
              )
            })}
            
            {/* Add Company Card */}
            <Card 
              className="cursor-pointer border-dashed hover:border-primary hover:bg-muted/50 transition-colors"
              onClick={() => {
                setNewCompany({
                  name: '', nip: '', regon: '', krs: '', address: '', street: '',
                  city: '', postal_code: '', voivodeship: '', legal_form: null, tax_form: 'not_set', ryczalt_rate: null, accounting_records: null, pkd_main: null, ip_box: false, vat_payer: true,
                })
                setNipError(null)
                setSaveError(null)
                setIsAddDialogOpen(true)
              }}
            >
              <CardContent className="p-6 flex flex-col items-center justify-center h-full min-h-[150px]">
                <Plus className="h-8 w-8 text-muted-foreground mb-2" />
                <p className="text-muted-foreground font-medium">Dodaj nową firmę</p>
              </CardContent>
            </Card>
          </div>
        </CardContent>
      </Card>

      {addCompanyDialog}

      {serviceFeeCompany && (
        <ServiceFeeDialog
          client={serviceFeeCompany}
          open={!!serviceFeeCompany}
          onOpenChange={(o) => !o && setServiceFeeCompany(null)}
        />
      )}
    </div>
  )
}
