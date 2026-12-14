"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Loader2, ShieldAlert } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { CV_T } from "@/lib/company-verify/texts";

interface Verification {
  verified: boolean;
  canCheck: boolean;
}

/**
 * Panel klienta: „Potwierdź, że to Twoja firma” dla Właściciela/Administratora niepotwierdzonej firmy
 * (lib/company-verify). Znika sam, gdy MiSK znajdzie dowód (KSeF, bank) albo potwierdzi superadmin.
 */
export function CompanyVerifyBanner({ companyId }: { companyId: string }) {
  const [v, setV] = useState<Verification | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    fetch(
      `/api/company/verification?company_id=${encodeURIComponent(companyId)}`,
      { cache: "no-store" },
    )
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => alive && setV(j))
      .catch(() => null);
    return () => {
      alive = false;
    };
  }, [companyId]);

  const check = useCallback(async () => {
    setBusy(true);
    try {
      const r = await fetch(
        `/api/company/verification?company_id=${encodeURIComponent(companyId)}`,
        {
          method: "POST",
        },
      );
      const j = await r.json().catch(() => null);
      if (j?.verified) {
        toast.success(CV_T.verifiedNow);
        setV(j);
      } else toast.info(CV_T.stillUnverified);
    } finally {
      setBusy(false);
    }
  }, [companyId]);

  if (!v || v.verified || !v.canCheck) return null;
  return (
    <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-950 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-100">
      <div className="flex items-start gap-3">
        <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0" />
        <div className="min-w-0 flex-1 space-y-2">
          <p className="font-semibold">{CV_T.bannerTitle}</p>
          <p className="text-sm">{CV_T.bannerText}</p>
          <ul className="space-y-1 text-sm">
            {CV_T.ways.map((w) => (
              <li key={w.href}>
                <Link
                  href={w.href}
                  className="font-medium underline underline-offset-2"
                >
                  {w.label}
                </Link>{" "}
                – {w.text}
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Button size="sm" variant="outline" onClick={check} disabled={busy}>
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {busy ? CV_T.checking : CV_T.checkNow}
            </Button>
            <span className="text-xs opacity-80">{CV_T.contact}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
