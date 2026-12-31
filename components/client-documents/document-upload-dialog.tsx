'use client'

import { ModuleOnly } from '@/components/modules/module-only'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { FileText, Upload, Loader2 } from 'lucide-react'
import { Textarea } from '@/components/ui/textarea'
import { ProjectSelect } from '@/components/invoicing/project-select'
import type { ClientDocuments } from './use-client-documents'

export function DocumentUploadDialog({ a }: { a: ClientDocuments }) {
  const {
    showUploadModal,
    setShowUploadModal,
    uploadedFiles,
    uploading,
    projects,
    canFleet,
    docKinds,
    docKind,
    setDocKind,
    manualKind,
    setManualKind,
    meta,
    setMetaField,
    createProject,
    handleFileSelect,
    uploadDrop,
    resetUpload,
    isNote,
    multiFile,
    isStatement,
    isCash,
    canSubmit,
    handleUpload,
  } = a
  return (
    <Dialog
      open={showUploadModal}
      onOpenChange={open => (open ? setShowUploadModal(true) : !uploading && resetUpload())}
    >
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Dodaj dokument</DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          {manualKind ? (
            <div className="space-y-1.5">
              <label className="text-sm font-medium" htmlFor="docKind">
                Rodzaj dokumentu
              </label>
              <select
                id="docKind"
                value={docKind}
                onChange={e => setDocKind(e.target.value)}
                className="h-9 w-full rounded-md border bg-background px-2 text-sm"
              >
                {docKinds.map(k => (
                  <option key={k.value} value={k.value}>
                    {k.label}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              Wrzuć dowolny dokument – AI rozpozna, co to jest (faktura kosztowa lub sprzedaży, paragon, polisa, umowa,
              inny) i odczyta dane.{' '}
              <button
                type="button"
                className="text-primary underline underline-offset-2"
                onClick={() => setManualKind(true)}
              >
                Wybierz rodzaj ręcznie
              </button>
            </p>
          )}

          {/* File Input */}
          <div
            className={`border-2 border-dashed rounded-lg p-6 text-center cursor-pointer transition ${uploadDrop.dragging ? 'border-primary bg-primary/5' : 'border-muted-foreground/25 hover:border-muted-foreground/50'}`}
            onClick={() => document.getElementById('fileInput')?.click()}
            {...uploadDrop.bind}
          >
            <Upload className="h-8 w-8 mx-auto mb-2 text-muted-foreground" />
            <p className="font-medium">
              {uploadDrop.dragging
                ? 'Upuść plik tutaj'
                : isNote
                  ? 'Załącz plik (opcjonalnie)'
                  : 'Kliknij albo przeciągnij tutaj pliki'}
            </p>
            <p className="text-sm text-muted-foreground">
              {isNote
                ? 'Notatkę możesz zapisać bez pliku'
                : 'PDF, zdjęcie, Word, Excel albo CSV (do 50 MB). ZIP z fakturami z innego programu otworzymy w imporcie historii.'}
            </p>
            <input
              id="fileInput"
              type="file"
              multiple={!isNote}
              hidden
              onChange={e => handleFileSelect(e.target.files)}
              accept="image/*,.pdf,.doc,.docx,.xls,.xlsx,.csv,.txt,.sta,.mt940,.940,.xml,.exp,.zip,.dat"
            />
          </div>

          {/* Selected Files */}
          {uploadedFiles.length > 0 && (
            <div className="space-y-1">
              {uploadedFiles.map(file => (
                <div key={file.name} className="text-sm text-muted-foreground flex items-center gap-2">
                  <FileText className="h-4 w-4 shrink-0" />
                  <span className="truncate">{file.name}</span>
                </div>
              ))}
            </div>
          )}

          {isStatement ? (
            <p className="rounded-md border p-3 text-sm text-muted-foreground">
              MT940, camt.053 (XML), CSV albo PDF z banku. Operacje trafią do Wyciągów bankowych i zostaną dopasowane do
              faktur. PDF pokażemy najpierw do sprawdzenia, a operacji, które już są, nie zapiszemy drugi raz.
            </p>
          ) : (
            <div className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                {multiFile && (
                  <p className="rounded-md bg-muted/50 p-2 text-xs text-muted-foreground sm:col-span-2">
                    Wybrano {uploadedFiles.length} pliki: nazwę, kwotę, datę i kontrahenta odczytamy osobno z każdego
                    pliku.
                  </p>
                )}
                {!multiFile && (
                  <div className="space-y-1 sm:col-span-2">
                    <label className="text-xs text-muted-foreground">
                      {isNote ? 'Tytuł notatki' : 'Nazwa (opcjonalnie, domyślnie nazwa pliku)'}
                    </label>
                    <Input value={meta.name} maxLength={200} onChange={e => setMetaField('name', e.target.value)} />
                  </div>
                )}
                {isCash && (
                  <p className="rounded-md bg-muted/50 p-2 text-xs text-muted-foreground sm:col-span-2">
                    Zdjęcie albo PDF raportu miesięcznego z kasy, raportów dobowych (może być kilka na jednym zdjęciu
                    albo kilka plików) lub zestawienia paragonów z programu kasowego. Odczytamy okres, liczbę paragonów
                    i sprzedaż netto, VAT i brutto w każdej stawce. Wynik trafi do sprzedaży za ten miesiąc i zobaczy go
                    księgowa.
                  </p>
                )}
                {!isNote && !isCash && !multiFile && (
                  <>
                    <div className="space-y-1">
                      <label className="text-xs text-muted-foreground">Kwota brutto</label>
                      <Input
                        inputMode="decimal"
                        placeholder="np. 123,45"
                        value={meta.amount}
                        onChange={e => setMetaField('amount', e.target.value)}
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs text-muted-foreground">Data dokumentu</label>
                      <Input type="date" value={meta.docDate} onChange={e => setMetaField('docDate', e.target.value)} />
                    </div>
                    <div className="space-y-1 sm:col-span-2">
                      <label className="text-xs text-muted-foreground">
                        {docKind === 'policy' ? 'Ubezpieczyciel / kontrahent' : 'Kontrahent'}
                      </label>
                      <Input
                        value={meta.counterparty}
                        maxLength={300}
                        onChange={e => setMetaField('counterparty', e.target.value)}
                      />
                    </div>
                  </>
                )}
                <ModuleOnly module="projects">
                  <div className="space-y-1 sm:col-span-2">
                    <label className="text-xs text-muted-foreground">Projekt</label>
                    <ProjectSelect
                      projects={projects}
                      value={meta.projectId}
                      onChange={id => setMetaField('projectId', id)}
                      onCreate={async name => {
                        const p = await createProject(name)
                        setMetaField('projectId', p.id)
                      }}
                    />
                  </div>
                </ModuleOnly>
                <div className="space-y-1 sm:col-span-2">
                  <label className="text-xs text-muted-foreground">
                    {isNote ? 'Treść notatki' : 'Opis (opcjonalnie)'}
                  </label>
                  <Textarea
                    rows={isNote ? 5 : 2}
                    maxLength={5000}
                    value={meta.description}
                    onChange={e => setMetaField('description', e.target.value)}
                  />
                </div>
              </div>

              {docKind === 'policy' && (
                <div className="space-y-3 rounded-md border p-3">
                  {canFleet ? (
                    <>
                      <label className="flex items-center gap-2 text-sm font-medium">
                        <input
                          type="checkbox"
                          className="h-4 w-4"
                          checked={meta.addToPolicies}
                          onChange={e => setMetaField('addToPolicies', e.target.checked)}
                        />
                        Dodaj też do „Moje polisy”
                      </label>
                      {meta.addToPolicies && multiFile && (
                        <p className="text-xs text-muted-foreground">
                          Numer, ubezpieczyciela, okres i składkę odczytamy z każdego pliku. Kontynuację (ten sam numer)
                          i aneks dopiszemy do istniejącej polisy zamiast tworzyć nową.
                        </p>
                      )}
                      {meta.addToPolicies && !multiFile && (
                        <div className="grid gap-3 sm:grid-cols-2">
                          <Input
                            placeholder="Numer polisy (z pliku)"
                            value={meta.policyNumber}
                            maxLength={100}
                            onChange={e => setMetaField('policyNumber', e.target.value)}
                          />
                          <Input
                            placeholder="Ubezpieczyciel (z pliku)"
                            value={meta.insurerName}
                            maxLength={200}
                            onChange={e => setMetaField('insurerName', e.target.value)}
                          />
                          <div className="space-y-1">
                            <label className="text-xs text-muted-foreground">Ochrona od</label>
                            <Input
                              type="date"
                              value={meta.policyStart}
                              onChange={e => setMetaField('policyStart', e.target.value)}
                            />
                          </div>
                          <div className="space-y-1">
                            <label className="text-xs text-muted-foreground">Ochrona do</label>
                            <Input
                              type="date"
                              value={meta.policyEnd}
                              onChange={e => setMetaField('policyEnd', e.target.value)}
                            />
                          </div>
                          <p className="text-xs text-muted-foreground sm:col-span-2">
                            Puste pola odczytamy z pliku (numer, ubezpieczyciel, okres, składka, rodzaj). Kontynuację z
                            tym samym numerem i aneks dopiszemy do istniejącej polisy zamiast tworzyć nową.
                          </p>
                        </div>
                      )}
                    </>
                  ) : (
                    <p className="text-sm text-muted-foreground">
                      Polisa zapisze się w dokumentach. Do „Moje polisy” może ją dodać osoba z dostępem do polis,
                      pojazdów i leasingów.
                    </p>
                  )}
                </div>
              )}

              <p className="text-xs text-muted-foreground">
                Płatność z wyciągu podepniesz po zapisaniu: menu ⋯ przy dokumencie, „Projekt i płatność”.
              </p>
            </div>
          )}

          {/* Actions */}
          <div className="flex gap-2">
            <Button className="flex-1" onClick={handleUpload} disabled={!canSubmit || uploading}>
              {uploading ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  Wysyłanie...
                </>
              ) : isNote ? (
                'Zapisz notatkę'
              ) : (
                'Wyślij dokumenty'
              )}
            </Button>
            <Button variant="outline" className="flex-1" onClick={resetUpload} disabled={uploading}>
              Anuluj
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
