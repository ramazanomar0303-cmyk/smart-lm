import { DIAGNOSTIC_TEST, ERROR_ADVICE_STUDENT, ERROR_CATS, objByCode, OBJECTIVES, taskById, TASKS } from "./data";
import { Store } from "./store";
import type { DiagResult, ErrorCategory, LevelCode, RiskZone, StudentRecord, Task } from "./types";

const DAY = 86400000;

export interface ObjStats {
  attempts: number;
  solved: number;
  tried: number;
  fails: number;
  mastery: number | null;
  diag: number | null;
}

export interface StudentMetrics {
  total: number;
  okCount: number;
  successRate: number;
  solved: number;
  tried: number;
  errs: Partial<Record<ErrorCategory, number>>;
  topError: ErrorCategory | null;
  byObj: Record<string, ObjStats>;
  weakObj: string | null;
  streakFail: number;
  hintsUsed: number;
  hintsPerTask: number;
  avgTime: number;
  firstTry: number;
  lastTs: number;
  trend: number | null;
  infinite: number;
}

export interface RiskAssessment {
  score: number;
  zone: RiskZone;
  reasons: string[];
  M: StudentMetrics;
}

export interface Recommendation {
  pr: number;
  t: string;
  a: string[];
  why?: string;
}

function metrics(st: StudentRecord): StudentMetrics {
  const A = st.attempts || [];
  const total = A.length;
  const okCount = A.filter(a => a.ok).length;
  const solvedSet = new Set(A.filter(a => a.ok).map(a => a.taskId));
  const triedSet = new Set(A.map(a => a.taskId));
  const errs: Partial<Record<ErrorCategory, number>> = {};
  A.filter(a => !a.ok && a.cat).forEach(a => {
    if (a.cat) errs[a.cat] = (errs[a.cat] || 0) + 1;
  });
  const topError = (Object.entries(errs).sort((a, b) => (b[1] || 0) - (a[1] || 0))[0]?.[0] as ErrorCategory) || null;

  const byObj: Record<string, ObjStats> = {};
  for (const o of OBJECTIVES) {
    const oa = A.filter(a => a.obj === o.code);
    const solved = new Set(oa.filter(a => a.ok).map(a => a.taskId)).size;
    const tried = new Set(oa.map(a => a.taskId)).size;
    const diagP = st.diag?.byObj?.[o.code]?.percent;
    const w: Record<LevelCode, number> = { A: 1, B: 1.5, C: 2 };
    const solvedW = [...new Set(oa.filter(a => a.ok).map(a => a.taskId))].reduce(
      (s, id) => s + (w[taskById[id]?.level || "A"] || 1),
      0
    );
    const maxW = TASKS.filter(t => t.obj === o.code).reduce((s, t) => s + w[t.level], 0);
    const taskP = maxW ? (solvedW / maxW) * 100 : 0;
    let mastery: number | null = null;
    if (oa.length || diagP != null) {
      mastery = Math.round(diagP != null ? (oa.length ? taskP * 0.7 + diagP * 0.3 : diagP) : taskP);
    }
    byObj[o.code] = {
      attempts: oa.length,
      solved,
      tried,
      fails: oa.filter(a => !a.ok).length,
      mastery,
      diag: diagP ?? null,
    };
  }
  const objList = Object.entries(byObj).filter(([, v]) => v.mastery != null);
  const weakObj = objList.length ? objList.sort((a, b) => (a[1].mastery ?? 0) - (b[1].mastery ?? 0))[0][0] : null;

  let streakFail = 0;
  for (let i = A.length - 1; i >= 0 && !A[i].ok; i--) streakFail++;

  const hintsUsed = (st.hints || []).length;
  const avgTime = total ? Math.round(A.reduce((s, a) => s + (a.time || 0), 0) / total) : 0;
  const firstTry = [...triedSet].filter(id => {
    const f = A.find(a => a.taskId === id);
    return f && f.ok;
  }).length;
  const lastTs = Math.max(st.lastActive || 0, ...A.map(a => a.ts));

  const early = A.slice(0, Math.min(10, Math.floor(total / 2)));
  const late = A.slice(-Math.min(10, Math.floor(total / 2)));
  const rate = (arr: typeof A) => (arr.length ? Math.round((arr.filter(a => a.ok).length / arr.length) * 100) : null);
  const earlyRate = rate(early);
  const lateRate = rate(late);
  const trend = total >= 6 && earlyRate != null && lateRate != null ? lateRate - earlyRate : null;

  return {
    total,
    okCount,
    successRate: total ? Math.round((okCount / total) * 100) : 0,
    solved: solvedSet.size,
    tried: triedSet.size,
    errs,
    topError,
    byObj,
    weakObj,
    streakFail,
    hintsUsed,
    hintsPerTask: triedSet.size ? +(hintsUsed / triedSet.size).toFixed(1) : 0,
    avgTime,
    firstTry,
    lastTs,
    trend,
    infinite: errs.infinite || 0,
  };
}

function risk(st: StudentRecord): RiskAssessment {
  const M = metrics(st);
  const reasons: string[] = [];
  let score = 0;
  const d = st.diag?.percent;
  if (d != null && d < 50) {
    score += 30;
    reasons.push(`Диагностика ${d}% (< 50%)`);
  } else if (d != null && d < 70) {
    score += 15;
    reasons.push(`Диагностика ${d}%`);
  }
  if (M.total >= 3 && M.successRate < 35) {
    score += 25;
    reasons.push(`Сәтті тексерулер тек ${M.successRate}%`);
  } else if (M.total >= 3 && M.successRate < 55) {
    score += 12;
    reasons.push(`Сәтті тексерулер ${M.successRate}%`);
  }
  if (M.streakFail >= 3) {
    score += 15;
    reasons.push(`Қатарынан ${M.streakFail} сәтсіз әрекет`);
  }
  if (st.level === "A") {
    score += 10;
    reasons.push("A деңгейінде");
  }
  if (M.hintsPerTask >= 2) {
    score += 8;
    reasons.push(`Кеңеске тәуелділік (${M.hintsPerTask}/тапсырма)`);
  }
  if (M.infinite >= 2) {
    score += 8;
    reasons.push(`${M.infinite} рет шексіз цикл`);
  }
  const weak = Object.entries(M.byObj).filter(([, v]) => v.mastery != null && v.mastery < 40);
  if (weak.length >= 2) {
    score += 10;
    reasons.push(`${weak.length} оқу мақсаты < 40%`);
  }
  if (M.lastTs && Date.now() - M.lastTs > 7 * DAY) {
    score += 10;
    reasons.push("7 күннен астам белсенділік жоқ");
  }
  if (M.total === 0 && !st.diag) {
    reasons.push("Әлі жұмыс бастамаған");
  }
  if (M.trend != null && M.trend >= 20) {
    score -= 10;
    reasons.push(`Оң динамика (+${M.trend}%)`);
  }
  score = Math.max(0, Math.min(100, score));
  const zone: RiskZone = M.total === 0 && !st.diag ? "none" : score >= 45 ? "red" : score >= 22 ? "yellow" : "green";
  return { score, zone, reasons, M };
}

const ZONE: Record<RiskZone, { label: string; cls: string }> = {
  red: { label: "Жоғары қауіп", cls: "red" },
  yellow: { label: "Назар керек", cls: "yellow" },
  green: { label: "Тұрақты", cls: "green" },
  none: { label: "Дерек жоқ", cls: "grey" },
};

const ERR_RECS: Record<ErrorCategory, { t: string; a: string[] }> = {
  syntax: {
    t: "Синтаксис бойынша мақсатты жұмыс",
    a: [
      "«Қатені тап» карточкалары: қос нүктесі, жақшасы жоқ 5 код үзіндісі — оқушы түзетеді.",
      "Тақтада if/while/for жолдарының «үлгі-қалыбын» ілу: кілт сөз → шарт → «:».",
      "Тренажердің A деңгейіндегі үлгісі бар тапсырмаларын беру.",
    ],
  },
  indentation: {
    t: "Шегініс дағдысын қалыптастыру",
    a: [
      "Блок-сызбаны кодпен қатар салу: әр блок — бір шегініс деңгейі.",
      "Код жолдарын қағаз карточкаларға бөліп, дұрыс шегініспен құрастыру ойыны.",
      "Редактордағы Tab пернесін қолдануды көрсету (4 бос орын).",
    ],
  },
  infinite: {
    t: "Цикл айнымалысын бақылау",
    a: [
      "Трассировка кестесі: i | шарт | әрекет — 3–4 қадамды қолмен толтыру.",
      "«Бағдарлама неге тоқтамайды?» — шексіз циклі бар 3 кодты талдау.",
      "Ереже-жадынама: бастапқы мән → шарт → өзгерту (3 қадам).",
    ],
  },
  runtime: {
    t: "Деректер түрлері мен енгізу",
    a: [
      "input() → str, int(input()) → int айырмашылығын мысалмен көрсету.",
      "Қате хабарламасын оқуға үйрету: қате түрі + жол нөмірі.",
      "Айнымалыны жариялау тәртібі: алдымен мән беру, сосын қолдану.",
    ],
  },
  logic: {
    t: "Алгоритмдік ойлауды дамыту",
    a: [
      "range(start, stop, step) шекараларын сан түзуінде көрсету (stop кірмейді).",
      "Шешімді шекаралық мәндермен (0, 1, N) тексеруге үйрету.",
      "Жұптық бағдарламалау: күшті оқушымен бірге код жазу (pair programming).",
    ],
  },
};

const OBJ_RECS: Record<string, string> = {
  "8.3.1.1": "if-elif-else: шарттардың ретін блок-сызба арқылы талдау, шекаралық мәндермен (75, 90) тест жасау.",
  "8.3.2.1": "while: санауышты басқару, цифрлармен жұмыс (% 10, // 10) бойынша трассировка жаттығулары.",
  "8.3.3.1": "for/range: range() параметрлерін сан түзуінде модельдеу, «неше рет қайталанады?» сұрақтары.",
  "8.3.3.2": "break/continue: екі оператордың айырмашылығын салыстыру кестесімен, «болжа → тексер» тапсырмалары.",
};

function recommendations(st: StudentRecord): Recommendation[] {
  const R = risk(st);
  const M = R.M;
  const recs: Recommendation[] = [];
  if (!st.diag) {
    recs.push({
      pr: 1,
      t: "Диагностикалық тест тапсырту",
      a: ["Бастапқы деңгейді анықтау үшін 12 сұрақтық тестті орындату (≈10 мин)."],
    });
  }
  if (M.topError && ERR_RECS[M.topError]) {
    recs.push({
      pr: 1,
      ...ERR_RECS[M.topError],
      why: `Басым қате: ${ERROR_CATS[M.topError].label} (${M.errs[M.topError]} рет)`,
    });
  }
  const weakObjs = Object.entries(M.byObj)
    .filter(([, v]) => v.mastery != null && v.mastery < 60)
    .sort((a, b) => (a[1].mastery ?? 0) - (b[1].mastery ?? 0));
  if (weakObjs.length) {
    recs.push({
      pr: 2,
      t: "Әлсіз оқу мақсаттарын қайталау",
      a: weakObjs.map(([c, v]) => `${c} (${v.mastery}%): ${OBJ_RECS[c]}`),
      why: "Меңгеру деңгейі 60%-дан төмен",
    });
  }
  if (M.streakFail >= 3) {
    recs.push({
      pr: 1,
      t: "Жедел жеке көмек (сабақ ішінде)",
      a: [
        "Оқушының қасына барып, соңғы кодын бірге талдау (2–3 мин).",
        "Тапсырманы кіші қадамдарға бөліп беру.",
        "Сәттілік сезімін қайтару үшін бір деңгей төмен тапсырма беру.",
      ],
      why: `Қатарынан ${M.streakFail} сәтсіз әрекет`,
    });
  }
  if (M.hintsPerTask >= 2) {
    recs.push({
      pr: 2,
      t: "Кеңеске тәуелділікті азайту",
      a: [
        "Кеңес сұрамас бұрын «өзім не түсіндім?» деп 1 сөйлем жазғызу.",
        "3-кеңесті (үлгі) тек 2 әрекеттен кейін ашуға келісу.",
      ],
      why: `Бір тапсырмаға ${M.hintsPerTask} кеңес`,
    });
  }
  if (M.lastTs && Date.now() - M.lastTs > 7 * DAY) {
    recs.push({
      pr: 2,
      t: "Белсенділікті қалпына келтіру",
      a: [
        "Оқушымен жеке сөйлесу, қызығушылығын анықтау.",
        "Үй тапсырмасы ретінде A деңгейінің 2 тапсырмасын беру.",
        "Ата-анамен байланыс (қажет болса).",
      ],
    });
  }
  if (st.level === "A" && M.solved >= 2) {
    recs.push({
      pr: 3,
      t: "Деңгейді көтеруге дайындау",
      a: ["A деңгейінде тұрақты нәтиже бар — B деңгейінің бір тапсырмасын мұғалім қолдауымен беру."],
    });
  }
  if (M.trend != null && M.trend >= 20) {
    recs.push({
      pr: 3,
      t: "Оң динамиканы бекіту",
      a: [`Соңғы әрекеттердегі сәттілік +${M.trend}% өсті — оқушыны мадақтап, жетістігін атап өту.`],
    });
  }
  if (!recs.length) {
    recs.push({
      pr: 3,
      t: "Дамыту бағыты",
      a: [
        "C деңгейіндегі тапсырмалар мен олимпиадалық есептер ұсыну.",
        "Оқушыны сыныптасына консультант (тьютор) ретінде тарту.",
      ],
    });
  }
  return recs.sort((a, b) => a.pr - b.pr);
}

function suggestTask(st: StudentRecord): Task {
  const M = metrics(st);
  const obj = M.weakObj || OBJECTIVES[0].code;
  const lvl = st.level || "A";
  const solved = new Set((st.attempts || []).filter(a => a.ok).map(a => a.taskId));
  const order: LevelCode[] = lvl === "C" ? ["C", "B", "A"] : lvl === "B" ? ["B", "A", "C"] : ["A", "B", "C"];
  for (const L of order) {
    const t = TASKS.find(x => x.obj === obj && x.level === L && !solved.has(x.id));
    if (t) return t;
  }
  return TASKS.find(x => !solved.has(x.id)) || TASKS[0];
}

function aiReport(st: StudentRecord): string {
  const R = risk(st);
  const M = R.M;
  const parts: string[] = [];
  parts.push(
    `${st.code}${st.cls ? " (" + st.cls + ")" : ""} — ағымдағы деңгейі ${st.level || "анықталмаған"}, қауіп бағасы ${R.score}/100 (${ZONE[R.zone].label.toLowerCase()}).`
  );
  if (st.diag) {
    const objs = Object.entries(st.diag.byObj)
      .map(([c, v]) => `${objByCode[c].short} ${v.percent}%`)
      .join(", ");
    parts.push(`Диагностикалық тест: ${st.diag.percent}% (${objs}).`);
  }
  if (M.total) {
    parts.push(
      `Барлығы ${M.total} тексеру жасалды, оның ${M.successRate}%-ы сәтті; ${M.solved} тапсырма шешілді, ${M.firstTry}-і бірінші әрекеттен. Бір әрекетке орта есеппен ${M.avgTime} сек жұмсалады.`
    );
  }
  if (M.topError) {
    parts.push(
      `Басым қиындық — ${ERROR_CATS[M.topError].label.toLowerCase()} (${M.errs[M.topError]} рет). ${ERROR_ADVICE_STUDENT[M.topError]}`
    );
  }
  const strong = Object.entries(M.byObj)
    .filter(([, v]) => v.mastery != null && v.mastery >= 70)
    .map(([c]) => objByCode[c].short);
  const weak = Object.entries(M.byObj)
    .filter(([, v]) => v.mastery != null && v.mastery < 50)
    .map(([c]) => objByCode[c].short);
  if (strong.length) parts.push(`Күшті жақтары: ${strong.join(", ")}.`);
  if (weak.length) parts.push(`Қолдау қажет: ${weak.join(", ")}.`);
  if (M.trend != null) {
    parts.push(
      M.trend > 0
        ? `Динамика оң: соңғы әрекеттерде сәттілік ${M.trend}%-ға артқан.`
        : M.trend < 0
          ? `Динамика теріс: соңғы әрекеттерде сәттілік ${-M.trend}%-ға төмендеген.`
          : "Динамика тұрақты."
    );
  }
  if (!M.total && !st.diag) parts.push("Оқушы әлі тест тапсырмаған және тренажерде жұмыс істемеген.");
  return parts.join(" ");
}

function classStats(list: StudentRecord[]) {
  const rs = list.map(s => ({ s, r: risk(s) }));
  const withData = rs.filter(x => x.r.zone !== "none");
  const diag = list.filter(s => s.diag).map(s => s.diag!.percent);
  const errs: Partial<Record<ErrorCategory, number>> = {};
  const objM: Record<string, number[]> = {};
  const levels: Record<string, number> = { A: 0, B: 0, C: 0, "—": 0 };
  for (const { s, r } of rs) {
    for (const [k, v] of Object.entries(r.M.errs)) {
      const key = k as ErrorCategory;
      errs[key] = (errs[key] || 0) + (v || 0);
    }
    for (const [c, v] of Object.entries(r.M.byObj)) {
      if (v.mastery != null) (objM[c] ||= []).push(v.mastery);
    }
    levels[s.level || "—"] = (levels[s.level || "—"] || 0) + 1;
  }
  const allA = list.flatMap(s => s.attempts || []);
  return {
    n: list.length,
    active: withData.length,
    diagAvg: diag.length ? Math.round(diag.reduce((a, b) => a + b, 0) / diag.length) : null,
    success: allA.length ? Math.round((allA.filter(a => a.ok).length / allA.length) * 100) : null,
    attempts: allA.length,
    red: rs.filter(x => x.r.zone === "red").length,
    yellow: rs.filter(x => x.r.zone === "yellow").length,
    green: rs.filter(x => x.r.zone === "green").length,
    errs,
    levels,
    objAvg: Object.fromEntries(
      OBJECTIVES.map(o => [
        o.code,
        objM[o.code]?.length ? Math.round(objM[o.code].reduce((a, b) => a + b, 0) / objM[o.code].length) : null,
      ])
    ) as Record<string, number | null>,
    rs,
  };
}

function groups(list: StudentRecord[]) {
  const g: Record<string, { s: StudentRecord; r: RiskAssessment }[]> = {};
  for (const s of list) {
    const r = risk(s);
    if (r.zone !== "red" && r.zone !== "yellow") continue;
    const key = r.M.weakObj || "diag";
    (g[key] ||= []).push({ s, r });
  }
  return g;
}

function scoreDiag(answers: Record<string, number>): DiagResult {
  const byObj: Record<string, { correct: number; max: number; percent: number }> = {};
  let ok = 0;
  for (const q of DIAGNOSTIC_TEST) {
    const b = (byObj[q.obj] ||= { correct: 0, max: 0, percent: 0 });
    b.max++;
    if (answers[q.id] === q.correct) {
      b.correct++;
      ok++;
    }
  }
  for (const v of Object.values(byObj)) v.percent = Math.round((v.correct / v.max) * 100);
  const percent = Math.round((ok / DIAGNOSTIC_TEST.length) * 100);
  return {
    answers,
    total: ok,
    max: DIAGNOSTIC_TEST.length,
    percent,
    byObj,
    date: Date.now(),
    level: percent < 45 ? "A" : percent < 80 ? "B" : "C",
  };
}

function seedDemo() {
  const now = Date.now();
  const profiles: {
    code: string;
    cls: string;
    diag: number[];
    level: LevelCode;
    skill: number;
    err: ErrorCategory[];
    days: number;
  }[] = [
    { code: "8A-01", cls: "8А", diag: [0, 1, 1, 0, 0, 2, 0, 2, 0, 0, 1, 0], level: "A", skill: 0.25, err: ["infinite", "indentation", "logic"], days: 1 },
    { code: "8A-02", cls: "8А", diag: [1, 1, 1, 2, 1, 1, 0, 2, 1, 0, 1, 1], level: "B", skill: 0.6, err: ["logic"], days: 0 },
    { code: "8A-03", cls: "8А", diag: [1, 1, 1, 2, 1, 1, 0, 2, 1, 0, 1, 1].map((_, i) => DIAGNOSTIC_TEST[i].correct), level: "C", skill: 0.9, err: ["logic"], days: 0 },
    { code: "8A-04", cls: "8А", diag: [1, 0, 2, 2, 0, 0, 1, 1, 0, 1, 0, 0], level: "A", skill: 0.3, err: ["syntax", "indentation"], days: 2 },
    { code: "8A-05", cls: "8А", diag: [1, 1, 0, 2, 1, 0, 0, 2, 0, 0, 1, 1], level: "B", skill: 0.5, err: ["infinite", "logic"], days: 9 },
    { code: "8Ә-01", cls: "8Ә", diag: [1, 1, 1, 2, 1, 1, 0, 2, 1, 0, 1, 1], level: "B", skill: 0.7, err: ["logic", "runtime"], days: 0 },
    { code: "8Ә-02", cls: "8Ә", diag: [0, 0, 1, 1, 1, 0, 2, 0, 0, 0, 1, 0], level: "A", skill: 0.2, err: ["runtime", "syntax"], days: 3 },
    { code: "8Ә-03", cls: "8Ә", diag: DIAGNOSTIC_TEST.map(q => q.correct), level: "C", skill: 0.85, err: ["logic"], days: 1 },
  ];
  let rnd = 7;
  const rand = () => (rnd = (rnd * 9301 + 49297) % 233280) / 233280;
  for (const p of profiles) {
    const st = Store.ensureStudent(p.code, p.cls);
    Object.assign(st, { attempts: [], hints: [], levelHistory: [], seeded: true });
    const answers = Object.fromEntries(DIAGNOSTIC_TEST.map((q, i) => [q.id, p.diag[i]]));
    st.diag = scoreDiag(answers);
    st.diag.date = now - 14 * DAY;
    let t0 = now - 12 * DAY - p.days * DAY;
    st.level = p.level;
    st.levelHistory.push({ ts: t0, level: p.level, why: "Диагностика" });
    const tasks = TASKS.filter(t => (p.skill > 0.7 ? true : p.skill > 0.45 ? t.level !== "C" : t.level === "A" || (t.level === "B" && rand() < 0.4)));
    for (const t of tasks) {
      let tries = 0;
      let ok = false;
      while (!ok && tries < 4) {
        tries++;
        t0 += (40 + rand() * 200) * 1000 + rand() * DAY * 0.8;
        ok = rand() < p.skill + tries * 0.08;
        const cat = ok ? null : p.err[Math.floor(rand() * p.err.length)];
        st.attempts.push({
          taskId: t.id,
          obj: t.obj,
          level: t.level,
          ok,
          cat,
          ts: Math.min(t0, now - p.days * DAY),
          time: Math.round(40 + rand() * (ok ? 150 : 260)),
          hints: 0,
          msg: cat ? ERROR_CATS[cat].label : "",
        });
        if (!ok && rand() < 0.6) {
          st.hints.push({ ts: Math.min(t0, now - p.days * DAY) + 1, taskId: t.id, step: Math.min(2, tries - 1) });
        }
      }
    }
    st.lastActive = now - p.days * DAY - 3600000;
    st.chats = Math.floor(rand() * 12);
  }
  Store.save();
}

function toCSV(list: StudentRecord[]): string {
  const head = [
    "Оқушы коды",
    "Сынып",
    "Деңгей",
    "Диагностика %",
    ...OBJECTIVES.map(o => o.code + " меңгеру %"),
    "Тексерулер",
    "Сәтті %",
    "Шешілген тапсырма",
    "Кеңестер",
    "Басым қате",
    "Қауіп балы",
    "Аймақ",
    "Себептер",
    "Соңғы белсенділік",
  ];
  const rows = list.map(s => {
    const R = risk(s);
    const M = R.M;
    return [
      s.code,
      s.cls,
      s.level || "",
      s.diag?.percent ?? "",
      ...OBJECTIVES.map(o => M.byObj[o.code].mastery ?? ""),
      M.total,
      M.successRate,
      M.solved,
      M.hintsUsed,
      M.topError ? ERROR_CATS[M.topError].label : "",
      R.score,
      ZONE[R.zone].label,
      R.reasons.join("; "),
      M.lastTs ? new Date(M.lastTs).toLocaleString("kk-KZ") : "",
    ];
  });
  return "\uFEFF" + [head, ...rows].map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(";")).join("\r\n");
}

export const Analytics = {
  metrics,
  risk,
  ZONE,
  recommendations,
  suggestTask,
  aiReport,
  classStats,
  groups,
  seedDemo,
  scoreDiag,
  toCSV,
  ERR_RECS,
  OBJ_RECS,
};
