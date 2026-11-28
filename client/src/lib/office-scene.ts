/**
 * رسم المكتب الافتراضي (منظور أيزومتري) كنص SVG
 * الموظفين بنفس معرّفات server/agents/team.ts
 */

export type EmpState = "idle" | "working" | "review";
export type Emp = { id: string; name: string; role: string };

const GOLD = "#edc34c";
const NAVY = "#303974";

type Look = { g: "m" | "f"; skin: string; wear: string; beard?: boolean };
export const LOOKS: Record<string, Look> = {
  nawaf: { g: "m", skin: "#e0b48a", wear: "red", beard: true },
  lama: { g: "f", skin: "#f0c9a0", wear: "#1d1e26" },
  reem: { g: "f", skin: "#e8bb92", wear: "#34406b" },
  sultan: { g: "m", skin: "#d7a679", wear: "#fbfbfd", beard: true },
  fahad: { g: "m", skin: "#c99468", wear: "red", beard: true },
  haya: { g: "f", skin: "#f3cfa8", wear: "#7a5a44" },
  abdullah: { g: "m", skin: "#e3b58b", wear: "#fbfbfd" },
  jood: { g: "f", skin: "#d9a77d", wear: "#1d1e26" },
};

const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export const OFFICE_DEFS = `<defs>
<pattern id="shm" width="4" height="4" patternUnits="userSpaceOnUse"><rect width="4" height="4" fill="#fff"/><rect width="2" height="2" fill="#c8102e"/><rect x="2" y="2" width="2" height="2" fill="#c8102e" opacity=".75"/></pattern>
<clipPath id="avc"><circle cx="100" cy="78" r="34"/></clipPath>
<linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1d2d63"/><stop offset=".55" stop-color="#d9826b"/><stop offset="1" stop-color="#f6c66e"/></linearGradient>
</defs>`;

/** شخصية الموظف في مساحة 200×160 */
export function person(id: string): string {
  const e = LOOKS[id] ?? LOOKS.nawaf;
  const s = e.skin, m = e.g === "m", ink = "#2b2420";
  let h = `<path d="M62 154Q64 110 100 105Q136 110 138 154Z" fill="${m ? "#fbfbfd" : "#1d1e26"}" stroke="${m ? "#d3d7e0" : "#111"}"/>`;
  if (m) h += `<path d="M100 107V130" stroke="#d3d7e0" stroke-width="1.5"/>`;
  h += `<rect x="93" y="90" width="14" height="17" rx="4" fill="${s}"/>`;
  if (!m) h += `<path d="M77 80Q75 108 90 112H110Q125 108 123 80Z" fill="${e.wear}"/><ellipse cx="100" cy="76" rx="22.5" ry="24.5" fill="${e.wear}"/>`;
  h += `<ellipse cx="100" cy="${m ? 79 : 78}" rx="${m ? 14 : 12.5}" ry="${m ? 16.5 : 15}" fill="${s}"/>`;
  h += `<path d="M92 74.5h5M103 74.5h5" stroke="${ink}" stroke-width="1.3" stroke-linecap="round"/><circle cx="95" cy="78.5" r="1.7" fill="${ink}"/><circle cx="105" cy="78.5" r="1.7" fill="${ink}"/>`;
  if (m && e.beard) h += `<path d="M86.5 82Q88 97 100 98Q112 97 113.5 82Q111 91 100 92Q89 91 86.5 82Z" fill="${ink}" opacity=".85"/><path d="M95 86.5h10" stroke="${ink}" stroke-width="1.6" stroke-linecap="round"/>`;
  h += `<path d="M96 88.5Q100 91 104 88.5" stroke="#8a4f3d" stroke-width="1.3" fill="none" stroke-linecap="round"/>`;
  if (m) h += `<path d="M84 81Q83 58 100 57Q117 58 116 81L126 117Q119 113 112 109L112 84Q100 62 88 84L88 109Q81 113 74 117Z" fill="${e.wear === "red" ? "url(#shm)" : "#fbfbfd"}" stroke="#cfd3dc" stroke-width=".8"/><ellipse cx="100" cy="62.5" rx="15.5" ry="4.2" fill="none" stroke="#151515" stroke-width="2.6"/>`;
  return h;
}

export function avatarSVG(id: string, size: number, bg = "#e4e8f3"): string {
  return `<svg width="${size}" height="${size}" viewBox="66 44 68 68" aria-hidden="true">${OFFICE_DEFS}<g clip-path="url(#avc)"><rect x="60" y="40" width="80" height="80" fill="${bg}"/>${person(id)}</g></svg>`;
}

/* ---------- isometric engine ---------- */
const K = 20.78, M = 12, ZH = 24, FW = 24, FD = 21;
type Pt = [number, number, number?];
const P = (x: number, y: number, z = 0): [number, number] => [(x - y) * K, (x + y) * M - z * ZH];
const pts = (a: Pt[]) => a.map((q) => P(q[0], q[1], q[2] ?? 0).map((n) => n.toFixed(1)).join(",")).join(" ");
const poly = (a: Pt[], f: string, s?: string) => `<polygon points="${pts(a)}" fill="${f}"${s ? ` stroke="${s}" stroke-width="1"` : ""}/>`;
function shade(c: string, f: number) {
  const n = parseInt(c.slice(1), 16);
  return "#" + [n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.max(0, Math.min(255, Math.round(v * f))).toString(16).padStart(2, "0")).join("");
}
function box(x: number, y: number, z: number, w: number, d: number, h: number, c: string) {
  return (
    poly([[x, y + d, z], [x + w, y + d, z], [x + w, y + d, z + h], [x, y + d, z + h]], shade(c, 0.7)) +
    poly([[x + w, y, z], [x + w, y + d, z], [x + w, y + d, z + h], [x + w, y, z + h]], shade(c, 0.85)) +
    poly([[x, y, z + h], [x + w, y, z + h], [x + w, y + d, z + h], [x, y + d, z + h]], c)
  );
}
function plant(x: number, y: number) {
  const [a, b] = P(x + 0.25, y + 0.25, 1.05);
  return (
    box(x, y, 0, 0.5, 0.5, 0.5, "#c4704a") +
    `<circle cx="${(a - 5).toFixed(1)}" cy="${(b + 4).toFixed(1)}" r="9" fill="#2f8a57"/><circle cx="${(a + 5).toFixed(1)}" cy="${(b + 1).toFixed(1)}" r="10" fill="#3aa26a"/><circle cx="${a.toFixed(1)}" cy="${(b - 7).toFixed(1)}" r="9" fill="#4cb87d"/>`
  );
}
function pill(x: number, y: number, t: string, o: { fs?: number; attr?: string; bg?: string; fg?: string; st?: string } = {}) {
  const fs = o.fs || 13, w = Array.from(t).length * fs * 0.56 + 22, hh = fs + 12;
  return `<g${o.attr || ""}><rect x="${(x - w / 2).toFixed(1)}" y="${(y - hh / 2).toFixed(1)}" width="${w.toFixed(1)}" height="${hh}" rx="${hh / 2}" fill="${o.bg || "rgba(14,24,58,.93)"}" stroke="${o.st || "rgba(255,255,255,.35)"}"/><text x="${x.toFixed(1)}" y="${(y + fs * 0.36).toFixed(1)}" text-anchor="middle" font-size="${fs}" font-weight="700" fill="${o.fg || "#fff"}" font-family="inherit">${esc(t)}</text></g>`;
}
const NAVY_P = "130,0 224,0 198,199 0,224 0,131 149,150";
const GOLD_P = "224,224 422,199 422,292 272,273 291,423 198,423";
const MARK = (x: number, y: number, sz: number, nv = NAVY) =>
  `<g transform="translate(${(x - sz / 2).toFixed(1)} ${(y - sz / 2).toFixed(1)}) scale(${(sz / 423).toFixed(4)})"><polygon points="${NAVY_P}" fill="${nv}"/><polygon points="${GOLD_P}" fill="${GOLD}"/></g>`;

export type Room = { id: string; name: string; x: number; y: number; w: number; d: number; kind: "office" | "ceo" | "meet" | "coffee"; emps?: string[] };
export const ROOMS: Room[] = [
  { id: "ops", name: "مكتب العمليات", x: 1, y: 1, w: 6.5, d: 5.5, kind: "office", emps: ["nawaf"] },
  { id: "ceo", name: "مكتب المدير التنفيذي", x: 9, y: 1, w: 6.5, d: 5.5, kind: "ceo" },
  { id: "strat", name: "مكتب الاستراتيجية", x: 17, y: 1, w: 6, d: 5.5, kind: "office", emps: ["lama"] },
  { id: "creative", name: "مكتب المحتوى والتصميم", x: 1, y: 8, w: 6.5, d: 5.5, kind: "office", emps: ["reem", "sultan"] },
  { id: "meet", name: "غرفة الاجتماعات", x: 9, y: 8, w: 6.5, d: 5.5, kind: "meet" },
  { id: "ads", name: "مكتب الإعلانات والأداء", x: 17, y: 8, w: 6, d: 5.5, kind: "office", emps: ["fahad", "haya"] },
  { id: "infl", name: "مكتب المؤثرين", x: 1, y: 15, w: 6.5, d: 5, kind: "office", emps: ["abdullah"] },
  { id: "coffee", name: "كوفي بار", x: 9, y: 15, w: 6.5, d: 5, kind: "coffee" },
  { id: "rel", name: "علاقات الجمعيات", x: 17, y: 15, w: 6, d: 5, kind: "office", emps: ["jood"] },
];

export const OFFICE_BOUNDS = [-455, -115, 970, 685] as const;

export function buildOfficeSVG(opts: { team: Emp[]; states: Record<string, EmpState>; pending: number; wallSrc: string }): string {
  const byId = Object.fromEntries(opts.team.map((e) => [e.id, e]));
  const TAGS: string[] = [], LABELS: string[] = [];

  function sprite(e: Emp, x: number, y: number) {
    const [a, b] = P(x, y, 0.4), sc = 0.4, k = opts.states[e.id] || "idle", boss = e.id === "nawaf";
    let t = pill(a, b - 50, e.name, { fs: 12, attr: ` data-emp="${e.id}"`, bg: boss ? GOLD : undefined, fg: boss ? NAVY : undefined });
    if (k === "working")
      t += `<g class="office-bub" data-emp="${e.id}"><rect x="${(a + 18).toFixed(1)}" y="${(b - 84).toFixed(1)}" width="36" height="18" rx="9" fill="#fff"/>${[27, 36, 45].map((dx) => `<circle cx="${(a + dx).toFixed(1)}" cy="${(b - 75).toFixed(1)}" r="2.5" fill="${NAVY}"/>`).join("")}</g>`;
    else if (k === "review")
      t += `<g class="office-alert" data-emp="${e.id}"><circle cx="${(a + 28).toFixed(1)}" cy="${(b - 76).toFixed(1)}" r="10" fill="#e8590c"/><text x="${(a + 28).toFixed(1)}" y="${(b - 71.5).toFixed(1)}" text-anchor="middle" font-size="13" font-weight="700" fill="#fff">!</text></g>`;
    TAGS.push(t);
    return `<g data-emp="${e.id}"><g transform="translate(${(a - 100 * sc).toFixed(1)} ${(b - 150 * sc).toFixed(1)}) scale(${sc})">${person(e.id)}</g></g>`;
  }
  function deskSet(x: number, y: number, e?: Emp) {
    let h = box(x + 0.6, y - 1.05, 0, 0.6, 0.25, 1.25, "#2c3140");
    if (e) h += sprite(e, x + 0.9, y - 0.45);
    h += box(x, y, 0, 1.8, 1, 0.75, "#a8774c") + box(x + 0.6, y + 0.15, 0.75, 0.6, 0.1, 0.45, "#1e2433");
    const [a, b] = P(x + 0.9, y + 0.2, 1.02);
    return h + MARK(a, b, 11);
  }
  function contents(r: Room) {
    const { x, y, w, d } = r;
    let h = "";
    if (r.kind === "office") {
      h += plant(x + w - 0.9, y + 0.3);
      for (let i = 0; i < 2; i++) h += deskSet(x + 0.9 + (i * (w - 1)) / 2, y + 2.3, byId[r.emps?.[i] ?? ""]);
      h += box(x + 0.3, y + d - 1.2, 0, 0.5, 0.9, 0.9, "#3b4a7a") + plant(x + w - 0.9, y + d - 1.1);
    } else if (r.kind === "ceo") {
      { const [a, b] = P(x + 3.3, y, 0.75); h += MARK(a, b, 18, "#fff"); }
      h += plant(x + 0.4, y + 0.4) + plant(x + w - 0.9, y + 0.4) + box(x + 2.7, y + 0.9, 0, 1, 0.3, 1.7, "#3a2a1a") + box(x + 1.6, y + 2, 0, 3.4, 1.3, 0.8, "#6e4a2c") + box(x + 2.9, y + 2.15, 0.8, 0.8, 0.1, 0.5, "#1e2433") + box(x + 1, y + d - 1.4, 0, 2.6, 0.9, 0.45, "#4b5a8c") + box(x + 1, y + d - 0.6, 0, 2.6, 0.25, 0.85, "#3f4c78");
      const [a, b] = P(x + 3.2, y + 1.1, 2.2);
      TAGS.push(pill(a, b, "مكتبك", { fs: 12, bg: GOLD, fg: NAVY, st: GOLD, attr: ' data-room="ceo"' }));
      if (opts.pending) {
        const [c, dd] = P(x + 4.6, y + 2.4, 1.1);
        TAGS.push(`<g class="office-alert" data-room="ceo"><circle cx="${c.toFixed(1)}" cy="${dd.toFixed(1)}" r="12" fill="#e8590c" stroke="#fff" stroke-width="2"/><text x="${c.toFixed(1)}" y="${(dd + 4.5).toFixed(1)}" text-anchor="middle" font-size="13" font-weight="700" fill="#fff">${opts.pending}</text></g>`);
      }
    } else if (r.kind === "meet") {
      h += poly([[x + 1.6, y, 0.35], [x + 4.9, y, 0.35], [x + 4.9, y, 1.0], [x + 1.6, y, 1.0]], "#0b1020", GOLD);
      { const [a, b] = P(x + 3.25, y, 0.68); h += MARK(a, b, 14, "#fff"); }
      for (let i = 0; i < 3; i++) h += box(x + 1.9 + i * 1.15, y + 1.5, 0, 0.5, 0.5, 0.55, "#2c3140");
      h += box(x + 1.5, y + 2.2, 0, 3.6, 1.6, 0.7, "#a8774c");
      for (let i = 0; i < 3; i++) h += box(x + 1.9 + i * 1.15, y + 4.0, 0, 0.5, 0.5, 0.55, "#2c3140");
      h += plant(x + 0.4, y + 0.4);
      [[2.4, 3], [4.2, 3]].forEach(([u, v]) => { const [a, b] = P(x + u, y + v, 2.3); h += `<circle class="office-lamp" cx="${a.toFixed(1)}" cy="${b.toFixed(1)}" r="6" fill="#ffd86b" opacity=".9"/>`; });
    } else {
      h += box(x + 0.6, y + 0.6, 0, 4.8, 1, 1, "#e9e4da") + box(x + 1.2, y + 0.75, 1, 0.6, 0.5, 0.65, "#2b2b2b") + box(x + 2.4, y + 0.85, 1, 0.25, 0.25, 0.25, "#ffffff") + box(x + 2.9, y + 0.85, 1, 0.25, 0.25, 0.25, "#ffffff");
      const [a, b] = P(x + 1.5, y + 1, 1.9);
      h += `<path class="office-steam" d="M${(a - 3).toFixed(1)} ${b.toFixed(1)}q-4-6 0-12t0-12M${(a + 4).toFixed(1)} ${b.toFixed(1)}q-4-6 0-12" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round"/>`;
      for (let i = 0; i < 3; i++) h += box(x + 1 + i * 1.4, y + 2.1, 0, 0.45, 0.45, 0.6, "#c79a5b");
      h += box(x + 1.4, y + 3.3, 0, 0.9, 0.9, 0.7, "#a8774c") + box(x + 3.7, y + 3.3, 0, 0.9, 0.9, 0.7, "#a8774c") + plant(x + w - 0.9, y + 0.4) + plant(x + 0.3, y + d - 0.9);
    }
    return h;
  }
  function room(r: Room) {
    const { x, y, w, d } = r, G = "rgba(170,210,255,.14)", GS = "rgba(220,235,255,.55)", F = "rgba(170,210,255,.08)";
    let h = `<g data-room="${r.id}">` + poly([[x, y], [x + w, y], [x + w, y + d], [x, y + d]], r.kind === "ceo" ? "#2e2c58" : r.kind === "coffee" ? "#3e3029" : "#24346a");
    h += poly([[x, y, 0], [x, y + d, 0], [x, y + d, 1.1], [x, y, 1.1]], G, GS) + poly([[x, y, 0], [x + w, y, 0], [x + w, y, 1.1], [x, y, 1.1]], G, GS);
    h += `<polyline points="${pts([[x, y + d, 1.1], [x, y, 1.1], [x + w, y, 1.1]])}" fill="none" stroke="${r.kind === "ceo" ? GOLD : "#c79a5b"}" stroke-width="3"/>`;
    h += contents(r);
    const g1 = x + w / 2 - 0.7, g2 = x + w / 2 + 0.7;
    h += poly([[x + w, y, 0], [x + w, y + d, 0], [x + w, y + d, 0.9], [x + w, y, 0.9]], F, GS) + poly([[x, y + d, 0], [g1, y + d, 0], [g1, y + d, 0.9], [x, y + d, 0.9]], F, GS) + poly([[g2, y + d, 0], [x + w, y + d, 0], [x + w, y + d, 0.9], [g2, y + d, 0.9]], F, GS) + "</g>";
    const [a, b] = P(x + w / 2, y + d - 0.4, 1.5);
    LABELS.push(pill(a, b, r.name, { fs: 14, attr: ` data-room="${r.id}"` }));
    return h;
  }
  // الأرضية والجدران
  let s = box(0, 0, -0.5, FW, FD, 0.5, "#cdc3ab");
  s += `<g stroke="rgba(110,95,70,.5)" stroke-width="1.5" stroke-dasharray="7 7" fill="none">` + [7.25, 14.25].map((v) => `<polyline points="${pts([[0.4, v], [FW - 0.4, v]])}"/>`).join("") + [8.25, 16.25].map((u) => `<polyline points="${pts([[u, 0.4], [u, FD - 0.4]])}"/>`).join("") + "</g>";
  s += poly([[0, 0, 0], [FW, 0, 0], [FW, 0, 4], [0, 0, 4]], "#1b2132");
  [2, 9.5, 17].forEach((u) => {
    s += poly([[u, 0, 0.9], [u + 5, 0, 0.9], [u + 5, 0, 3.4], [u, 0, 3.4]], "url(#sky)", "#3a4566");
    [1.66, 3.33].forEach((o) => (s += `<polyline points="${pts([[u + o, 0, 0.9], [u + o, 0, 3.4]])}" stroke="#3a4566" stroke-width="2"/>`));
  });
  s += poly([[0, 0, 0], [0, FD, 0], [0, FD, 4], [0, 0, 4]], "#141926");
  for (let v = 0.5; v < FD; v += 0.5) s += `<polyline points="${pts([[0, v, 0.05], [0, v, 3.95]])}" stroke="#20273a" stroke-width="2"/>`;
  const [cx, cy] = P(0, FD / 2, 2.05);
  s += `<g transform="matrix(0.866,-0.5,0,1,${cx.toFixed(1)},${cy.toFixed(1)})"><image href="${esc(opts.wallSrc)}" x="-215" y="-39" width="430" height="78" style="filter:drop-shadow(0 0 6px rgba(255,255,255,.35))"/></g>`;
  ROOMS.slice().sort((a, b) => a.x + a.y - (b.x + b.y)).forEach((r) => (s += room(r)));
  return OFFICE_DEFS + s + LABELS.join("") + TAGS.join("");
}
