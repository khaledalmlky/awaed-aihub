/**
 * محرك الفريق الرقمي: يبني سياق كل موظف من بيانات معيار ولوحة القيادة،
 * يوزّع الطلبات، يشغّل المهام، ويدير الدوام التلقائي.
 */
import OpenAI from "openai";
import { and, asc, desc, eq, ilike, inArray, lt, or } from "drizzle-orm";
import { db } from "../db";
import {
  agentKv,
  agentMessages,
  agentTasks,
  businessAnalyses,
  campaignPerformanceAnalyses,
  knowledgeBase,
  type AgentTask,
} from "@shared/schema";
import { DEFAULT_ABOUT, RULES, TEAM, TEAM_BY_ID, type Employee } from "./team";
import { getLeadershipSheet, sheetToPrompt } from "./sheet";

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
const MODEL = process.env.AGENTS_MODEL || "gpt-4o";

/* ---------------- key/value ---------------- */
export async function kvGet<T>(key: string, fallback: T): Promise<T> {
  const [row] = await db.select().from(agentKv).where(eq(agentKv.key, key));
  if (!row) return fallback;
  try {
    return JSON.parse(row.value) as T;
  } catch {
    return fallback;
  }
}
export async function kvSet(key: string, value: unknown) {
  const v = JSON.stringify(value);
  await db
    .insert(agentKv)
    .values({ key, value: v, updatedAt: new Date() })
    .onConflictDoUpdate({ target: agentKv.key, set: { value: v, updatedAt: new Date() } });
}

/* ---------------- context ---------------- */
async function knowledgeContext(clientName: string): Promise<string> {
  const conds = clientName
    ? or(ilike(knowledgeBase.title, `%${clientName}%`), ilike(knowledgeBase.content, `%${clientName}%`))
    : undefined;
  const related = conds
    ? await db.select().from(knowledgeBase).where(conds).orderBy(desc(knowledgeBase.updatedAt)).limit(5)
    : [];
  const latest = await db.select().from(knowledgeBase).orderBy(desc(knowledgeBase.updatedAt)).limit(5);
  const seen = new Set<number>();
  const items = [...related, ...latest].filter((k) => (seen.has(k.id) ? false : (seen.add(k.id), true)));
  if (!items.length) return "";
  return (
    "من قاعدة المعرفة في معيار (تجارب ودروس وأعمال معتمدة سابقاً):\n" +
    items.map((k) => `- [${k.category}] ${k.title}: ${k.content.slice(0, 700)}`).join("\n")
  );
}

async function analysesContext(): Promise<string> {
  const [biz, perf] = await Promise.all([
    db.select().from(businessAnalyses).orderBy(desc(businessAnalyses.createdAt)).limit(3),
    db.select().from(campaignPerformanceAnalyses).orderBy(desc(campaignPerformanceAnalyses.createdAt)).limit(3),
  ]);
  const parts: string[] = [];
  if (biz.length)
    parts.push(
      "آخر تحليلات الأعمال في معيار:\n" +
        biz
          .map(
            (b) =>
              `- ${b.businessName || b.url}: التقييم ${b.overallScore ?? "-"}، القرار: ${b.shouldAdvertise ?? "-"}، القناة: ${b.recommendedChannel ?? "-"}، الأولويات: ${(b.priorities || []).slice(0, 3).join("؛ ")}`,
          )
          .join("\n"),
    );
  if (perf.length)
    parts.push(
      "آخر تحليلات أداء الحملات في معيار:\n" +
        perf
          .map((p) => `- ${(p.platforms || []).join("، ")}: ${p.overallRating}. ${p.recommendation ?? ""} المؤشرات: ${p.derivedKPIs ?? "-"}`)
          .join("\n"),
    );
  return parts.join("\n\n");
}

async function aboutText(): Promise<string> {
  return kvGet<string>("about", DEFAULT_ABOUT);
}

export async function systemPrompt(e: Employee, clientName: string): Promise<string> {
  const [about, kb, sheet] = await Promise.all([aboutText(), knowledgeContext(clientName), getLeadershipSheet()]);
  const parts = [
    `أنت ${e.name}، ${e.role} في وكالة عوائد بلس للتسويق في السعودية، وتشتغل ضمن فريق موظفين رقميين داخل منصة "معيار عوائد" يديره مدير الوكالة.`,
    e.brief,
    RULES,
    `عن الوكالة: ${about}`,
    clientName ? `العميل/الجمعية المعنية بالطلب: ${clientName}` : "",
    kb,
  ];
  if (e.data !== "none") {
    const limit = e.data === "full" ? 45000 : 15000;
    const s = sheetToPrompt(sheet, limit);
    parts.push(s || "ملاحظة: بيانات لوحة القيادة غير متاحة حالياً (الربط غير مضبوط أو تعذّر). لا تخترع أرقام.");
    if (e.data === "full") parts.push(await analysesContext());
  }
  const today = new Date().toLocaleDateString("ar-SA", { timeZone: "Asia/Riyadh", weekday: "long", year: "numeric", month: "long", day: "numeric" });
  parts.push(`تاريخ اليوم: ${today}.`);
  return parts.filter(Boolean).join("\n\n");
}

async function complete(system: string, user: string, json = false): Promise<string> {
  const r = await openai.chat.completions.create({
    model: MODEL,
    temperature: json ? 0.2 : 0.6,
    messages: [
      { role: "system", content: system },
      { role: "user", content: user },
    ],
    ...(json ? { response_format: { type: "json_object" as const } } : {}),
  });
  return r.choices[0]?.message?.content?.trim() || "";
}

/* ---------------- jobs ---------------- */
type PlanStep = { emp: string; task: string };

async function plan(request: string, clientName: string): Promise<{ title: string; steps: PlanStep[] }> {
  const team = TEAM.filter((e) => e.id !== "nawaf")
    .map((e) => `${e.id}: ${e.name}، ${e.role} — ${e.brief.slice(0, 120)}`)
    .join("\n");
  try {
    const txt = await complete(
      `أنت نواف، المنسّق في وكالة عوائد بلس. توزّع طلبات المدير على الفريق وترد بـ JSON فقط.`,
      `الفريق:\n${team}\n\nالجمعية/العميل: ${clientName || "غير محدد"}\nطلب المدير: ${request}\n\nأعد JSON بهذا الشكل:\n{"title":"عنوان قصير للطلب","steps":[{"emp":"المعرّف","task":"وصف المهمة بالتفصيل وما المطلوب تسليمه"}]}\nالقواعد: من خطوة إلى أربع خطوات، رتّبها بحيث يجي اللي يعتمد عليه غيره أول (التحليل قبل الخطة، الخطة قبل المحتوى، المحتوى قبل التصميم). استخدم المعرّفات المذكورة فقط.`,
      true,
    );
    const j = JSON.parse(txt);
    const steps = (Array.isArray(j.steps) ? j.steps : [])
      .filter((s: PlanStep) => TEAM_BY_ID[s.emp] && s.emp !== "nawaf" && s.task)
      .slice(0, 4);
    if (steps.length) return { title: String(j.title || request).slice(0, 90), steps };
  } catch {
    /* fallback below */
  }
  return { title: request.slice(0, 90), steps: [{ emp: "lama", task: request }] };
}

async function setTask(id: number, data: Partial<AgentTask>) {
  await db.update(agentTasks).set({ ...data, updatedAt: new Date() }).where(eq(agentTasks.id, id));
}

export async function runStep(taskId: number, extra = "") {
  const [t] = await db.select().from(agentTasks).where(eq(agentTasks.id, taskId));
  if (!t) return;
  const e = TEAM_BY_ID[t.emp];
  if (!e) return;
  await setTask(t.id, { status: "working" });
  try {
    const prev = await db
      .select()
      .from(agentTasks)
      .where(and(eq(agentTasks.jobId, t.jobId), lt(agentTasks.idx, t.idx)))
      .orderBy(asc(agentTasks.idx));
    const prevText = prev
      .filter((p) => p.output && p.status !== "rejected" && p.status !== "error")
      .map((p) => `[${TEAM_BY_ID[p.emp]?.name ?? p.emp}]\n${p.output.slice(0, 4000)}`)
      .join("\n\n");
    const system = await systemPrompt(e, t.clientName);
    const user = `طلب المدير الأصلي: ${t.request}\n${prevText ? `\nمخرجات زملائك في نفس الطلب، ابنِ عليها ولا تكررها:\n${prevText}\n` : ""}\nمهمتك: ${t.title}${extra}`;
    const out = await complete(system, user);
    await setTask(t.id, { status: "review", output: out || "(لم يصل رد)" });
  } catch (err) {
    await setTask(t.id, { status: "error", output: "تعثّر الموظف: " + (err instanceof Error ? err.message : "خطأ غير معروف") });
  }
}

export async function createJob(opts: {
  request: string;
  clientName?: string;
  createdBy?: string;
  source?: "manual" | "autopilot";
  steps?: PlanStep[];
  title?: string;
}) {
  const clientName = (opts.clientName || "").trim();
  const p = opts.steps ? { title: opts.title || opts.request, steps: opts.steps } : await plan(opts.request, clientName);
  const jobId = `${opts.source === "autopilot" ? "auto" : "j"}-${Date.now().toString(36)}`;
  const rows = await db
    .insert(agentTasks)
    .values(
      p.steps.map((s, i) => ({
        jobId,
        idx: i,
        jobTitle: p.title,
        title: s.task,
        emp: s.emp,
        clientName,
        request: opts.request,
        status: "queued",
        source: opts.source || "manual",
        createdBy: opts.createdBy,
      })),
    )
    .returning();
  // التشغيل يكمل في الخلفية حتى لو سكّر المدير الصفحة
  (async () => {
    for (const r of rows.sort((a, b) => a.idx - b.idx)) await runStep(r.id);
  })().catch((e) => console.error("[agents] job failed", e));
  return { jobId, title: p.title, tasks: rows };
}

/** إعادة تشغيل المهام اللي انقطعت (مثلاً بعد إعادة تشغيل الخادم) */
export async function recoverStaleTasks() {
  const cutoff = new Date(Date.now() - 10 * 60 * 1000);
  await db
    .update(agentTasks)
    .set({ status: "error", output: "انقطع العمل على المهمة (إعادة تشغيل الخادم). اضغط إعادة التشغيل.", updatedAt: new Date() })
    .where(and(inArray(agentTasks.status, ["working", "queued"]), lt(agentTasks.updatedAt, cutoff)));
}

/* ---------------- chat ---------------- */
export async function chat(userId: string, empId: string, message: string) {
  const e = TEAM_BY_ID[empId];
  if (!e) throw new Error("موظف غير معروف");
  const history = await db
    .select()
    .from(agentMessages)
    .where(and(eq(agentMessages.userId, userId), eq(agentMessages.emp, empId)))
    .orderBy(desc(agentMessages.createdAt))
    .limit(16);
  const system = (await systemPrompt(e, "")) + "\n\nأنت الحين في محادثة مباشرة مع المدير. رد كموظف في الفريق، باختصار ووضوح.";
  const r = await openai.chat.completions.create({
    model: MODEL,
    temperature: 0.6,
    messages: [
      { role: "system", content: system },
      ...history.reverse().map((m) => ({ role: m.role as "user" | "assistant", content: m.content })),
      { role: "user", content: message },
    ],
  });
  const reply = r.choices[0]?.message?.content?.trim() || "…";
  await db.insert(agentMessages).values([
    { userId, emp: empId, role: "user", content: message },
    { userId, emp: empId, role: "assistant", content: reply },
  ]);
  return reply;
}

/* ---------------- morning brief ---------------- */
export async function morningBrief() {
  const since = new Date(Date.now() - 3 * 864e5);
  const recent = await db.select().from(agentTasks).orderBy(desc(agentTasks.createdAt)).limit(60);
  const list =
    recent
      .filter((t) => t.createdAt > since || t.status === "review")
      .map((t) => `- ${TEAM_BY_ID[t.emp]?.name ?? t.emp}: ${t.title.slice(0, 140)} (${t.status})${t.clientName ? " — " + t.clientName : ""}`)
      .join("\n") || "لا توجد مهام حديثة.";
  const system = await systemPrompt(TEAM_BY_ID.nawaf, "");
  const text = await complete(
    system,
    `اكتب تقرير اجتماع الصباح للمدير.\nمهام الفريق:\n${list}\n\nالشكل: **الخلاصة** بسطرين، ثم **أرقام تحتاج انتباهك** من لوحة القيادة (إن وجدت: جمعيات بعائد منخفض، رصد ناقص)، ثم **ينتظر موافقتك**، ثم **تم إنجازه**، ثم **أولويات اليوم** (3 نقاط). مختصر جداً.`,
  );
  const brief = { text, at: Date.now() };
  await kvSet("brief", brief);
  return brief;
}

/* ---------------- autopilot (الدوام التلقائي) ---------------- */
type Autopilot = { enabled: boolean; time: string; days: number[]; lastRunDate?: string; lastRunAt?: number };
const DEFAULT_AUTOPILOT: Autopilot = {
  enabled: process.env.AGENTS_AUTOPILOT !== "false",
  time: process.env.AGENTS_AUTOPILOT_TIME || "07:45",
  days: [0, 1, 2, 3, 4], // الأحد إلى الخميس
};

export async function getAutopilot(): Promise<Autopilot> {
  return { ...DEFAULT_AUTOPILOT, ...(await kvGet<Partial<Autopilot>>("autopilot", {})) };
}
export async function setAutopilot(patch: Partial<Autopilot>) {
  const cur = await getAutopilot();
  const next = { ...cur, ...patch };
  await kvSet("autopilot", next);
  return next;
}

function riyadhNow() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Riyadh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    weekday: "short",
    hour12: false,
  }).formatToParts(new Date());
  const get = (t: string) => parts.find((p) => p.type === t)?.value || "";
  const wd = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(get("weekday"));
  return { date: `${get("year")}-${get("month")}-${get("day")}`, hm: `${get("hour").replace("24", "00")}:${get("minute")}`, weekday: wd };
}

export async function runWorkday(createdBy = "الدوام التلقائي") {
  const { weekday } = riyadhNow();
  const steps: PlanStep[] = [
    {
      emp: "haya",
      task: "تقرير الرصد اليومي من لوحة القيادة: أداء كل جمعية (الصرف، الدخل، ROAS، صافي الإيراد)، أقوى وأضعف 3 جمعيات، ونبّه على أي متدربة أو جمعية لم يتم رصدها، وأي أخطاء في البيانات.",
    },
    {
      emp: "abdullah",
      task: "تقرير المؤثرين اليوم: المؤثرين الخاملين، الأقرب لتحقيق المستهدف، المستحقات، وتوصية لكل مؤثر (استمرار/تجديد/إيقاف) مع رسالة متابعة قصيرة للخاملين.",
    },
    {
      emp: "fahad",
      task: "بناءً على تقرير هيا: قرارات الترويج المدفوع لليوم لكل جمعية (زيادة/تثبيت/خفض/إيقاف) مع السبب بالأرقام والنسبة المقترحة للتعديل.",
    },
  ];
  if (weekday === 0)
    steps.push({
      emp: "lama",
      task: "خطة الأسبوع: أولويات الجمعيات هذا الأسبوع، توزيع الميزانية بين الترويج والمؤثرين حسب العائد، والمشاريع اللي تستاهل تركيز، مع أهداف أسبوعية قابلة للقياس.",
    });
  const day = new Date().toLocaleDateString("ar-SA", { timeZone: "Asia/Riyadh", weekday: "long", day: "numeric", month: "long" });
  const job = await createJob({
    request: "الدوام التلقائي اليومي",
    title: `دوام ${day}`,
    steps,
    source: "autopilot",
    createdBy,
  });
  // اجتماع الصباح بعد ما يخلص الفريق
  (async () => {
    for (let i = 0; i < 60; i++) {
      await new Promise((r) => setTimeout(r, 15000));
      const rows = await db.select().from(agentTasks).where(eq(agentTasks.jobId, job.jobId));
      if (rows.every((r) => !["queued", "working"].includes(r.status))) break;
    }
    await morningBrief();
  })().catch((e) => console.error("[agents] brief failed", e));
  return job;
}

let timer: NodeJS.Timeout | null = null;
export function startAutopilot() {
  if (timer || !process.env.OPENAI_API_KEY) return;
  recoverStaleTasks().catch(() => {});
  const tick = async () => {
    try {
      const ap = await getAutopilot();
      if (!ap.enabled) return;
      const now = riyadhNow();
      if (!ap.days.includes(now.weekday) || now.hm < ap.time || ap.lastRunDate === now.date) return;
      await setAutopilot({ lastRunDate: now.date, lastRunAt: Date.now() });
      console.log("[agents] starting workday", now.date);
      await runWorkday();
    } catch (e) {
      console.error("[agents] autopilot tick failed", e);
    }
  };
  timer = setInterval(tick, 5 * 60 * 1000);
  setTimeout(tick, 30 * 1000);
}
