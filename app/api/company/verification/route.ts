import { NextRequest, NextResponse } from "next/server";
import { jsonError, requireCompanyAccess } from "@/lib/auth/company-access";
import {
  companyVerification,
  verifyCompanyNow,
} from "@/lib/company-verify/server";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const OWNER_ROLES = ["company_owner", "company_admin"];
const NO_STORE = { "Cache-Control": "no-store" };

/**
 * GET  /api/company/verification?company_id= → { verified, method, verifiedAt, canCheck }
 * POST /api/company/verification?company_id= → „Sprawdź teraz” (Właściciel/Administrator): szuka dowodu (KSeF, bank).
 */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get("company_id");
  const g = await requireCompanyAccess(companyId, { ownOnly: true });
  if (g.error) return g.error;
  const v = await companyVerification(companyId!);
  const canCheck =
    g.access.isSuperAdmin || OWNER_ROLES.includes(g.access.role ?? "");
  return NextResponse.json({ ...v, canCheck }, { headers: NO_STORE });
}

export async function POST(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get("company_id");
  const g = await requireCompanyAccess(companyId);
  if (g.error) return g.error;
  if (!g.access.isSuperAdmin && !OWNER_ROLES.includes(g.access.role ?? ""))
    return jsonError(403, "Tylko Właściciel albo Administrator firmy");
  const method = await verifyCompanyNow(companyId!);
  const v = await companyVerification(companyId!);
  return NextResponse.json(
    { ...v, method: v.method ?? method, canCheck: true },
    { headers: NO_STORE },
  );
}
