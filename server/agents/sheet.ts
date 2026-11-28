/**
 * قراءة "لوحة القيادة" من Google Sheets بحساب خدمة (Service Account)
 *
 * المتغيرات المطلوبة:
 *  - GOOGLE_SERVICE_ACCOUNT_JSON : محتوى ملف JSON لحساب الخدمة (كامل)
 *  - LEADERSHIP_SHEET_ID        : معرّف الشيت (من الرابط بين /d/ و /edit)
 *
 * لازم تشارك الشيت مع إيميل حساب الخدمة (client_email) بصلاحية "عارض".
 */
import crypto from "crypto";

export type SheetSnapshot = {
  configured: boolean;
  ok: boolean;
  title?: string;
  tabs: { name: string; text: string; rows: number }[];
  fetchedAt?: number;
  error?: string;
};

const CACHE_MS = 10 * 60 * 1000;
const TAB_CHAR_LIMIT = 9000;
let cache: SheetSnapshot | null = null;
let tokenCache: { token: string; exp: number } | null = null;

function b64url(input: Buffer | string) {
  return Buffer.from(input).toString("base64").replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function serviceAccount(): { client_email: string; private_key: string } | null {
  const raw = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed.client_email || !parsed.private_key) return null;
    return { client_email: parsed.client_email, private_key: String(parsed.private_key).replace(/\\n/g, "\n") };
  } catch {
    return null;
  }
}

export function serviceAccountEmail(): string | null {
  return serviceAccount()?.client_email ?? null;
}

async function accessToken(): Promise<string> {
  if (tokenCache && tokenCache.exp > Date.now() + 60_000) return tokenCache.token;
  const sa = serviceAccount();
  if (!sa) throw new Error("حساب الخدمة غير مضبوط");
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = b64url(
    JSON.stringify({
      iss: sa.client_email,
      scope: "https://www.googleapis.com/auth/spreadsheets.readonly",
      aud: "https://oauth2.googleapis.com/token",
      iat: now,
      exp: now + 3600,
    }),
  );
  const signer = crypto.createSign("RSA-SHA256");
  signer.update(`${header}.${claims}`);
  const signature = b64url(signer.sign(sa.private_key));
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: `${header}.${claims}.${signature}`,
    }),
  });
  if (!res.ok) throw new Error(`تعذر الحصول على صلاحية Google (${res.status})`);
  const json = (await res.json()) as { access_token: string; expires_in: number };
  tokenCache = { token: json.access_token, exp: Date.now() + json.expires_in * 1000 };
  return json.access_token;
}

/** يحوّل صفوف التبويب لنص مضغوط يفهمه الموظف */
function rowsToText(rows: string[][]): { text: string; rows: number } {
  const lines: string[] = [];
  let count = 0;
  for (const row of rows) {
    const cells = row.map((c) => String(c ?? "").replace(/\s+/g, " ").trim());
    while (cells.length && !cells[cells.length - 1]) cells.pop();
    if (!cells.some(Boolean)) continue;
    // الخلايا الفاضية تبقى عشان ما تختل الأعمدة
    lines.push(cells.join(" | "));
    count++;
  }
  let text = lines.join("\n");
  if (text.length > TAB_CHAR_LIMIT) text = text.slice(0, TAB_CHAR_LIMIT) + "\n…(تم اختصار باقي الصفوف)";
  return { text, rows: count };
}

export async function getLeadershipSheet(force = false): Promise<SheetSnapshot> {
  const sheetId = process.env.LEADERSHIP_SHEET_ID;
  if (!sheetId || !serviceAccount()) {
    return { configured: false, ok: false, tabs: [] };
  }
  if (!force && cache && cache.fetchedAt && Date.now() - cache.fetchedAt < CACHE_MS) return cache;
  try {
    const token = await accessToken();
    const auth = { Authorization: `Bearer ${token}` };
    const metaRes = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}?fields=properties.title,sheets.properties.title`,
      { headers: auth },
    );
    if (!metaRes.ok) {
      const hint = metaRes.status === 403 || metaRes.status === 404 ? " — تأكد إن الشيت مشارك مع إيميل حساب الخدمة" : "";
      throw new Error(`تعذر فتح الشيت (${metaRes.status})${hint}`);
    }
    const meta = (await metaRes.json()) as { properties: { title: string }; sheets: { properties: { title: string } }[] };
    const names = meta.sheets.map((s) => s.properties.title);
    const params = new URLSearchParams({ valueRenderOption: "FORMATTED_VALUE" });
    names.forEach((n) => params.append("ranges", `'${n.replace(/'/g, "''")}'`));
    const valRes = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}/values:batchGet?${params}`,
      { headers: auth },
    );
    if (!valRes.ok) throw new Error(`تعذر قراءة بيانات الشيت (${valRes.status})`);
    const vals = (await valRes.json()) as { valueRanges: { values?: string[][] }[] };
    const tabs = names.map((name, i) => ({ name: name.trim(), ...rowsToText(vals.valueRanges[i]?.values ?? []) }));
    cache = { configured: true, ok: true, title: meta.properties.title, tabs, fetchedAt: Date.now() };
    return cache;
  } catch (err) {
    const message = err instanceof Error ? err.message : "خطأ غير معروف";
    // نرجّع آخر نسخة ناجحة إن وجدت مع توضيح الخطأ
    if (cache?.ok) return { ...cache, error: message };
    return { configured: true, ok: false, tabs: [], error: message };
  }
}

/** نص لوحة القيادة لإدخاله في سياق الموظف */
export function sheetToPrompt(snap: SheetSnapshot, maxChars: number): string {
  if (!snap.ok || !snap.tabs.length) return "";
  const when = snap.fetchedAt ? new Date(snap.fetchedAt).toLocaleString("ar-SA", { timeZone: "Asia/Riyadh" }) : "";
  let out = `بيانات "لوحة القيادة" (Google Sheets، آخر تحديث ${when}). كل سطر صف، والخلايا مفصولة بـ |:\n`;
  for (const tab of snap.tabs) {
    if (!tab.text) continue;
    const block = `\n### تبويب: ${tab.name}\n${tab.text}\n`;
    if (out.length + block.length > maxChars) {
      out += `\n### تبويب: ${tab.name}\n(لم يُدرج لضيق المساحة)\n`;
      continue;
    }
    out += block;
  }
  return out;
}

/** أسماء الجمعيات من عمود "الجمعية" في تبويبات الملخص والرصد */
export function clientsFromSheet(snap: SheetSnapshot): string[] {
  const names = new Set<string>();
  for (const tab of snap.tabs) {
    if (!/ملخص أداء الحملات|الرصد اليومي/.test(tab.name)) continue;
    let col = -1;
    for (const line of tab.text.split("\n")) {
      const cells = line.split("|").map((c) => c.trim());
      const header = cells.indexOf("الجمعية");
      if (header >= 0) {
        col = header;
        continue;
      }
      if (col < 0) continue;
      const v = cells[col];
      if (v && v.length <= 40 && !/[0-9٠-٩]/.test(v) && !/لم يتم|ريال|ROAS|المجموع|الإجمالي/.test(v)) names.add(v);
    }
  }
  return Array.from(names).slice(0, 60);
}
