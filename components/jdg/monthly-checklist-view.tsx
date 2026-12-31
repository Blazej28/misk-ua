'use client'

import { APP_LOCALE } from '@/lib/country'
import { useState, useEffect, useMemo } from 'react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Textarea } from '@/components/ui/textarea'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import {
  Loader2,
  Check,
  X,
  Clock,
  AlertTriangle,
  FileCheck,
  ChevronDown,
  ChevronRight,
  Plus,
  Trash2,
  RefreshCw,
  CheckCircle2,
  Circle,
  HelpCircle,
  Ban,
} from 'lucide-react'
import { toast } from 'sonner'
import type {
  MonthlyChecklist,
  ChecklistItem,
  JDGMonthStatus,
  ChecklistItemStatus,
  ChecklistCategory,
} from '@/lib/types'
import { JDG_MONTH_STATUS_LABELS, CHECKLIST_ITEM_STATUS_LABELS, CHECKLIST_CATEGORY_LABELS } from '@/lib/types'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

interface MonthlyChecklistViewProps {
  companyId: string
  companyName: string
  month: string // Format: YYYY-MM
  isAccountant?: boolean // czy widok księgowej
  userId?: string // ID zalogowanego użytkownika
  onStatusChange?: (status: JDGMonthStatus) => void
}

// Mapowanie statusów na kolory
const STATUS_COLORS: Record<JDGMonthStatus, string> = {
  dokumenty_niekompletne: 'bg-amber-500/20 text-amber-400 border-amber-500/30',
  oczekuje_na_klienta: 'bg-blue-500/20 text-blue-400 border-blue-500/30',
  dokumenty_przyjete: 'bg-cyan-500/20 text-cyan-400 border-cyan-500/30',
  gotowe_do_ksiegowania: 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30',
  w_trakcie_ksiegowania: 'bg-purple-500/20 text-purple-400 border-purple-500/30',
  rozliczenie_gotowe: 'bg-green-500/20 text-green-400 border-green-500/30',
  podatki_do_zaplaty: 'bg-red-500/20 text-red-400 border-red-500/30',
  miesiac_zamkniety: 'bg-zinc-500/20 text-zinc-400 border-zinc-500/30',
}

const ITEM_STATUS_ICONS: Record<ChecklistItemStatus, React.ReactNode> = {
  expected: <Circle className="h-4 w-4 text-zinc-400" />,
  added: <CheckCircle2 className="h-4 w-4 text-emerald-400" />,
  missing: <X className="h-4 w-4 text-red-400" />,
  not_applicable: <Ban className="h-4 w-4 text-zinc-400" />,
  to_clarify: <HelpCircle className="h-4 w-4 text-amber-400" />,
  approved: <Check className="h-4 w-4 text-green-400" />,
}

export function MonthlyChecklistView({
  companyId,
  companyName,
  month,
  isAccountant = false,
  userId,
  onStatusChange,
}: MonthlyChecklistViewProps) {
  const [isLoading, setIsLoading] = useState(true)
  const [isSaving, setIsSaving] = useState(false)
  const [checklist, setChecklist] = useState<MonthlyChecklist | null>(null)
  const [items, setItems] = useState<ChecklistItem[]>([])
  const [expandedCategories, setExpandedCategories] = useState<Set<string>>(new Set())

  // Dialog do dodawania pozycji
  const [isAddDialogOpen, setIsAddDialogOpen] = useState(false)
  const [newItem, setNewItem] = useState({ category: 'other' as ChecklistCategory, name: '', notes: '' })

  // Pobierz checklistę
  const fetchChecklist = async () => {
    setIsLoading(true)
    try {
      const res = await fetch(`/api/jdg?action=get-monthly-checklist&companyId=${companyId}&month=${month}`)
      const data = await res.json()

      if (data.success) {
        setChecklist(data.checklist)
        setItems(data.items || [])

        // Rozwiń wszystkie kategorie domyślnie
        const categories = new Set<string>(data.items?.map((i: ChecklistItem) => i.category) || [])
        setExpandedCategories(categories)
      }
    } catch (error) {
      console.error('Error fetching checklist:', error)
      toast.error('Błąd pobierania checklisty')
    } finally {
      setIsLoading(false)
    }
  }

  useEffect(() => {
    fetchChecklist()
  }, [companyId, month])

  // Grupuj pozycje po kategorii
  const itemsByCategory = useMemo(() => {
    const grouped: Record<string, ChecklistItem[]> = {}
    items.forEach(item => {
      if (!grouped[item.category]) {
        grouped[item.category] = []
      }
      grouped[item.category].push(item)
    })
    return grouped
  }, [items])

  // Statystyki
  const stats = useMemo(() => {
    const total = items.length
    const completed = items.filter(i => i.status === 'added' || i.status === 'approved').length
    const missing = items.filter(i => i.status === 'missing').length
    const toClarify = items.filter(i => i.status === 'to_clarify').length
    return { total, completed, missing, toClarify }
  }, [items])

  // Zmień status miesiąca
  const handleChangeMonthStatus = async (newStatus: JDGMonthStatus) => {
    if (!checklist) return

    setIsSaving(true)
    try {
      const res = await fetch('/api/jdg', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'update-month-status',
          checklistId: checklist.id,
          status: newStatus,
        }),
      })

      const data = await res.json()

      if (data.success) {
        setChecklist({ ...checklist, month_status: newStatus })
        toast.success('Status miesiąca został zmieniony')
        onStatusChange?.(newStatus)
      } else {
        toast.error(data.error || 'Błąd zmiany statusu')
      }
    } catch (error) {
      toast.error('Błąd zmiany statusu')
    } finally {
      setIsSaving(false)
    }
  }

  // Klient potwierdza "To już wszystkie dokumenty"
  const handleConfirmComplete = async () => {
    if (!checklist || !confirm('Czy na pewno chcesz potwierdzić, że to już wszystkie dokumenty za ten miesiąc?')) return

    setIsSaving(true)
    try {
      const res = await fetch('/api/jdg', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'confirm-documents-complete',
          companyId,
          month,
          userId,
        }),
      })

      const data = await res.json()

      if (data.success) {
        setChecklist(data.checklist)
        toast.success('Dokumenty zostały potwierdzone jako kompletne')
      } else {
        toast.error(data.error || 'Błąd potwierdzania')
      }
    } catch (error) {
      toast.error('Błąd potwierdzania')
    } finally {
      setIsSaving(false)
    }
  }

  // Zmień status pozycji checklisty
  const handleChangeItemStatus = async (itemId: string, newStatus: ChecklistItemStatus) => {
    setIsSaving(true)
    try {
      const res = await fetch('/api/jdg', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'update-checklist-item',
          itemId,
          status: newStatus,
        }),
      })

      const data = await res.json()

      if (data.success) {
        setItems(items.map(i => (i.id === itemId ? { ...i, status: newStatus } : i)))
        toast.success('Status pozycji został zmieniony')
      } else {
        toast.error(data.error || 'Błąd zmiany statusu')
      }
    } catch (error) {
      toast.error('Błąd zmiany statusu')
    } finally {
      setIsSaving(false)
    }
  }

  // Dodaj nową pozycję
  const handleAddItem = async () => {
    if (!checklist || !newItem.name.trim()) return

    setIsSaving(true)
    try {
      const res = await fetch('/api/jdg', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'add-checklist-item',
          checklistId: checklist.id,
          category: newItem.category,
          name: newItem.name,
          notes: newItem.notes || null,
        }),
      })

      const data = await res.json()

      if (data.success) {
        setItems([...items, data.item])
        setIsAddDialogOpen(false)
        setNewItem({ category: 'other', name: '', notes: '' })
        toast.success('Pozycja została dodana')
      } else {
        toast.error(data.error || 'Błąd dodawania pozycji')
      }
    } catch (error) {
      toast.error('Błąd dodawania pozycji')
    } finally {
      setIsSaving(false)
    }
  }

  // Usuń pozycję
  const handleDeleteItem = async (itemId: string) => {
    if (!confirm('Czy na pewno chcesz usunąć tę pozycję?')) return

    setIsSaving(true)
    try {
      const res = await fetch('/api/jdg', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'delete-checklist-item',
          itemId,
        }),
      })

      const data = await res.json()

      if (data.success) {
        setItems(items.filter(i => i.id !== itemId))
        toast.success('Pozycja została usunięta')
      } else {
        toast.error(data.error || 'Błąd usuwania pozycji')
      }
    } catch (error) {
      toast.error('Błąd usuwania pozycji')
    } finally {
      setIsSaving(false)
    }
  }

  // Regeneruj checklistę
  const handleRegenerate = async () => {
    if (
      !checklist ||
      !confirm('Czy na pewno chcesz zregenerować checklistę? Auto-generowane pozycje zostaną odświeżone.')
    )
      return

    setIsSaving(true)
    try {
      const res = await fetch('/api/jdg', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'regenerate-checklist',
          checklistId: checklist.id,
          companyId,
        }),
      })

      const data = await res.json()

      if (data.success) {
        setItems(data.items || [])
        toast.success('Checklista została zregenerowana')
      } else {
        toast.error(data.error || 'Błąd regeneracji')
      }
    } catch (error) {
      toast.error('Błąd regeneracji')
    } finally {
      setIsSaving(false)
    }
  }

  // Toggle kategoria
  const toggleCategory = (category: string) => {
    const newExpanded = new Set(expandedCategories)
    if (newExpanded.has(category)) {
      newExpanded.delete(category)
    } else {
      newExpanded.add(category)
    }
    setExpandedCategories(newExpanded)
  }

  // Formatuj miesiąc
  const formatMonth = (m: string) => {
    const [year, monthNum] = m.split('-')
    const monthNames = [
      'Styczeń',
      'Luty',
      'Marzec',
      'Kwiecień',
      'Maj',
      'Czerwiec',
      'Lipiec',
      'Sierpień',
      'Wrzesień',
      'Październik',
      'Listopad',
      'Grudzień',
    ]
    return `${monthNames[parseInt(monthNum) - 1]} ${year}`
  }

  if (isLoading) {
    return (
      <Card className="bg-zinc-900 border-zinc-800">
        <CardContent className="flex items-center justify-center py-8">
          <Loader2 className="h-6 w-6 animate-spin text-zinc-400" />
        </CardContent>
      </Card>
    )
  }

  return (
    <>
      <Card className="bg-zinc-900 border-zinc-800">
        <CardHeader>
          <div className="flex items-center justify-between flex-wrap gap-4">
            <div>
              <CardTitle className="text-white flex items-center gap-2">
                <FileCheck className="h-5 w-5 text-emerald-400" />
                Checklista: {formatMonth(month)}
              </CardTitle>
              <CardDescription className="text-zinc-400">{companyName}</CardDescription>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              {/* Status miesiąca */}
              {isAccountant ? (
                <Select
                  value={checklist?.month_status}
                  onValueChange={v => handleChangeMonthStatus(v as JDGMonthStatus)}
                  disabled={isSaving}
                >
                  <SelectTrigger className="w-[220px] bg-zinc-800 border-zinc-700 text-white">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="bg-zinc-900 border-zinc-700">
                    {Object.entries(JDG_MONTH_STATUS_LABELS).map(([value, label]) => (
                      <SelectItem key={value} value={value} className="text-white hover:bg-zinc-800">
                        {label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <Badge className={STATUS_COLORS[checklist?.month_status || 'dokumenty_niekompletne']}>
                  {JDG_MONTH_STATUS_LABELS[checklist?.month_status || 'dokumenty_niekompletne']}
                </Badge>
              )}

              {/* Akcje księgowej */}
              {isAccountant && (
                <>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleRegenerate}
                    disabled={isSaving}
                    className="border-zinc-700 text-zinc-300 hover:bg-zinc-800"
                  >
                    <RefreshCw className="h-4 w-4 mr-1" />
                    Regeneruj
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setIsAddDialogOpen(true)}
                    className="border-zinc-700 text-zinc-300 hover:bg-zinc-800"
                  >
                    <Plus className="h-4 w-4 mr-1" />
                    Dodaj pozycję
                  </Button>
                </>
              )}
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-4">
          {/* Statystyki */}
          <div className="grid grid-cols-4 gap-3">
            <div className="p-3 rounded-lg bg-zinc-800 border border-zinc-700 text-center">
              <p className="text-2xl font-bold text-white">{stats.total}</p>
              <p className="text-xs text-zinc-400">Razem</p>
            </div>
            <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-center">
              <p className="text-2xl font-bold text-emerald-400">{stats.completed}</p>
              <p className="text-xs text-zinc-400">Kompletne</p>
            </div>
            <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-center">
              <p className="text-2xl font-bold text-red-400">{stats.missing}</p>
              <p className="text-xs text-zinc-400">Brakujące</p>
            </div>
            <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/30 text-center">
              <p className="text-2xl font-bold text-amber-400">{stats.toClarify}</p>
              <p className="text-xs text-zinc-400">Do wyjaśnienia</p>
            </div>
          </div>

          {/* Przycisk klienta "To już wszystkie dokumenty" */}
          {!isAccountant && !checklist?.client_confirmed_complete && (
            <div className="p-4 rounded-lg border border-emerald-500/30 bg-emerald-500/10">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <h4 className="font-medium text-emerald-400">Czy to już wszystkie dokumenty?</h4>
                  <p className="text-sm text-zinc-400">
                    Kliknij, aby potwierdzić, że wszystkie dokumenty są już dostarczone za {formatMonth(month)}.
                  </p>
                </div>
                <Button
                  onClick={handleConfirmComplete}
                  disabled={isSaving}
                  className="bg-emerald-700 hover:bg-emerald-800 text-white whitespace-nowrap"
                >
                  {isSaving ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Check className="h-4 w-4 mr-2" />}
                  To wszystko!
                </Button>
              </div>
            </div>
          )}

          {checklist?.client_confirmed_complete && (
            <div className="p-3 rounded-lg border border-emerald-500/30 bg-emerald-500/10 flex items-center gap-2">
              <CheckCircle2 className="h-5 w-5 text-emerald-400" />
              <span className="text-sm text-emerald-400">
                Klient potwierdził kompletność dokumentów
                {checklist.client_confirmed_at &&
                  ` (${new Date(checklist.client_confirmed_at).toLocaleDateString(APP_LOCALE)})`}
              </span>
            </div>
          )}

          {/* Lista pozycji po kategorii */}
          <div className="space-y-2">
            {Object.entries(itemsByCategory).map(([category, categoryItems]) => (
              <div key={category} className="rounded-lg border border-zinc-700 overflow-hidden">
                <button
                  onClick={() => toggleCategory(category)}
                  className="w-full flex items-center justify-between p-3 bg-zinc-800 hover:bg-zinc-750 transition-colors"
                >
                  <div className="flex items-center gap-2">
                    {expandedCategories.has(category) ? (
                      <ChevronDown className="h-4 w-4 text-zinc-400" />
                    ) : (
                      <ChevronRight className="h-4 w-4 text-zinc-400" />
                    )}
                    <span className="font-medium text-white">
                      {CHECKLIST_CATEGORY_LABELS[category as ChecklistCategory] || category}
                    </span>
                    <Badge variant="outline" className="border-zinc-600 text-zinc-400">
                      {categoryItems.filter(i => i.status === 'added' || i.status === 'approved').length}/
                      {categoryItems.length}
                    </Badge>
                  </div>
                </button>

                {expandedCategories.has(category) && (
                  <div className="divide-y divide-zinc-700/50">
                    {categoryItems.map(item => (
                      <div
                        key={item.id}
                        className="flex items-center justify-between p-3 bg-zinc-900 hover:bg-zinc-850 transition-colors"
                      >
                        <div className="flex items-center gap-3">
                          {ITEM_STATUS_ICONS[item.status]}
                          <div>
                            <p className="text-sm text-white">{item.name}</p>
                            {item.notes && <p className="text-xs text-zinc-400">{item.notes}</p>}
                            {item.auto_generated && (
                              <Badge variant="outline" className="text-[10px] border-zinc-700 text-zinc-400 mt-1">
                                Auto
                              </Badge>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          {isAccountant && (
                            <>
                              <Select
                                value={item.status}
                                onValueChange={v => handleChangeItemStatus(item.id, v as ChecklistItemStatus)}
                                disabled={isSaving}
                              >
                                <SelectTrigger className="w-[140px] h-8 text-xs bg-zinc-800 border-zinc-700 text-white">
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent className="bg-zinc-900 border-zinc-700">
                                  {Object.entries(CHECKLIST_ITEM_STATUS_LABELS).map(([value, label]) => (
                                    <SelectItem
                                      key={value}
                                      value={value}
                                      className="text-white hover:bg-zinc-800 text-xs"
                                    >
                                      {label}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>

                              {!item.auto_generated && (
                                <Button
                                  aria-label="Usuń"
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => handleDeleteItem(item.id)}
                                  disabled={isSaving}
                                  className="text-red-400 hover:text-red-300 hover:bg-red-500/20 h-8 w-8 p-0"
                                >
                                  <Trash2 className="h-4 w-4" />
                                </Button>
                              )}
                            </>
                          )}

                          {!isAccountant && (
                            <Badge
                              className={
                                item.status === 'added' || item.status === 'approved'
                                  ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30'
                                  : item.status === 'missing'
                                    ? 'bg-red-500/20 text-red-400 border-red-500/30'
                                    : item.status === 'to_clarify'
                                      ? 'bg-amber-500/20 text-amber-400 border-amber-500/30'
                                      : 'bg-zinc-500/20 text-zinc-400 border-zinc-500/30'
                              }
                            >
                              {CHECKLIST_ITEM_STATUS_LABELS[item.status]}
                            </Badge>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}

            {items.length === 0 && (
              <div className="p-8 text-center text-zinc-400">
                Brak pozycji na checkliście. Uzupełnij profil księgowy, aby wygenerować pozycje automatycznie.
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Dialog dodawania pozycji */}
      <Dialog open={isAddDialogOpen} onOpenChange={setIsAddDialogOpen}>
        <DialogContent className="bg-zinc-900 border-zinc-700 text-white">
          <DialogHeader>
            <DialogTitle className="text-white">Dodaj pozycję do checklisty</DialogTitle>
            <DialogDescription className="text-zinc-400">
              Dodaj nową pozycję, która będzie wymagana w tym miesiącu.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="space-y-2">
              <Label className="text-zinc-300">Kategoria</Label>
              <Select
                value={newItem.category}
                onValueChange={v => setNewItem({ ...newItem, category: v as ChecklistCategory })}
              >
                <SelectTrigger aria-label="Kategoria" className="bg-zinc-800 border-zinc-700 text-white">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="bg-zinc-900 border-zinc-700">
                  {Object.entries(CHECKLIST_CATEGORY_LABELS).map(([value, label]) => (
                    <SelectItem key={value} value={value} className="text-white hover:bg-zinc-800">
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label className="text-zinc-300">Nazwa pozycji *</Label>
              <Input
                aria-label="Nazwa pozycji"
                value={newItem.name}
                onChange={e => setNewItem({ ...newItem, name: e.target.value })}
                placeholder="np. Faktura za hosting"
                className="bg-zinc-800 border-zinc-700 text-white"
              />
            </div>

            <div className="space-y-2">
              <Label className="text-zinc-300">Notatki (opcjonalnie)</Label>
              <Textarea
                aria-label="Notatki (opcjonalnie)"
                value={newItem.notes}
                onChange={e => setNewItem({ ...newItem, notes: e.target.value })}
                placeholder="Dodatkowe informacje..."
                className="bg-zinc-800 border-zinc-700 text-white"
              />
            </div>
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setIsAddDialogOpen(false)}
              className="border-zinc-700 bg-zinc-800 text-zinc-300 hover:bg-zinc-700"
            >
              Anuluj
            </Button>
            <Button
              onClick={handleAddItem}
              disabled={isSaving || !newItem.name.trim()}
              className="bg-emerald-700 hover:bg-emerald-800 text-white"
            >
              {isSaving && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              Dodaj
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
