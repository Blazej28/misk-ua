'use client'

import { useState, useEffect } from 'react'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Loader2, ArrowUpRight, Settings } from 'lucide-react'
import { toast } from 'sonner'

interface IntegrationRequest {
  id: string
  company_id: string
  user_id: string | null
  system_name: string
  description: string
  priority: 'low' | 'medium' | 'high'
  contact_email: string
  status: 'new' | 'in_analysis' | 'planned' | 'rejected' | 'completed'
  notes: string | null
  created_at: string
  updated_at: string
}

const priorityConfig = {
  low: { label: 'Niski', variant: 'secondary' as const },
  medium: { label: 'Średni', variant: 'outline' as const },
  high: { label: 'Wysoki', variant: 'destructive' as const },
}

const statusConfig = {
  new: { label: 'Nowe', color: 'bg-blue-100 text-blue-800' },
  in_analysis: { label: 'W analizie', color: 'bg-yellow-100 text-yellow-800' },
  planned: { label: 'Zaplanowane', color: 'bg-purple-100 text-purple-800' },
  rejected: { label: 'Odrzucone', color: 'bg-red-100 text-red-800' },
  completed: { label: 'Zrobione', color: 'bg-green-100 text-green-800' },
}

export function IntegrationRequestsManager() {
  const [requests, setRequests] = useState<IntegrationRequest[]>([])
  const [loading, setLoading] = useState(true)
  const [selectedRequest, setSelectedRequest] = useState<IntegrationRequest | null>(null)
  const [statusFilter, setStatusFilter] = useState<string>('all')
  const [priorityFilter, setPriorityFilter] = useState<string>('all')
  const [searchQuery, setSearchQuery] = useState('')
  const [editingStatus, setEditingStatus] = useState<string>('')
  const [editingNotes, setEditingNotes] = useState<string>('')
  const [isSaving, setIsSaving] = useState(false)
  const [showEditDialog, setShowEditDialog] = useState(false)

  // Załaduj zgłoszenia
  useEffect(() => {
    const fetchRequests = async () => {
      try {
        const params = new URLSearchParams()
        if (statusFilter !== 'all') params.append('status', statusFilter)
        if (priorityFilter !== 'all') params.append('priority', priorityFilter)

        const response = await fetch(`/api/integrations/requests?${params}`)
        const data = await response.json()

        if (data.success) {
          setRequests(data.data || [])
        } else {
          toast.error('Nie udało się załadować zgłoszeń')
        }
      } catch (error) {
        console.error('Error fetching integration requests:', error)
        toast.error('Błąd podczas załadowania zgłoszeń')
      } finally {
        setLoading(false)
      }
    }

    fetchRequests()
  }, [statusFilter, priorityFilter])

  // Otwórz dialog edycji
  const handleEditRequest = (request: IntegrationRequest) => {
    setSelectedRequest(request)
    setEditingStatus(request.status)
    setEditingNotes(request.notes || '')
    setShowEditDialog(true)
  }

  // Zapisz zmiany
  const handleSaveChanges = async () => {
    if (!selectedRequest) return

    setIsSaving(true)

    try {
      const response = await fetch('/api/integrations/requests', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: selectedRequest.id,
          status: editingStatus,
          notes: editingNotes,
        }),
      })

      const data = await response.json()

      if (response.ok && data.success) {
        // Zaktualizuj listę zgłoszeń
        setRequests(prev =>
          prev.map(req =>
            req.id === selectedRequest.id
              ? { ...req, status: editingStatus as any, notes: editingNotes }
              : req
          )
        )
        toast.success('Zgłoszenie zostało zaktualizowane')
        setShowEditDialog(false)
      } else {
        toast.error(data.error || 'Nie udało się zaktualizować zgłoszenia')
      }
    } catch (error) {
      console.error('Error saving changes:', error)
      toast.error('Błąd podczas zapisywania zmian')
    } finally {
      setIsSaving(false)
    }
  }

  // Filtruj zgłoszenia
  const filteredRequests = requests.filter((req) => {
    const matchesSearch =
      req.system_name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      req.contact_email.toLowerCase().includes(searchQuery.toLowerCase())

    return matchesSearch
  })

  if (loading) {
    return (
      <div className="flex items-center justify-center py-8">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Zgłoszenia integracji</h1>
        <p className="text-muted-foreground">
          Zarządzaj zgłoszeniami użytkowników dotyczącymi nowych integracji
        </p>
      </div>

      {/* Filters */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Filtry</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 md:grid-cols-3">
            <div className="space-y-2">
              <Label>Szukaj</Label>
              <Input
                placeholder="System, email..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>

            <div className="space-y-2">
              <Label>Status</Label>
              <Select value={statusFilter} onValueChange={setStatusFilter}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Wszystkie</SelectItem>
                  <SelectItem value="new">Nowe</SelectItem>
                  <SelectItem value="in_analysis">W analizie</SelectItem>
                  <SelectItem value="planned">Zaplanowane</SelectItem>
                  <SelectItem value="rejected">Odrzucone</SelectItem>
                  <SelectItem value="completed">Zrobione</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label>Priorytet</Label>
              <Select value={priorityFilter} onValueChange={setPriorityFilter}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Wszystkie</SelectItem>
                  <SelectItem value="low">Niski</SelectItem>
                  <SelectItem value="medium">Średni</SelectItem>
                  <SelectItem value="high">Wysoki</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Requests Table */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            Zgłoszenia ({filteredRequests.length})
          </CardTitle>
          <CardDescription>
            Wszystkie zgłoszenia integracji od użytkowników
          </CardDescription>
        </CardHeader>
        <CardContent>
          {filteredRequests.length === 0 ? (
            <div className="text-center py-8">
              <p className="text-muted-foreground">Brak zgłoszeń spełniających kryteria</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>System</TableHead>
                    <TableHead>Email</TableHead>
                    <TableHead>Priorytet</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Data zgłoszenia</TableHead>
                    <TableHead className="text-right">Akcje</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredRequests.map((request) => (
                    <TableRow key={request.id}>
                      <TableCell>
                        <div className="font-medium">{request.system_name}</div>
                        <div className="text-sm text-muted-foreground line-clamp-1">
                          {request.description}
                        </div>
                      </TableCell>
                      <TableCell className="text-sm">{request.contact_email}</TableCell>
                      <TableCell>
                        <Badge variant={priorityConfig[request.priority].variant}>
                          {priorityConfig[request.priority].label}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <span
                          className={`inline-flex items-center px-2 py-1 rounded-full text-xs font-medium ${
                            statusConfig[request.status].color
                          }`}
                        >
                          {statusConfig[request.status].label}
                        </span>
                      </TableCell>
                      <TableCell className="text-sm">
                        {new Date(request.created_at).toLocaleDateString('pl-PL')}
                      </TableCell>
                      <TableCell className="text-right">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => handleEditRequest(request)}
                        >
                          <Settings className="h-4 w-4 mr-1" />
                          Edytuj
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Edit Dialog */}
      <AlertDialog open={showEditDialog} onOpenChange={setShowEditDialog}>
        <AlertDialogContent className="max-w-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle>Edytuj zgłoszenie</AlertDialogTitle>
            <AlertDialogDescription>
              {selectedRequest?.system_name} - {selectedRequest?.contact_email}
            </AlertDialogDescription>
          </AlertDialogHeader>

          {selectedRequest && (
            <div className="space-y-4 py-4">
              <div className="space-y-2">
                <Label className="font-semibold">Opis potrzeby</Label>
                <div className="p-3 bg-muted rounded-md text-sm">
                  {selectedRequest.description}
                </div>
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <Label>Status</Label>
                  <Select value={editingStatus} onValueChange={setEditingStatus} disabled={isSaving}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="new">Nowe</SelectItem>
                      <SelectItem value="in_analysis">W analizie</SelectItem>
                      <SelectItem value="planned">Zaplanowane</SelectItem>
                      <SelectItem value="rejected">Odrzucone</SelectItem>
                      <SelectItem value="completed">Zrobione</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label>Priorytet</Label>
                  <div className="p-3 bg-muted rounded-md">
                    <span
                      className={`inline-flex items-center px-2 py-1 rounded text-xs font-medium ${
                        priorityConfig[selectedRequest.priority].variant === 'destructive'
                          ? 'bg-red-100 text-red-800'
                          : priorityConfig[selectedRequest.priority].variant === 'secondary'
                            ? 'bg-gray-100 text-gray-800'
                            : 'border border-gray-300'
                      }`}
                    >
                      {priorityConfig[selectedRequest.priority].label}
                    </span>
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                <Label>Notatki administratora</Label>
                <Textarea
                  placeholder="Dodaj notatki dotyczące tego zgłoszenia..."
                  value={editingNotes}
                  onChange={(e) => setEditingNotes(e.target.value)}
                  disabled={isSaving}
                  rows={4}
                />
              </div>

              <div className="text-xs text-muted-foreground">
                Zgłoszenie z: {new Date(selectedRequest.created_at).toLocaleDateString('pl-PL')} o{' '}
                {new Date(selectedRequest.created_at).toLocaleTimeString('pl-PL')}
              </div>
            </div>
          )}

          <div className="flex justify-end gap-3">
            <AlertDialogCancel>Anuluj</AlertDialogCancel>
            <AlertDialogAction onClick={handleSaveChanges} disabled={isSaving}>
              {isSaving ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : null}
              Zapisz zmiany
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
