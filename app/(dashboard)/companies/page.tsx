'use client'

import { useState } from 'react'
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
import { useApp } from '@/lib/context'
import { useDataStore } from '@/lib/store'

export default function CompaniesPage() {
  const router = useRouter()
  const { viewMode, setActiveCompany } = useApp()
  const { companies, addCompany, updateCompany } = useDataStore()
  const [searchQuery, setSearchQuery] = useState('')
  const [isAddDialogOpen, setIsAddDialogOpen] = useState(false)
  const [newCompany, setNewCompany] = useState({
    name: '',
    nip: '',
    address: '',
    city: '',
    postal_code: '',
    tax_form: 'vat' as 'vat' | 'ryczalt' | 'kpir',
    vat_payer: true,
  })

  if (viewMode !== 'accountant') {
    return (
      <div className="flex items-center justify-center h-64">
        <p className="text-muted-foreground">Brak dostępu do tej strony.</p>
      </div>
    )
  }

  const filteredCompanies = companies.filter(company =>
    company.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
    company.nip.includes(searchQuery)
  )

  const handleAddCompany = () => {
    if (!newCompany.name || !newCompany.nip) return

    addCompany({
      ...newCompany,
      status: 'active',
    })

    setNewCompany({
      name: '',
      nip: '',
      address: '',
      city: '',
      postal_code: '',
      tax_form: 'vat',
      vat_payer: true,
    })
    setIsAddDialogOpen(false)
  }

  const handleSelectCompany = (company: typeof companies[0]) => {
    setActiveCompany(company)
    router.push('/')
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Firmy</h1>
          <p className="text-muted-foreground">
            Zarządzaj firmami obsługiwanymi przez biuro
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

      {/* Add Company Dialog */}
      <Dialog open={isAddDialogOpen} onOpenChange={setIsAddDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Dodaj nową firmę</DialogTitle>
            <DialogDescription>
              Wprowadź dane nowej firmy do obsługi księgowej
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="name">Nazwa firmy *</Label>
              <Input
                id="name"
                value={newCompany.name}
                onChange={(e) => setNewCompany({ ...newCompany, name: e.target.value })}
                placeholder="np. ABC Sp. z o.o."
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="nip">NIP *</Label>
              <Input
                id="nip"
                value={newCompany.nip}
                onChange={(e) => setNewCompany({ ...newCompany, nip: e.target.value })}
                placeholder="np. 1234567890"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="address">Adres</Label>
              <Input
                id="address"
                value={newCompany.address}
                onChange={(e) => setNewCompany({ ...newCompany, address: e.target.value })}
                placeholder="np. ul. Przykładowa 1"
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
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
            </div>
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
            <div className="flex items-center gap-2">
              <input
                type="checkbox"
                id="vat_payer"
                checked={newCompany.vat_payer}
                onChange={(e) => setNewCompany({ ...newCompany, vat_payer: e.target.checked })}
                className="rounded border-gray-300"
              />
              <Label htmlFor="vat_payer">Płatnik VAT</Label>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsAddDialogOpen(false)}>
              Anuluj
            </Button>
            <Button onClick={handleAddCompany} disabled={!newCompany.name || !newCompany.nip}>
              Dodaj firmę
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
