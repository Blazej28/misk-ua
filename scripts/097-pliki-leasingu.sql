-- 097: Pliki przy umowie leasingu (umowa, harmonogram, aneksy, inne) — dokumenty z „Moje dokumenty” / WhatsApp przypięte do umowy.
-- Nic nie jest kasowane. Można uruchomić wielokrotnie. Wycofanie: 097-pliki-leasingu-ROLLBACK.sql
ALTER TABLE public.documents ADD COLUMN IF NOT EXISTS lease_id uuid REFERENCES public.leases(id) ON DELETE SET NULL;
ALTER TABLE public.documents ADD COLUMN IF NOT EXISTS lease_doc_type text CHECK (lease_doc_type IS NULL OR lease_doc_type IN ('contract', 'schedule', 'annex', 'other'));
CREATE INDEX IF NOT EXISTS idx_documents_lease ON public.documents(lease_id) WHERE lease_id IS NOT NULL;
