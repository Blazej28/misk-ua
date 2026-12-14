import { Suspense } from "react";
import { FileAnalysis } from "@/components/file-analysis/file-analysis";

/** Analiza plików Excel/CSV poleceniem do MiSKI (porównaj, wyciągnij, zsumuj, podziel, PDF). */
export default function FileAnalysisPage() {
  return (
    <Suspense>
      <FileAnalysis />
    </Suspense>
  );
}
