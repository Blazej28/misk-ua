import { createServiceRoleClient } from "@/lib/supabase/server";
import { normalizePhone, phoneVariants } from "@/lib/phone";
import { canSeeOthersWhatsApp } from "@/lib/whatsapp/visibility";

/**
 * Rozmowy WhatsApp z MiSKA pokazywane w zakładce Wiadomości (tylko do odczytu).
 * Jedna rozmowa = jeden numer telefonu w danej firmie. Każdy widzi tylko swoją rozmowę;
 * rozmowy wszystkich osób widzi wyłącznie superadmin w trybie superadmina (firma spoza członkostwa).
 */

export const WA_THREAD_PREFIX = "wa_";

export function waThreadId(phone: string): string {
  return WA_THREAD_PREFIX + phone.replace(/\D/g, "");
}

export function isWaThreadId(id: string): boolean {
  return /^wa_\d{6,15}$/.test(id);
}

export function phoneFromWaThreadId(id: string): string | null {
  return isWaThreadId(id) ? `+${id.slice(WA_THREAD_PREFIX.length)}` : null;
}

/** Cudze rozmowy z MiSKA widzi tylko superadmin w trybie superadmina (każdy inny widzi tylko swoją). */
export function canSeeAllWhatsApp(_role: string | null, isSuperAdmin: boolean, memberOfCompany = false): boolean {
  return isSuperAdmin && !memberOfCompany
}

export interface WaRow {
  id: string;
  direction: string;
  body: string | null;
  user_phone: string | null;
  user_name: string | null;
  media_content_type: string | null;
  media_url: string | null;
  stored_file_url: string | null;
  file_name: string | null;
  num_media: number | null;
  created_at: string;
}

type Supabase = ReturnType<typeof createServiceRoleClient>;

async function myPhones(
  supabase: Supabase,
  userId: string,
): Promise<Set<string>> {
  const { data } = await supabase
    .from("users")
    .select("phone")
    .eq("id", userId)
    .maybeSingle();
  const p = data?.phone ? normalizePhone(data.phone) : null;
  return new Set(p ? phoneVariants(p) : []);
}

async function loadRows(
  supabase: Supabase,
  companyId: string,
  phone?: string,
): Promise<WaRow[]> {
  let q = supabase
    .from("whatsapp_messages")
    .select(
      "id, direction, body, user_phone, user_name, media_content_type, media_url, stored_file_url, file_name, num_media, created_at",
    )
    .eq("company_id", companyId)
    .not("user_phone", "is", null)
    .order("created_at", { ascending: false })
    .limit(phone ? 500 : 2000);
  if (phone) q = q.in("user_phone", phoneVariants(phone));
  const { data, error } = await q;
  if (error) {
    console.error("[messages/whatsapp] odczyt:", error.code);
    return [];
  }
  return (data ?? []) as WaRow[];
}

/** Klucz rozmowy: numer w jednym zapisie (+48…), żeby warianty numeru trafiały do tej samej rozmowy. */
const phoneKey = (p: string) => normalizePhone(p) ?? p;

export function groupWhatsAppThreads(
  rowsNewestFirst: WaRow[],
  mine: Set<string>,
  seeAll: boolean,
) {
  const groups = new Map<string, WaRow[]>();
  for (const r of rowsNewestFirst) {
    if (!r.user_phone) continue;
    const own = mine.has(r.user_phone);
    if (!own && !seeAll) continue;
    const key = phoneKey(r.user_phone);
    const g = groups.get(key);
    if (g) g.push(r);
    else groups.set(key, [r]);
  }
  return [...groups.entries()].map(([phone, rows]) => {
    const last = rows[0];
    const own = mine.has(rows[0].user_phone ?? "");
    const person = rows.find((r) => r.user_name)?.user_name ?? phone;
    return {
      id: waThreadId(phone),
      subject: own
        ? "WhatsApp: moja rozmowa z MiSKA"
        : `WhatsApp: ${person} z MiSKA`,
      last_message_at: last.created_at,
      last_message: {
        body:
          (last.body ?? "").slice(0, 140) ||
          (last.media_content_type ? "załącznik" : ""),
        sender: last.direction === "outgoing" ? "MiSKA" : own ? "Ty" : person,
      },
      participants: own ? ["MiSKA"] : [person, "MiSKA"],
      unread: 0,
      to_sign: 0,
    };
  });
}

export async function listWhatsAppThreads(opts: {
  companyId: string;
  userId: string;
  role: string | null;
  isSuperAdmin: boolean;
}) {
  const supabase = createServiceRoleClient();
  const [rows, mine] = await Promise.all([
    loadRows(supabase, opts.companyId),
    myPhones(supabase, opts.userId),
  ]);
  return groupWhatsAppThreads(
    rows,
    mine,
    await canSeeOthersWhatsApp(opts.userId, opts.isSuperAdmin, opts.companyId),
  );
}

const fileUrl = (r: WaRow) =>
  [r.stored_file_url, r.media_url].find(
    (u) => !!u && (u.startsWith("/") || u.startsWith("https://")),
  ) ?? null;

export function whatsAppThreadMessages(rowsNewestFirst: WaRow[], own: boolean) {
  return [...rowsNewestFirst].reverse().map((r) => {
    const incoming = r.direction === "incoming";
    const url = incoming ? fileUrl(r) : null;
    const hasFile =
      incoming && (!!r.media_content_type || (r.num_media ?? 0) > 0);
    return {
      id: r.id,
      sender: incoming
        ? own
          ? "Ty"
          : (r.user_name ?? r.user_phone ?? "Użytkownik")
        : "MiSKA",
      mine: incoming && own,
      body: r.body ?? "",
      created_at: r.created_at,
      reply_to: null,
      attachments: hasFile
        ? [
            {
              id: `${r.id}-file`,
              file_name:
                r.file_name ??
                (r.media_content_type === "application/pdf"
                  ? "plik.pdf"
                  : "zdjęcie"),
              mime_type: r.media_content_type,
              file_size: null,
              url,
              needs_signature: false,
              can_sign: false,
              signatures: [],
              waiting_for: [],
            },
          ]
        : [],
    };
  });
}

/** Szczegóły rozmowy WhatsApp albo null, gdy użytkownik nie może jej zobaczyć. */
export async function whatsAppThreadDetail(opts: {
  id: string;
  companyId: string;
  userId: string;
  role: string | null;
  isSuperAdmin: boolean;
}) {
  const phone = phoneFromWaThreadId(opts.id);
  if (!phone) return null;
  const supabase = createServiceRoleClient();
  const mine = await myPhones(supabase, opts.userId);
  const own = phoneVariants(phone).some((p) => mine.has(p));
  if (!own && !(await canSeeOthersWhatsApp(opts.userId, opts.isSuperAdmin, opts.companyId))) return null;
  const rows = await loadRows(supabase, opts.companyId, phone);
  if (!rows.length) return null;
  const person = rows.find((r) => r.user_name)?.user_name ?? phone;
  return {
    thread: {
      id: opts.id,
      subject: own
        ? "WhatsApp: moja rozmowa z MiSKA"
        : `WhatsApp: ${person} z MiSKA`,
      whatsapp: true,
    },
    participants: [
      {
        id: "miska",
        name: "MiSKA",
        roles: ["Asystentka na WhatsApp"],
        me: false,
      },
      { id: opts.id, name: own ? "Ty" : person, roles: [], me: own },
    ],
    messages: whatsAppThreadMessages(rows, own),
  };
}
