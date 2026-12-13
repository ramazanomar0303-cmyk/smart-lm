import type { Session, StudentRecord, TeacherAccount } from "./types";

interface DBState {
  teacher: TeacherAccount | null;
  students: Record<string, StudentRecord>;
  created: number;
}

const KEY = "smartBakylau.v2";
const SKEY = "smartBakylau.session";

let onToast: ((msg: string, type?: string) => void) | null = null;
export function registerToastHandler(fn: (msg: string, type?: string) => void) {
  onToast = fn;
}

function blank(): DBState {
  return { teacher: null, students: {}, created: Date.now() };
}

function load(): DBState {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return blank();
    const d = JSON.parse(raw);
    if (!d || typeof d !== "object" || !d.students) return blank();
    return d as DBState;
  } catch {
    return blank();
  }
}

let db: DBState = load();

function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(db));
  } catch (e) {
    console.warn("Сақтау мүмкін болмады", e);
    onToast?.("Браузер жадына сақтау мүмкін болмады", "err");
  }
}

const normCode = (c: string) => String(c || "").trim().toUpperCase().replace(/\s+/g, "");

function newStudent(code: string, cls: string): StudentRecord {
  return {
    code,
    cls: cls || "",
    created: Date.now(),
    lastActive: Date.now(),
    level: null,
    levelHistory: [],
    diag: null,
    attempts: [],
    hints: [],
    chats: 0,
    assigned: [],
    notes: "",
    currentTask: null,
    seeded: false,
  };
}

export const Store = {
  get db() {
    return db;
  },
  save,
  normCode,
  reload() {
    db = load();
  },
  session(): Session | null {
    try {
      return JSON.parse(sessionStorage.getItem(SKEY) || localStorage.getItem(SKEY) || "null");
    } catch {
      return null;
    }
  },
  setSession(s: Session | null) {
    const v = s ? JSON.stringify(s) : null;
    if (v) {
      localStorage.setItem(SKEY, v);
      sessionStorage.setItem(SKEY, v);
    } else {
      localStorage.removeItem(SKEY);
      sessionStorage.removeItem(SKEY);
    }
  },
  student(code: string): StudentRecord | null {
    return db.students[normCode(code)] || null;
  },
  ensureStudent(code: string, cls?: string): StudentRecord {
    const c = normCode(code);
    if (!db.students[c]) db.students[c] = newStudent(c, cls || "");
    else if (cls && !db.students[c].cls) db.students[c].cls = cls;
    db.students[c].lastActive = Date.now();
    save();
    return db.students[c];
  },
  students(): StudentRecord[] {
    return Object.values(db.students);
  },
  removeStudent(code: string) {
    delete db.students[normCode(code)];
    save();
  },
  async hash(s: string): Promise<string> {
    try {
      const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("sb-salt:" + s));
      return Array.from(new Uint8Array(buf))
        .map(b => b.toString(16).padStart(2, "0"))
        .join("");
    } catch {
      let h = 5381;
      for (const ch of "sb-salt:" + s) h = ((h << 5) + h + ch.charCodeAt(0)) | 0;
      return "f" + (h >>> 0).toString(16);
    }
  },
  async registerTeacher(name: string, login: string, pass: string) {
    db.teacher = {
      name,
      login: login.trim().toLowerCase(),
      pass: await this.hash(pass),
      created: Date.now(),
    };
    save();
  },
  async checkTeacher(login: string, pass: string): Promise<boolean> {
    if (!db.teacher) return false;
    return db.teacher.login === login.trim().toLowerCase() && db.teacher.pass === (await this.hash(pass));
  },
  exportStudent(code: string) {
    const s = this.student(code);
    return { type: "smart-bakylau-student", version: 2, exported: Date.now(), student: s };
  },
  exportAll() {
    return { type: "smart-bakylau-class", version: 2, exported: Date.now(), students: db.students };
  },
  importPayload(obj: unknown): number {
    const payload = obj as {
      type?: string;
      student?: StudentRecord;
      students?: Record<string, StudentRecord>;
    };
    let list: StudentRecord[] = [];
    if (payload && payload.type === "smart-bakylau-student" && payload.student) list = [payload.student];
    else if (payload && payload.type === "smart-bakylau-class" && payload.students) list = Object.values(payload.students);
    else throw new Error("Файл форматы танылмады");

    let n = 0;
    for (const s of list) {
      if (!s || !s.code) continue;
      const c = normCode(s.code);
      const cur = db.students[c];
      if (!cur) {
        db.students[c] = Object.assign(newStudent(c, s.cls), s, { code: c });
        n++;
        continue;
      }
      const seen = new Set(cur.attempts.map(a => a.ts + a.taskId));
      for (const a of s.attempts || []) if (!seen.has(a.ts + a.taskId)) cur.attempts.push(a);
      cur.attempts.sort((a, b) => a.ts - b.ts);
      const hs = new Set(cur.hints.map(h => h.ts));
      for (const h of s.hints || []) if (!hs.has(h.ts)) cur.hints.push(h);
      if (s.diag && (!cur.diag || s.diag.date > cur.diag.date)) cur.diag = s.diag;
      if ((s.lastActive || 0) > (cur.lastActive || 0)) {
        cur.level = s.level;
        cur.lastActive = s.lastActive;
        cur.levelHistory = s.levelHistory || cur.levelHistory;
      }
      cur.chats = Math.max(cur.chats || 0, s.chats || 0);
      cur.cls = cur.cls || s.cls;
      n++;
    }
    save();
    return n;
  },
  resetAll(keepTeacher = true) {
    const t = db.teacher;
    db = blank();
    if (keepTeacher) db.teacher = t;
    save();
  },
};

export function encodeShare(obj: unknown): string {
  const bytes = new TextEncoder().encode(JSON.stringify(obj));
  let bin = "";
  bytes.forEach(b => (bin += String.fromCharCode(b)));
  return "SB2:" + btoa(bin);
}

export function decodeShare(str: string): unknown {
  const trimmed = String(str).trim();
  if (trimmed.startsWith("{")) return JSON.parse(trimmed);
  if (!trimmed.startsWith("SB2:")) throw new Error("Код «SB2:» деп басталуы керек");
  const bin = atob(trimmed.slice(4).replace(/\s+/g, ""));
  const bytes = Uint8Array.from(bin, c => c.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes));
}

export function downloadFile(name: string, content: string, mime = "application/json") {
  const blob = new Blob([content], { type: mime + ";charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 500);
}
