"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Loader2, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { CV_T } from "@/lib/company-verify/texts";

interface Row {
  id: string;
  name: string | null;
  nip: string | null;
  created_at: string | null;
  owner_verified_at: string | null;
  owner_verified_method: string | null;
  owner_verified_note: string | null;
}

const fmt = (s: string | null) =>
  s ? new Date(s).toLocaleString("pl-PL") : "–";

/** Superadmin: firmy czekające na potwierdzenie właściciela (NIP) i ostatnio potwierdzone. */
export default function CompanyVerificationAdminPage() {
  const [data, setData] = useState<{ pending: Row[]; verified: Row[] } | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    const r = await fetch("/api/nimda/potwierdzenie-firm", {
      cache: "no-store",
    });
    const j = await r.json().catch(() => null);
    if (!r.ok || !j?.success)
      setError(
        j?.error ||
          "Nie udało się pobrać listy (czy migracja potwierdzenie-firmy weszła?)",
      );
    else setData({ pending: j.pending, verified: j.verified });
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const act = async (id: string, action: "check" | "verify") => {
    let note = "";
    if (action === "verify") {
      const n = window.prompt(
        "Na jakiej podstawie potwierdzasz? (np. „telefon do właściciela, CEIDG zgodny”)",
      );
      if (n === null) return;
      note = n;
    }
    setBusy(id + action);
    try {
      const r = await fetch("/api/nimda/potwierdzenie-firm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ company_id: id, action, note }),
      });
      const j = await r.json().catch(() => null);
      if (!r.ok || !j?.success) toast.error(j?.error || "Błąd");
      else if (j.method)
        toast.success(`Potwierdzona: ${CV_T.methods[j.method] ?? j.method}`);
      else toast.info("Brak dowodu (KSeF, bank) – firma dalej niepotwierdzona");
      await load();
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-6 p-6">
      <Button variant="ghost" className="-ml-2 w-fit" asChild>
        <Link href="/nimda">
          <ArrowLeft className="mr-2 h-4 w-4" /> Wróć do panelu admina
        </Link>
      </Button>
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
          <ShieldCheck className="h-6 w-6 text-primary" /> Potwierdzenie firm
          (NIP)
        </h1>
        <p className="text-muted-foreground">
          Nowa firma z NIP-em jest niepotwierdzona, dopóki MiSK nie znajdzie
          dowodu: połączenie z KSeF tego NIP-u albo rachunek z połączenia z
          bankiem na tę firmę. Do tego czasu jej faktury nie trafiają same do
          Zakupów innych firm MiSK, a Właściciel widzi w Panelu klienta prośbę o
          potwierdzenie. Firmy sprzed 15.12.2026 są potwierdzone z urzędu.
          Program sprawdza dowody sam raz dziennie.
        </p>
      </div>
      {error && <p className="text-sm text-red-500">{error}</p>}
      {!data && !error && (
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      )}
      {data && (
        <>
          <Card>
            <CardHeader>
              <CardTitle>
                Czekają na potwierdzenie ({data.pending.length})
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {data.pending.length === 0 && (
                <p className="text-sm text-muted-foreground">Brak.</p>
              )}
              {data.pending.map((c) => (
                <div
                  key={c.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3"
                >
                  <div className="min-w-0">
                    <p className="font-medium">{c.name || "(bez nazwy)"}</p>
                    <p className="text-xs text-muted-foreground">
                      NIP {c.nip} · założona {fmt(c.created_at)}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={!!busy}
                      onClick={() => act(c.id, "check")}
                    >
                      {busy === c.id + "check" && (
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      )}
                      Sprawdź dowody
                    </Button>
                    <Button
                      size="sm"
                      disabled={!!busy}
                      onClick={() => act(c.id, "verify")}
                    >
                      Potwierdź ręcznie
                    </Button>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Ostatnio potwierdzone</CardTitle>
            </CardHeader>
            <CardContent className="space-y-1 text-sm">
              {data.verified.length === 0 && (
                <p className="text-muted-foreground">Brak.</p>
              )}
              {data.verified.map((c) => (
                <p key={c.id}>
                  <span className="font-medium">{c.name}</span> · NIP {c.nip} ·{" "}
                  {CV_T.methods[c.owner_verified_method ?? ""] ??
                    c.owner_verified_method}{" "}
                  · {fmt(c.owner_verified_at)}
                  {c.owner_verified_note ? ` · ${c.owner_verified_note}` : ""}
                </p>
              ))}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
