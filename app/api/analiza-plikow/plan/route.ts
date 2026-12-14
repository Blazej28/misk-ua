import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { jsonError, requireCompanyAccess } from "@/lib/auth/company-access";
import { planWithAi } from "@/lib/file-analysis/plan-ai";
import { planSchema } from "@/lib/file-analysis/types";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const value = z.union([z.string().max(200), z.number(), z.boolean(), z.null()]);
const bodySchema = z.object({
  company_id: z.string().uuid(),
  instruction: z.string().trim().min(2).max(2000),
  tables: z
    .array(
      z.object({
        id: z.string().max(10),
        name: z.string().max(300),
        rowCount: z.number().int().min(0),
        columns: z
          .array(
            z.object({
              name: z.string().max(200),
              type: z.enum(["liczba", "tekst", "data", "pusta"]),
            }),
          )
          .max(200),
        sample: z.array(z.array(value).max(200)).max(30),
      }),
    )
    .min(1)
    .max(40),
  previous: planSchema.nullable().optional(),
  error: z.string().max(1000).nullable().optional(),
});

/**
 * POST /api/analiza-plikow/plan – plan operacji na plikach (Analiza plików).
 * Dostaje tylko opis tabel (kolumny + kilkanaście przykładowych wierszy), nie całe pliki; nic nie zapisuje
 * poza licznikiem tokenów AI firmy.
 */
export async function POST(request: NextRequest) {
  const raw = await request.text();
  if (raw.length > 400_000) return jsonError(413, "Za dużo danych");
  let body: z.infer<typeof bodySchema>;
  try {
    body = bodySchema.parse(JSON.parse(raw));
  } catch {
    return jsonError(400, "Nieprawidłowe dane");
  }
  const g = await requireCompanyAccess(body.company_id);
  if (g.error) return g.error;
  try {
    const plan = await planWithAi(
      {
        briefs: body.tables,
        instruction: body.instruction,
        previous: body.previous,
        error: body.error,
      },
      { companyId: body.company_id, userId: g.access.user.id },
    );
    return NextResponse.json(
      { plan },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return jsonError(502, "AI");
  }
}
