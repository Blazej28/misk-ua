'use client'

import { Button } from '@/components/ui/button'
import { Upload, Building2, Loader2, AlertTriangle } from 'lucide-react'
import { StampPdfDialog } from '@/components/stamps/stamp-pdf-dialog'
import { AddToWorkerDialog } from '@/components/documents/add-to-worker-dialog'
import { TW } from '@/lib/hr/documents/to-worker-texts'
import { DocumentLinksDialog } from '@/components/documents/document-links-dialog'
import { PdfPreviewDialog } from '@/components/bank/statement-import'
import { DeleteImportDialog } from '@/components/bank/delete-import-dialog'
import { toast } from 'sonner'
import { EmailInboxCard } from '@/components/invoicing/email-inbox-card'
import { CashierCard } from '@/components/invoicing/cashier-card'
import { CM_T } from '@/lib/documents/company-move-texts'
import { MoveToProtocolsDialog } from '@/components/documents/protocol-actions'
import { DocumentsPageTabs } from '@/components/nav/page-tabs'
import { DocumentNextActions } from '@/components/documents/document-next-actions'
import { DocumentFolderDialog, ManageFoldersDialog } from '@/components/documents/document-folders'
import { DocumentsFilters } from '@/components/client-documents/documents-filters'
import { DocumentsTable } from '@/components/client-documents/documents-table'
import { DocumentPreviewDialog } from '@/components/client-documents/document-preview-dialog'
import { DocumentRetypeDialog } from '@/components/client-documents/document-retype-dialog'
import { DocumentUploadDialog } from '@/components/client-documents/document-upload-dialog'
import { useClientDocuments } from '@/components/client-documents/use-client-documents'

export default function ClientDocumentsPage() {
  const a = useClientDocuments()
  const {
    activeCompany,
    viewMode,
    router,
    openEmailId,
    previews,
    setPreviews,
    statementAccount,
    loading,
    setFilterStatus,
    setShowUploadModal,
    projects,
    canFinance,
    cashierPanel,
    linksDoc,
    setLinksDoc,
    folderDoc,
    setFolderDoc,
    stampSource,
    setStampSource,
    toWorker,
    setToWorker,
    manageFolders,
    setManageFolders,
    nextDoc,
    setNextDoc,
    docFolders,
    deleteImport,
    setDeleteImport,
    loadStatements,
    loadRecords,
    createProject,
    moveDoc,
    setMoveDoc,
    toVerifyCount,
    folderOf,
  } = a

  if (!activeCompany) {
    return (
      <div className="flex items-center justify-center h-[60vh]">
        <div className="text-center">
          <Building2 className="h-12 w-12 mx-auto text-muted-foreground mb-4" />
          <h2 className="text-xl font-semibold mb-2">Brak aktywnej firmy</h2>
          <p className="text-muted-foreground">Wybierz firmę z górnego paska</p>
        </div>
      </div>
    )
  }
  if (loading) {
    return (
      <div className="flex items-center justify-center h-[60vh]">
        <div className="text-center">
          <Loader2 className="h-12 w-12 mx-auto text-muted-foreground mb-4 animate-spin" />
          <h2 className="text-xl font-semibold mb-2">Ładowanie dokumentów...</h2>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <DocumentsPageTabs />
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">
            {viewMode === 'accountant' ? 'Dokumenty firmy' : 'Moje dokumenty'}
          </h1>
        </div>

        {/* Na telefonie dodawanie jest pod „+” w dolnym pasku */}
        <Button onClick={() => setShowUploadModal(true)} className="max-md:hidden" data-tour="add-document">
          <Upload className="h-4 w-4 mr-2" />
          Dodaj dokument
        </Button>
      </div>

      {cashierPanel && <CashierCard key={`k-${activeCompany.id}`} companyId={activeCompany.id} />}

      {viewMode !== 'accountant' && (
        <EmailInboxCard
          key={`e-${activeCompany.id}`}
          companyId={activeCompany.id}
          className=""
          openEmailId={openEmailId}
          hideAddress
        />
      )}

      {toVerifyCount > 0 && (
        <div className="flex flex-col gap-2">
          {toVerifyCount > 0 && (
            <button
              type="button"
              onClick={() => setFilterStatus('to_verify')}
              className="flex items-center gap-2 rounded-md border border-red-200 bg-red-50 p-3 text-left text-sm text-red-800 transition-colors hover:bg-red-100 hover:border-red-300 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300 dark:hover:bg-red-950/70"
            >
              <AlertTriangle className="h-4 w-4 shrink-0" />
              {toVerifyCount === 1 ? '1 dokument wymaga' : `${toVerifyCount} dokumenty wymagają`} sprawdzenia, czy
              dotyczy firmy {activeCompany.name}. Pokaż
            </button>
          )}
        </div>
      )}

      {/* Filters & Search */}
      <DocumentsFilters a={a} />

      {/* Documents Table */}
      <DocumentsTable a={a} />

      {/* Modal podglądu dokumentu */}
      <DocumentPreviewDialog a={a} />

      {/* Upload Modal */}
      <DocumentRetypeDialog a={a} />

      <DocumentUploadDialog a={a} />

      <MoveToProtocolsDialog
        doc={moveDoc}
        companyId={activeCompany?.id}
        onClose={() => setMoveDoc(null)}
        onDone={r => {
          setMoveDoc(null)
          toast.success(
            r.existing
              ? `Ten dokument już jest w Protokołach (${r.number})`
              : r.invoiceNumber
                ? `Protokół ${r.number} przeniesiony i podpięty do wystawionej faktury ${r.invoiceNumber}`
                : r.needsWriter
                  ? `Protokół ${r.number} wysłany protokolantowi do uzupełnienia prac`
                  : `Protokół ${r.number} czeka na zatwierdzenie w Protokołach`,
            {
              action: { label: 'Otwórz', onClick: () => router.push(`/invoices/protokoly-robot/${r.protocolId}`) },
              duration: 10000,
            },
          )
          void loadRecords()
        }}
      />

      {linksDoc && (
        <DocumentLinksDialog
          key={linksDoc.id}
          doc={linksDoc}
          projects={projects}
          canFinance={canFinance}
          onCreateProject={createProject}
          onClose={() => setLinksDoc(null)}
          onChanged={loadRecords}
        />
      )}

      {previews[0] && activeCompany && (
        <PdfPreviewDialog
          key={previews[0].file_name + previews.length}
          preview={previews[0]}
          companyId={activeCompany.id}
          accountId={statementAccount ?? ''}
          onClose={() => setPreviews(p => p.slice(1))}
          onSaved={() => {
            setPreviews(p => p.slice(1))
            loadStatements()
          }}
        />
      )}
      <DeleteImportDialog importId={deleteImport} onClose={() => setDeleteImport(null)} onDeleted={loadStatements} />
      {stampSource && activeCompany && (
        <StampPdfDialog
          companyId={activeCompany.id}
          source={stampSource}
          onClose={() => setStampSource(null)}
          onDone={() => loadRecords()}
        />
      )}
      {activeCompany && (
        <AddToWorkerDialog
          companyId={activeCompany.id}
          source={toWorker}
          onClose={() => setToWorker(null)}
          onRemove={async id => {
            // pismo poufne: po dodaniu do kartoteki zostaje tylko tam
            const res = await fetch(`/api/documents/${id}`, { method: 'DELETE' })
            const j = await res.json().catch(() => ({}))
            if (!res.ok || !j.success) toast.error(j.error || TW.removeFailed)
            else toast.success(TW.removed)
            await loadRecords()
          }}
        />
      )}
      {folderDoc && activeCompany && (
        <DocumentFolderDialog
          companyId={activeCompany.id}
          doc={{
            id: folderDoc.id,
            name: folderDoc.file_name,
            folderKey: folderDoc.folderKey ?? null,
            autoFolder: folderOf(folderDoc)?.key ?? null,
            contractId: folderDoc.contractId ?? null,
          }}
          folders={docFolders.folders}
          contracts={docFolders.contracts}
          onClose={() => setFolderDoc(null)}
          onSaved={loadRecords}
          onFolderCreated={f =>
            docFolders.setFolders(list => [...list, f].sort((a, b) => a.name.localeCompare(b.name, 'pl')))
          }
        />
      )}
      {activeCompany && (
        <DocumentNextActions
          companyId={activeCompany.id}
          docIds={nextDoc ? [nextDoc] : []}
          onClose={() => {
            setNextDoc(null)
            void loadRecords()
          }}
        />
      )}
      {manageFolders && activeCompany && (
        <ManageFoldersDialog
          companyId={activeCompany.id}
          folders={docFolders.folders}
          onClose={() => setManageFolders(false)}
          onChanged={async () => {
            await docFolders.reload()
            await loadRecords()
          }}
        />
      )}
    </div>
  )
}
