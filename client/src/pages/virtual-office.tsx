import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Check, Copy, Loader2, Maximize2, Minus, Plus, RefreshCw, RotateCcw, Send, Trash2, X } from 'lucide-react';

import AppLayout from '@/components/layout/app-layout';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { apiRequest, queryClient } from '@/lib/queryClient';
import { useAuth } from '@/lib/auth-context';
import { avatarSVG, buildOfficeSVG, OFFICE_BOUNDS, ROOMS, type EmpState } from '@/lib/office-scene';

type Task = {
  id: number; jobId: string; idx: number; jobTitle: string; title: string; emp: string; clientName: string;
  request: string; status: string; output: string; rev: number; source: string; createdAt: string; updatedAt: string;
};
type State = {
  team: { id: string; name: string; role: string }[];
  tasks: Task[];
  brief: { text: string; at: number } | null;
  autopilot: { enabled: boolean; time: string; lastRunAt?: number };
  about: string;
  clients: string[];
  sheet: { configured: boolean; ok: boolean; title?: string; tabs: { name: string; rows: number }[]; fetchedAt?: number; error?: string; serviceEmail: string | null };
  aiReady: boolean;
};
type Msg = { id: number; role: 'user' | 'assistant'; content: string };

const STATUS: Record<string, { label: string; cls: string }> = {
  queued: { label: 'بالانتظار', cls: 'bg-slate-500/15 text-slate-500' },
  working: { label: 'يشتغل', cls: 'bg-amber-400/20 text-amber-600' },
  review: { label: 'ينتظر موافقتك', cls: 'bg-orange-500 text-white' },
  approved: { label: 'معتمد', cls: 'bg-emerald-600 text-white' },
  rejected: { label: 'مرفوض', cls: 'bg-red-500/15 text-red-600' },
  error: { label: 'تعثّر', cls: 'bg-red-500/15 text-red-600' },
};
const PRESETS = [
  'تقرير أداء الجمعيات اليوم من لوحة القيادة',
  'خطة حملة تبرع لمشروع جديد',
  'محتوى أسبوع كامل لجمعية',
  'متابعة المؤثرين الخاملين',
  'تقرير شهري لإدارة جمعية',
];

const escHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const fmt = (t: string) => escHtml(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/^#{1,4}\s*(.+)$/gm, '<b>$1</b>');
const post = async (url: string, data?: unknown) => (await apiRequest('POST', url, data)).json();

function Avatar({ id, size = 40 }: { id: string; size?: number }) {
  return <span className="inline-block shrink-0 rounded-full overflow-hidden" dangerouslySetInnerHTML={{ __html: avatarSVG(id, size) }} />;
}

export default function VirtualOffice() {
  const { isAdmin } = useAuth();
  const { data, isLoading } = useQuery<State>({
    queryKey: ['/api/agents/state'],
    refetchInterval: (q) => ((q.state.data as State | undefined)?.tasks.some((t) => t.status === 'working' || t.status === 'queued') ? 4000 : 20000),
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['/api/agents/state'] });
  const [tab, setTab] = useState('approvals');
  const [request, setRequest] = useState('');
  const [client, setClient] = useState('');
  const [chatEmp, setChatEmp] = useState<string | null>(null);
  const [revise, setRevise] = useState<Task | null>(null);
  const [feedback, setFeedback] = useState('');
  const tabsRef = useRef<HTMLDivElement>(null);

  const team = data?.team ?? [];
  const tasks = data?.tasks ?? [];
  const pending = tasks.filter((t) => t.status === 'review');
  const states = useMemo(() => {
    const s: Record<string, EmpState> = {};
    for (const e of team) {
      const mine = tasks.filter((t) => t.emp === e.id);
      s[e.id] = mine.some((t) => t.status === 'working' || t.status === 'queued') ? 'working' : mine.some((t) => t.status === 'review') ? 'review' : 'idle';
    }
    return s;
  }, [team, tasks]);
  const stateLabel = (k: EmpState) => (k === 'working' ? 'يشتغل الحين' : k === 'review' ? 'ينتظر موافقتك' : 'متاح');

  const sendJob = useMutation({
    mutationFn: () => post('/api/agents/jobs', { request, clientName: client }),
    onSuccess: (r: { title: string }) => { setRequest(''); toast.success(`نواف وزّع الطلب: ${r.title}`); refresh(); },
    onError: (e: Error) => toast.error(e.message),
  });
  const act = useMutation({
    mutationFn: ({ url, body }: { url: string; body?: unknown }) => post(url, body),
    onSuccess: () => refresh(),
    onError: (e: Error) => toast.error(e.message),
  });
  const brief = useMutation({ mutationFn: () => post('/api/agents/brief'), onSuccess: () => refresh(), onError: (e: Error) => toast.error(e.message) });

  const roomAct = (id: string) => {
    const r = ROOMS.find((x) => x.id === id);
    if (id === 'ceo') { setTab('approvals'); tabsRef.current?.scrollIntoView({ behavior: 'smooth' }); }
    else if (id === 'meet') { setTab('brief'); tabsRef.current?.scrollIntoView({ behavior: 'smooth' }); brief.mutate(); }
    else if (r?.emps?.length) setChatEmp(r.emps[0]);
  };

  const jobs = useMemo(() => {
    const m = new Map<string, Task[]>();
    tasks.forEach((t) => m.set(t.jobId, [...(m.get(t.jobId) || []), t]));
    return Array.from(m.values()).map((ts) => ts.sort((a, b) => a.idx - b.idx));
  }, [tasks]);

  const copy = async (t: string) => { try { await navigator.clipboard.writeText(t); toast.success('تم النسخ'); } catch { toast.error('تعذر النسخ'); } };
  const empName = (id: string) => team.find((e) => e.id === id)?.name ?? id;

  return (
    <AppLayout title="المكتب الافتراضي" subtitle="فريق عوائد بلس الرقمي — مربوط بمعيار ولوحة القيادة">
      <div className="space-y-4" dir="rtl">
        {data && !data.aiReady && <Card className="border-amber-400"><CardContent className="p-4 text-sm">مفتاح OPENAI_API_KEY غير مضبوط، الموظفين ما يقدرون يشتغلون.</CardContent></Card>}
        {data && !data.sheet.ok && (
          <Card className="border-amber-400">
            <CardContent className="p-4 text-sm space-y-1">
              <b>لوحة القيادة غير مربوطة بعد.</b>
              {data.sheet.configured ? <div>{data.sheet.error}</div> : <div>أضف المتغيرين GOOGLE_SERVICE_ACCOUNT_JSON و LEADERSHIP_SHEET_ID في Railway.</div>}
              {data.sheet.serviceEmail && <div>شارك الشيت (عارض) مع: <code className="select-all">{data.sheet.serviceEmail}</code></div>}
            </CardContent>
          </Card>
        )}

        <OfficeFloor team={team} states={states} pending={pending.length} onEmp={setChatEmp} onRoom={roomAct} />

        <div className="flex gap-2 overflow-x-auto pb-1">
          {team.map((e) => (
            <button key={e.id} onClick={() => setChatEmp(e.id)} className="flex shrink-0 items-center gap-2 rounded-full border bg-card px-3 py-1 text-start hover:border-amber-400">
              <Avatar id={e.id} size={36} />
              <span className="leading-tight"><b className="block text-sm">{e.name}</b><span className="text-xs text-muted-foreground">{stateLabel(states[e.id] || 'idle')}</span></span>
            </button>
          ))}
        </div>

        <Card>
          <CardHeader><CardTitle>وش تبي الفريق يسوي؟</CardTitle><CardDescription>نواف يوزّع الطلب، والفريق يشتغل في الخلفية حتى لو سكّرت الصفحة.</CardDescription></CardHeader>
          <CardContent className="space-y-3">
            <Textarea value={request} onChange={(e) => setRequest(e.target.value)} placeholder="مثال: حلل أداء جمعية رحماء هالشهر واقترح توزيع الميزانية بين الترويج والمؤثرين، وجهز 5 سكربتات للحملة" className="min-h-[90px]" />
            <div className="flex flex-wrap gap-2">{PRESETS.map((p) => <Button key={p} variant="outline" size="sm" onClick={() => setRequest(p + (client ? ` — ${client}` : ''))}>{p}</Button>)}</div>
            <div className="flex flex-wrap gap-2">
              <Input list="office-clients" value={client} onChange={(e) => setClient(e.target.value)} placeholder="الجمعية أو العميل (اختياري)" className="flex-1 min-w-[200px]" />
              <datalist id="office-clients">{data?.clients.map((c) => <option key={c} value={c} />)}</datalist>
              <Button onClick={() => sendJob.mutate()} disabled={request.trim().length < 3 || sendJob.isPending}>
                {sendJob.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}<span className="ms-2">أرسل لنواف</span>
              </Button>
            </div>
          </CardContent>
        </Card>

        <div ref={tabsRef}>
          <Tabs value={tab} onValueChange={setTab}>
            <TabsList className="flex-wrap h-auto">
              <TabsTrigger value="approvals">الموافقات {pending.length > 0 && <Badge className="ms-2 bg-orange-500">{pending.length}</Badge>}</TabsTrigger>
              <TabsTrigger value="jobs">سجل المهام</TabsTrigger>
              <TabsTrigger value="brief">اجتماع الصباح</TabsTrigger>
              <TabsTrigger value="settings">الربط والدوام</TabsTrigger>
            </TabsList>

            <TabsContent value="approvals" className="space-y-3">
              {isLoading && <Loader2 className="h-5 w-5 animate-spin" />}
              {!isLoading && !pending.length && <Card><CardContent className="p-8 text-center text-muted-foreground">ما فيه شي ينتظر موافقتك.</CardContent></Card>}
              {pending.map((t) => (
                <Card key={t.id}>
                  <CardContent className="p-4 space-y-3">
                    <div className="flex items-center gap-3">
                      <Avatar id={t.emp} />
                      <div className="flex-1 min-w-0"><b>{empName(t.emp)}</b> <span className="text-xs text-muted-foreground">{t.jobTitle}{t.clientName && ` · ${t.clientName}`}{t.rev > 0 && ` · تعديل ${t.rev}`}{t.source === 'autopilot' && ' · الدوام التلقائي'}</span>
                        <div className="text-xs text-muted-foreground truncate">{t.title}</div></div>
                    </div>
                    <div className="max-h-96 overflow-auto whitespace-pre-wrap rounded-lg bg-muted p-3 text-sm leading-7" dangerouslySetInnerHTML={{ __html: fmt(t.output) }} />
                    <div className="flex flex-wrap gap-2">
                      <Button className="bg-emerald-600 hover:bg-emerald-700" onClick={() => act.mutate({ url: `/api/agents/tasks/${t.id}/approve` })}><Check className="h-4 w-4 me-1" />اعتماد وحفظ في المعرفة</Button>
                      <Button variant="outline" onClick={() => { setRevise(t); setFeedback(''); }}><RotateCcw className="h-4 w-4 me-1" />اطلب تعديل</Button>
                      <Button variant="outline" onClick={() => copy(t.output)}><Copy className="h-4 w-4 me-1" />نسخ</Button>
                      <Button variant="ghost" className="text-red-600" onClick={() => act.mutate({ url: `/api/agents/tasks/${t.id}/reject` })}><X className="h-4 w-4 me-1" />رفض</Button>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </TabsContent>

            <TabsContent value="jobs" className="space-y-3">
              {!jobs.length && <Card><CardContent className="p-8 text-center text-muted-foreground">لسه ما أرسلت أي طلب.</CardContent></Card>}
              {jobs.map((ts) => (
                <Card key={ts[0].jobId}>
                  <CardHeader className="pb-2 flex-row items-start justify-between gap-2 space-y-0">
                    <div><CardTitle className="text-base">{ts[0].jobTitle}</CardTitle>
                      <CardDescription>{new Date(ts[0].createdAt).toLocaleString('ar-SA')}{ts[0].clientName && ` · ${ts[0].clientName}`}{ts[0].source === 'autopilot' && ' · الدوام التلقائي'}</CardDescription></div>
                    <Button variant="ghost" size="icon" aria-label="حذف" onClick={async () => { try { await apiRequest('DELETE', `/api/agents/jobs/${ts[0].jobId}`); refresh(); } catch (e) { toast.error(e instanceof Error ? e.message : 'تعذر الحذف'); } }}><Trash2 className="h-4 w-4" /></Button>
                  </CardHeader>
                  <CardContent className="space-y-2">
                    {ts.map((t) => {
                      const st = STATUS[t.status] ?? STATUS.queued;
                      return (
                        <div key={t.id} className="flex gap-3 border-t pt-2">
                          <Avatar id={t.emp} size={34} />
                          <div className="flex-1 min-w-0 space-y-1">
                            <div className="flex items-center gap-2"><b className="text-sm">{empName(t.emp)}</b><span className={`rounded px-2 text-xs ${st.cls}`}>{st.label}</span></div>
                            <div className="text-xs text-muted-foreground">{t.title}</div>
                            {t.output && <details><summary className="cursor-pointer text-xs text-muted-foreground">الناتج</summary><div className="mt-2 max-h-80 overflow-auto whitespace-pre-wrap rounded bg-muted p-3 text-sm" dangerouslySetInnerHTML={{ __html: fmt(t.output) }} /></details>}
                            {(t.status === 'error' || t.status === 'rejected') && <Button size="sm" variant="outline" onClick={() => act.mutate({ url: `/api/agents/tasks/${t.id}/retry` })}><RefreshCw className="h-3 w-3 me-1" />أعد التشغيل</Button>}
                          </div>
                        </div>
                      );
                    })}
                  </CardContent>
                </Card>
              ))}
            </TabsContent>

            <TabsContent value="brief">
              <Card>
                <CardHeader className="flex-row items-center justify-between space-y-0">
                  <div><CardTitle>اجتماع الصباح</CardTitle><CardDescription>{data?.brief ? new Date(data.brief.at).toLocaleString('ar-SA') : 'نواف يلخص لك شغل الفريق وأرقام لوحة القيادة'}</CardDescription></div>
                  <Button variant="outline" onClick={() => brief.mutate()} disabled={brief.isPending}>{brief.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : 'ابدأ الاجتماع'}</Button>
                </CardHeader>
                {data?.brief && <CardContent><div className="whitespace-pre-wrap text-sm leading-7" dangerouslySetInnerHTML={{ __html: fmt(data.brief.text) }} /></CardContent>}
              </Card>
            </TabsContent>

            <TabsContent value="settings" className="space-y-3">
              <SettingsPanel data={data} isAdmin={isAdmin} onChanged={refresh} />
            </TabsContent>
          </Tabs>
        </div>
      </div>

      <ChatDialog emp={chatEmp ? team.find((e) => e.id === chatEmp) ?? null : null} onClose={() => setChatEmp(null)} />

      <Dialog open={!!revise} onOpenChange={(o) => !o && setRevise(null)}>
        <DialogContent dir="rtl">
          <DialogHeader><DialogTitle>وش التعديل المطلوب من {revise && empName(revise.emp)}؟</DialogTitle></DialogHeader>
          <Textarea value={feedback} onChange={(e) => setFeedback(e.target.value)} placeholder="مثال: خل الأرقام بجدول، وركز على الجمعيات اللي العائد عندها أقل من 2" />
          <Button disabled={feedback.trim().length < 2} onClick={() => { if (revise) act.mutate({ url: `/api/agents/tasks/${revise.id}/revise`, body: { feedback } }); setRevise(null); }}>أرجعه للموظف</Button>
        </DialogContent>
      </Dialog>
    </AppLayout>
  );
}

/* ---------------- office floor (pan / zoom) ---------------- */
function OfficeFloor({ team, states, pending, onEmp, onRoom }: {
  team: State['team']; states: Record<string, EmpState>; pending: number; onEmp: (id: string) => void; onRoom: (id: string) => void;
}) {
  const svgRef = useRef<SVGSVGElement>(null);
  const vb = useRef({ x: 0, y: 0, w: 970, h: 685, fitW: 970 });
  const touched = useRef(false);
  const handlers = useRef({ onEmp, onRoom });
  handlers.current = { onEmp, onRoom };
  const html = useMemo(() => (team.length ? buildOfficeSVG({ team, states, pending, wallSrc: '/office-wall.png' }) : ''), [team, states, pending]);

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const [bx, by, bw, bh] = OFFICE_BOUNDS;
    const apply = () => svg.setAttribute('viewBox', `${vb.current.x} ${vb.current.y} ${vb.current.w} ${vb.current.h}`);
    const zoomAt = (f: number, px: number, py: number) => {
      const v = vb.current;
      const nw = Math.min(v.fitW * 1.25, Math.max(v.fitW / 4.5, v.w / f)), k = nw / v.w;
      v.x = px - (px - v.x) * k; v.y = py - (py - v.y) * k; v.w = nw; v.h *= k; apply();
    };
    const fit = () => {
      const r = svg.getBoundingClientRect(), cw = r.width || 800, ch = r.height || 500, s = Math.max(bw / cw, bh / ch);
      vb.current = { w: cw * s, h: ch * s, x: bx + bw / 2 - (cw * s) / 2, y: by + bh / 2 - (ch * s) / 2, fitW: cw * s };
      apply();
      if (cw < 640) zoomAt(1.35, vb.current.x + vb.current.w / 2, vb.current.y + vb.current.h / 2);
    };
    const toW = (cx: number, cy: number) => { const r = svg.getBoundingClientRect(), v = vb.current; return [v.x + ((cx - r.left) / r.width) * v.w, v.y + ((cy - r.top) / r.height) * v.h]; };
    const ptr: Record<number, [number, number]> = {};
    let moved = 0;
    const down = (e: PointerEvent) => { ptr[e.pointerId] = [e.clientX, e.clientY]; moved = 0; try { svg.setPointerCapture(e.pointerId); } catch { /* */ } };
    const move = (e: PointerEvent) => {
      const p = ptr[e.pointerId]; if (!p) return;
      const ids = Object.keys(ptr), r = svg.getBoundingClientRect(), v = vb.current;
      if (ids.length === 1) { const dx = e.clientX - p[0], dy = e.clientY - p[1]; moved += Math.abs(dx) + Math.abs(dy); v.x -= (dx * v.w) / r.width; v.y -= (dy * v.h) / r.height; apply(); }
      else { const o = ptr[Number(ids.find((i) => Number(i) !== e.pointerId))]; const d0 = Math.hypot(p[0] - o[0], p[1] - o[1]), d1 = Math.hypot(e.clientX - o[0], e.clientY - o[1]); if (d0 > 0) { const [wx, wy] = toW((e.clientX + o[0]) / 2, (e.clientY + o[1]) / 2); zoomAt(d1 / d0, wx, wy); } moved += 99; }
      if (moved > 6) touched.current = true;
      ptr[e.pointerId] = [e.clientX, e.clientY];
    };
    const up = (e: PointerEvent) => {
      if (!ptr[e.pointerId]) return; delete ptr[e.pointerId];
      if (e.type === 'pointerup' && moved < 7) {
        const el = document.elementFromPoint(e.clientX, e.clientY) as Element | null;
        const em = el?.closest('[data-emp]'); if (em) return handlers.current.onEmp(em.getAttribute('data-emp')!);
        const rm = el?.closest('[data-room]'); if (rm) handlers.current.onRoom(rm.getAttribute('data-room')!);
      }
    };
    const wheel = (e: WheelEvent) => { e.preventDefault(); touched.current = true; const [wx, wy] = toW(e.clientX, e.clientY); zoomAt(e.deltaY < 0 ? 1.15 : 1 / 1.15, wx, wy); };
    svg.addEventListener('pointerdown', down); svg.addEventListener('pointermove', move); svg.addEventListener('pointerup', up); svg.addEventListener('pointercancel', up);
    svg.addEventListener('wheel', wheel, { passive: false });
    const ro = new ResizeObserver(() => { if (!touched.current) fit(); }); ro.observe(svg);
    fit();
    (svg as unknown as { __zoom: typeof zoomAt; __fit: typeof fit }).__zoom = zoomAt;
    (svg as unknown as { __zoom: typeof zoomAt; __fit: typeof fit }).__fit = fit;
    return () => { ro.disconnect(); svg.removeEventListener('pointerdown', down); svg.removeEventListener('pointermove', move); svg.removeEventListener('pointerup', up); svg.removeEventListener('pointercancel', up); svg.removeEventListener('wheel', wheel); };
  }, []);

  const zoom = (f: number) => { const svg = svgRef.current as unknown as { __zoom?: (f: number, x: number, y: number) => void } | null; const v = vb.current; touched.current = true; svg?.__zoom?.(f, v.x + v.w / 2, v.y + v.h / 2); };
  const fitAll = () => { touched.current = false; (svgRef.current as unknown as { __fit?: () => void } | null)?.__fit?.(); };

  return (
    <div className="relative overflow-hidden rounded-2xl" style={{ height: 'clamp(380px, min(72vh, 62vw), 700px)', background: 'radial-gradient(ellipse at 50% 35%, #1d2e63, #081129 75%)', touchAction: 'none' }}>
      <style>{`
        .office-svg [data-emp],.office-svg [data-room]{cursor:pointer}
        .office-svg [data-emp]:hover{filter:brightness(1.2)}
        .office-bub circle{animation:officeBob 1s infinite;transform-box:fill-box}
        .office-bub circle:nth-of-type(2){animation-delay:.15s}.office-bub circle:nth-of-type(3){animation-delay:.3s}
        .office-alert,.office-lamp{animation:officePulse 1.4s infinite}
        .office-steam{animation:officeSteam 2.6s infinite;transform-box:fill-box}
        @keyframes officeBob{50%{transform:translateY(-3px)}}
        @keyframes officePulse{50%{opacity:.35}}
        @keyframes officeSteam{0%{opacity:0;transform:translateY(4px)}50%{opacity:.8}100%{opacity:0;transform:translateY(-8px)}}
        @media (prefers-reduced-motion:reduce){.office-svg *{animation:none!important}}
      `}</style>
      <svg ref={svgRef} className="office-svg block h-full w-full cursor-grab select-none" role="img" aria-label="مخطط مكتب عوائد بلس" dangerouslySetInnerHTML={{ __html: html }} />
      <div className="absolute left-3 top-3 flex flex-col gap-2">
        <Button size="icon" variant="secondary" aria-label="تكبير" onClick={() => zoom(1.3)}><Plus className="h-4 w-4" /></Button>
        <Button size="icon" variant="secondary" aria-label="تصغير" onClick={() => zoom(1 / 1.3)}><Minus className="h-4 w-4" /></Button>
        <Button size="icon" variant="secondary" aria-label="عرض المكتب كامل" onClick={fitAll}><Maximize2 className="h-4 w-4" /></Button>
      </div>
      <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#050a1c] to-transparent px-3 pb-2 pt-5 text-xs text-slate-300">
        اسحب للتنقل · اضغط على موظف تكلمه، أو غرفة الاجتماعات، أو مكتبك للموافقات
      </div>
    </div>
  );
}

/* ---------------- chat ---------------- */
function ChatDialog({ emp, onClose }: { emp: { id: string; name: string; role: string } | null; onClose: () => void }) {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!emp) return;
    setMsgs([]);
    fetch(`/api/agents/chat/${emp.id}`, { credentials: 'include' }).then((r) => (r.ok ? r.json() : [])).then(setMsgs).catch(() => {});
  }, [emp?.id]);
  useEffect(() => { box.current?.scrollTo(0, 1e9); }, [msgs, busy]);
  const send = async () => {
    const m = text.trim(); if (!m || !emp || busy) return;
    setText(''); setBusy(true); setMsgs((x) => [...x, { id: Date.now(), role: 'user', content: m }]);
    try { const r = await post(`/api/agents/chat/${emp.id}`, { message: m }); setMsgs((x) => [...x, { id: Date.now() + 1, role: 'assistant', content: r.reply }]); }
    catch (e) { toast.error(e instanceof Error ? e.message : 'تعذر الرد'); }
    setBusy(false);
  };
  const clear = async () => { if (!emp) return; await apiRequest('DELETE', `/api/agents/chat/${emp.id}`); setMsgs([]); };
  return (
    <Dialog open={!!emp} onOpenChange={(o) => !o && onClose()}>
      <DialogContent dir="rtl" className="flex h-[85vh] max-w-2xl flex-col gap-3 p-4">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-3 pr-8">{emp && <Avatar id={emp.id} size={40} />}<span>{emp?.name}<span className="block text-xs font-normal text-muted-foreground">{emp?.role}</span></span>
            <Button variant="ghost" size="sm" className="ms-auto me-6" onClick={clear}>مسح</Button></DialogTitle>
        </DialogHeader>
        <div ref={box} className="flex flex-1 flex-col gap-2 overflow-auto rounded-lg bg-muted/40 p-3">
          {!msgs.length && <div className="m-auto text-sm text-muted-foreground">قل لـ{emp?.name} وش تحتاج. يشوف لوحة القيادة وقاعدة المعرفة.</div>}
          {msgs.map((m) => (
            <div key={m.id} className={`max-w-[88%] whitespace-pre-wrap rounded-2xl px-3 py-2 text-sm leading-7 ${m.role === 'user' ? 'self-start bg-[#edc34c] text-[#1d2350]' : 'self-end bg-card border'}`} dangerouslySetInnerHTML={{ __html: fmt(m.content) }} />
          ))}
          {busy && <div className="self-end rounded-2xl border bg-card px-3 py-2 text-sm"><Loader2 className="inline h-4 w-4 animate-spin" /> يكتب…</div>}
        </div>
        <div className="flex gap-2">
          <Textarea value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }} placeholder="اكتب له مثل ما تكلم موظفك" className="min-h-[52px]" />
          <Button onClick={send} disabled={busy || !text.trim()} aria-label="إرسال"><Send className="h-4 w-4" /></Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/* ---------------- settings ---------------- */
function SettingsPanel({ data, isAdmin, onChanged }: { data?: State; isAdmin: boolean; onChanged: () => void }) {
  const [about, setAbout] = useState('');
  const [time, setTime] = useState('07:45');
  useEffect(() => { if (data) { setAbout(data.about); setTime(data.autopilot.time); } }, [data?.about, data?.autopilot.time]);
  if (!data) return null;
  const save = async (url: string, body: unknown, msg: string) => { try { await post(url, body); toast.success(msg); onChanged(); } catch (e) { toast.error(e instanceof Error ? e.message : 'خطأ'); } };
  return (
    <>
      <Card>
        <CardHeader><CardTitle>لوحة القيادة</CardTitle><CardDescription>{data.sheet.ok ? `مربوطة: ${data.sheet.title} · آخر قراءة ${data.sheet.fetchedAt ? new Date(data.sheet.fetchedAt).toLocaleTimeString('ar-SA') : ''}` : 'غير مربوطة'}</CardDescription></CardHeader>
        <CardContent className="space-y-2 text-sm">
          {data.sheet.tabs.length > 0 && <div className="flex flex-wrap gap-2">{data.sheet.tabs.map((t) => <Badge key={t.name} variant="secondary">{t.name} · {t.rows} صف</Badge>)}</div>}
          {data.sheet.error && <div className="text-red-600">{data.sheet.error}</div>}
          <Button variant="outline" size="sm" onClick={() => save('/api/agents/sheet/refresh', undefined, 'تم تحديث البيانات')}><RefreshCw className="h-3 w-3 me-1" />تحديث الآن</Button>
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>الدوام التلقائي</CardTitle><CardDescription>من الأحد للخميس: هيا ترصد، عبدالله يتابع المؤثرين، فهد يقرر الميزانيات، ولمى تخطط الأسبوع يوم الأحد، ثم نواف يجهز اجتماع الصباح.</CardDescription></CardHeader>
        <CardContent className="flex flex-wrap items-center gap-3 text-sm">
          <Switch checked={data.autopilot.enabled} disabled={!isAdmin} onCheckedChange={(v) => save('/api/agents/autopilot', { enabled: v }, v ? 'تم تشغيل الدوام' : 'تم إيقاف الدوام')} />
          <span>{data.autopilot.enabled ? 'شغّال' : 'متوقف'}</span>
          <Input type="time" value={time} onChange={(e) => setTime(e.target.value)} className="w-32" disabled={!isAdmin} />
          {isAdmin && <Button variant="outline" size="sm" onClick={() => save('/api/agents/autopilot', { time }, 'تم حفظ الوقت')}>حفظ الوقت</Button>}
          {isAdmin && <Button size="sm" onClick={() => save('/api/agents/autopilot/run', undefined, 'بدأ الدوام الآن')}>شغّل الدوام الآن</Button>}
          {data.autopilot.lastRunAt && <span className="text-muted-foreground">آخر دوام: {new Date(data.autopilot.lastRunAt).toLocaleString('ar-SA')}</span>}
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>عن عوائد بلس</CardTitle><CardDescription>كل الموظفين يقرون هذا قبل أي شغل.</CardDescription></CardHeader>
        <CardContent className="space-y-2">
          <Textarea value={about} onChange={(e) => setAbout(e.target.value)} className="min-h-[120px]" disabled={!isAdmin} />
          {isAdmin && <Button onClick={() => save('/api/agents/about', { about }, 'تم الحفظ')}>حفظ</Button>}
        </CardContent>
      </Card>
    </>
  );
}
