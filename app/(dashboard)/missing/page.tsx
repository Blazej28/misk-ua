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
  Send,
  Loader2,
  Users,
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
import { Checkbox } from '@/components/ui/checkbox'
import { useApp } from '@/lib/context'
import { useDataStore } from '@/lib/store'
import type { MissingDocumentType } from '@/lib/types'
import { toast } from 'sonner'
import { currentMonth, recentMonths, monthLabel } from '@/lib/months'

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
  const [isSendDialogOpen, setIsSendDialogOpen] = useState(false)
  const [isSending, setIsSending] = useState(false)
  const [sendChannel, setSendChannel] = useState<'whatsapp' | 'panel' | 'both'>('both')
  const [recipients, setRecipients] = useState<any[]>([])
  const [loadingRecipients, setLoadingRecipients] = useState(false)
  const [selectedMonth, setSelectedMonth] = useState(() => currentMonth())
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
      month: selectedMonth === 'all' ? currentMonth() : selectedMonth,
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
  
  // Pobierz odbiorców przed otwarciem dialogu
  const openSendDialog = async () => {
    setLoadingRecipients(true)
    setIsSendDialogOpen(true)
    
    try {
      const response = await fetch(`/api/notifications/send-missing?company_id=${activeCompany.id}`)
      const data = await response.json()
      
      if (response.ok) {
        setRecipients(data.recipients || [])
      } else {
        toast.error(data.error || 'Błąd pobierania odbiorców')
      }
    } catch (error) {
      toast.error('Błąd połączenia z serwerem')
    } finally {
      setLoadingRecipients(false)
    }
  }
  
  // Wyślij listę braków
  const handleSendMissingList = async () => {
    if (missingDocuments.length === 0) {
      toast.error('Brak dokumentów do wysłania')
      return
    }
    
    setIsSending(true)
    
    try {
      const response = await fetch('/api/notifications/send-missing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          company_id: activeCompany.id,
          month: selectedMonth === 'all' ? currentMonth() : selectedMonth,
          missing_documents: missingDocuments.map(d => ({
            id: d.id,
            description: d.description,
            missing_type: d.missing_type,
          })),
          sent_by_user_id: currentUser.id,
          channel: sendChannel,
        }),
      })
      
      const data = await response.json()
      
      if (response.ok) {
        const results = data.results
        let message = 'Wysłano powiadomienia'
        
        if (results.whatsapp.sent > 0) {
          message += ` WhatsApp: ${results.whatsapp.sent}`
        }
        if (results.panel.sent > 0) {
          message += ` Panel: ${results.panel.sent}`
        }
        
        toast.success(message)
        setIsSendDialogOpen(false)
      } else {
        toast.error(data.error || 'Błąd wysyłania')
      }
    } catch (error) {
      toast.error('Błąd połączenia z serwerem')
    } finally {
      setIsSending(false)
    }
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
              {recentMonths(12).map(m => (
                <SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button onClick={() => setIsAddDialogOpen(true)}>
            <Plus className="h-4 w-4 mr-2" />
            Dodaj brak
          </Button>
          {missingDocuments.length > 0 && (
            <Button variant="secondary" onClick={openSendDialog}>
              <Send className="h-4 w-4 mr-2" />
              Wyślij do klienta
            </Button>
          )}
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
      
      {/* Send Missing Documents Dialog */}
      <Dialog open={isSendDialogOpen} onOpenChange={setIsSendDialogOpen}>
        <DialogContent className="sm:max-w-[500px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Send className="h-5 w-5" />
              Wyślij listę braków do klienta
            </DialogTitle>
            <DialogDescription>
              Powiadom klienta o brakujących dokumentach za {selectedMonth === 'all' ? 'wszystkie miesiące' : selectedMonth}
            </DialogDescription>
          </DialogHeader>
          
          <div className="space-y-4 py-4">
            {/* Podsumowanie braków */}
            <div className="rounded-lg border p-4 bg-muted/50">
              <h4 className="font-medium mb-2">Dokumenty do wysłania ({missingDocuments.length}):</h4>
              <ul className="text-sm text-muted-foreground space-y-1 max-h-32 overflow-y-auto">
                {missingDocuments.slice(0, 5).map((doc, i) => (
                  <li key={doc.id} className="flex items-start gap-2">
                    <span className="text-muted-foreground">{i + 1}.</span>
                    <span className="truncate">{doc.description}</span>
                  </li>
                ))}
                {missingDocuments.length > 5 && (
                  <li className="text-muted-foreground">... i {missingDocuments.length - 5} więcej</li>
                )}
              </ul>
            </div>
            
            {/* Odbiorcy */}
            <div className="space-y-2">
              <Label className="flex items-center gap-2">
                <Users className="h-4 w-4" />
                Odbiorcy powiadomienia
              </Label>
              {loadingRecipients ? (
                <div className="flex items-center gap-2 text-muted-foreground p-3 border rounded-lg">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Ładowanie odbiorców...
                </div>
              ) : recipients.length === 0 ? (
                <div className="p-3 border rounded-lg bg-yellow-50 text-yellow-800 text-sm">
                  Brak skonfigurowanych odbiorców. Ustaw uprawnienia w Użytkownicy &gt; Edytuj uprawnienia.
                </div>
              ) : (
                <div className="border rounded-lg divide-y">
                  {recipients.map((recipient, i) => (
                    <div key={i} className="p-3 flex items-center justify-between">
                      <div>
                        <p className="font-medium">{recipient.user_name}</p>
                        <p className="text-xs text-muted-foreground">
                          {recipient.email}
                          {recipient.phone && ` • ${recipient.phone}`}
                        </p>
                      </div>
                      <div className="flex gap-2">
                        {recipient.receives_whatsapp && recipient.phone && (
                          <Badge variant="outline" className="text-green-700 border-green-300">WhatsApp</Badge>
                        )}
                        {recipient.receives_panel && (
                          <Badge variant="outline" className="text-blue-700 border-blue-300">Panel</Badge>
                        )}
                        {recipient.is_primary_contact && (
                          <Badge className="bg-amber-100 text-amber-800">Główny</Badge>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
            
            {/* Kanał wysyłki */}
            <div className="space-y-2">
              <Label>Kanał wysyłki</Label>
              <div className="flex gap-4">
                <div className="flex items-center space-x-2">
                  <Checkbox 
                    id="channel-whatsapp"
                    checked={sendChannel === 'whatsapp' || sendChannel === 'both'}
                    onCheckedChange={(checked) => {
                      if (checked) {
                        setSendChannel(sendChannel === 'panel' ? 'both' : 'whatsapp')
                      } else {
                        setSendChannel('panel')
                      }
                    }}
                  />
                  <label htmlFor="channel-whatsapp" className="text-sm cursor-pointer">WhatsApp</label>
                </div>
                <div className="flex items-center space-x-2">
                  <Checkbox 
                    id="channel-panel"
                    checked={sendChannel === 'panel' || sendChannel === 'both'}
                    onCheckedChange={(checked) => {
                      if (checked) {
                        setSendChannel(sendChannel === 'whatsapp' ? 'both' : 'panel')
                      } else {
                        setSendChannel('whatsapp')
                      }
                    }}
                  />
                  <label htmlFor="channel-panel" className="text-sm cursor-pointer">Panel klienta</label>
                </div>
              </div>
            </div>
          </div>
          
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsSendDialogOpen(false)}>
              Anuluj
            </Button>
            <Button 
              onClick={handleSendMissingList} 
              disabled={isSending || recipients.length === 0}
            >
              {isSending ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  Wysyłanie...
                </>
              ) : (
                <>
                  <Send className="h-4 w-4 mr-2" />
                  Wyślij powiadomienie
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
