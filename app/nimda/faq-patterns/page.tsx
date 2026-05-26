'use client'

import { useState, useEffect } from 'react'
import Link from 'next/link'
import { 
  ArrowLeft, Brain, Plus, Edit, Trash2, Check, X, Loader2,
  Search, MessageSquare, AlertTriangle, HelpCircle
} from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Switch } from '@/components/ui/switch'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { 
  Dialog, 
  DialogContent, 
  DialogDescription, 
  DialogFooter, 
  DialogHeader, 
  DialogTitle 
} from '@/components/ui/dialog'
import { 
  Table, 
  TableBody, 
  TableCell, 
  TableHead, 
  TableHeader, 
  TableRow 
} from '@/components/ui/table'
import { toast } from 'sonner'
import type { FAQPattern, FAQCategory } from '@/lib/types'
import { FAQ_CATEGORY_LABELS } from '@/lib/types'
import { ConfirmationDialog, type ConfirmationState, initialConfirmationState } from '@/components/nimda/confirmation-dialog'

const CATEGORY_COLORS: Record<FAQCategory, string> = {
  zus: 'bg-blue-500/20 text-blue-600 border-blue-500/30',
  taxes: 'bg-red-500/20 text-red-600 border-red-500/30',
  costs: 'bg-amber-500/20 text-amber-600 border-amber-500/30',
  leasing: 'bg-purple-500/20 text-purple-600 border-purple-500/30',
  vat: 'bg-emerald-500/20 text-emerald-600 border-emerald-500/30',
  general: 'bg-zinc-500/20 text-zinc-600 border-zinc-500/30',
}

export default function FAQPatternsPage() {
  const [isLoading, setIsLoading] = useState(true)
  const [isSaving, setIsSaving] = useState(false)
  const [patterns, setPatterns] = useState<FAQPattern[]>([])
  const [searchQuery, setSearchQuery] = useState('')
  const [categoryFilter, setCategoryFilter] = useState<string>('all')
  
  // Dialog state
  const [isDialogOpen, setIsDialogOpen] = useState(false)
  const [editingPattern, setEditingPattern] = useState<FAQPattern | null>(null)
  const [confirmation, setConfirmation] = useState<ConfirmationState>(initialConfirmationState)
  const [formData, setFormData] = useState({
    intent_key: '',
    display_name: '',
    sample_questions: [''],
    answer_template: '',
    requires_accountant_approval: true,
    category: 'general' as FAQCategory,
    is_active: true,
  })
  
  // Fetch patterns
  const fetchPatterns = async () => {
    setIsLoading(true)
    try {
      const res = await fetch('/api/jdg?action=get-all-faq-patterns')
      const data = await res.json()
      
      if (data.success) {
        setPatterns(data.patterns || [])
      }
    } catch (error) {
      console.error('Error fetching patterns:', error)
      toast.error('Błąd pobierania wzorców')
    } finally {
      setIsLoading(false)
    }
  }
  
  useEffect(() => {
    fetchPatterns()
  }, [])
  
  // Filter patterns
  const filteredPatterns = patterns.filter(p => {
    const matchesSearch = !searchQuery || 
      p.display_name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      p.intent_key.toLowerCase().includes(searchQuery.toLowerCase()) ||
      p.sample_questions?.some(q => q.toLowerCase().includes(searchQuery.toLowerCase()))
    
    const matchesCategory = categoryFilter === 'all' || p.category === categoryFilter
    
    return matchesSearch && matchesCategory
  })
  
  // Open dialog for new pattern
  const handleAddNew = () => {
    setEditingPattern(null)
    setFormData({
      intent_key: '',
      display_name: '',
      sample_questions: [''],
      answer_template: '',
      requires_accountant_approval: true,
      category: 'general',
      is_active: true,
    })
    setIsDialogOpen(true)
  }
  
  // Open dialog for editing
  const handleEdit = (pattern: FAQPattern) => {
    setEditingPattern(pattern)
    setFormData({
      intent_key: pattern.intent_key,
      display_name: pattern.display_name,
      sample_questions: pattern.sample_questions?.length ? pattern.sample_questions : [''],
      answer_template: pattern.answer_template || '',
      requires_accountant_approval: pattern.requires_accountant_approval,
      category: pattern.category as FAQCategory,
      is_active: pattern.is_active,
    })
    setIsDialogOpen(true)
  }
  
  // Save pattern
  const handleSave = async () => {
    if (!formData.intent_key || !formData.display_name) {
      toast.error('Wypełnij wymagane pola')
      return
    }
    
    setIsSaving(true)
    try {
      const res = await fetch('/api/jdg', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'save-faq-pattern',
          pattern: {
            ...formData,
            sample_questions: formData.sample_questions.filter(q => q.trim()),
          },
        }),
      })
      
      const data = await res.json()
      
      if (data.success) {
        toast.success(editingPattern ? 'Wzorzec został zaktualizowany' : 'Wzorzec został dodany')
        setIsDialogOpen(false)
        fetchPatterns()
      } else {
        toast.error(data.error || 'Błąd zapisu')
      }
    } catch (error) {
      toast.error('Błąd zapisu')
    } finally {
      setIsSaving(false)
    }
  }
  
  // Delete pattern
  const handleDelete = async (pattern: FAQPattern) => {
    setConfirmation({
      open: true,
      title: 'Usuń wzorzec FAQ',
      description: `Czy na pewno chcesz usunąć wzorzec "${pattern.display_name}"?`,
      helperText: 'Ta operacja jest nieodwracalna. Wzorzec zostanie trwale usunięty z systemu.',
      confirmLabel: 'Usuń wzorzec',
      cancelLabel: 'Anuluj',
      variant: 'danger',
      loading: false,
      onConfirm: () => executeDelete(pattern),
    })
  }
  
  const executeDelete = async (pattern: FAQPattern) => {
    setConfirmation(prev => ({ ...prev, loading: true }))
    
    try {
      const res = await fetch('/api/jdg', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'delete-faq-pattern',
          patternId: pattern.id,
        }),
      })
      
      const data = await res.json()
      
      if (data.success) {
        toast.success('Wzorzec został usunięty')
        fetchPatterns()
        setConfirmation(initialConfirmationState)
      } else {
        toast.error(data.error || 'Błąd usuwania')
        setConfirmation(prev => ({ ...prev, loading: false }))
      }
    } catch (error) {
      toast.error('Błąd usuwania')
      setConfirmation(prev => ({ ...prev, loading: false }))
    }
  }
  
  // Toggle active status
  const handleToggleActive = async (pattern: FAQPattern) => {
    setIsSaving(true)
    try {
      const res = await fetch('/api/jdg', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'save-faq-pattern',
          pattern: {
            intent_key: pattern.intent_key,
            display_name: pattern.display_name,
            sample_questions: pattern.sample_questions,
            answer_template: pattern.answer_template,
            requires_accountant_approval: pattern.requires_accountant_approval,
            category: pattern.category,
            is_active: !pattern.is_active,
          },
        }),
      })
      
      const data = await res.json()
      
      if (data.success) {
        toast.success(pattern.is_active ? 'Wzorzec wyłączony' : 'Wzorzec włączony')
        fetchPatterns()
      } else {
        toast.error(data.error || 'Błąd zmiany statusu')
      }
    } catch (error) {
      toast.error('Błąd zmiany statusu')
    } finally {
      setIsSaving(false)
    }
  }
  
  // Add sample question field
  const addSampleQuestion = () => {
    setFormData({
      ...formData,
      sample_questions: [...formData.sample_questions, ''],
    })
  }
  
  // Remove sample question field
  const removeSampleQuestion = (index: number) => {
    const newQuestions = formData.sample_questions.filter((_, i) => i !== index)
    setFormData({
      ...formData,
      sample_questions: newQuestions.length ? newQuestions : [''],
    })
  }
  
  // Update sample question
  const updateSampleQuestion = (index: number, value: string) => {
    const newQuestions = [...formData.sample_questions]
    newQuestions[index] = value
    setFormData({
      ...formData,
      sample_questions: newQuestions,
    })
  }
  
  return (
    <div className="space-y-6 p-6">
      {/* Header */}
      <div className="flex flex-col gap-4">
        <Button variant="ghost" className="w-fit -ml-2" asChild>
          <Link href="/nimda">
            <ArrowLeft className="h-4 w-4 mr-2" />
            Wróć do panelu admina
          </Link>
        </Button>
        
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
              <Brain className="h-6 w-6 text-primary" />
              Wzorce FAQ / AI
            </h1>
            <p className="text-muted-foreground">
              Zarządzaj wzorcami pytań i odpowiedzi dla AI asystenta
            </p>
          </div>
          
          <Button onClick={handleAddNew}>
            <Plus className="h-4 w-4 mr-2" />
            Dodaj wzorzec
          </Button>
        </div>
      </div>
      
      {/* Stats */}
      <div className="grid gap-4 md:grid-cols-4">
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-lg bg-blue-50">
                <MessageSquare className="h-5 w-5 text-blue-600" />
              </div>
              <div>
                <p className="text-sm text-muted-foreground">Wszystkie wzorce</p>
                <p className="text-xl font-bold">{patterns.length}</p>
              </div>
            </div>
          </CardContent>
        </Card>
        
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-lg bg-emerald-50">
                <Check className="h-5 w-5 text-emerald-600" />
              </div>
              <div>
                <p className="text-sm text-muted-foreground">Aktywne</p>
                <p className="text-xl font-bold">{patterns.filter(p => p.is_active).length}</p>
              </div>
            </div>
          </CardContent>
        </Card>
        
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-lg bg-amber-50">
                <AlertTriangle className="h-5 w-5 text-amber-600" />
              </div>
              <div>
                <p className="text-sm text-muted-foreground">Wymagające zatwierdzenia</p>
                <p className="text-xl font-bold">{patterns.filter(p => p.requires_accountant_approval).length}</p>
              </div>
            </div>
          </CardContent>
        </Card>
        
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-lg bg-purple-50">
                <HelpCircle className="h-5 w-5 text-purple-600" />
              </div>
              <div>
                <p className="text-sm text-muted-foreground">Bez odpowiedzi</p>
                <p className="text-xl font-bold">{patterns.filter(p => !p.answer_template).length}</p>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
      
      {/* Filters */}
      <div className="flex flex-col md:flex-row gap-4">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Szukaj po nazwie, kluczu lub pytaniach..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-10"
          />
        </div>
        
        <Select value={categoryFilter} onValueChange={setCategoryFilter}>
          <SelectTrigger className="w-[180px]">
            <SelectValue placeholder="Kategoria" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Wszystkie</SelectItem>
            {Object.entries(FAQ_CATEGORY_LABELS).map(([value, label]) => (
              <SelectItem key={value} value={value}>{label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      
      {/* Table */}
      {isLoading ? (
        <div className="flex items-center justify-center py-12">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      ) : filteredPatterns.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12">
            <Brain className="h-12 w-12 text-muted-foreground mb-4" />
            <p className="text-lg font-medium text-muted-foreground">Brak wzorców</p>
            <p className="text-sm text-muted-foreground mb-4">
              {patterns.length === 0 
                ? 'Dodaj pierwszy wzorzec FAQ'
                : 'Brak wyników dla wybranych filtrów'}
            </p>
            {patterns.length === 0 && (
              <Button onClick={handleAddNew}>
                <Plus className="h-4 w-4 mr-2" />
                Dodaj wzorzec
              </Button>
            )}
          </CardContent>
        </Card>
      ) : (
        <Card>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Nazwa / Klucz</TableHead>
                <TableHead>Kategoria</TableHead>
                <TableHead>Przykładowe pytania</TableHead>
                <TableHead>Zatwierdzenie</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="w-[100px]">Akcje</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredPatterns.map((pattern) => (
                <TableRow key={pattern.id} className={!pattern.is_active ? 'opacity-50' : ''}>
                  <TableCell>
                    <div>
                      <p className="font-medium">{pattern.display_name}</p>
                      <p className="text-xs text-muted-foreground font-mono">{pattern.intent_key}</p>
                    </div>
                  </TableCell>
                  <TableCell>
                    <Badge className={CATEGORY_COLORS[pattern.category as FAQCategory]}>
                      {FAQ_CATEGORY_LABELS[pattern.category as FAQCategory]}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    <div className="max-w-[200px]">
                      {pattern.sample_questions?.slice(0, 2).map((q, i) => (
                        <p key={i} className="text-sm text-muted-foreground truncate">
                          {q}
                        </p>
                      ))}
                      {pattern.sample_questions?.length > 2 && (
                        <p className="text-xs text-muted-foreground">
                          +{pattern.sample_questions.length - 2} więcej...
                        </p>
                      )}
                    </div>
                  </TableCell>
                  <TableCell>
                    {pattern.requires_accountant_approval ? (
                      <Badge variant="outline" className="text-amber-600 border-amber-500/30">
                        Wymagane
                      </Badge>
                    ) : (
                      <Badge variant="outline" className="text-emerald-600 border-emerald-500/30">
                        Automatyczne
                      </Badge>
                    )}
                  </TableCell>
                  <TableCell>
                    <Switch
                      checked={pattern.is_active}
                      onCheckedChange={() => handleToggleActive(pattern)}
                      disabled={isSaving}
                    />
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center gap-1">
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => handleEdit(pattern)}
                      >
                        <Edit className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => handleDelete(pattern)}
                        disabled={isSaving}
                        className="text-red-600 hover:text-red-700 hover:bg-red-50"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}
      
      {/* Edit/Add Dialog */}
      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {editingPattern ? 'Edytuj wzorzec FAQ' : 'Dodaj nowy wzorzec FAQ'}
            </DialogTitle>
            <DialogDescription>
              Wzorce pomagają AI rozpoznawać intencje i generować odpowiedzi.
            </DialogDescription>
          </DialogHeader>
          
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="intent_key">Klucz intencji *</Label>
                <Input
                  id="intent_key"
                  value={formData.intent_key}
                  onChange={(e) => setFormData({ ...formData, intent_key: e.target.value })}
                  placeholder="np. ask_zus_amount"
                  disabled={!!editingPattern}
                />
                <p className="text-xs text-muted-foreground">
                  Unikalny identyfikator (nie można zmienić po utworzeniu)
                </p>
              </div>
              
              <div className="space-y-2">
                <Label htmlFor="category">Kategoria</Label>
                <Select 
                  value={formData.category} 
                  onValueChange={(v) => setFormData({ ...formData, category: v as FAQCategory })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.entries(FAQ_CATEGORY_LABELS).map(([value, label]) => (
                      <SelectItem key={value} value={value}>{label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            
            <div className="space-y-2">
              <Label htmlFor="display_name">Nazwa wyświetlana *</Label>
              <Input
                id="display_name"
                value={formData.display_name}
                onChange={(e) => setFormData({ ...formData, display_name: e.target.value })}
                placeholder="np. Pytanie o kwotę ZUS"
              />
            </div>
            
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label>Przykładowe pytania</Label>
                <Button type="button" variant="outline" size="sm" onClick={addSampleQuestion}>
                  <Plus className="h-3 w-3 mr-1" />
                  Dodaj
                </Button>
              </div>
              <div className="space-y-2">
                {formData.sample_questions.map((q, index) => (
                  <div key={index} className="flex gap-2">
                    <Input
                      value={q}
                      onChange={(e) => updateSampleQuestion(index, e.target.value)}
                      placeholder={`Pytanie ${index + 1}...`}
                    />
                    {formData.sample_questions.length > 1 && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() => removeSampleQuestion(index)}
                        className="shrink-0"
                      >
                        <X className="h-4 w-4" />
                      </Button>
                    )}
                  </div>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">
                Przykłady pytań, które AI będzie rozpoznawać jako tę intencję
              </p>
            </div>
            
            <div className="space-y-2">
              <Label htmlFor="answer_template">Szablon odpowiedzi</Label>
              <Textarea
                id="answer_template"
                value={formData.answer_template}
                onChange={(e) => setFormData({ ...formData, answer_template: e.target.value })}
                placeholder="Szablon odpowiedzi AI... Możesz użyć placeholderów jak {{amount}}, {{date}}"
                className="min-h-[100px]"
              />
              <p className="text-xs text-muted-foreground">
                Pozostaw puste, jeśli odpowiedź wymaga zawsze indywidualnego podejścia
              </p>
            </div>
            
            <div className="flex items-center justify-between p-4 rounded-lg border">
              <div>
                <Label>Wymaga zatwierdzenia księgowej</Label>
                <p className="text-xs text-muted-foreground">
                  Czy AI może odpowiadać automatycznie, czy przekazać do księgowej
                </p>
              </div>
              <Switch
                checked={formData.requires_accountant_approval}
                onCheckedChange={(v) => setFormData({ ...formData, requires_accountant_approval: v })}
              />
            </div>
            
            <div className="flex items-center justify-between p-4 rounded-lg border">
              <div>
                <Label>Aktywny</Label>
                <p className="text-xs text-muted-foreground">
                  Czy wzorzec jest używany przez AI
                </p>
              </div>
              <Switch
                checked={formData.is_active}
                onCheckedChange={(v) => setFormData({ ...formData, is_active: v })}
              />
            </div>
          </div>
          
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsDialogOpen(false)}>
              Anuluj
            </Button>
            <Button onClick={handleSave} disabled={isSaving}>
              {isSaving && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              {editingPattern ? 'Zapisz zmiany' : 'Dodaj wzorzec'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      
      {/* Confirmation Dialog for delete */}
      <ConfirmationDialog
        open={confirmation.open}
        onOpenChange={(open) => !confirmation.loading && setConfirmation(prev => ({ ...prev, open }))}
        title={confirmation.title}
        description={confirmation.description}
        helperText={confirmation.helperText}
        confirmLabel={confirmation.confirmLabel}
        cancelLabel={confirmation.cancelLabel}
        variant={confirmation.variant}
        loading={confirmation.loading}
        onConfirm={confirmation.onConfirm}
        onCancel={() => setConfirmation(initialConfirmationState)}
      />
    </div>
  )
}
