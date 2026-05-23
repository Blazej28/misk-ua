'use client'

import { useState } from 'react'
import { 
  Users,
  UserPlus,
  Mail,
  Phone,
  Shield,
  MoreHorizontal,
  Pencil,
  Trash2,
  Building2,
  CheckCircle2,
  XCircle,
  Clock,
  Eye,
  FileText,
  FolderPlus,
  Crown,
  UserCog,
  Plus,
  Search,
  Loader2,
  MessageSquare,
  Bell,
  BellRing,
  Star,
  Send,
} from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { 
  Table, 
  TableBody, 
  TableCell, 
  TableHead, 
  TableHeader, 
  TableRow 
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
  DialogTrigger,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Checkbox } from '@/components/ui/checkbox'
import { useApp } from '@/lib/context'
import { useDataStore } from '@/lib/store'
import { roleLabels } from '@/lib/mock-data'
import type { UserRole, CompanyUserRole } from '@/lib/types'
import { COMPANY_USER_ROLE_LABELS } from '@/lib/types'
import { toast } from 'sonner'

// Role descriptions
const roleDescriptions: Record<string, { can: string[], cannot: string[] }> = {
  company_owner: {
    can: [
      'Pełny dostęp do wszystkich funkcji',
      'Zarządzanie użytkownikami i uprawnieniami',
      'Wystawianie i edycja faktur',
      'Dodawanie dokumentów',
      'Widok podatków i płatności',
      'Komunikacja z księgową',
    ],
    cannot: [],
  },
  company_admin: {
    can: [
      'Zarządzanie użytkownikami i uprawnieniami',
      'Wystawianie i edycja faktur',
      'Dodawanie dokumentów',
      'Widok podatków i płatności',
      'Komunikacja z księgową',
    ],
    cannot: [
      'Zmiana właściciela firmy',
    ],
  },
  invoicer: {
    can: [
      'Wystawianie faktur sprzedaży',
      'Tworzenie i edycja faktur roboczych',
      'Pobieranie faktur sprzedaży',
      'Wyszukiwanie faktur',
      'Dołączanie załączników do faktur',
    ],
    cannot: [
      'Widok podatków (ZUS, VAT, PIT)',
      'Widok kosztów i rozliczeń',
      'Prywatne wiadomości z księgową',
      'Zarządzanie użytkownikami',
    ],
  },
  document_uploader: {
    can: [
      'Dodawanie faktur kosztowych',
      'Dodawanie paragonów i dokumentów',
      'Przesyłanie potwierdzeń przelewów',
      'Sprawdzanie statusu dokumentów',
    ],
    cannot: [
      'Wystawianie faktur sprzedaży',
      'Widok podatków (ZUS, VAT, PIT)',
      'Widok pełnego rozliczenia',
      'Zarządzanie użytkownikami',
    ],
  },
  viewer: {
    can: [
      'Podgląd wybranych danych',
      'Przeglądanie dokumentów',
    ],
    cannot: [
      'Edycja jakichkolwiek danych',
      'Wystawianie faktur',
      'Dodawanie dokumentów',
      'Widok poufnych danych finansowych',
    ],
  },
}

const roleIcons: Record<string, typeof Crown> = {
  company_owner: Crown,
  company_admin: UserCog,
  invoicer: FileText,
  document_uploader: FolderPlus,
  viewer: Eye,
  accountant: Shield,
}

export default function UsersPage() {
  const { activeCompany, currentUser, setActiveCompany } = useApp()
  const { 
    getCompanyUsers, 
    companies,
    users,
    getUserCompanies,
    addUser, 
    addCompany, 
    addCompanyUser, 
    deleteCompanyUser,
    updateCompanyUser,
    addActivityLog,
  } = useDataStore()
  
  // Pobierz tylko firmy, do których użytkownik ma dostęp
  const userCompanies = getUserCompanies(currentUser.id)
  
  const [isInviteDialogOpen, setIsInviteDialogOpen] = useState(false)
  const [isAddCompanyDialogOpen, setIsAddCompanyDialogOpen] = useState(false)
  const [isEditRoleDialogOpen, setIsEditRoleDialogOpen] = useState(false)
  const [selectedCompanyUser, setSelectedCompanyUser] = useState<string | null>(null)
  
  // Invite user form
  const [inviteForm, setInviteForm] = useState({
    email: '',
    name: '',
    phone: '',
    role: '' as UserRole | '',
  })
  
  // Add company form
  const [companyForm, setCompanyForm] = useState({
    name: '',
    nip: '',
    address: '',
    city: '',
    postal_code: '',
    regon: '',
  })
  const [nipLoading, setNipLoading] = useState(false)
  const [nipError, setNipError] = useState<string | null>(null)
  const [nipSuccess, setNipSuccess] = useState<string | null>(null)
  
  // Edit role
  const [newRole, setNewRole] = useState<UserRole | ''>('')
  
  // Edit permissions form
  const [permissionsForm, setPermissionsForm] = useState({
    roles: [] as CompanyUserRole[],
    receives_whatsapp_notifications: false,
    receives_panel_notifications: true,
    is_primary_contact: false,
    can_send_missing_notifications: false,
    can_receive_missing_notifications: false,
    whatsapp_number: '',
    notification_email: '',
  })
  
  if (!activeCompany) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4">
        <Building2 className="h-12 w-12 text-muted-foreground" />
        <h1 className="text-2xl font-semibold">Brak aktywnej firmy</h1>
        <p className="text-muted-foreground">Wybierz firmę z górnego paska lub dodaj nową</p>
        <Button onClick={() => setIsAddCompanyDialogOpen(true)}>
          <Plus className="h-4 w-4 mr-2" />
          Dodaj firmę
        </Button>
      </div>
    )
  }
  
  const companyUsers = getCompanyUsers(activeCompany.id)
  
  const getInitials = (name: string) => {
    return name.split(' ').map(n => n[0]).join('').toUpperCase()
  }
  
  const getRoleColor = (role: UserRole) => {
    switch (role) {
      case 'company_owner':
        return 'bg-amber-100 text-amber-800 border-amber-200'
      case 'company_admin':
        return 'bg-blue-100 text-blue-800 border-blue-200'
      case 'accountant':
        return 'bg-emerald-100 text-emerald-800 border-emerald-200'
      case 'invoicer':
        return 'bg-indigo-100 text-indigo-800 border-indigo-200'
      case 'document_uploader':
        return 'bg-cyan-100 text-cyan-800 border-cyan-200'
      case 'viewer':
        return 'bg-gray-100 text-gray-800 border-gray-200'
      default:
        return 'bg-gray-100 text-gray-800'
    }
  }
  
  const handleInviteUser = () => {
    if (!inviteForm.email || !inviteForm.name || !inviteForm.role) {
      toast.error('Wypełnij wszystkie wymagane pola')
      return
    }
    
    // Check if user already exists
    let user = users.find(u => u.email === inviteForm.email)
    
    if (!user) {
      // Create new user
      user = addUser({
        email: inviteForm.email,
        name: inviteForm.name,
        phone: inviteForm.phone || undefined,
      })
    }
    
    // Add user to company
    addCompanyUser({
      user_id: user.id,
      company_id: activeCompany.id,
      role: inviteForm.role as UserRole,
    })
    
    addActivityLog({
      company_id: activeCompany.id,
      user_id: currentUser.id,
      action: 'user_added',
      description: `Dodano użytkownika: ${inviteForm.name} z rolą ${roleLabels[inviteForm.role]}`,
    })
    
    toast.success(`Zaproszono użytkownika ${inviteForm.name}`)
    setInviteForm({ email: '', name: '', phone: '', role: '' })
    setIsInviteDialogOpen(false)
  }
  
  // Pobierz dane firmy po NIP
  const handleLookupNip = async () => {
    const nip = companyForm.nip.replace(/[^0-9]/g, '')
    
    if (nip.length !== 10) {
      setNipError('NIP musi mieć 10 cyfr')
      return
    }
    
    setNipLoading(true)
    setNipError(null)
    setNipSuccess(null)
    
    try {
      const response = await fetch(`/api/company/lookup-nip?nip=${nip}`)
      const data = await response.json()
      
      if (!response.ok) {
        setNipError(data.error || 'Nie znaleziono firmy')
        return
      }
      
      // Wypełnij formularz danymi
      setCompanyForm(prev => ({
        ...prev,
        name: data.name || prev.name,
        regon: data.regon || '',
        address: data.street || '',
        city: data.city || '',
        postal_code: data.postalCode || '',
      }))
      
      setNipSuccess(`Znaleziono: ${data.name}`)
    } catch (error) {
      setNipError('Błąd podczas pobierania danych')
    } finally {
      setNipLoading(false)
    }
  }

  const handleAddCompany = () => {
    if (!companyForm.name || !companyForm.nip) {
      toast.error('Podaj nazwę i NIP firmy')
      return
    }
    
    const company = addCompany({
      name: companyForm.name,
      nip: companyForm.nip,
      address: companyForm.address || undefined,
      city: companyForm.city || undefined,
      postal_code: companyForm.postal_code || undefined,
    })
    
    // Add current user as owner
    addCompanyUser({
      user_id: currentUser.id,
      company_id: company.id,
      role: 'company_owner',
    })
    
    toast.success(`Dodano firmę ${companyForm.name}`)
    setCompanyForm({ name: '', nip: '', address: '', city: '', postal_code: '', regon: '' })
    setNipError(null)
    setNipSuccess(null)
    setIsAddCompanyDialogOpen(false)
    setActiveCompany(company)
  }
  
  const handleRemoveUser = (companyUserId: string, userName: string) => {
    deleteCompanyUser(companyUserId)
    
    addActivityLog({
      company_id: activeCompany.id,
      user_id: currentUser.id,
      action: 'user_removed',
      description: `Usunięto dostęp użytkownika: ${userName}`,
    })
    
    toast.success(`Usunięto dostęp użytkownika`)
  }
  
  const handleEditRole = () => {
    if (!selectedCompanyUser || !newRole) return
    
    const cu = companyUsers.find(u => u.id === selectedCompanyUser)
    if (!cu) return
    
    // Zapisz wszystkie uprawnienia
    updateCompanyUser(selectedCompanyUser, { 
      role: newRole as UserRole,
      roles: permissionsForm.roles,
      receives_whatsapp_notifications: permissionsForm.receives_whatsapp_notifications,
      receives_panel_notifications: permissionsForm.receives_panel_notifications,
      is_primary_contact: permissionsForm.is_primary_contact,
      can_send_missing_notifications: permissionsForm.can_send_missing_notifications,
      can_receive_missing_notifications: permissionsForm.can_receive_missing_notifications,
      whatsapp_number: permissionsForm.whatsapp_number || undefined,
      notification_email: permissionsForm.notification_email || undefined,
    })
    
    addActivityLog({
      company_id: activeCompany.id,
      user_id: currentUser.id,
      action: 'permission_changed',
      description: `Zmieniono uprawnienia użytkownika ${cu.user.name}`,
    })
    
    toast.success('Zapisano uprawnienia')
    setIsEditRoleDialogOpen(false)
    setSelectedCompanyUser(null)
    setNewRole('')
  }
  
  const openEditRoleDialog = (companyUserId: string, currentRole: UserRole) => {
    setSelectedCompanyUser(companyUserId)
    setNewRole(currentRole)
    
    // Pobierz aktualne uprawnienia użytkownika
    const cu = companyUsers.find(u => u.id === companyUserId)
    if (cu) {
      // Dla właściciela/admina auto-zaznacz wszystkie checkboxy
      const isOwnerOrAdmin = currentRole === 'company_owner' || currentRole === 'company_admin'
      const allRoles: CompanyUserRole[] = ['owner', 'admin', 'whatsapp_contact', 'notification_recipient', 'invoicer', 'document_uploader', 'viewer']
      
      setPermissionsForm({
        roles: isOwnerOrAdmin ? allRoles : (cu.roles || ['viewer']),
        receives_whatsapp_notifications: isOwnerOrAdmin ? true : (cu.receives_whatsapp_notifications || false),
        receives_panel_notifications: isOwnerOrAdmin ? true : (cu.receives_panel_notifications ?? true),
        is_primary_contact: isOwnerOrAdmin ? true : (cu.is_primary_contact || false),
        can_send_missing_notifications: isOwnerOrAdmin ? true : (cu.can_send_missing_notifications || false),
        can_receive_missing_notifications: isOwnerOrAdmin ? true : (cu.can_receive_missing_notifications || false),
        whatsapp_number: cu.whatsapp_number || cu.user?.phone || '',
        notification_email: cu.notification_email || cu.user?.email || '',
      })
    }
    
    setIsEditRoleDialogOpen(true)
  }
  
  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <Users className="h-5 w-5 text-primary" />
            <h1 className="text-2xl font-bold tracking-tight text-foreground">
              Użytkownicy i uprawnienia
            </h1>
          </div>
          <p className="text-muted-foreground">
            {activeCompany.name} - zarządzanie dostępem do firmy
          </p>
        </div>
        
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => setIsAddCompanyDialogOpen(true)}>
            <Building2 className="h-4 w-4 mr-2" />
            Dodaj firmę
          </Button>
          <Button onClick={() => setIsInviteDialogOpen(true)}>
            <UserPlus className="h-4 w-4 mr-2" />
            Zaproś użytkownika
          </Button>
        </div>
      </div>
      
      {/* Tabs for Users and Companies */}
      <Tabs defaultValue="users">
        <TabsList>
          <TabsTrigger value="users">Użytkownicy</TabsTrigger>
          <TabsTrigger value="companies">Firmy ({userCompanies.length})</TabsTrigger>
          <TabsTrigger value="roles">Role</TabsTrigger>
        </TabsList>
        
        <TabsContent value="users" className="space-y-4">
          {/* Users Table */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-lg">Użytkownicy firmy</CardTitle>
              <CardDescription>
                Lista osób z dostępem do {activeCompany.name}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Użytkownik</TableHead>
                    <TableHead>E-mail</TableHead>
                    <TableHead>Telefon</TableHead>
                    <TableHead>Rola</TableHead>
                    <TableHead>Data dodania</TableHead>
                    <TableHead></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {companyUsers.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={6} className="text-center py-8 text-muted-foreground">
                        Brak użytkowników w tej firmie
                      </TableCell>
                    </TableRow>
                  ) : (
                    companyUsers.map((cu) => {
                      const RoleIcon = roleIcons[cu.role] || Users
                      return (
                        <TableRow key={cu.id}>
                          <TableCell>
                            <div className="flex items-center gap-3">
                              <Avatar className="h-9 w-9">
                                <AvatarFallback className="bg-primary/10 text-primary text-sm">
                                  {getInitials(cu.user.name)}
                                </AvatarFallback>
                              </Avatar>
                              <span className="font-medium">{cu.user.name}</span>
                            </div>
                          </TableCell>
                          <TableCell>
                            <div className="flex items-center gap-2 text-muted-foreground">
                              <Mail className="h-4 w-4" />
                              {cu.user.email}
                            </div>
                          </TableCell>
                          <TableCell>
                            {cu.user.phone ? (
                              <div className="flex items-center gap-2 text-muted-foreground">
                                <Phone className="h-4 w-4" />
                                {cu.user.phone}
                              </div>
                            ) : (
                              <span className="text-muted-foreground">-</span>
                            )}
                          </TableCell>
                          <TableCell>
                            <Badge 
                              variant="outline" 
                              className={`${getRoleColor(cu.role)} flex items-center gap-1.5 w-fit`}
                            >
                              <RoleIcon className="h-3 w-3" />
                              {roleLabels[cu.role]}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-muted-foreground">
                            {new Date(cu.created_at).toLocaleDateString('pl-PL')}
                          </TableCell>
                          <TableCell>
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button variant="ghost" size="icon">
                                  <MoreHorizontal className="h-4 w-4" />
                                </Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end">
                                <DropdownMenuLabel>Akcje</DropdownMenuLabel>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem onClick={() => openEditRoleDialog(cu.id, cu.role)}>
                                  <Pencil className="h-4 w-4 mr-2" />
                                  Edytuj uprawnienia
                                </DropdownMenuItem>
                                {cu.role !== 'company_owner' && (
                                  <DropdownMenuItem 
                                    className="text-red-600"
                                    onClick={() => handleRemoveUser(cu.id, cu.user.name)}
                                  >
                                    <Trash2 className="h-4 w-4 mr-2" />
                                    Usuń dostęp
                                  </DropdownMenuItem>
                                )}
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </TableCell>
                        </TableRow>
                      )
                    })
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>
        
        <TabsContent value="companies" className="space-y-4">
          {/* Companies List */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-lg">Moje firmy</CardTitle>
              <CardDescription>
                Lista firm, do których masz dostęp
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                {userCompanies.map((company) => (
                  <Card 
                    key={company.id} 
                    className={`cursor-pointer transition-colors hover:bg-muted/50 ${
                      activeCompany.id === company.id ? 'border-primary bg-primary/5' : ''
                    }`}
                    onClick={() => setActiveCompany(company)}
                  >
                    <CardContent className="pt-6">
                      <div className="flex items-start gap-3">
                        <div className="p-2 bg-primary/10 rounded-lg">
                          <Building2 className="h-5 w-5 text-primary" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <h3 className="font-medium truncate">{company.name}</h3>
                          <p className="text-sm text-muted-foreground">NIP: {company.nip}</p>
                          {company.city && (
                            <p className="text-xs text-muted-foreground mt-1">{company.city}</p>
                          )}
                        </div>
                        {activeCompany.id === company.id && (
                          <Badge className="bg-primary text-primary-foreground">Aktywna</Badge>
                        )}
                      </div>
                    </CardContent>
                  </Card>
                ))}
                
                {/* Add Company Card */}
                <Card 
                  className="cursor-pointer border-dashed hover:bg-muted/50 transition-colors"
                  onClick={() => setIsAddCompanyDialogOpen(true)}
                >
                  <CardContent className="pt-6 flex flex-col items-center justify-center min-h-[120px]">
                    <Plus className="h-8 w-8 text-muted-foreground mb-2" />
                    <p className="text-sm text-muted-foreground">Dodaj nową firmę</p>
                  </CardContent>
                </Card>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
        
        <TabsContent value="roles" className="space-y-4">
          {/* Role Descriptions */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-lg">Opis ról i uprawnień</CardTitle>
              <CardDescription>
                Szczegółowy opis uprawnień dla każdej roli w systemie
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                {Object.entries(roleDescriptions).map(([role, desc]) => {
                  const RoleIcon = roleIcons[role] || Users
                  return (
                    <div key={role} className="rounded-lg border p-4">
                      <div className="flex items-center gap-2 mb-3">
                        <Badge 
                          variant="outline" 
                          className={`${getRoleColor(role as UserRole)} flex items-center gap-1.5`}
                        >
                          <RoleIcon className="h-3 w-3" />
                          {roleLabels[role]}
                        </Badge>
                      </div>
                      
                      {desc.can.length > 0 && (
                        <div className="mb-3">
                          <p className="text-xs font-medium text-emerald-600 mb-1.5">Uprawnienia:</p>
                          <ul className="text-xs text-muted-foreground space-y-1">
                            {desc.can.slice(0, 4).map((item, i) => (
                              <li key={i} className="flex items-start gap-1.5">
                                <CheckCircle2 className="h-3 w-3 text-emerald-500 mt-0.5 shrink-0" />
                                <span>{item}</span>
                              </li>
                            ))}
                            {desc.can.length > 4 && (
                              <li className="text-muted-foreground">+{desc.can.length - 4} więcej...</li>
                            )}
                          </ul>
                        </div>
                      )}
                      
                      {desc.cannot.length > 0 && (
                        <div>
                          <p className="text-xs font-medium text-red-600 mb-1.5">Ograniczenia:</p>
                          <ul className="text-xs text-muted-foreground space-y-1">
                            {desc.cannot.slice(0, 3).map((item, i) => (
                              <li key={i} className="flex items-start gap-1.5">
                                <XCircle className="h-3 w-3 text-red-500 mt-0.5 shrink-0" />
                                <span>{item}</span>
                              </li>
                            ))}
                            {desc.cannot.length > 3 && (
                              <li className="text-muted-foreground">+{desc.cannot.length - 3} więcej...</li>
                            )}
                          </ul>
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
      
      {/* Invite User Dialog */}
      <Dialog open={isInviteDialogOpen} onOpenChange={setIsInviteDialogOpen}>
        <DialogContent className="sm:max-w-[500px]">
          <DialogHeader>
            <DialogTitle>Zaproś nowego użytkownika</DialogTitle>
            <DialogDescription>
              Wyślij zaproszenie do dołączenia do firmy {activeCompany.name}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="email">Adres e-mail *</Label>
              <Input 
                id="email" 
                type="email" 
                placeholder="jan.kowalski@example.com"
                value={inviteForm.email}
                onChange={(e) => setInviteForm(prev => ({ ...prev, email: e.target.value }))}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="name">Imię i nazwisko *</Label>
              <Input 
                id="name" 
                placeholder="Jan Kowalski"
                value={inviteForm.name}
                onChange={(e) => setInviteForm(prev => ({ ...prev, name: e.target.value }))}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="phone">Telefon (opcjonalnie)</Label>
              <Input 
                id="phone" 
                placeholder="+48 123 456 789"
                value={inviteForm.phone}
                onChange={(e) => setInviteForm(prev => ({ ...prev, phone: e.target.value }))}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="role">Rola w firmie *</Label>
              <Select 
                value={inviteForm.role} 
                onValueChange={(value) => setInviteForm(prev => ({ ...prev, role: value as UserRole }))}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Wybierz rolę" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="company_owner">Właściciel</SelectItem>
                  <SelectItem value="company_admin">Administrator</SelectItem>
                  <SelectItem value="invoicer">Fakturzysta</SelectItem>
                  <SelectItem value="document_uploader">Dodający dokumenty</SelectItem>
                  <SelectItem value="viewer">Podgląd</SelectItem>
                </SelectContent>
              </Select>
            </div>
            
            {inviteForm.role && roleDescriptions[inviteForm.role] && (
              <div className="rounded-lg border p-4 bg-muted/50">
                <h4 className="font-medium text-sm mb-2">Uprawnienia roli: {roleLabels[inviteForm.role]}</h4>
                <div className="space-y-2">
                  {roleDescriptions[inviteForm.role].can.length > 0 && (
                    <div>
                      <p className="text-xs font-medium text-emerald-600 mb-1">Może:</p>
                      <ul className="text-xs text-muted-foreground space-y-0.5">
                        {roleDescriptions[inviteForm.role].can.slice(0, 4).map((item, i) => (
                          <li key={i} className="flex items-center gap-1.5">
                            <CheckCircle2 className="h-3 w-3 text-emerald-500" />
                            {item}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {roleDescriptions[inviteForm.role].cannot.length > 0 && (
                    <div>
                      <p className="text-xs font-medium text-red-600 mb-1 mt-2">Nie może:</p>
                      <ul className="text-xs text-muted-foreground space-y-0.5">
                        {roleDescriptions[inviteForm.role].cannot.slice(0, 3).map((item, i) => (
                          <li key={i} className="flex items-center gap-1.5">
                            <XCircle className="h-3 w-3 text-red-500" />
                            {item}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsInviteDialogOpen(false)}>
              Anuluj
            </Button>
            <Button onClick={handleInviteUser}>
              Dodaj użytkownika
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      
      {/* Add Company Dialog */}
      <Dialog open={isAddCompanyDialogOpen} onOpenChange={(open) => {
        setIsAddCompanyDialogOpen(open)
        if (!open) {
          setNipError(null)
          setNipSuccess(null)
        }
      }}>
        <DialogContent className="sm:max-w-[500px]">
          <DialogHeader>
            <DialogTitle>Dodaj nową firmę</DialogTitle>
            <DialogDescription>
              Wprowadź NIP, aby pobrać dane firmy z rejestru CEIDG/GUS
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            {/* NIP z przyciskiem pobierania */}
            <div className="space-y-2">
              <Label htmlFor="nip">NIP *</Label>
              <div className="flex gap-2">
                <Input 
                  id="nip" 
                  placeholder="1234567890"
                  value={companyForm.nip}
                  onChange={(e) => {
                    setCompanyForm(prev => ({ ...prev, nip: e.target.value }))
                    setNipError(null)
                    setNipSuccess(null)
                  }}
                  className="flex-1"
                />
                <Button 
                  type="button" 
                  variant="secondary"
                  onClick={handleLookupNip}
                  disabled={nipLoading || companyForm.nip.replace(/[^0-9]/g, '').length !== 10}
                >
                  {nipLoading ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Search className="h-4 w-4" />
                  )}
                  <span className="ml-2">Pobierz dane</span>
                </Button>
              </div>
              {nipError && (
                <p className="text-sm text-red-500">{nipError}</p>
              )}
              {nipSuccess && (
                <p className="text-sm text-emerald-600">{nipSuccess}</p>
              )}
            </div>
            
            <div className="space-y-2">
              <Label htmlFor="company_name">Nazwa firmy *</Label>
              <Input 
                id="company_name" 
                placeholder="Moja Firma Sp. z o.o."
                value={companyForm.name}
                onChange={(e) => setCompanyForm(prev => ({ ...prev, name: e.target.value }))}
              />
            </div>
            
            {companyForm.regon && (
              <div className="space-y-2">
                <Label htmlFor="regon">REGON</Label>
                <Input 
                  id="regon" 
                  value={companyForm.regon}
                  disabled
                  className="bg-muted"
                />
              </div>
            )}
            
            <div className="space-y-2">
              <Label htmlFor="address">Adres</Label>
              <Input 
                id="address" 
                placeholder="ul. Przykładowa 1"
                value={companyForm.address}
                onChange={(e) => setCompanyForm(prev => ({ ...prev, address: e.target.value }))}
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="postal_code">Kod pocztowy</Label>
                <Input 
                  id="postal_code" 
                  placeholder="00-000"
                  value={companyForm.postal_code}
                  onChange={(e) => setCompanyForm(prev => ({ ...prev, postal_code: e.target.value }))}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="city">Miasto</Label>
                <Input 
                  id="city" 
                  placeholder="Warszawa"
                  value={companyForm.city}
                  onChange={(e) => setCompanyForm(prev => ({ ...prev, city: e.target.value }))}
                />
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsAddCompanyDialogOpen(false)}>
              Anuluj
            </Button>
            <Button onClick={handleAddCompany} disabled={!companyForm.name || !companyForm.nip}>
              <Building2 className="h-4 w-4 mr-2" />
              Dodaj firmę
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      
      {/* Edit Role Dialog - Extended with Permissions */}
      <Dialog open={isEditRoleDialogOpen} onOpenChange={setIsEditRoleDialogOpen}>
        <DialogContent className="sm:max-w-[600px] max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Edytuj uprawnienia użytkownika</DialogTitle>
            <DialogDescription>
              Skonfiguruj role, uprawnienia i ustawienia powiadomień
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-6 py-4">
            {/* Główna rola */}
            <div className="space-y-2">
              <Label>Główna rola w systemie</Label>
              <Select value={newRole} onValueChange={(value) => {
                const role = value as UserRole
                setNewRole(role)
                
                // Auto-zaznacz wszystkie checkboxy dla właściciela/admina
                if (role === 'company_owner' || role === 'company_admin') {
                  const allRoles: CompanyUserRole[] = ['owner', 'admin', 'whatsapp_contact', 'notification_recipient', 'invoicer', 'document_uploader', 'viewer']
                  setPermissionsForm(prev => ({
                    ...prev,
                    roles: allRoles,
                    receives_whatsapp_notifications: true,
                    receives_panel_notifications: true,
                    is_primary_contact: true,
                    can_send_missing_notifications: true,
                    can_receive_missing_notifications: true,
                  }))
                }
              }}>
                <SelectTrigger>
                  <SelectValue placeholder="Wybierz rolę" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="company_owner">Właściciel</SelectItem>
                  <SelectItem value="company_admin">Administrator</SelectItem>
                  <SelectItem value="invoicer">Fakturzysta</SelectItem>
                  <SelectItem value="document_uploader">Dodający dokumenty</SelectItem>
                  <SelectItem value="viewer">Podgląd</SelectItem>
                </SelectContent>
              </Select>
            </div>
            
            {/* Role dodatkowe (multi-select jako checkboxy) */}
            <div className="space-y-3">
              <Label>Dodatkowe role i funkcje</Label>
              <div className="grid grid-cols-2 gap-3">
                {(Object.entries(COMPANY_USER_ROLE_LABELS) as [CompanyUserRole, string][]).map(([role, label]) => (
                  <div key={role} className="flex items-center space-x-2">
                    <Checkbox 
                      id={`role-${role}`}
                      checked={permissionsForm.roles.includes(role)}
                      onCheckedChange={(checked) => {
                        if (checked) {
                          setPermissionsForm(prev => ({
                            ...prev,
                            roles: [...prev.roles, role]
                          }))
                        } else {
                          setPermissionsForm(prev => ({
                            ...prev,
                            roles: prev.roles.filter(r => r !== role)
                          }))
                        }
                      }}
                    />
                    <label 
                      htmlFor={`role-${role}`} 
                      className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70 cursor-pointer"
                    >
                      {label}
                    </label>
                  </div>
                ))}
              </div>
            </div>
            
            {/* Separator */}
            <div className="border-t pt-4">
              <h4 className="font-medium mb-3 flex items-center gap-2">
                <Bell className="h-4 w-4" />
                Ustawienia powiadomień
              </h4>
              
              {/* Checkboxy powiadomień */}
              <div className="space-y-3">
                <div className="flex items-center space-x-2">
                  <Checkbox 
                    id="is_primary_contact"
                    checked={permissionsForm.is_primary_contact}
                    onCheckedChange={(checked) => 
                      setPermissionsForm(prev => ({ ...prev, is_primary_contact: !!checked }))
                    }
                  />
                  <label htmlFor="is_primary_contact" className="text-sm font-medium cursor-pointer flex items-center gap-2">
                    <Star className="h-4 w-4 text-amber-500" />
                    Główny kontakt firmy
                  </label>
                </div>
                <p className="text-xs text-muted-foreground ml-6">
                  Otrzymuje powiadomienia jako pierwszy, np. o brakujących dokumentach
                </p>
                
                <div className="flex items-center space-x-2">
                  <Checkbox 
                    id="receives_whatsapp_notifications"
                    checked={permissionsForm.receives_whatsapp_notifications}
                    onCheckedChange={(checked) => 
                      setPermissionsForm(prev => ({ ...prev, receives_whatsapp_notifications: !!checked }))
                    }
                  />
                  <label htmlFor="receives_whatsapp_notifications" className="text-sm font-medium cursor-pointer flex items-center gap-2">
                    <MessageSquare className="h-4 w-4 text-green-600" />
                    Otrzymuje powiadomienia WhatsApp
                  </label>
                </div>
                
                <div className="flex items-center space-x-2">
                  <Checkbox 
                    id="receives_panel_notifications"
                    checked={permissionsForm.receives_panel_notifications}
                    onCheckedChange={(checked) => 
                      setPermissionsForm(prev => ({ ...prev, receives_panel_notifications: !!checked }))
                    }
                  />
                  <label htmlFor="receives_panel_notifications" className="text-sm font-medium cursor-pointer flex items-center gap-2">
                    <BellRing className="h-4 w-4 text-blue-600" />
                    Otrzymuje powiadomienia w panelu
                  </label>
                </div>
                
                <div className="flex items-center space-x-2">
                  <Checkbox 
                    id="can_receive_missing_notifications"
                    checked={permissionsForm.can_receive_missing_notifications}
                    onCheckedChange={(checked) => 
                      setPermissionsForm(prev => ({ ...prev, can_receive_missing_notifications: !!checked }))
                    }
                  />
                  <label htmlFor="can_receive_missing_notifications" className="text-sm font-medium cursor-pointer">
                    Może odbierać listę brakujących dokumentów
                  </label>
                </div>
                
                <div className="flex items-center space-x-2">
                  <Checkbox 
                    id="can_send_missing_notifications"
                    checked={permissionsForm.can_send_missing_notifications}
                    onCheckedChange={(checked) => 
                      setPermissionsForm(prev => ({ ...prev, can_send_missing_notifications: !!checked }))
                    }
                  />
                  <label htmlFor="can_send_missing_notifications" className="text-sm font-medium cursor-pointer flex items-center gap-2">
                    <Send className="h-4 w-4" />
                    Może wysyłać listę brakujących dokumentów
                  </label>
                </div>
              </div>
            </div>
            
            {/* Dane kontaktowe do powiadomień */}
            <div className="border-t pt-4 space-y-4">
              <h4 className="font-medium">Dane kontaktowe do powiadomień</h4>
              
              <div className="space-y-2">
                <Label htmlFor="whatsapp_number">Numer WhatsApp</Label>
                <Input 
                  id="whatsapp_number"
                  placeholder="+48 123 456 789"
                  value={permissionsForm.whatsapp_number}
                  onChange={(e) => setPermissionsForm(prev => ({ ...prev, whatsapp_number: e.target.value }))}
                />
                <p className="text-xs text-muted-foreground">
                  Numer telefonu do wysyłki powiadomień WhatsApp
                </p>
              </div>
              
              <div className="space-y-2">
                <Label htmlFor="notification_email">E-mail do powiadomień</Label>
                <Input 
                  id="notification_email"
                  type="email"
                  placeholder="jan.kowalski@example.com"
                  value={permissionsForm.notification_email}
                  onChange={(e) => setPermissionsForm(prev => ({ ...prev, notification_email: e.target.value }))}
                />
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsEditRoleDialogOpen(false)}>
              Anuluj
            </Button>
            <Button onClick={handleEditRole}>
              Zapisz uprawnienia
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
