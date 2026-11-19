'use client'

import { useEffect, useState } from 'react'
import { useApp } from '@/lib/context'
import { HRDocument } from '@/lib/types'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Plus, FileUp } from 'lucide-react'
import Link from 'next/link'

export default function DocumentsPage() {
  const { activeCompany } = useApp()
  const [documents, setDocuments] = useState<HRDocument[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (!activeCompany) return

    const fetchDocuments = async () => {
      try {
        const res = await fetch(`/api/hr/documents?companyId=${activeCompany.id}`)
        if (res.ok) setDocuments(await res.json())
      } catch (error) {
        console.error('[v0] Error:', error)
      } finally {
        setLoading(false)
      }
    }

    fetchDocuments()
  }, [activeCompany])

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold">Dokumenty HR</h1>
          <p className="text-muted-foreground">Certyfikaty, egzaminy, szkolenia</p>
        </div>
        <Link href="/hr/documents/upload">
          <Button>
            <Plus className="mr-2 h-4 w-4" />
            Prześlij dokument
          </Button>
        </Link>
      </div>

      <Card>
        <CardContent className="pt-6">
          {loading ? (
            <div>Ładowanie...</div>
          ) : documents.length === 0 ? (
            <div className="text-center text-muted-foreground py-8">Brak dokumentów</div>
          ) : (
            <div className="space-y-3">
              {documents.map(doc => (
                <div key={doc.id} className="p-4 border rounded-lg flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <FileUp className="h-5 w-5 text-blue-600" />
                    <div>
                      <p className="font-medium">{doc.document_name}</p>
                      <p className="text-sm text-muted-foreground">{doc.document_type}</p>
                    </div>
                  </div>
                  {doc.expiry_date && (
                    <span className="text-sm text-muted-foreground">
                      Wygasa: {new Date(doc.expiry_date).toLocaleDateString('pl-PL')}
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
