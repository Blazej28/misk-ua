import fs from "fs/promises";
import path from "path";
import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/session";

let fonts: { regular: Uint8Array; bold: Uint8Array } | null = null;
async function loadFonts() {
  if (fonts) return fonts;
  const dir = path.join(process.cwd(), "lib/hr/contracts/fonts");
  const [regular, bold] = await Promise.all([
    fs.readFile(path.join(dir, "LiberationSans-Regular.ttf")),
    fs.readFile(path.join(dir, "LiberationSans-Bold.ttf")),
  ]);
  fonts = { regular, bold };
  return fonts;
}

/**
 * GET /api/analiza-plikow/czcionka?w=regular|bold – czcionka TTF z polskimi, słowackimi i ukraińskimi znakami
 * do PDF tworzonego w przeglądarce (Analiza plików: dane nie wychodzą z przeglądarki, tylko czcionka przychodzi z serwera).
 */
export async function GET(request: NextRequest) {
  if (!(await getSessionUser()))
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const f = await loadFonts();
  const bytes =
    request.nextUrl.searchParams.get("w") === "bold" ? f.bold : f.regular;
  return new NextResponse(Buffer.from(bytes), {
    headers: {
      "Content-Type": "font/ttf",
      "Cache-Control": "private, max-age=604800",
    },
  });
}
