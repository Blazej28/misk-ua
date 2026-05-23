'use client'

import { useState } from 'react'
import {
  ClipboardList,
  Plus,
  CheckCircle2,
  AlertTriangle,
  FileX,
  FileText,
  Receipt,
  CreditCard,
  MessageSquare,
  Trash2,
} from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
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
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { useApp } from '@/lib/context'
import { useDataStore } from '@/lib/store'
import type { MissingDocumentType } from '@/lib/types'

const missingTypeLabels: Record<MissingDocumentType, string> = {
  sales_invoice: 'Faktura sprzedaży',
  cost_invoice: 'Faktura kosztowa',
  zus_transfer: 'Przelew ZUS',
  tax_transfer: 'Przelew podatku',
  description: 'Opis dokumentu',
  contractor_data: 'Dane kontrahenta',
  documents_confirmation: 'Potwierdzenie dokumentów',
}

const missingTypeIcons: Record<MissingDocumentType, typeof FileText> = {
  sales_invoice: FileText,
  cost_invoice: Receipt,
  zus_transfer: CreditCard,
  tax_transfer: CreditCard,
  description: MessageSquare,
  contractor_data: FileX,
  documents_confirmation: ClipboardList,
}

export default function MissingDocumentsPage() {
  const { activeCompany, currentUser } = useApp()
  const { 
    getCompanyMissingDocuments, 
    addMissingDocument, 
    resolveMissingDocument,
    addNotification,
    getUserById,
  } = useDataStore()
  
  const [isAddDialogOpen, setIsAddDialogOpen] = useState(false)
  const [selectedMonth, setSelectedMonth] = useState('2026-05')
  const [newMissing, setNewMissing] = useState({
    missing_type: 'cost_invoice' as MissingDocumentType,
    description: '',
  })
  
  if (!activeCompany) {
    return (
      <div className="flex items-center justify-center h-[50vh]">
        <p className="text-muted-foreground">Wybierz firmę, aby zobaczyć listę braków</p>
      </div>
    )
  }
  
  const missingDocuments = getCompanyMissingDocuments(activeCompany.id, selectedMonth === 'all' ? undefined : selectedMonth)
  
  const handleAddMissing = () => {
    if (!newMissing.description) return
    
    addMissingDocument({
      company_id: activeCompany.id,
      month: selectedMonth === 'all' ? '2026-05' : selectedMonth,
      missing_type: newMissing.missing_type,
      description: newMissing.description,
      resolved: false,
    })
    
    // Send notification to company owner
    addNotification({
      user_id: 'user-2', // Company owner
      company_id: activeCompany.id,
      notification_type: 'missing_documents',
      title: 'Nowy brak dokumentu',
      message: newMissing.description,
      read: false,
    })
    
    setNewMissing({ missing_type: 'cost_invoice', description: '' })
    setIsAddDialogOpen(false)
  }
  
  const handleResolve = (id: string) => {
    resolveMissingDocument(id)
  }
  
  const formatDate = (date: string) => {
    return new Date(date).toLocaleDateString('pl-PL')
  }
  
  // Group by type
  const groupedByType = missingDocuments.reduce((acc, doc) => {
    if (!acc[doc.missing_type]) {
      acc[doc.missing_type] = []
    }
    acc[doc.missing_type].push(doc)
    return acc
  }, {} as Record<string, typeof missingDocuments>)
  
  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Lista braków</h1>
          <p className="text-muted-foreground">
            Brakujące dokumenty firmy {activeCompany.name}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <Select value={selectedMonth} onValueChange={setSelectedMonth}>
            <SelectTrigger className="w-[150px]">
              <SelectValue placeholder="Miesiąc" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Wszystkie</SelectItem>
              <SelectItem value="2026-05">Maj 2026</SelectItem>
              <SelectItem value="2026-04">Kwiecień 2026</SelectItem>
              <SelectItem value="2026-03">Marzec 2026</SelectItem>
            </SelectContent>
          </Select>
          <Button onClick={() => setIsAddDialogOpen(true)}>
            <Plus className="h-4 w-4 mr-2" />
            Dodaj brak
          </Button>
        </div>
      </div>
      
      {/* Summary Card */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <AlertTriangle className="h-5 w-5 text-orange-500" />
            Podsumowanie braków
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid gap-4 md:grid-cols-4">
            <div className="text-center p-4 bg-orange-50 rounded-lg">
              <div className="text-3xl font-bold text-orange-600">{missingDocuments.length}</div>
              <div className="text-sm text-muted-foreground">Wszystkie braki</div>
            </div>
            <div className="text-center p-4 bg-red-50 rounded-lg">
              <div className="text-3xl font-bold text-red-600">
                {missingDocuments.filter(d => d.missing_type === 'cost_invoice' || d.missing_type === 'sales_invoice').length}
              </div>
              <div className="text-sm text-muted-foreground">Brakujące faktury</div>
            </div>
            <div className="text-center p-4 bg-yellow-50 rounded-lg">
              <div className="text-3xl font-bold text-yellow-600">
                {missingDocuments.filter(d => d.missing_type === 'zus_transfer' || d.missing_type === 'tax_transfer').length}
              </div>
              <div className="text-sm text-muted-foreground">Brakujące przelewy</div>
            </div>
            <div className="text-center p-4 bg-blue-50 rounded-lg">
              <div className="text-3xl font-bold text-blue-600">
                {missingDocuments.filter(d => d.missing_type === 'description' || d.missing_type === 'contractor_data').length}
              </div>
              <div className="text-sm text-muted-foreground">Brakujące dane</div>
            </div>
          </div>
        </CardContent>
      </Card>
      
      {/* Missing Documents List */}
      {missingDocuments.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12">
            <CheckCircle2 className="h-12 w-12 text-green-500 mb-4" />
            <h3 className="text-lg font-medium">Brak brakujących dokumentów</h3>
            <p className="text-muted-foreground">Wszystkie dokumenty zostały dostarczone</p>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>Lista brakujących dokumentów</CardTitle>
            <CardDescription>
              Kliknij &ldquo;Rozwiązano&rdquo; gdy dokument zostanie dostarczony
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Typ</TableHead>
                  <TableHead>Opis</TableHead>
                  <TableHead>Miesiąc</TableHead>
                  <TableHead>Data zgłoszenia</TableHead>
                  <TableHead className="w-[120px]">Akcja</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {missingDocuments.map((doc) => {
                  const Icon = missingTypeIcons[doc.missing_type]
                  return (
                    <TableRow key={doc.id}>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <Icon className="h-4 w-4 text-muted-foreground" />
                          <Badge variant="outline">
                            {missingTypeLabels[doc.missing_type]}
                          </Badge>
                        </div>
                      </TableCell>
                      <TableCell className="max-w-[300px]">
                        <p className="truncate">{doc.description}</p>
                      </TableCell>
                      <TableCell>{doc.month}</TableCell>
                      <TableCell>{formatDate(doc.created_at)}</TableCell>
                      <TableCell>
                        <Button 
                          size="sm" 
                          variant="outline"
                          onClick={() => handleResolve(doc.id)}
                        >
                          <CheckCircle2 className="h-4 w-4 mr-1" />
                          Rozwiązano
                        </Button>
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}
      
      {/* Add Missing Document Dialog */}
      <Dialog open={isAddDialogOpen} onOpenChange={setIsAddDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Dodaj brakujący dokument</DialogTitle>
            <DialogDescription>
              Zgłoś brakujący dokument do klienta
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="type">Typ brakującego dokumentu</Label>
              <Select 
                value={newMissing.missing_type} 
                onValueChange={(value) => setNewMissing(prev => ({ ...prev, missing_type: value as MissingDocumentType }))}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(missingTypeLabels).map(([value, label]) => (
                    <SelectItem key={value} value={value}>{label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="description">Opis</Label>
              <Textarea
                id="description"
                placeholder="Opisz szczegółowo czego brakuje..."
                value={newMissing.description}
                onChange={(e) => setNewMissing(prev => ({ ...prev, description: e.target.value }))}
                rows={3}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsAddDialogOpen(false)}>
              Anuluj
            </Button>
            <Button onClick={handleAddMissing}>
              Dodaj do listy braków
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
