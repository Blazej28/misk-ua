'use client'

import { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import useSWR, { mutate } from 'swr'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Switch } from '@/components/ui/switch'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Textarea } from '@/components/ui/textarea'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  Plus,
  Trash2,
  Edit,
  MessageSquare,
  Bot,
  Search,
  Sparkles,
  BarChart3,
  TrendingUp,
  Calendar,
  ShieldAlert,
  Loader2,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAuth } from '@/lib/auth'
import { useApp } from '@/lib/context'

const fetcher = (url: string) => fetch(url).then(res => res.json())

interface IntentPattern {
  id: string
  intent_type: string
  pattern: string
  pattern_type: 'exact' | 'contains' | 'starts_with' | 'ends_with' | 'regex'
  priority: number
  is_active: boolean
  description?: string
  created_at: string
}

interface IntentStats {
  intent_type: string
  monthly_count: number
  yearly_count: number
  last_used: string | null
}

const INTENT_TYPES = [
  { value: 'ask_zus_due', label: 'ZUS', color: 'bg-blue-100 text-blue-800', description: 'Pytania o składki ZUS' },
  { value: 'ask_vat_due', label: 'VAT', color: 'bg-green-100 text-green-800', description: 'Pytania o podatek VAT' },
  { value: 'ask_pit_due', label: 'PIT', color: 'bg-yellow-100 text-yellow-800', description: 'Pytania o podatek PIT' },
  { value: 'ask_cit_due', label: 'CIT', color: 'bg-orange-100 text-orange-800', description: 'Pytania o podatek CIT' },
  { value: 'ask_ppe_due', label: 'PPE/PPK', color: 'bg-purple-100 text-purple-800', description: 'Pytania o PPE/PPK' },
  { value: 'ask_pfron_due', label: 'PFRON', color: 'bg-indigo-100 text-indigo-800', description: 'Pytania o PFRON' },
  {
    value: 'ask_all_taxes_due',
    label: 'Wszystkie podatki',
    color: 'bg-red-100 text-red-800',
    description: 'Pytania o wszystkie zobowiązania',
  },
  {
    value: 'greeting',
    label: 'Powitanie',
    color: 'bg-gray-100 text-gray-800',
    description: 'Powitania (niski priorytet)',
  },
  { value: 'help', label: 'Pomoc', color: 'bg-cyan-100 text-cyan-800', description: 'Prośby o pomoc' },
  {
    value: 'upload_document',
    label: 'Dokument',
    color: 'bg-pink-100 text-pink-800',
    description: 'Wysyłanie dokumentów',
  },
]

const PATTERN_TYPES = [
  { value: 'contains', label: 'Zawiera', description: 'Wiadomość zawiera ten tekst' },
  { value: 'exact', label: 'Dokładnie', description: 'Wiadomość jest dokładnie tym tekstem' },
  { value: 'starts_with', label: 'Zaczyna się', description: 'Wiadomość zaczyna się od tego tekstu' },
  { value: 'ends_with', label: 'Kończy się', description: 'Wiadomość kończy się tym tekstem' },
  { value: 'regex', label: 'Regex', description: 'Wyrażenie regularne (dla zaawansowanych)' },
]

export default function IntentPatternsPage() {
  const router = useRouter()
  const { currentUser: authUser } = useAuth()
  const { currentUser } = useApp()

  // Get the actual user
  const user = authUser || currentUser

  // Check if user is super_admin (only super_admin can access this page)
  const isSuperAdmin = user?.role === 'super_admin'

  const { data, error, isLoading } = useSWR(isSuperAdmin ? '/api/intent-patterns?activeOnly=false' : null, fetcher)
  const { data: statsData } = useSWR(isSuperAdmin ? '/api/intent-patterns/stats' : null, fetcher)
  const [isAddDialogOpen, setIsAddDialogOpen] = useState(false)
  const [editingPattern, setEditingPattern] = useState<IntentPattern | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedTab, setSelectedTab] = useState('all')

  const [formData, setFormData] = useState({
    intent_type: 'ask_all_taxes_due',
    pattern: '',
    pattern_type: 'contains' as IntentPattern['pattern_type'],
    priority: 50,
    description: '',
  })

  // Redirect if not super_admin
  if (!user) {
    return (
      <div className="flex items-center justify-center h-[calc(100vh-200px)]">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    )
  }

  if (!isSuperAdmin) {
    return (
      <div className="flex flex-col items-center justify-center h-[calc(100vh-200px)]">
        <ShieldAlert className="h-12 w-12 text-destructive mb-4" />
        <h3 className="text-lg font-semibold">Brak dostępu</h3>
        <p className="text-muted-foreground text-center mt-2 max-w-md">
          Ta strona jest dostępna tylko dla administratorów systemu (NIMDA).
        </p>
        <Button variant="outline" className="mt-4" onClick={() => router.push('/')}>
          Wróć do panelu
        </Button>
      </div>
    )
  }

  const patterns: IntentPattern[] = data?.patterns || []
  const grouped: Record<string, IntentPattern[]> = data?.grouped || {}
  const stats: IntentStats[] = statsData?.stats || []
  const totalMonthly = statsData?.totals?.monthly || 0
  const totalYearly = statsData?.totals?.yearly || 0

  // Get stats for a specific intent type
  const getStatsForIntent = (intentType: string): IntentStats | undefined => {
    return stats.find(s => s.intent_type === intentType)
  }

  // Filter patterns
  const filteredPatterns = patterns.filter(p => {
    const matchesSearch =
      !searchQuery ||
      p.pattern.toLowerCase().includes(searchQuery.toLowerCase()) ||
      p.description?.toLowerCase().includes(searchQuery.toLowerCase())
    const matchesTab = selectedTab === 'all' || p.intent_type === selectedTab
    return matchesSearch && matchesTab
  })

  const handleSubmit = async () => {
    try {
      const response = await fetch('/api/intent-patterns', {
        method: editingPattern ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(editingPattern ? { id: editingPattern.id, ...formData } : formData),
      })

      if (response.ok) {
        mutate('/api/intent-patterns?activeOnly=false')
        setIsAddDialogOpen(false)
        setEditingPattern(null)
        setFormData({
          intent_type: 'ask_all_taxes_due',
          pattern: '',
          pattern_type: 'contains',
          priority: 50,
          description: '',
        })
      }
    } catch (error) {
      console.error('Error saving pattern:', error)
    }
  }

  const handleDelete = async (id: string) => {
    if (!confirm('Czy na pewno chcesz usunąć ten wzorzec?')) return

    try {
      await fetch(`/api/intent-patterns?id=${id}`, { method: 'DELETE' })
      mutate('/api/intent-patterns?activeOnly=false')
    } catch (error) {
      console.error('Error deleting pattern:', error)
    }
  }

  const handleToggleActive = async (pattern: IntentPattern) => {
    try {
      await fetch('/api/intent-patterns', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: pattern.id, is_active: !pattern.is_active }),
      })
      mutate('/api/intent-patterns?activeOnly=false')
    } catch (error) {
      console.error('Error toggling pattern:', error)
    }
  }

  const openEditDialog = (pattern: IntentPattern) => {
    setEditingPattern(pattern)
    setFormData({
      intent_type: pattern.intent_type,
      pattern: pattern.pattern,
      pattern_type: pattern.pattern_type,
      priority: pattern.priority,
      description: pattern.description || '',
    })
    setIsAddDialogOpen(true)
  }

  const getIntentConfig = (type: string) => INTENT_TYPES.find(t => t.value === type)

  return (
    <div className="container mx-auto py-6 space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Bot className="h-6 w-6" />
            Wzorce intencji WhatsApp
          </h1>
          <p className="text-muted-foreground mt-1">
            Zarządzaj słowami i zwrotami, które bot rozpoznaje jako pytania o podatki
          </p>
        </div>
        <Dialog open={isAddDialogOpen} onOpenChange={setIsAddDialogOpen}>
          <DialogTrigger asChild>
            <Button
              onClick={() => {
                setEditingPattern(null)
                setFormData({
                  intent_type: 'ask_all_taxes_due',
                  pattern: '',
                  pattern_type: 'contains',
                  priority: 50,
                  description: '',
                })
              }}
            >
              <Plus className="h-4 w-4 mr-2" />
              Dodaj wzorzec
            </Button>
          </DialogTrigger>

          {/* Stats Cards */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
                  <Calendar className="h-4 w-4" />
                  Zapytania w tym miesiącu
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold">{totalMonthly}</div>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
                  <TrendingUp className="h-4 w-4" />
                  Zapytania w tym roku
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold">{totalYearly}</div>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
                  <BarChart3 className="h-4 w-4" />
                  Aktywne wzorce
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold">{patterns.filter(p => p.is_active).length}</div>
              </CardContent>
            </Card>
          </div>

          {/* Stats by Intent Type */}
          <Card>
            <CardHeader>
              <CardTitle className="text-lg flex items-center gap-2">
                <BarChart3 className="h-5 w-5" />
                Statystyki zapytań wg typu
              </CardTitle>
              <CardDescription>Ile razy każda intencja była wykryta w bieżącym miesiącu i roku</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
                {INTENT_TYPES.map(type => {
                  const intentStats = getStatsForIntent(type.value)
                  return (
                    <div key={type.value} className="p-3 rounded-lg border bg-card">
                      <Badge className={cn('text-xs mb-2', type.color)}>{type.label}</Badge>
                      <div className="space-y-1">
                        <div className="flex justify-between items-center">
                          <span className="text-xs text-muted-foreground">Miesiąc:</span>
                          <span className="font-semibold">{intentStats?.monthly_count || 0}</span>
                        </div>
                        <div className="flex justify-between items-center">
                          <span className="text-xs text-muted-foreground">Rok:</span>
                          <span className="font-semibold">{intentStats?.yearly_count || 0}</span>
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            </CardContent>
          </Card>

          <DialogContent className="sm:max-w-[500px]">
            <DialogHeader>
              <DialogTitle>{editingPattern ? 'Edytuj wzorzec' : 'Dodaj nowy wzorzec'}</DialogTitle>
              <DialogDescription>
                Dodaj słowo lub zwrot, który bot ma rozpoznawać jako konkretne pytanie
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4 py-4">
              <div className="space-y-2">
                <Label>Typ intencji (co ma zrobić bot)</Label>
                <Select value={formData.intent_type} onValueChange={v => setFormData({ ...formData, intent_type: v })}>
                  <SelectTrigger aria-label="Typ intencji (co ma zrobić bot)">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {INTENT_TYPES.map(type => (
                      <SelectItem key={type.value} value={type.value}>
                        <div className="flex items-center gap-2">
                          <Badge className={cn('text-xs', type.color)}>{type.label}</Badge>
                          <span className="text-muted-foreground text-sm">{type.description}</span>
                        </div>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label>Wzorzec (słowo lub zwrot)</Label>
                <Input
                  aria-label="Wzorzec (słowo lub zwrot)"
                  placeholder="np. ile składek, zus do zapłaty, moje zaległości"
                  value={formData.pattern}
                  onChange={e => setFormData({ ...formData, pattern: e.target.value })}
                />
                <p className="text-xs text-muted-foreground">Wpisz słowo lub frazę, którą użytkownik może napisać</p>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>Typ dopasowania</Label>
                  <Select
                    value={formData.pattern_type}
                    onValueChange={(v: 'exact' | 'contains' | 'starts_with' | 'ends_with' | 'regex') =>
                      setFormData({ ...formData, pattern_type: v })
                    }
                  >
                    <SelectTrigger aria-label="Typ dopasowania">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {PATTERN_TYPES.map(type => (
                        <SelectItem key={type.value} value={type.value}>
                          {type.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label>Priorytet (1-100)</Label>
                  <Input
                    aria-label="Priorytet (1-100)"
                    type="number"
                    min={1}
                    max={100}
                    value={formData.priority}
                    onChange={e => setFormData({ ...formData, priority: parseInt(e.target.value) || 50 })}
                  />
                  <p className="text-xs text-muted-foreground">Wyższy = sprawdzany wcześniej</p>
                </div>
              </div>

              <div className="space-y-2">
                <Label>Opis (opcjonalnie)</Label>
                <Textarea
                  aria-label="Opis (opcjonalnie)"
                  placeholder="Krótki opis kiedy ten wzorzec jest używany"
                  value={formData.description}
                  onChange={e => setFormData({ ...formData, description: e.target.value })}
                  rows={2}
                />
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setIsAddDialogOpen(false)}>
                Anuluj
              </Button>
              <Button onClick={handleSubmit} disabled={!formData.pattern.trim()}>
                {editingPattern ? 'Zapisz zmiany' : 'Dodaj wzorzec'}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-4">
        {INTENT_TYPES.filter(t => !['greeting', 'help', 'upload_document'].includes(t.value)).map(type => (
          <Card
            key={type.value}
            className="cursor-pointer hover:border-primary/50 transition-colors"
            onClick={() => setSelectedTab(type.value)}
          >
            <CardContent className="pt-4">
              <div className="flex items-center justify-between">
                <Badge className={cn('text-xs', type.color)}>{type.label}</Badge>
                <span className="text-2xl font-bold">{grouped[type.value]?.length || 0}</span>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Search */}
      <div className="flex items-center gap-4">
        <div className="relative flex-1 max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Szukaj wzorca..."
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            className="pl-10"
          />
        </div>
        <Tabs value={selectedTab} onValueChange={setSelectedTab}>
          <TabsList>
            <TabsTrigger value="all">Wszystkie</TabsTrigger>
            <TabsTrigger value="ask_zus_due">ZUS</TabsTrigger>
            <TabsTrigger value="ask_vat_due">VAT</TabsTrigger>
            <TabsTrigger value="ask_pit_due">PIT</TabsTrigger>
            <TabsTrigger value="ask_all_taxes_due">Wszystkie podatki</TabsTrigger>
          </TabsList>
        </Tabs>
      </div>

      {/* Patterns list */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <MessageSquare className="h-5 w-5" />
            Wzorce ({filteredPatterns.length})
          </CardTitle>
          <CardDescription>Lista słów i zwrotów rozpoznawanych przez bota WhatsApp</CardDescription>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="text-center py-8 text-muted-foreground">Ładowanie...</div>
          ) : filteredPatterns.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground">
              Brak wzorców. Dodaj pierwszy wzorzec klikając przycisk powyżej.
            </div>
          ) : (
            <div className="space-y-2">
              {filteredPatterns.map(pattern => {
                const config = getIntentConfig(pattern.intent_type)
                return (
                  <div
                    key={pattern.id}
                    className={cn(
                      'flex items-center justify-between p-3 rounded-lg border',
                      !pattern.is_active && 'opacity-50 bg-muted',
                    )}
                  >
                    <div className="flex items-center gap-3">
                      <Switch checked={pattern.is_active} onCheckedChange={() => handleToggleActive(pattern)} />
                      <div>
                        <div className="flex items-center gap-2">
                          <code className="bg-muted px-2 py-0.5 rounded text-sm font-mono">{pattern.pattern}</code>
                          <Badge className={cn('text-xs', config?.color)}>{config?.label}</Badge>
                          <Badge variant="outline" className="text-xs">
                            {PATTERN_TYPES.find(t => t.value === pattern.pattern_type)?.label}
                          </Badge>
                          <Badge variant="secondary" className="text-xs">
                            P: {pattern.priority}
                          </Badge>
                        </div>
                        {pattern.description && (
                          <p className="text-xs text-muted-foreground mt-1">{pattern.description}</p>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <Button aria-label="Edytuj" variant="ghost" size="sm" onClick={() => openEditDialog(pattern)}>
                        <Edit className="h-4 w-4" />
                      </Button>
                      <Button aria-label="Usuń" variant="ghost" size="sm" onClick={() => handleDelete(pattern.id)}>
                        <Trash2 className="h-4 w-4 text-destructive" />
                      </Button>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Tips */}
      <Card className="bg-muted/50">
        <CardContent className="pt-6">
          <div className="flex items-start gap-3">
            <Sparkles className="h-5 w-5 text-primary mt-0.5" />
            <div>
              <h3 className="font-semibold">Wskazówki</h3>
              <ul className="text-sm text-muted-foreground mt-2 space-y-1">
                <li>- Używaj niskiego priorytetu (10-30) dla powitań, wysokiego (80-100) dla konkretnych pytań</li>
                <li>
                  - Typ &quot;Zawiera&quot; jest najczęściej używany - dopasowuje gdy tekst zawiera wzorzec gdziekolwiek
                </li>
                <li>- Wzorce są automatycznie zamieniane na małe litery</li>
                <li>- Wzorce o wyższym priorytecie są sprawdzane pierwsze - jeśli pasują, niższe są pomijane</li>
                <li>- Możesz wyłączyć wzorzec zamiast go usuwać (switch po lewej)</li>
              </ul>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
