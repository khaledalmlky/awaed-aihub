/**
 * /api/agents — واجهة المكتب الافتراضي
 */
import { Router, type Request, type Response } from "express";
import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import { requireAdmin, requireAuth } from "../auth-routes";
import { db } from "../db";
import { agentMessages, agentTasks, knowledgeBase } from "@shared/schema";
import { TEAM, TEAM_BY_ID, DEFAULT_ABOUT } from "./team";
import { clientsFromSheet, getLeadershipSheet, serviceAccountEmail } from "./sheet";
import {
  chat,
  createJob,
  getAutopilot,
  kvGet,
  kvSet,
  morningBrief,
  runStep,
  runWorkday,
  setAutopilot,
} from "./engine";

const router = Router();
router.use(requireAuth);

const uid = (req: Request) => String(req.session.userId || "");
const fail = (res: Response, err: unknown, code = 500) =>
  res.status(code).json({ error: err instanceof Error ? err.message : "حدث خطأ غير متوقع" });

router.get("/state", async (_req, res) => {
  try {
    const [tasks, brief, autopilot, sheet, about] = await Promise.all([
      db.select().from(agentTasks).orderBy(desc(agentTasks.createdAt)).limit(250),
      kvGet<{ text: string; at: number } | null>("brief", null),
      getAutopilot(),
      getLeadershipSheet(),
      kvGet<string>("about", DEFAULT_ABOUT),
    ]);
    res.json({
      team: TEAM.map(({ id, name, role }) => ({ id, name, role })),
      tasks,
      brief,
      autopilot,
      about,
      clients: clientsFromSheet(sheet),
      sheet: {
        configured: sheet.configured,
        ok: sheet.ok,
        title: sheet.title,
        tabs: sheet.tabs.map((t) => ({ name: t.name, rows: t.rows })),
        fetchedAt: sheet.fetchedAt,
        error: sheet.error,
        serviceEmail: serviceAccountEmail(),
      },
      aiReady: Boolean(process.env.OPENAI_API_KEY),
    });
  } catch (err) {
    fail(res, err);
  }
});

router.post("/jobs", async (req, res) => {
  const body = z.object({ request: z.string().min(3).max(4000), clientName: z.string().max(120).optional() }).safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: "اكتب الطلب أولاً" });
  try {
    const job = await createJob({ ...body.data, createdBy: uid(req), source: "manual" });
    res.json(job);
  } catch (err) {
    fail(res, err);
  }
});

router.delete("/jobs/:jobId", async (req, res) => {
  try {
    await db.delete(agentTasks).where(eq(agentTasks.jobId, req.params.jobId));
    res.json({ ok: true });
  } catch (err) {
    fail(res, err);
  }
});

async function getTask(req: Request) {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return null;
  const [t] = await db.select().from(agentTasks).where(eq(agentTasks.id, id));
  return t || null;
}

router.post("/tasks/:id/approve", async (req, res) => {
  try {
    const t = await getTask(req);
    if (!t) return res.status(404).json({ error: "المهمة غير موجودة" });
    await db.update(agentTasks).set({ status: "approved", updatedAt: new Date() }).where(eq(agentTasks.id, t.id));
    // الشغل المعتمد ينحفظ في قاعدة المعرفة عشان الفريق وأدوات معيار تتعلم منه
    if (req.body?.saveToKnowledge !== false && t.output) {
      const e = TEAM_BY_ID[t.emp];
      await db.insert(knowledgeBase).values({
        title: `${t.jobTitle}${t.clientName ? " — " + t.clientName : ""} (${e?.name ?? t.emp})`,
        category: "مخرجات الفريق الرقمي",
        content: `المهمة: ${t.title}\n\n${t.output}`,
        tags: ["الفريق الرقمي", e?.name ?? t.emp, ...(t.clientName ? [t.clientName] : [])],
        createdBy: uid(req) || "الفريق الرقمي",
      });
    }
    res.json({ ok: true });
  } catch (err) {
    fail(res, err);
  }
});

router.post("/tasks/:id/reject", async (req, res) => {
  try {
    const t = await getTask(req);
    if (!t) return res.status(404).json({ error: "المهمة غير موجودة" });
    await db.update(agentTasks).set({ status: "rejected", updatedAt: new Date() }).where(eq(agentTasks.id, t.id));
    res.json({ ok: true });
  } catch (err) {
    fail(res, err);
  }
});

router.post("/tasks/:id/revise", async (req, res) => {
  const fb = z.object({ feedback: z.string().min(2).max(3000) }).safeParse(req.body);
  if (!fb.success) return res.status(400).json({ error: "اكتب ملاحظة التعديل" });
  try {
    const t = await getTask(req);
    if (!t) return res.status(404).json({ error: "المهمة غير موجودة" });
    await db
      .update(agentTasks)
      .set({ rev: t.rev + 1, feedback: fb.data.feedback, status: "queued", updatedAt: new Date() })
      .where(eq(agentTasks.id, t.id));
    runStep(
      t.id,
      `\n\nناتجك السابق:\n${t.output}\n\nملاحظات المدير للتعديل:\n${fb.data.feedback}\nأعد كتابة الناتج كاملاً بعد تطبيق الملاحظات.`,
    ).catch(() => {});
    res.json({ ok: true });
  } catch (err) {
    fail(res, err);
  }
});

router.post("/tasks/:id/retry", async (req, res) => {
  try {
    const t = await getTask(req);
    if (!t) return res.status(404).json({ error: "المهمة غير موجودة" });
    runStep(t.id).catch(() => {});
    res.json({ ok: true });
  } catch (err) {
    fail(res, err);
  }
});

router.get("/chat/:emp", async (req, res) => {
  try {
    const rows = await db
      .select()
      .from(agentMessages)
      .where(eq(agentMessages.emp, req.params.emp))
      .orderBy(desc(agentMessages.createdAt))
      .limit(60);
    res.json(rows.filter((m) => m.userId === uid(req)).reverse());
  } catch (err) {
    fail(res, err);
  }
});

router.post("/chat/:emp", async (req, res) => {
  const body = z.object({ message: z.string().min(1).max(4000) }).safeParse(req.body);
  if (!body.success || !TEAM_BY_ID[req.params.emp]) return res.status(400).json({ error: "رسالة غير صالحة" });
  try {
    const reply = await chat(uid(req), req.params.emp, body.data.message);
    res.json({ reply });
  } catch (err) {
    fail(res, err);
  }
});

router.delete("/chat/:emp", async (req, res) => {
  try {
    const rows = await db.select().from(agentMessages).where(eq(agentMessages.emp, req.params.emp));
    const mine = rows.filter((m) => m.userId === uid(req)).map((m) => m.id);
    for (const id of mine) await db.delete(agentMessages).where(eq(agentMessages.id, id));
    res.json({ ok: true });
  } catch (err) {
    fail(res, err);
  }
});

router.post("/brief", async (_req, res) => {
  try {
    res.json(await morningBrief());
  } catch (err) {
    fail(res, err);
  }
});

router.post("/about", requireAdmin, async (req, res) => {
  const body = z.object({ about: z.string().min(10).max(4000) }).safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: "النص قصير" });
  await kvSet("about", body.data.about);
  res.json({ ok: true });
});

router.post("/autopilot", requireAdmin, async (req, res) => {
  const body = z
    .object({ enabled: z.boolean().optional(), time: z.string().regex(/^\d{2}:\d{2}$/).optional() })
    .safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: "إعدادات غير صالحة" });
  res.json(await setAutopilot(body.data));
});

router.post("/autopilot/run", requireAdmin, async (req, res) => {
  try {
    res.json(await runWorkday(uid(req)));
  } catch (err) {
    fail(res, err);
  }
});

router.post("/sheet/refresh", async (_req, res) => {
  const s = await getLeadershipSheet(true);
  res.json({ ok: s.ok, error: s.error, tabs: s.tabs.map((t) => ({ name: t.name, rows: t.rows })) });
});

export default router;
