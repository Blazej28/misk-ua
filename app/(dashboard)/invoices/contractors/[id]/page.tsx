'use client'

import { AddressAutocomplete } from '@/components/ui/address-autocomplete'
import { useState, useMemo } from 'react'
import { useRouter, useParams } from 'next/navigation'
import {
  ChevronLeft,
  Edit2,
  Trash2,
  Mail,
  Phone,
  MapPin,
  FileText,
  Calendar,
  DollarSign,
  User,
  Building2,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Separator } from '@/components/ui/separator'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Checkbox } from '@/components/ui/checkbox'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'
import { useDataStore } from '@/lib/store'
import { formatCurrency, formatDate } from '@/lib/utils'
import {
  formatNip,
  canDeleteContractor,
  getContractorInvoiceCount,
  getLastContractorInvoice,
  getContractorTypeLabel,
} from '@/lib/contractor-utils'

export default function ContractorDetailPage() {
  const router = useRouter()
  const params = useParams()
  const contractorId = params.id as string
  const { activeCompany } = useApp()
  const {
    contractors,
    invoices,
    getContractorById,
    updateContractor,
    deleteContractor,
    addActivityLog,
  } = useDataStore()

  const [isEditOpen, setIsEditOpen] = useState(false)
  const contractor = useMemo(() => getContractorById(contractorId), [contractorId, contractors])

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

  // Get contractor invoices
  const contractorInvoices = useMemo(() => {
    return invoices
      .filter(i => i.contractor_id === contractorId && i.company_id === activeCompany?.id)
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
  }, [contractorId, invoices, activeCompany])

  // Calculate totals
  const totals = useMemo(() => {
    return {
      invoiceCount: contractorInvoices.length,
      totalGross: contractorInvoices.reduce((sum, i) => sum + i.gross_amount, 0),
      totalPaid: contractorInvoices.reduce((sum, i) => sum + (i.paid_amount || 0), 0),
      totalRemaining: contractorInvoices.reduce((sum, i) => sum + (i.remaining_amount || 0), 0),
      paidCount: contractorInvoices.filter(i => i.payment_status === 'paid').length,
      unpaidCount: contractorInvoices.filter(i => ['unpaid', 'partially_paid', 'overdue'].includes(i.payment_status || 'unpaid')).length,
    }
  }, [contractorInvoices])

  const handleEditOpen = () => {
    if (!contractor) return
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
    setIsEditOpen(true)
  }

  const handleUpdate = () => {
    if (!contractor) return
    
    if (!formData.name.trim()) {
      toast.error('Podaj nazwę kontrahenta')
      return
    }

    if (!formData.is_customer && !formData.is_supplier) {
      toast.error('Wybierz typ kontrahenta')
      return
    }

    updateContractor(contractorId, {
      name: formData.name,
      nip: formData.nip || undefined,
      regon: formData.regon || undefined,
      address: formData.address || undefined,
      city: formData.city || undefined,
      postal_code: formData.postal_code || undefined,
      country: formData.country,
      email: formData.email || undefined,
      phone: formData.phone || undefined,
      contact_person: formData.contact_person || undefined,
      default_payment_days: parseInt(formData.default_payment_days) || 14,
      default_currency: formData.default_currency,
      notes: formData.notes || undefined,
      is_customer: formData.is_customer,
      is_supplier: formData.is_supplier,
      updated_at: new Date().toISOString(),
    })

    addActivityLog({
      company_id: activeCompany!.id,
      action: 'contractor_updated',
      description: `Zaktualizowano kontrahenta ${contractor.name}`,
      related_entity_type: 'contractor',
      related_entity_id: contractor.id,
    })

    toast.success('Zaktualizowano kontrahenta')
    setIsEditOpen(false)
  }

  const handleDelete = () => {
    if (!contractor) return
    
    if (!canDeleteContractor(contractor, contractorInvoices)) {
      toast.error('Nie można usunąć kontrahenta, który ma faktury')
      return
    }

    deleteContractor(contractorId)
    addActivityLog({
      company_id: activeCompany!.id,
      action: 'contractor_deleted',
      description: `Usunięto kontrahenta ${contractor.name}`,
      related_entity_type: 'contractor',
      related_entity_id: contractor.id,
    })

    toast.success('Usunięto kontrahenta')
    router.push('/invoices/contractors')
  }

  if (!contractor) {
    return (
      <div className="p-8">
        <div className="text-center">
          <h2 className="text-xl font-semibold mb-2">Kontrahent nie znaleziony</h2>
          <Button onClick={() => router.push('/invoices/contractors')}>
            <ChevronLeft className="h-4 w-4 mr-2" />
            Wróć do listy kontrahentów
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-6 p-8">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-4">
          <Button variant="ghost" size="icon" onClick={() => router.push('/invoices/contractors')}>
            <ChevronLeft className="h-5 w-5" />
          </Button>
          <div>
            <h1 className="text-2xl font-bold">{contractor.name}</h1>
            <p className="text-muted-foreground flex items-center gap-2">
              <Badge variant="secondary" className="text-xs mt-1">
                {getContractorTypeLabel(contractor)}
              </Badge>
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" onClick={handleEditOpen}>
            <Edit2 className="h-4 w-4 mr-2" />
            Edytuj
          </Button>
          <Button
            variant="outline"
            className="text-destructive hover:text-destructive"
            onClick={handleDelete}
            disabled={!canDeleteContractor(contractor, contractorInvoices)}
          >
            <Trash2 className="h-4 w-4 mr-2" />
            Usuń
          </Button>
        </div>
      </div>

      <Separator />

      {/* Main Info Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="p-4">
          <div className="text-sm text-muted-foreground mb-1">Faktury</div>
          <div className="text-2xl font-bold">{totals.invoiceCount}</div>
          <div className="text-xs text-muted-foreground mt-2">
            {totals.paidCount} opłaconych, {totals.unpaidCount} nieopłaconych
          </div>
        </Card>

        <Card className="p-4">
          <div className="text-sm text-muted-foreground mb-1">Kwota brutto</div>
          <div className="text-2xl font-bold">{formatCurrency(totals.totalGross)}</div>
        </Card>

        <Card className="p-4">
          <div className="text-sm text-muted-foreground mb-1">Zapłacono</div>
          <div className="text-2xl font-bold text-green-600">{formatCurrency(totals.totalPaid)}</div>
        </Card>

        <Card className="p-4">
          <div className="text-sm text-muted-foreground mb-1">Pozostało</div>
          <div className={`text-2xl font-bold ${totals.totalRemaining > 0 ? 'text-amber-600' : 'text-green-600'}`}>
            {formatCurrency(totals.totalRemaining)}
          </div>
        </Card>
      </div>

      {/* Contact Info */}
      <Card className="p-6">
        <h3 className="font-semibold mb-4">Dane kontaktu i adres</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="space-y-3">
            {contractor.nip && (
              <div className="flex items-center gap-3">
                <Building2 className="h-4 w-4 text-muted-foreground" />
                <div>
                  <div className="text-xs text-muted-foreground">NIP</div>
                  <div className="font-mono">{formatNip(contractor.nip)}</div>
                </div>
              </div>
            )}
            {contractor.regon && (
              <div className="flex items-center gap-3">
                <Building2 className="h-4 w-4 text-muted-foreground" />
                <div>
                  <div className="text-xs text-muted-foreground">REGON</div>
                  <div className="font-mono">{contractor.regon}</div>
                </div>
              </div>
            )}
            {contractor.email && (
              <div className="flex items-center gap-3">
                <Mail className="h-4 w-4 text-muted-foreground" />
                <div>
                  <div className="text-xs text-muted-foreground">E-mail</div>
                  <div className="break-all">{contractor.email}</div>
                </div>
              </div>
            )}
            {contractor.phone && (
              <div className="flex items-center gap-3">
                <Phone className="h-4 w-4 text-muted-foreground" />
                <div>
                  <div className="text-xs text-muted-foreground">Telefon</div>
                  <div>{contractor.phone}</div>
                </div>
              </div>
            )}
          </div>
          <div className="space-y-3">
            {contractor.address && (
              <div className="flex items-start gap-3">
                <MapPin className="h-4 w-4 text-muted-foreground mt-1" />
                <div>
                  <div className="text-xs text-muted-foreground">Adres</div>
                  <div>
                    {contractor.address}
                    <br />
                    {contractor.postal_code} {contractor.city}
                    {contractor.country && contractor.country !== 'Polska' && ` (${contractor.country})`}
                  </div>
                </div>
              </div>
            )}
            {contractor.contact_person && (
              <div className="flex items-center gap-3">
                <User className="h-4 w-4 text-muted-foreground" />
                <div>
                  <div className="text-xs text-muted-foreground">Osoba kontaktowa</div>
                  <div>{contractor.contact_person}</div>
                </div>
              </div>
            )}
          </div>
        </div>
      </Card>

      {/* Settings */}
      <Card className="p-6">
        <h3 className="font-semibold mb-4">Ustawienia</h3>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <div className="text-sm text-muted-foreground mb-1">Domyślny termin płatności</div>
            <div className="font-semibold">{contractor.default_payment_days} dni</div>
          </div>
          <div>
            <div className="text-sm text-muted-foreground mb-1">Domyślna waluta</div>
            <div className="font-semibold">{contractor.default_currency || 'PLN'}</div>
          </div>
        </div>
        {contractor.notes && (
          <div className="mt-4 pt-4 border-t">
            <div className="text-sm text-muted-foreground mb-2">Notatki</div>
            <p className="text-sm whitespace-pre-wrap">{contractor.notes}</p>
          </div>
        )}
      </Card>

      {/* Invoices History */}
      <Card className="p-6">
        <h3 className="font-semibold mb-4">Historia faktur ({contractorInvoices.length})</h3>
        {contractorInvoices.length === 0 ? (
          <p className="text-sm text-muted-foreground text-center py-8">
            Brak faktur dla tego kontrahenta
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b">
                  <th className="text-left py-2 px-3 text-muted-foreground font-medium">Numer</th>
                  <th className="text-left py-2 px-3 text-muted-foreground font-medium">Typ</th>
                  <th className="text-left py-2 px-3 text-muted-foreground font-medium">Data</th>
                  <th className="text-left py-2 px-3 text-muted-foreground font-medium">Status</th>
                  <th className="text-right py-2 px-3 text-muted-foreground font-medium">Kwota</th>
                  <th className="text-right py-2 px-3 text-muted-foreground font-medium">Zapłacono</th>
                  <th className="text-right py-2 px-3 text-muted-foreground font-medium">Pozostało</th>
                </tr>
              </thead>
              <tbody>
                {contractorInvoices.map((invoice) => (
                  <tr
                    key={invoice.id}
                    className="border-b hover:bg-muted/50 cursor-pointer transition-colors"
                    onClick={() => router.push(`/invoices/${invoice.id}`)}
                  >
                    <td className="py-2 px-3 font-mono text-xs">{invoice.invoice_number}</td>
                    <td className="py-2 px-3">
                      <Badge variant="outline" className="text-xs">{invoice.invoice_type}</Badge>
                    </td>
                    <td className="py-2 px-3 text-muted-foreground">{formatDate(invoice.issue_date)}</td>
                    <td className="py-2 px-3">
                      <Badge 
                        variant={
                          invoice.payment_status === 'paid' ? 'default' :
                          invoice.payment_status === 'partially_paid' ? 'secondary' :
                          invoice.payment_status === 'overdue' ? 'destructive' :
                          'outline'
                        }
                        className="text-xs"
                      >
                        {invoice.payment_status}
                      </Badge>
                    </td>
                    <td className="py-2 px-3 text-right font-semibold">{formatCurrency(invoice.gross_amount)}</td>
                    <td className="py-2 px-3 text-right text-green-600">{formatCurrency(invoice.paid_amount || 0)}</td>
                    <td className={`py-2 px-3 text-right font-semibold ${(invoice.remaining_amount || 0) > 0 ? 'text-amber-600' : 'text-green-600'}`}>
                      {formatCurrency(invoice.remaining_amount || 0)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Edit Dialog */}
      <Dialog open={isEditOpen} onOpenChange={setIsEditOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Edytuj kontrahenta</DialogTitle>
            <DialogDescription>Zaktualizuj dane kontrahenta</DialogDescription>
          </DialogHeader>

          <div className="space-y-6 py-4">
            <div className="space-y-4">
              <h3 className="font-semibold text-sm">Dane podstawowe</h3>
              <div className="space-y-2">
                <Label>Nazwa firmy</Label>
                <Input
                  value={formData.name}
                  onChange={(e) => setFormData(prev => ({ ...prev, name: e.target.value }))}
                />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>NIP</Label>
                  <Input value={formData.nip} onChange={(e) => setFormData(prev => ({ ...prev, nip: e.target.value }))} />
                </div>
                <div className="space-y-2">
                  <Label>REGON</Label>
                  <Input value={formData.regon} onChange={(e) => setFormData(prev => ({ ...prev, regon: e.target.value }))} />
                </div>
              </div>
            </div>

            <Separator />

            <div className="space-y-4">
              <h3 className="font-semibold text-sm">Kontakt i adres</h3>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>E-mail</Label>
                  <Input value={formData.email} onChange={(e) => setFormData(prev => ({ ...prev, email: e.target.value }))} />
                </div>
                <div className="space-y-2">
                  <Label>Telefon</Label>
                  <Input value={formData.phone} onChange={(e) => setFormData(prev => ({ ...prev, phone: e.target.value }))} />
                </div>
              </div>
              <div className="space-y-2">
                <Label>Adres</Label>
                <AddressAutocomplete
                  value={formData.address ?? ''}
                  onChange={(v) => setFormData(prev => ({ ...prev, address: v }))}
                  fill="line1"
                  onPick={(s) => setFormData(prev => ({ ...prev, address: s.line1 || s.city, postal_code: s.postalCode || prev.postal_code, city: s.city || prev.city }))}
                />
              </div>
              <div className="grid grid-cols-3 gap-4">
                <div className="space-y-2">
                  <Label>Kod pocztowy</Label>
                  <Input value={formData.postal_code} onChange={(e) => setFormData(prev => ({ ...prev, postal_code: e.target.value }))} />
                </div>
                <div className="space-y-2">
                  <Label>Miasto</Label>
                  <Input value={formData.city} onChange={(e) => setFormData(prev => ({ ...prev, city: e.target.value }))} />
                </div>
                <div className="space-y-2">
                  <Label>Kraj</Label>
                  <Input value={formData.country} onChange={(e) => setFormData(prev => ({ ...prev, country: e.target.value }))} />
                </div>
              </div>
              <div className="space-y-2">
                <Label>Osoba kontaktowa</Label>
                <Input value={formData.contact_person} onChange={(e) => setFormData(prev => ({ ...prev, contact_person: e.target.value }))} />
              </div>
            </div>

            <Separator />

            <div className="space-y-4">
              <h3 className="font-semibold text-sm">Typ i ustawienia</h3>
              <div className="space-y-3">
                <div className="flex items-center space-x-2">
                  <Checkbox checked={formData.is_customer} onCheckedChange={(v) => setFormData(prev => ({ ...prev, is_customer: v as boolean }))} />
                  <Label className="cursor-pointer font-normal">Klient</Label>
                </div>
                <div className="flex items-center space-x-2">
                  <Checkbox checked={formData.is_supplier} onCheckedChange={(v) => setFormData(prev => ({ ...prev, is_supplier: v as boolean }))} />
                  <Label className="cursor-pointer font-normal">Dostawca</Label>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>Domyślny termin płatności (dni)</Label>
                  <Input type="number" value={formData.default_payment_days} onChange={(e) => setFormData(prev => ({ ...prev, default_payment_days: e.target.value }))} />
                </div>
                <div className="space-y-2">
                  <Label>Domyślna waluta</Label>
                  <Input value={formData.default_currency} onChange={(e) => setFormData(prev => ({ ...prev, default_currency: e.target.value }))} />
                </div>
              </div>
              <div className="space-y-2">
                <Label>Notatki</Label>
                <Textarea value={formData.notes} onChange={(e) => setFormData(prev => ({ ...prev, notes: e.target.value }))} rows={3} />
              </div>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setIsEditOpen(false)}>Anuluj</Button>
            <Button onClick={handleUpdate}>Zaktualizuj</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
