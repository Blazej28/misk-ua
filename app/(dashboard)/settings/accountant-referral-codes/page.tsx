'use client'

import { useState, useEffect } from 'react'
import { useApp } from '@/lib/context'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { Copy, Plus, Pause, Play, Edit2, Loader2, Key, User } from 'lucide-react'
import { toast } from 'sonner'

interface ReferralCode {
  id: string
  code: string
  name: string | null
  is_active: boolean
  uses_count?: number
  created_at: string
  accountant_user_id: string
  users?: { id: string; name: string; email: string }
}

const formatDate = (dateString: string) => {
  return new Date(dateString).toLocaleDateString('pl-PL', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  })
}

export default function AccountantReferralCodesPage() {
  const { currentUser, activeCompany } = useApp()
  const [codes, setCodes] = useState<ReferralCode[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editName, setEditName] = useState('')
  const [newCodeName, setNewCodeName] = useState('')
  const [isCreating, setIsCreating] = useState(false)
  const [copiedCode, setCopiedCode] = useState<string | null>(null)

  // Pobierz wszystkie kody referencyjne
  const fetchCodes = async () => {
    try {
      setIsLoading(true)
      const response = await fetch('/api/referral?all=true')
      const data = await response.json()
      if (data.success) {
        setCodes(data.codes || [])
      }
    } catch (error) {
      console.error('[v0] Error fetching codes:', error)
      toast.error('Błąd podczas pobierania kodów')
    } finally {
      setIsLoading(false)
    }
  }

  useEffect(() => {
    fetchCodes()
  }, [])

  // Utwórz nowy kod dla bieżącego użytkownika
  const createCode = async () => {
    if (!currentUser) return

    try {
      setIsCreating(true)
      const response = await fetch('/api/referral', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accountantUserId: currentUser.id,
          name: newCodeName || null
        })
      })
      
      const data = await response.json()
      if (data.success) {
        setCodes([data.code, ...codes])
        setNewCodeName('')
        toast.success('Nowy kod referencyjny utworzony')
      } else {
        toast.error(data.error || 'Błąd podczas tworzenia kodu')
      }
    } catch (error) {
      console.error('[v0] Error creating code:', error)
      toast.error('Błąd podczas tworzenia kodu')
    } finally {
      setIsCreating(false)
    }
  }

  // Toggle suspend/resume
  const toggleCodeStatus = async (codeId: string, currentStatus: boolean) => {
    try {
      const response = await fetch('/api/referral', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          codeId,
          is_active: !currentStatus
        })
      })

      const data = await response.json()
      if (data.success) {
        setCodes(codes.map(c => c.id === codeId ? data.code : c))
        toast.success(
          !currentStatus 
            ? 'Kod referencyjny uruchomiony' 
            : 'Kod referencyjny wstrzymany'
        )
      } else {
        toast.error(data.error || 'Błąd podczas zmiany statusu')
      }
    } catch (error) {
      console.error('[v0] Error toggling code status:', error)
      toast.error('Błąd podczas zmiany statusu')
    }
  }

  // Edytuj nazwę kodu
  const updateCodeName = async (codeId: string, newName: string) => {
    try {
      const response = await fetch('/api/referral', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          codeId,
          name: newName || null
        })
      })

      const data = await response.json()
      if (data.success) {
        setCodes(codes.map(c => c.id === codeId ? data.code : c))
        setEditingId(null)
        toast.success('Nazwa kodu zaktualizowana')
      } else {
        toast.error(data.error || 'Błąd podczas aktualizacji')
      }
    } catch (error) {
      console.error('[v0] Error updating code name:', error)
      toast.error('Błąd podczas aktualizacji')
    }
  }

  // Kopiuj kod do schowka
  const copyCode = (code: string) => {
    navigator.clipboard.writeText(code)
    setCopiedCode(code)
    toast.success('Kod skopiowany do schowka')
    setTimeout(() => setCopiedCode(null), 2000)
  }

  const myCodes = codes.filter(c => c.accountant_user_id === currentUser?.id)
  const allCodes = codes

  return (
    <div className="space-y-6 max-w-4xl">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Kody referencyjne księgowych</h1>
        <p className="text-muted-foreground">
          Zarządzaj kodami referencyjnymi dla wszystkich księgowych
        </p>
      </div>

      {/* My Codes Section */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Key className="h-5 w-5" />
            Moje kody referencyjne
          </CardTitle>
          <CardDescription>
            Kody referencyjne dla Twojego konta
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {/* Create New Code */}
          <Dialog>
            <DialogTrigger asChild>
              <Button className="w-full sm:w-auto">
                <Plus className="h-4 w-4 mr-2" />
                Nowy kod referencyjny
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Utwórz nowy kod referencyjny</DialogTitle>
                <DialogDescription>
                  Wygeneruj nowy kod referencyjny dla klientów
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="code-name">Nazwa (opcjonalnie)</Label>
                  <Input
                    id="code-name"
                    placeholder="np. Kampania letnia 2024"
                    value={newCodeName}
                    onChange={(e) => setNewCodeName(e.target.value)}
                  />
                </div>
              </div>
              <DialogFooter>
                <Button 
                  onClick={createCode} 
                  disabled={isCreating}
                >
                  {isCreating && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                  Utwórz
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>

          {/* My Codes Table */}
          {myCodes.length > 0 ? (
            <div className="border rounded-lg overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Kod</TableHead>
                    <TableHead>Nazwa</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Utworzony</TableHead>
                    <TableHead>Akcje</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {myCodes.map((code) => (
                    <TableRow key={code.id}>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <code className="bg-muted px-2 py-1 rounded font-mono text-sm">
                            {code.code}
                          </code>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => copyCode(code.code)}
                          >
                            <Copy className={`h-4 w-4 ${copiedCode === code.code ? 'text-green-600' : ''}`} />
                          </Button>
                        </div>
                      </TableCell>
                      <TableCell>
                        {editingId === code.id ? (
                          <div className="flex items-center gap-2">
                            <Input
                              value={editName}
                              onChange={(e) => setEditName(e.target.value)}
                              placeholder="Nazwa..."
                              className="h-8"
                            />
                            <Button
                              size="sm"
                              onClick={() => updateCodeName(code.id, editName)}
                            >
                              Zapisz
                            </Button>
                          </div>
                        ) : (
                          <span className="text-sm">{code.name || '-'}</span>
                        )}
                      </TableCell>
                      <TableCell>
                        <Badge variant={code.is_active ? 'default' : 'secondary'}>
                          {code.is_active ? 'Aktywny' : 'Wstrzymany'}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {formatDate(code.created_at)}
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-1">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              setEditingId(code.id)
                              setEditName(code.name || '')
                            }}
                            title="Edytuj"
                          >
                            <Edit2 className="h-4 w-4" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => toggleCodeStatus(code.id, code.is_active)}
                            title={code.is_active ? 'Wstrzymaj' : 'Uruchom'}
                          >
                            {code.is_active ? (
                              <Pause className="h-4 w-4" />
                            ) : (
                              <Play className="h-4 w-4" />
                            )}
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          ) : (
            <div className="text-center py-8 text-muted-foreground">
              Nie masz jeszcze kodów referencyjnych
            </div>
          )}
        </CardContent>
      </Card>

      {/* All Accountants Codes Section */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <User className="h-5 w-5" />
            Wszystkie kody referencyjne
          </CardTitle>
          <CardDescription>
            Przegląd kodów wszystkich księgowych w systemie
          </CardDescription>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="flex items-center justify-center py-8">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          ) : allCodes.length > 0 ? (
            <div className="border rounded-lg overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Księgowy</TableHead>
                    <TableHead>Kod</TableHead>
                    <TableHead>Nazwa</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Utworzony</TableHead>
                    <TableHead>Akcje</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {allCodes.map((code) => (
                    <TableRow key={code.id} className={code.accountant_user_id === currentUser?.id ? 'bg-muted/50' : ''}>
                      <TableCell>
                        <div className="text-sm">
                          <div className="font-medium">{code.users?.name || 'Nieznany'}</div>
                          <div className="text-xs text-muted-foreground">{code.users?.email}</div>
                        </div>
                      </TableCell>
                      <TableCell>
                        <code className="bg-muted px-2 py-1 rounded font-mono text-xs">
                          {code.code}
                        </code>
                      </TableCell>
                      <TableCell className="text-sm">{code.name || '-'}</TableCell>
                      <TableCell>
                        <Badge variant={code.is_active ? 'default' : 'secondary'}>
                          {code.is_active ? 'Aktywny' : 'Wstrzymany'}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {formatDate(code.created_at)}
                      </TableCell>
                      <TableCell>
                        {code.accountant_user_id === currentUser?.id && (
                          <div className="flex items-center gap-1">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => {
                                setEditingId(code.id)
                                setEditName(code.name || '')
                              }}
                              title="Edytuj"
                            >
                              <Edit2 className="h-4 w-4" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => toggleCodeStatus(code.id, code.is_active)}
                              title={code.is_active ? 'Wstrzymaj' : 'Uruchom'}
                            >
                              {code.is_active ? (
                                <Pause className="h-4 w-4" />
                              ) : (
                                <Play className="h-4 w-4" />
                              )}
                            </Button>
                          </div>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          ) : (
            <div className="text-center py-8 text-muted-foreground">
              Brak kodów referencyjnych w systemie
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
