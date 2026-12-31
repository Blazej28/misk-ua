'use client'

import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Search, SlidersHorizontal } from 'lucide-react'
import { SearchableSelect } from '@/components/ui/searchable-select'
import { sortByName } from '@/lib/search-text'
import { type SortKey, SORTS } from '@/components/client-documents/documents-model'
import type { ClientDocuments } from './use-client-documents'

export function DocumentsFilters({ a }: { a: ClientDocuments }) {
  const {
    searchQuery,
    setSearchQuery,
    filterStatus,
    setFilterStatus,
    filterCategory,
    setFilterCategory,
    filterSource,
    setFilterSource,
    filterDateFrom,
    setFilterDateFrom,
    filterDateTo,
    setFilterDateTo,
    projects,
    filterProject,
    setFilterProject,
    showFilters,
    setShowFilters,
    activeFilterCount,
    sortBy,
    setSortBy,
    allDocuments,
    statusLabel,
  } = a
  return (
    <Card>
      <CardContent className="pt-6">
        <div className="flex flex-col gap-4">
          <div className="flex flex-row gap-2 md:gap-4">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Szukaj dokumentów..."
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                className="pl-10"
              />
            </div>
            {/* Telefon: filtry schowane pod jednym przyciskiem */}
            <Button
              type="button"
              variant="outline"
              className="shrink-0 gap-1.5 md:hidden"
              onClick={() => setShowFilters(v => !v)}
              aria-expanded={showFilters}
            >
              <SlidersHorizontal className="h-4 w-4" />
              Filtry{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
            </Button>
          </div>

          {/* Active Filters */}
          <div
            className={`${showFilters ? 'grid' : 'hidden'} grid-cols-2 gap-2 md:flex md:flex-row md:flex-wrap md:gap-3 [&>*]:min-w-0`}
          >
            <select
              aria-label="Status"
              value={filterStatus}
              onChange={e => setFilterStatus(e.target.value)}
              className="px-3 py-2 rounded-md border bg-background text-sm"
            >
              <option value="">Wszystkie statusy</option>
              <option value="to_verify">Do weryfikacji</option>
              {/* Statusy, które mają dokumenty na liście (np. „Przyjęty”), plus wybrany filtr */}
              {Array.from(
                new Set([
                  ...allDocuments.map(d => d.status),
                  ...(filterStatus && filterStatus !== 'to_verify' ? [filterStatus] : []),
                ]),
              )
                .filter(s => !!s && s !== 'to_verify')
                .sort((a, b) => statusLabel(a).localeCompare(statusLabel(b), 'pl'))
                .map(s => (
                  <option key={s} value={s}>
                    {statusLabel(s)}
                  </option>
                ))}
            </select>

            <select
              aria-label="Kategoria"
              value={filterCategory}
              onChange={e => setFilterCategory(e.target.value)}
              className="px-3 py-2 rounded-md border bg-background text-sm"
            >
              <option value="">Wszystkie kategorie</option>
              <option value="invoice">Faktura</option>
              <option value="receipt">Paragon</option>
              <option value="contract">Umowa</option>
              <option value="policy">Polisa</option>
              <option value="note">Notatka</option>
              <option value="bank_statement">Wyciąg bankowy</option>
              <option value="other">Inne</option>
            </select>

            <select
              aria-label="Źródło"
              value={filterSource}
              onChange={e => setFilterSource(e.target.value)}
              className="px-3 py-2 rounded-md border bg-background text-sm"
            >
              <option value="">Wszystkie źródła</option>
              <option value="whatsapp">WhatsApp</option>
              <option value="upload">Dodane ręcznie</option>
              <option value="bank">Wyciągi z banku</option>
            </select>

            <select
              value={sortBy}
              onChange={e => setSortBy(e.target.value as SortKey)}
              className="px-3 py-2 rounded-md border bg-background text-sm"
              aria-label="Sortowanie"
            >
              {SORTS.map(o => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>

            {projects.length > 0 && (
              <SearchableSelect
                aria-label="Filtr projektu"
                value={filterProject}
                onChange={v => setFilterProject(v)}
                placeholder="Wszystkie projekty"
                searchPlaceholder="Szukaj projektu…"
                emptyText="Brak projektu o takiej nazwie"
                className="h-auto w-auto max-w-[16rem] px-3 py-2"
                options={[
                  { value: '', label: 'Wszystkie projekty', pinned: true },
                  { value: 'none', label: 'Bez projektu', pinned: true },
                  ...sortByName(projects).map(p => ({ value: p.id, label: p.name })),
                ]}
              />
            )}

            <input
              type="date"
              value={filterDateFrom}
              onChange={e => setFilterDateFrom(e.target.value)}
              className="px-3 py-2 rounded-md border bg-background text-sm"
              placeholder="Od"
            />

            <input
              type="date"
              value={filterDateTo}
              onChange={e => setFilterDateTo(e.target.value)}
              className="px-3 py-2 rounded-md border bg-background text-sm"
              placeholder="Do"
            />

            {(filterStatus || filterCategory || filterSource || filterProject || filterDateFrom || filterDateTo) && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setFilterStatus('')
                  setFilterCategory('')
                  setFilterSource('')
                  setFilterProject('')
                  setFilterDateFrom('')
                  setFilterDateTo('')
                }}
              >
                Wyczyść filtry
              </Button>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  )
}
