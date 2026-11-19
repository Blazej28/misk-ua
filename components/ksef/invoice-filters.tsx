'use client'

import { Search, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useState } from 'react'

interface InvoiceFiltersProps {
  onSearchChange: (value: string) => void
  onSubjectTypeChange: (value: string) => void
  onStatusChange: (value: string) => void
  onDateFromChange: (value: string) => void
  onDateToChange: (value: string) => void
  onReset: () => void
  hasActiveFilters: boolean
  /** Ukrywa wybór typu (lista ma stały typ, np. tylko zakupy) */
  hideSubjectType?: boolean
  /** Ukrywa pola Od/Do (gdy okres wybiera się wyborem miesiąca) */
  hideDates?: boolean
}

export function InvoiceFilters({
  onSearchChange,
  onSubjectTypeChange,
  onStatusChange,
  onDateFromChange,
  onDateToChange,
  onReset,
  hasActiveFilters,
  hideSubjectType,
  hideDates,
}: InvoiceFiltersProps) {
  const [search, setSearch] = useState('')
  const [subjectType, setSubjectType] = useState('')
  const [status, setStatus] = useState('')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')

  const handleSearchChange = (value: string) => {
    setSearch(value)
    onSearchChange(value)
  }

  const handleSubjectTypeChange = (value: string) => {
    setSubjectType(value === 'all' ? '' : value)
    onSubjectTypeChange(value === 'all' ? '' : value)
  }

  const handleStatusChange = (value: string) => {
    setStatus(value === 'all' ? '' : value)
    onStatusChange(value === 'all' ? '' : value)
  }

  const handleDateFromChange = (value: string) => {
    setDateFrom(value)
    onDateFromChange(value)
  }

  const handleDateToChange = (value: string) => {
    setDateTo(value)
    onDateToChange(value)
  }

  const handleReset = () => {
    setSearch('')
    setSubjectType('')
    setStatus('')
    setDateFrom('')
    setDateTo('')
    onReset()
  }

  return (
    <div className="space-y-4 rounded-lg border border-border bg-background/50 p-4">
      <div className="flex flex-col gap-4 md:flex-row md:items-end md:gap-3">
        {/* Search */}
        <div className="flex-1">
          <label className="text-sm font-medium">Szukaj</label>
          <div className="relative mt-1">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Numer faktury, NIP, nazwa..."
              className="pl-10"
              value={search}
              onChange={(e) => handleSearchChange(e.target.value)}
            />
          </div>
        </div>

        {/* Subject Type */}
        <div className={hideSubjectType ? 'hidden' : 'flex-1'}>
          <label className="text-sm font-medium">Typ</label>
          <Select value={subjectType} onValueChange={handleSubjectTypeChange}>
            <SelectTrigger className="mt-1">
              <SelectValue placeholder="Wszystkie" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Wszystkie</SelectItem>
              <SelectItem value="Subject1">Sprzedaż</SelectItem>
              <SelectItem value="Subject2">Zakupy</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {/* Status */}
        <div className="flex-1">
          <label className="text-sm font-medium">Status</label>
          <Select value={status} onValueChange={handleStatusChange}>
            <SelectTrigger className="mt-1">
              <SelectValue placeholder="Wszystkie" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Wszystkie</SelectItem>
              <SelectItem value="imported">Zaimportowane</SelectItem>
              <SelectItem value="processed">Przetworzony</SelectItem>
              <SelectItem value="exported">Wyeksportowane</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {/* Date From */}
        <div className={hideDates ? 'hidden' : 'flex-1'}>
          <label className="text-sm font-medium">Od</label>
          <Input
            type="date"
            className="mt-1"
            value={dateFrom}
            onChange={(e) => handleDateFromChange(e.target.value)}
          />
        </div>

        {/* Date To */}
        <div className={hideDates ? 'hidden' : 'flex-1'}>
          <label className="text-sm font-medium">Do</label>
          <Input
            type="date"
            className="mt-1"
            value={dateTo}
            onChange={(e) => handleDateToChange(e.target.value)}
          />
        </div>

        {/* Reset Button */}
        {hasActiveFilters && (
          <Button
            variant="outline"
            size="icon"
            onClick={handleReset}
            title="Wyczyść filtry"
          >
            <X className="h-4 w-4" />
          </Button>
        )}
      </div>
    </div>
  )
}
