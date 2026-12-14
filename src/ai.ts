import { ERROR_ADVICE_STUDENT, objByCode, TASKS } from "./data";
import type { CheckResult, StudentRecord, Task, TestCaseResult } from "./types";

export interface StudentMetricsLike {
  solved: number;
  successRate: number;
  topError: keyof typeof ERROR_ADVICE_STUDENT | null;
  weakObj: string | null;
}

let metricsProvider: ((st: StudentRecord) => StudentMetricsLike) | null = null;
export function registerMetricsProvider(fn: (st: StudentRecord) => StudentMetricsLike) {
  metricsProvider = fn;
}

export interface ExplainResult {
  title: string;
  why: string;
  fix: string;
}

export interface StaticIssue {
  kind: "error" | "warn" | "info";
  line: number;
  text: string;
}

export interface HintResult {
  title: string;
  text: string;
  issues: StaticIssue[];
}

export interface KBTopic {
  keys: string[];
  title: string;
  text: string;
  code: string;
  tip: string;
  q: string;
}

export interface ChatContext {
  task?: Task | null;
  code?: string | null;
  lastResult?: CheckResult | null;
  student?: StudentRecord | null;
  hintStep?: number;
}

const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c] || c));

const ERR_TEXT: Record<string, (e?: string | null) => ExplainResult> = {
  NameError: e => {
    const m = /name '(.+?)' is not defined/.exec(e || "");
    const nm = m ? m[1] : "";
    return {
      title: "Айнымалы немесе функция анықталмаған (NameError)",
      why: nm ? `«${nm}» деген атау бағдарламада бұрын жарияланбаған.` : "Бағдарламада әлі жарияланбаған атау қолданылды.",
      fix:
        nm && /^(Print|Input|Int|While|For|If)$/.test(nm)
          ? `Python кіші және бас әріпті ажыратады: «${nm}» емес, «${nm.toLowerCase()}» деп жазыңыз.`
          : "Атаудың дұрыс жазылғанын тексеріңіз (кіші/бас әріп, қазақ әріптері). Айнымалыны қолданбас бұрын оған мән беріңіз, мысалы s = 0.",
    };
  },
  TypeError: e => ({
    title: "Деректер түрінің қатесі (TypeError)",
    why: /str.*int|int.*str|can only concatenate/.test(e || "")
      ? "Мәтін (str) мен санды (int) бірге қолдануға тырыстыңыз. input() әрқашан мәтін қайтарады."
      : "Амал сәйкес емес деректер түріне қолданылды.",
    fix: 'Санды енгізгенде int() қолданыңыз: n = int(input()). Мәтін мен санды print ішінде үтір арқылы бөліңіз: print("Жауап:", s).',
  }),
  ValueError: () => ({
    title: "Мән қатесі (ValueError)",
    why: "int() функциясына сан емес мәтін берілді немесе енгізу форматы сәйкес емес.",
    fix: "Бір жолда бір сан енгізілетінін ескеріңіз. Әр санды жеке input() арқылы оқыңыз.",
  }),
  ZeroDivisionError: () => ({
    title: "Нөлге бөлу (ZeroDivisionError)",
    why: "Бағдарлама санды нөлге бөлуге немесе нөлге қалдық алуға (% 0) тырысты.",
    fix: "range() басын 1-ден бастаңыз немесе бөлгіштің 0 емес екенін if арқылы тексеріңіз.",
  }),
  EOFError: () => ({
    title: "Енгізу деректері таусылды (EOFError)",
    why: "input() тапсырмада берілгеннен көп рет шақырылды.",
    fix: "Қанша сан енгізілетінін шарттан қайта оқыңыз. Мүмкін, input() цикл ішінде артық тұрған шығар.",
  }),
  IndexError: () => ({
    title: "Индекс шектен тыс (IndexError)",
    why: "Тізімде жоқ орынға қатынас болды.",
    fix: "Индекс 0-ден басталатынын және len()-1-ден аспайтынын тексеріңіз.",
  }),
  AttributeError: () => ({
    title: "Атрибут қатесі (AttributeError)",
    why: "Бұл деректер түрінде мұндай әдіс жоқ.",
    fix: "Әдіс атауын тексеріңіз.",
  }),
  UnboundLocalError: () => ({
    title: "Айнымалыға мән берілмеген",
    why: "Айнымалы мән берілмей тұрып қолданылды.",
    fix: "Айнымалыны цикл алдында бастапқы мәнмен жариялаңыз.",
  }),
  RecursionError: () => ({
    title: "Рекурсия тым терең",
    why: "Функция өзін шексіз шақырды.",
    fix: "Тоқтау шартын қосыңыз.",
  }),
};

function explainSyntax(etype: string, msg: string | null, line: number, code: string): ExplainResult {
  const L = (code || "").split("\n");
  const src = (L[(line || 1) - 1] || "").trim();
  const prev = (L[(line || 1) - 2] || "").trim();
  const m = msg || "";
  if (etype === "IndentationError" || etype === "TabError") {
    if (/expected an indented block/.test(m)) {
      return {
        title: `Шегініс жоқ (${line}-жол)`,
        why: "Қос нүктемен (:) аяқталған жолдан кейін блок міндетті түрде шегініспен (4 бос орын) басталуы керек.",
        fix: "if / elif / else / while / for жолынан кейінгі әрекетті 4 бос орын ішке жылжытыңыз. Блок бос болмауы керек (уақытша pass жазуға болады).",
      };
    }
    if (/unexpected indent/.test(m)) {
      return {
        title: `Артық шегініс (${line}-жол)`,
        why: "Бұл жол себепсіз ішке жылжытылған — оның алдында қос нүктемен аяқталған жол жоқ.",
        fix: `${line}-жолды сол жақ шетке немесе алдыңғы жолмен бірдей деңгейге жылжытыңыз.`,
      };
    }
    if (/unindent does not match/.test(m)) {
      return {
        title: `Шегініс деңгейлері сәйкес емес (${line}-жол)`,
        why: "Бір блоктағы жолдар әртүрлі бос орын санымен басталған.",
        fix: "Барлық шегіністерді 4 бос орынға еселі етіңіз (4, 8, 12...). Tab пен бос орынды араластырмаңыз.",
      };
    }
    return {
      title: `Шегініс қатесі (${line}-жол)`,
      why: m,
      fix: "Блоктар 4 бос орын шегініспен жазылатынын тексеріңіз.",
    };
  }
  if (/expected ':'/.test(m) || (/^(if|elif|else|while|for|def)\b/.test(src) && !/:\s*(#.*)?$/.test(src))) {
    return {
      title: `Қос нүкте (:) жоқ (${line}-жол)`,
      why: "if, elif, else, while, for жолдары қос нүктемен аяқталуы тиіс.",
      fix: `${line}-жолдың соңына «:» қойыңыз: ${src.replace(/\s*$/, "")}:`,
    };
  }
  if (/'=' .*?==|Maybe you meant '=='|cannot assign to/.test(m) || (/^(if|elif|while)\b/.test(src) && /[^=!<>]=[^=]/.test(src))) {
    return {
      title: `Салыстыру орнына меншіктеу (${line}-жол)`,
      why: "Шартта «=» (мән беру) қолданылған. Салыстыру үшін «==» керек.",
      fix: "Мысалы: if n % 2 == 0:",
    };
  }
  if (/was never closed|unmatched|parenthesis|'\(' was/.test(m)) {
    return {
      title: `Жақша жабылмаған (${line}-жол)`,
      why: "Ашылған жақшаның жұбы жоқ немесе артық жақша бар.",
      fix: "Әр «(» белгісіне бір «)» сәйкес келетінін санап шығыңыз. Мысалы: int(input())",
    };
  }
  if (/unterminated string|EOL while scanning/.test(m)) {
    return {
      title: `Тырнақша жабылмаған (${line}-жол)`,
      why: "Мәтін тырнақшамен басталып, жабылмай қалған.",
      fix: 'Мәтінді екі жағынан бірдей тырнақшамен қоршаңыз: "Жұп"',
    };
  }
  if (/invalid character|invalid non-printable/.test(m)) {
    return {
      title: `Рұқсат етілмеген таңба (${line}-жол)`,
      why: "Кодта қазақша тырнақша «», ұзын сызықша немесе басқа таңба бар.",
      fix: 'Тырнақшаны ағылшын тіліндегі " белгісіне ауыстырыңыз, сызықшаны «-» белгісіне.',
    };
  }
  if (/invalid syntax/.test(m) && /^else\s+\S/.test(src)) {
    return {
      title: `else шартсыз жазылады (${line}-жол)`,
      why: "else жолында шарт болмайды.",
      fix: "Шарт керек болса elif қолданыңыз, әйтпесе жай ғана «else:» деп жазыңыз.",
    };
  }
  if (/^(elif|else)/.test(src)) {
    return {
      title: `elif/else орны дұрыс емес (${line}-жол)`,
      why: "elif және else өзіне сәйкес if-пен бірдей шегініс деңгейінде тұруы керек.",
      fix: "elif/else жолын if жолымен бір тік сызыққа келтіріңіз.",
    };
  }
  return {
    title: `Синтаксистік қате (${line}-жол)`,
    why: `Python бұл жолды түсінбеді${prev ? "; алдыңғы жолды да тексеріңіз" : ""}. Түпнұсқа хабарлама: ${m}`,
    fix: "Қос нүкте, жақша, тырнақша және кілт сөздердің дұрыс жазылғанын тексеріңіз.",
  };
}

function detectStuckLoop(code: string): string | null {
  const L = code.split("\n");
  for (let i = 0; i < L.length; i++) {
    const m = /^(\s*)while\s+(.+?):\s*(#.*)?$/.exec(L[i]);
    if (!m) continue;
    const ind = m[1].length;
    const cond = m[2];
    if (/^True$|^1$/.test(cond.trim())) {
      let hasBreak = false;
      for (let j = i + 1; j < L.length; j++) {
        const l = L[j];
        if (l.trim() && l.search(/\S/) <= ind) break;
        if (/\bbreak\b/.test(l)) hasBreak = true;
      }
      if (!hasBreak) return "break";
      continue;
    }
    const vars = (cond.match(/[A-Za-z_]\w*/g) || []).filter(v => !/^(and|or|not|True|False|len|int|in|is)$/.test(v));
    const body: string[] = [];
    for (let j = i + 1; j < L.length; j++) {
      const l = L[j];
      if (l.trim() && l.search(/\S/) <= ind) break;
      body.push(l);
    }
    const b = body.join("\n");
    for (const v of vars) {
      const re = new RegExp(`(^|\\s)${v}\\s*([+\\-*/%]|//)?=(?!=)|\\b${v}\\s*,|input\\(`);
      if (!re.test(b)) return v;
    }
  }
  return null;
}

function analyze(code: string, task?: Task | null): StaticIssue[] {
  const out: StaticIssue[] = [];
  const L = code.split("\n");
  L.forEach((raw, i) => {
    const l = raw.replace(/#.*$/, "").trimEnd();
    const t = l.trim();
    const n = i + 1;
    if (/^(if|elif|while|for|else|def)\b/.test(t) && !t.endsWith(":")) {
      out.push({ kind: "error", line: n, text: `${n}-жол: «${t.split(/\s/)[0]}» жолы қос нүктемен (:) аяқталуы керек.` });
    }
    if (/^(if|elif|while)\b/.test(t) && /[^=!<>]=[^=]/.test(t.replace(/[<>!=]=/g, ""))) {
      out.push({ kind: "error", line: n, text: `${n}-жол: шартта «=» емес, салыстыру «==» қолданылады.` });
    }
    if (/[«»“”]/.test(raw)) {
      out.push({ kind: "error", line: n, text: `${n}-жол: «» немесе “” тырнақшалары жұмыс істемейді — " белгісін қолданыңыз.` });
    }
    if (/\b(Print|Input|While|For|If|Else|Elif|Int|Range)\s*\(?/.test(t)) {
      out.push({ kind: "error", line: n, text: `${n}-жол: кілт сөздер мен функциялар кіші әріппен жазылады (print, input, while...).` });
    }
    if (raw.search(/\S/) > 0 && raw.search(/\S/) % 4 !== 0 && !raw.includes("\t")) {
      out.push({ kind: "warn", line: n, text: `${n}-жол: шегініс ${raw.search(/\S/)} бос орын. Python-да 4 бос орын (немесе 8, 12) қолданылады.` });
    }
    if (/\binput\(\)/.test(t) && /[-+*/%<>]/.test(t) && !/int\(\s*input/.test(t)) {
      out.push({ kind: "warn", line: n, text: `${n}-жол: input() мәтін қайтарады. Сан керек болса int(input()) жазыңыз.` });
    }
    if (/=\s*input\(\)\s*$/.test(t) && task && task.tests.some(x => /^-?\d+$/.test(x[0].split("\n")[0])) && !/p\s*=/.test(t)) {
      out.push({ kind: "warn", line: n, text: `${n}-жол: сан енгізілетін болса, int(input()) қолданыңыз — әйтпесе салыстыру мен есептеу дұрыс жұмыс істемейді.` });
    }
    if (/\bn\s*=\s*n\s*\/\s*10\b|\bn\s*\/=\s*10/.test(t)) {
      out.push({ kind: "error", line: n, text: `${n}-жол: «/» бөлшек сан береді. Соңғы цифрды алып тастау үшін бүтін бөлу «//» керек.` });
    }
    if (/range\(\s*1\s*,\s*n\s*\)/.test(t) && task && /n \+ 1|N-ге дейін|N²|N!|N-нің/.test(task.prompt + task.solution)) {
      out.push({ kind: "warn", line: n, text: `${n}-жол: range(1, n) соңғы n санын қамтымайды. n санын қосу үшін range(1, n + 1) жазыңыз.` });
    }
    if (/\bfact\s*=\s*0\b/.test(t)) {
      out.push({ kind: "error", line: n, text: `${n}-жол: көбейтіндінің бастапқы мәні 0 болса, нәтиже әрқашан 0. fact = 1 деп бастаңыз.` });
    }
    if (/^\s*(else|elif)\b/.test(raw) && i > 0) {
      const ind = raw.search(/\S/);
      let found = false;
      for (let j = i - 1; j >= 0; j--) {
        const p = L[j];
        if (!p.trim()) continue;
        const pi = p.search(/\S/);
        if (pi < ind) break;
        if (pi === ind && /^\s*(if|elif)\b/.test(p)) {
          found = true;
          break;
        }
        if (pi === ind && !/^\s*(if|elif|else)\b/.test(p)) break;
      }
      if (!found) {
        out.push({ kind: "error", line: n, text: `${n}-жол: ${t.split(/\W/)[0]} өзіне сәйкес if-пен бірдей шегініс деңгейінде тұруы керек.` });
      }
    }
  });
  for (let i = 0; i < L.length - 1; i++) {
    const t = L[i].replace(/#.*$/, "").trimEnd();
    if (t.endsWith(":")) {
      let j = i + 1;
      while (j < L.length && !L[j].replace(/#.*$/, "").trim()) j++;
      const ind = L[i].search(/\S/);
      if (j >= L.length || L[j].search(/\S/) <= ind) {
        out.push({ kind: "error", line: i + 2, text: `${i + 2}-жол: «${t.trim().split(/\s/)[0]}» жолынан кейін шегініспен жазылған блок болуы керек (4 бос орын).` });
      }
    }
  }
  const stuck = detectStuckLoop(code);
  if (stuck === "break") out.push({ kind: "error", line: 0, text: "while True циклінде break жоқ — бағдарлама ешқашан тоқтамайды." });
  else if (stuck) out.push({ kind: "error", line: 0, text: `while циклінде «${stuck}» айнымалысы өзгермейді — шексіз цикл қаупі! Цикл ішінде оның мәнін өзгертіңіз.` });
  if (!/print\s*\(/.test(code)) out.push({ kind: "warn", line: 0, text: "Кодта print() жоқ — нәтиже экранға шықпайды." });
  if (task) {
    if (task.obj === "8.3.3.2" && /continue/.test(task.prompt) && !/\bcontinue\b/.test(code)) {
      out.push({ kind: "info", line: 0, text: "Тапсырма continue операторын қолдануды талап етеді." });
    }
    if (task.obj === "8.3.3.2" && /break/.test(task.prompt) && !/\bbreak\b/.test(code)) {
      out.push({ kind: "info", line: 0, text: "Тапсырма break операторын қолдануды талап етеді." });
    }
    if (task.obj === "8.3.2.1" && !/\bwhile\b/.test(code)) {
      out.push({ kind: "info", line: 0, text: "Бұл оқу мақсаты while циклін қолдануды көздейді." });
    }
    if (task.obj === "8.3.3.1" && !/\bfor\b/.test(code)) {
      out.push({ kind: "info", line: 0, text: "Бұл оқу мақсаты for циклін қолдануды көздейді." });
    }
  }
  const seen = new Set<string>();
  return out.filter(x => !seen.has(x.text) && seen.add(x.text));
}

const short = (s: string) => (s.length > 60 ? s.slice(0, 57) + "…" : s).replace(/\n/g, " ⏎ ");

function compareOutputs(exp: string, got: string): string {
  if (!got) return `Бағдарлама ештеңе шығармады, ал күтілген нәтиже: «${short(exp)}». print() қолданылды ма? Ол шарттың немесе циклдің ішінде қалып қойған жоқ па?`;
  const E = exp.split("\n");
  const G = got.split("\n");
  if (G.length > E.length && G.slice(0, E.length).join("\n") === exp) return `Нәтиже дұрыс басталды, бірақ артық жолдар шықты (${G.length} жол, керегі ${E.length}). Цикл шекарасын тексеріңіз.`;
  if (G.length < E.length && E.slice(0, G.length).join("\n") === got) return `Нәтиже толық емес: ${G.length} жол шықты, ал ${E.length} жол керек. Цикл ертерек тоқтап қалған — соңғы мән қамтылмай тұр.`;
  if (/^-?\d+\.\d+$/.test(G[G.length - 1]) && /^-?\d+$/.test(E[E.length - 1])) return `Бөлшек сан шықты («${short(got)}»), ал бүтін сан күтілді. «/» орнына бүтін бөлу «//» қолданыңыз.`;
  if (E.length > 1 && G.length === 1 && G[0].split(" ").length === E.length) return 'Мәндер бір жолға шықты, ал әрқайсысы жеке жолда болуы керек. print(..., end=" ") параметрін алып тастаңыз.';
  if (E.length === 1 && G.length > 1 && E[0].includes(" ")) return 'Мәндер әр жолға бөлек шықты, ал бір жолда болуы керек. print(i, end=" ") қолданыңыз.';
  if (G.length > 1 && E.length === 1 && G[G.length - 1] === E[0]) return "Соңғы жауап дұрыс, бірақ аралық мәндер де шығып тұр. print() цикл ішінде емес, циклден КЕЙІН (шегініссіз) тұруы керек.";
  return `Күтілген: «${short(exp)}», ал шыққаны: «${short(got)}».`;
}

function logicAdvice(code: string, task?: Task | null): string {
  const issues = analyze(code, task).filter(i => i.kind !== "info");
  if (issues.length) return issues[0].text;
  if (task && task.obj === "8.3.1.1") return "Шарттардың ретін тексеріңіз: Python бірінші ақиқат шартты орындайды, қалғандарын өткізіп жібереді. Шекаралық мәндерге (≥ немесе >) назар аударыңыз.";
  if (task && /8\.3\.(2|3)/.test(task.obj)) return "Кесте құрып, циклдің әр қадамын қолмен орындап көріңіз (трассировка): айнымалылардың мәні қалай өзгереді?";
  return "Шартты қайта оқып, бағдарламаны қолмен орындап көріңіз.";
}

function explain(res: { firstBad: Partial<TestCaseResult> | null }, code: string, task?: Task | null): ExplainResult | null {
  const r = res.firstBad;
  if (!r) return null;
  if (r.etype === "Timeout" || r.etype === "StepLimit") {
    const loopVar = detectStuckLoop(code);
    return {
      title: "Шексіз цикл анықталды",
      why: loopVar
        ? `while шартындағы «${loopVar}» айнымалысы цикл ішінде өзгермейді, сондықтан шарт әрқашан ақиқат.`
        : "Цикл тоқтау шартына ешқашан жетпейді (200 000 қадамнан асты).",
      fix: loopVar
        ? `Цикл ішіне «${loopVar}» мәнін өзгертетін жол қосыңыз (мысалы: ${loopVar} += 1 немесе ${loopVar} = ${loopVar} // 10).`
        : "Цикл айнымалысы әр қадамда тоқтау шартына қарай жақындайтынын тексеріңіз. while True болса — break қосыңыз.",
    };
  }
  if (r.etype === "SyntaxError" || r.etype === "IndentationError" || r.etype === "TabError") {
    return explainSyntax(r.etype, r.err || null, r.line || 0, code);
  }
  if (r.etype) {
    const f = ERR_TEXT[r.etype];
    const e = f ? f(r.err) : { title: r.etype, why: r.err || "", fix: "Қате болған жолды мұқият қараңыз." };
    if (r.line) e.title += ` · ${r.line}-жол`;
    return e;
  }
  const diff = compareOutputs(r.expected || "", r.got || "");
  return {
    title: `Нәтиже сәйкес емес · тест: ${r.desc || ""}`,
    why: diff,
    fix: logicAdvice(code, task),
  };
}

function hint(task: Task, step: number, code: string): HintResult {
  const k = Math.max(0, Math.min(2, step));
  const issues = code ? analyze(code, task).filter(i => i.kind !== "info") : [];
  const names = ["1-кеңес: бағыт", "2-кеңес: нақты нұсқау", "3-кеңес: үлгі"];
  return { title: names[k], text: task.hints[k], issues: issues.slice(0, 3) };
}

const KB: KBTopic[] = [
  {
    keys: ["if", "шарт", "тармақ", "таңдау"],
    title: "Шартты оператор if",
    text: "if — шарт ақиқат болғанда ғана блокты орындайды. Құрылымы: кілт сөз → шарт → қос нүкте → шегініспен жазылған блок.",
    code: 'n = int(input())\nif n > 0:\n    print("Оң сан")',
    tip: "Шарттағы салыстыру белгілері: >  <  >=  <=  ==  !=",
    q: "x = 3 болса, `if x >= 3:` шарты ақиқат па?",
  },
  {
    keys: ["elif", "else", "әйтпесе", "бірнеше шарт"],
    title: "elif және else",
    text: "elif — алдыңғы шарттар жалған болса, келесі шартты тексереді. else — ешбір шарт орындалмаса іске қосылады (шартсыз жазылады). Python бірінші ақиқат шартты ғана орындайды.",
    code: 'if ball >= 90:\n    print("A")\nelif ball >= 75:\n    print("B")\nelse:\n    print("C")',
    tip: "if, elif, else бір тік сызықта (бірдей шегініспен) тұрады.",
    q: "ball = 90 болса, жоғарыдағы код не шығарады?",
  },
  {
    keys: ["and", "or", "not", "логикалық", "және", "немесе"],
    title: "Логикалық операторлар",
    text: "and — екі шарт та ақиқат болса ақиқат. or — кемінде біреуі ақиқат болса ақиқат. not — шартты керісінше өзгертеді.",
    code: 'if x > 0 and x % 2 == 0:\n    print("Оң жұп сан")',
    tip: "Күрделі шарттарды жақшамен топтаңыз: (a and b) or c",
    q: "x = -4 болса, `x > 0 or x % 2 == 0` ақиқат па?",
  },
  {
    keys: ["while", "алғышарт", "уайл"],
    title: "while циклі",
    text: "while шарт ақиқат болғанша блокты қайталайды. Әр қадамда шарт қайта тексеріледі. Цикл ішінде шарттағы айнымалы міндетті түрде өзгеруі керек — әйтпесе шексіз цикл болады.",
    code: "i = 1\nwhile i <= 5:\n    print(i)\n    i += 1   # осы жолсыз цикл тоқтамайды",
    tip: "Үш қадам: 1) бастапқы мән, 2) шарт, 3) өзгерту.",
    q: "i = 10 болса, `while i < 5:` циклі неше рет орындалады?",
  },
  {
    keys: ["шексіз", "тоқтамайды", "infinite", "қатып", "timeout"],
    title: "Шексіз цикл",
    text: "Цикл шарты ешқашан жалған болмаса, бағдарлама тоқтамайды. Себептері: 1) айнымалы цикл ішінде өзгермейді; 2) айнымалы қате бағытта өзгереді (i -= 1 орнына i += 1); 3) while True ішінде break жоқ.",
    code: "n = 5\nwhile n > 0:\n    print(n)\n    n -= 1   # шарт жалғанға жақындайды",
    tip: "Тексеру тәсілі: цикл айнымалысы әр қадамда тоқтау шартына жақындай ма?",
    q: "`i = 0; while i != 5: i += 2` — цикл тоқтай ма?",
  },
  {
    keys: ["for", "фор", "қайталау"],
    title: "for циклі",
    text: "for — алдын ала белгілі рет қайталанатын цикл. Айнымалы range() берген мәндерді кезекпен қабылдайды, оны қолмен арттыру керек емес.",
    code: "for i in range(1, 6):\n    print(i)   # 1 2 3 4 5",
    tip: "Қайталау саны белгілі болса — for, шартқа байланысты болса — while.",
    q: '`for i in range(3): print("*")` неше жұлдызша шығарады?',
  },
  {
    keys: ["range", "диапазон", "шекара", "қадам", "step"],
    title: "range(start, stop, step)",
    text: "range(stop) — 0-ден stop-1-ге дейін. range(start, stop) — start-тан stop-1-ге дейін. range(start, stop, step) — step қадаммен. МАҢЫЗДЫ: stop мәні ешқашан кірмейді!",
    code: "range(5)        # 0 1 2 3 4\nrange(1, 6)     # 1 2 3 4 5\nrange(2, 11, 2) # 2 4 6 8 10\nrange(5, 0, -1) # 5 4 3 2 1",
    tip: "1-ден n-ге дейін (n-ді қоса) → range(1, n + 1)",
    q: "range(10, 0, -3) қандай сандар береді?",
  },
  {
    keys: ["break", "тоқтат", "брейк"],
    title: "break операторы",
    text: "break циклді дереу және толық тоқтатады; бағдарлама циклден кейінгі жолға өтеді. Әдетте if ішінде қолданылады: «керекті нәрсе табылды — іздеуді тоқтат».",
    code: "for i in range(1, 100):\n    if i * i > 50:\n        break\nprint(i)   # 8",
    tip: "while True + break — шарты цикл ортасында тексерілетін циклдің үлгісі.",
    q: "break кірістірілген циклде қай циклді тоқтатады?",
  },
  {
    keys: ["continue", "өткіз", "контину"],
    title: "continue операторы",
    text: "continue ағымдағы қадамның қалған бөлігін өткізіп, циклдің келесі қадамына өтеді. Цикл тоқтамайды!",
    code: "for i in range(1, 8):\n    if i % 3 == 0:\n        continue\n    print(i)   # 1 2 4 5 7",
    tip: "while ішінде continue алдында айнымалыны өзгертуді ұмытпаңыз, әйтпесе шексіз цикл болады.",
    q: "range(1, 6) ішінде жұп сандарда continue болса, не шығады?",
  },
  {
    keys: ["шегініс", "indent", "бос орын", "отступ", "tab"],
    title: "Шегініс (indentation)",
    text: "Python-да шегініс — блоктың шекарасы. Қос нүктемен аяқталған жолдан кейінгі жолдар 4 бос орын ішке жылжиды. Блок аяқталғанда шегініс алдыңғы деңгейге қайтады.",
    code: 'for i in range(3):\n    print(i)      # цикл ішінде\nprint("Бітті")   # цикл сыртында',
    tip: "Редакторда Tab пернесі автоматты түрде 4 бос орын қояды.",
    q: "Цикл аяқталғаннан кейін бір рет шығатын print қандай шегініспен жазылады?",
  },
  {
    keys: ["қос нүкте", ":", "colon", "expected ':'"],
    title: "Қос нүкте (:)",
    text: "if, elif, else, while, for, def жолдары әрқашан қос нүктемен аяқталады. Бұл — «енді блок басталады» деген белгі.",
    code: "while n > 0:   # ← қос нүкте\n    n -= 1",
    tip: "SyntaxError: expected ':' — қос нүкте жоқ деген сөз.",
    q: "`else` жолында шарт жазыла ма?",
  },
  {
    keys: ["input", "енгізу", "оқу"],
    title: "input() — деректерді енгізу",
    text: "input() пернетақтадан бір жолды МӘТІН ретінде оқиды. Санмен жұмыс істеу үшін int() арқылы түрлендіру керек. Әр input() — бір жол.",
    code: "n = int(input())     # бүтін сан\nname = input()       # мәтін\nx = float(input())   # бөлшек сан",
    tip: "Бір жолда бірнеше сан: a, b = map(int, input().split())",
    q: "input() + input() енгізу 2 және 3 болса не береді?",
  },
  {
    keys: ["print", "шығару", "end", "sep"],
    title: "print() — нәтижені шығарады",
    text: "print() мәндерді экранға шығарады. Бірнеше мән үтір арқылы беріледі және бос орынмен бөлінеді. Әдепкіде әр print жаңа жолдан басталады; end=\" \" параметрі мұны өзгертеді.",
    code: 'print("Қосынды:", s)\nfor i in range(3):\n    print(i, end=" ")   # 0 1 2',
    tip: "Тапсырмада тек жауап шығару керек болса, қосымша мәтін жазбаңыз.",
    q: 'print(1, 2, sep="-") не шығарады?',
  },
  {
    keys: ["айнымалы", "variable", "мән беру", "="],
    title: "Айнымалылар",
    text: "Айнымалы — мәнді сақтайтын атау. «=» — мән беру (меншіктеу), «==» — салыстыру. Атау әріптен басталады, бос орынсыз жазылады, кіші/бас әріп ажыратылады.",
    code: "s = 0\ns = s + 5   # s = 5\ns += 5      # s = 10",
    tip: "Қосынды үшін бастапқы мән 0, көбейтінді үшін 1.",
    q: "a = 3; a *= 2; a -= 1 — a неге тең?",
  },
  {
    keys: ["%", "қалдық", "//", "бүтін бөлу", "бөлу", "mod"],
    title: "Арифметика: /  //  %",
    text: "/ — кәдімгі бөлу (нәтиже әрқашан бөлшек: 7 / 2 = 3.5). // — бүтін бөлу (7 // 2 = 3). % — бөлудің қалдығы (7 % 2 = 1). ** — дәрежеге шығару.",
    code: "n = 245\nprint(n % 10)   # 5 — соңғы цифр\nprint(n // 10)  # 24 — соңғы цифрсыз",
    tip: "Жұптықты тексеру: n % 2 == 0. Бөлінгіштік: n % k == 0.",
    q: "17 // 5 және 17 % 5 неге тең?",
  },
  {
    keys: ["цифр", "цифрлар"],
    title: "Санның цифрларымен жұмыс",
    text: "Соңғы цифрды % 10 арқылы аламыз, ал // 10 арқылы оны «өшіреміз». Осыны while n > 0 циклінде қайталасақ, барлық цифрлар өңделеді.",
    code: "s = 0\nwhile n > 0:\n    s += n % 10\n    n //= 10",
    tip: "Цифрлар санын табу үшін s += 1 жазыңыз.",
    q: "n = 908 болса, цикл неше рет орындалады?",
  },
  {
    keys: ["факториал", "көбейтінді"],
    title: "Факториал",
    text: "N! = 1 · 2 · 3 · … · N. Көбейтіндінің бастапқы мәні 1 болуы керек (0 болса нәтиже 0 болады).",
    code: "fact = 1\nfor i in range(1, n + 1):\n    fact *= i",
    tip: "0! = 1 деп келісілген.",
    q: "4! неге тең?",
  },
  {
    keys: ["жай сан", "құрама", "prime", "бөлгіш"],
    title: "Жай сан және бөлгіштер",
    text: "Жай сан — тек 1-ге және өзіне бөлінетін 1-ден үлкен сан. Тексеру үшін 2-ден √n-ге дейінгі бөлгіштерді қарап, біреуі табылса break жасаймыз.",
    code: "is_prime = True\nfor d in range(2, int(n ** 0.5) + 1):\n    if n % d == 0:\n        is_prime = False\n        break",
    tip: "Ту-айнымалы (is_prime) — «табылды/табылмады» деген белгі.",
    q: "1 жай сан ба?",
  },
  {
    keys: ["трассировка", "кесте", "қолмен", "trace"],
    title: "Трассировка кестесі",
    text: "Бағдарламаны қолмен орындап, әр қадамда айнымалылардың мәнін кестеге жазу. Логикалық қатені табудың ең сенімді тәсілі.",
    code: "# i | s   (s += i, i += 1)\n# 1 | 1\n# 2 | 3\n# 3 | 6",
    tip: "Алдымен кішкентай кіріс мәнімен (мысалы, n = 3) тексеріңіз.",
    q: "i = 1, s = 0 → while i < 4: s += i; i += 1 → s неге тең?",
  },
  {
    keys: ["тізім", "list", "массив"],
    title: "Тізімдер (қосымша)",
    text: "Тізім — бірнеше мәнді бір айнымалыда сақтайды. for арқылы элементтерін аралауға болады. (8-сыныпта циклдермен бірге кездеседі.)",
    code: "a = [3, 8, 1]\nfor x in a:\n    print(x)\nprint(sum(a), max(a))",
    tip: "len(a) — элементтер саны.",
    q: "a = [2, 4, 6] болса, a[1] неге тең?",
  },
];

const MOTIVATION = [
  "Қателесу — үйренудің қалыпты бөлігі. Әр қате сені шешімге жақындатады 💪",
  "Бағдарламашылар уақытының жартысын қате іздеуге жұмсайды. Сен дұрыс жолдасың!",
  "Есепті кішкене бөліктерге бөл: алдымен енгізу, сосын шарт/цикл, соңында шығару.",
  "Бір тестті өткізу де — жетістік. Кезекті қадамды жасап көрейік!",
  "Тоқтама! Бүгін шешкен әр есеп ертеңгі БЖБ-ға дайындық.",
];

const lc = (s: string) => String(s || "").toLowerCase();

function findTopics(msg: string): KBTopic[] {
  const m = lc(msg);
  return KB.map(t => ({
    t,
    s: t.keys.reduce((a, k) => a + (m.includes(lc(k)) ? (k.length > 3 ? 2 : 1) : 0), 0),
  }))
    .filter(x => x.s > 0)
    .sort((a, b) => b.s - a.s)
    .map(x => x.t);
}

function topicAnswer(t: KBTopic): string {
  return `<b>${t.title}</b><p>${esc(t.text)}</p><pre class="code">${esc(t.code)}</pre><p class="tip">💡 ${esc(t.tip)}</p><p class="q">🧠 Өзіңді тексер: ${esc(t.q)}</p>`;
}

function studentSelfReport(st: StudentRecord): string {
  const M = metricsProvider ? metricsProvider(st) : { solved: 0, successRate: 0, topError: null, weakObj: null };
  const weak = M.weakObj ? objByCode[M.weakObj] : null;
  let html = `<b>Сенің прогресің</b><ul><li>Деңгей: <b>${st.level || "—"}</b></li><li>Шешілген тапсырмалар: <b>${M.solved}</b> / ${TASKS.length}</li><li>Сәтті тексерулер үлесі: <b>${M.successRate}%</b></li>`;
  if (st.diag) html += `<li>Диагностикалық тест: <b>${st.diag.percent}%</b></li>`;
  html += "</ul>";
  if (M.topError) html += `<p>Жиі кездесетін қате: <b>${M.topError}</b>. ${ERROR_ADVICE_STUDENT[M.topError]}</p>`;
  if (weak) html += `<p>Көбірек жаттығу керек тақырып: <b>${esc(weak.short)}</b>.</p>`;
  html += `<p class="tip">${MOTIVATION[M.solved % MOTIVATION.length]}</p>`;
  return html;
}

function chat(msg: string, ctx: ChatContext = {}): string {
  const m = lc(msg).trim();
  if (!m) return "Сұрағыңды жаз — мен көмектесемін.";
  if (/^(сәлем|салем|hi|hello|привет|қалай|саламатсыз)/.test(m)) {
    return "Сәлем! Мен — ЖИ-көмекшіңмін 🤖 Мен:<ul><li>кодыңды тексеріп, қатені қазақша түсіндіремін;</li><li>if, while, for, range, break, continue тақырыптарын мысалмен түсіндіремін;</li><li>деңгейлі кеңес беремін (жауапты бірден айтпаймын 😉);</li><li>жаттығу сұрақтарын беремін.</li></ul>Мысалы: «кодымды тексер», «range қалай жұмыс істейді?», «шексіз цикл деген не?», «маған жаттығу бер».";
  }
  if (/(кодымды|кодты|тексер|қатем|қате қайда|неге жұмыс|неге дұрыс емес|не дұрыс емес)/.test(m)) {
    if (!ctx.code) return "Тренажерде тапсырманы ашып, код жазған соң «кодымды тексер» деп сұра — мен оны талдаймын.";
    const issues = analyze(ctx.code, ctx.task);
    let html = "";
    if (ctx.lastResult && !ctx.lastResult.passed) {
      const e = explain(ctx.lastResult, ctx.code, ctx.task);
      if (e) html += `<b>Соңғы тексерудің нәтижесі: ${esc(e.title)}</b><p>${esc(e.why)}</p><p>✅ ${esc(e.fix)}</p>`;
    }
    if (issues.length) {
      html += "<b>Кодты талдау:</b><ul>" + issues.slice(0, 5).map(i => `<li>${i.kind === "error" ? "❌" : i.kind === "warn" ? "⚠️" : "ℹ️"} ${esc(i.text)}</li>`).join("") + "</ul>";
    }
    if (!html) {
      html = "Кодыңда синтаксистік қате таппадым 👍 «Тексеру» батырмасын бас — тесттер нәтижені көрсетеді. Нәтиже сәйкес келмесе, трассировка кестесін құрып көр.";
    }
    return html;
  }
  if (/(кеңес|көмектес|подсказ|hint|білмеймін|қалай шешем|қалай бастаймын)/.test(m) && ctx.task) {
    const step = Math.min(2, ctx.hintStep || 0);
    const h = hint(ctx.task, step, ctx.code || "");
    return (
      `<b>${h.title}</b><pre class="code">${esc(h.text)}</pre>` +
      (h.issues.length ? "<b>Кодыңда байқағаным:</b><ul>" + h.issues.map(i => `<li>${esc(i.text)}</li>`).join("") + "</ul>" : "") +
      "<p class='tip'>Келесі кеңес үшін тағы сұра немесе редактордағы «Кеңес» батырмасын бас.</p>"
    );
  }
  if (/(жауабын айт|жауапты бер|шешімін бер|дайын код|решение)/.test(m)) {
    return "Дайын жауапты бермеймін — өзің шешкенде ғана дағды қалыптасады 🙂 Бірақ 3-кеңесте шешімнің үлгісі бар. «Кеңес» деп жаз, мен қадамдап жетелеймін.";
  }
  if (/(жаттығу|сұрақ бер|тест бер|тексер мені|квиз|practice)/.test(m)) {
    const pool = ctx.task
      ? KB.filter(t => t.keys.some(k => lc(objByCode[ctx.task!.obj].title + objByCode[ctx.task!.obj].short).includes(lc(k))))
      : KB;
    const t = (pool.length ? pool : KB)[Math.floor(Math.random() * (pool.length || KB.length))];
    return `🧠 <b>Жаттығу (${esc(t.title)}):</b><p>${esc(t.q)}</p><p class="tip">Жауабыңды ойлан, содан кейін тренажерде тексеріп көр. Тақырыпты еске түсіру үшін «${esc(t.keys[0])}» деп жаз.</p>`;
  }
  if (/(қиын|түсінбей|болмай|шаршад|жалық|бітпейді|мүмкін емес)/.test(m)) {
    return `${MOTIVATION[Math.floor(Math.random() * MOTIVATION.length)]}<p>Ұсынысым:</p><ol><li>Тапсырманы қайта оқып, кіріс пен шығысты анықта.</li><li>«Кеңес» батырмасын бас — алғашқы кеңес бағыт береді.</li><li>Қиын болса, жүйе өзі жеңілірек A деңгейіне ауыстырады — бұл қалыпты.</li></ol>`;
  }
  if (/(прогресс|нәтижем|қалай оқып|деңгейім|үлгерім)/.test(m) && ctx.student) return studentSelfReport(ctx.student);
  if (/(деңгей|a b c|a,b,c|траектория)/.test(m)) {
    return "<b>Жеке оқу траекториясы</b><ul><li><b>A</b> — базалық синтаксис, үлгісі бар тапсырмалар.</li><li><b>B</b> — негізгі алгоритмдік есептер.</li><li><b>C</b> — күрделі талдау есептері.</li></ul>2 қате немесе 2 минуттан соң ЖИ-кеңес ұсынылады; бір тапсырмада 3 сәтсіз әрекеттен кейін деңгей төмендейді; 2 тапсырманы қатарынан сәтті орындасаң — деңгей көтеріледі.";
  }
  if (/(айырм|айырыл|салыстыр|айырмашылы|разниц|vs|немесе)/.test(m)) {
    const has = (k: string) => m.includes(k);
    if (has("while") && has("for")) {
      return '<b>while мен for айырмашылығы</b><ul><li><b>for</b> — қайталау саны алдын ала белгілі болғанда (range арқылы). Санауыш өзі өзгереді.</li><li><b>while</b> — қайталау шартқа байланысты, саны белгісіз болғанда (мысалы, «0 енгізілгенше»). Санауышты өзің өзгертуің керек.</li></ul><pre class="code">for i in range(1, 4):   # 1 2 3\n    print(i)\n\ni = 1\nwhile i < 4:            # 1 2 3\n    print(i)\n    i += 1</pre><p class="tip">💡 Екі код бірдей нәтиже береді, бірақ while-да i += 1 ұмытылса — шексіз цикл.</p>';
    }
    if (has("break") && has("continue")) {
      return "<b>break пен continue айырмашылығы</b><ul><li><b>break</b> — циклді толығымен тоқтатады.</li><li><b>continue</b> — тек ағымдағы қадамды өткізіп, циклді жалғастырады.</li></ul><pre class=\"code\">for i in range(1, 6):\n    if i == 3:\n        break      # 1 2\n    print(i)\n\nfor i in range(1, 6):\n    if i == 3:\n        continue   # 1 2 4 5\n    print(i)</pre>";
    }
    if (has("//") || (has("/") && has("%"))) {
      const arith = KB.find(t => t.title.startsWith("Арифметика"));
      if (arith) return topicAnswer(arith);
    }
    if (has("==") || (has("=") && has("салыстыр"))) {
      return '<b>= және == айырмашылығы</b><ul><li><b>=</b> — айнымалыға мән беру: <code>x = 5</code></li><li><b>==</b> — екі мәнді салыстыру (True/False): <code>if x == 5:</code></li></ul><p class="tip">Шартта (if, while) әрқашан == қолданылады.</p>';
    }
    if (has("if") && has("elif")) {
      const elifTopic = KB.find(t => t.title.startsWith("elif"));
      if (elifTopic) return topicAnswer(elifTopic);
    }
  }
  const topics = findTopics(msg);
  if (topics.length) {
    let html = topicAnswer(topics[0]);
    if (topics[1]) html += `<p class="more">Байланысты тақырып: <b>${esc(topics[1].title)}</b> — «${esc(topics[1].keys[0])}» деп жаз.</p>`;
    return html;
  }
  if (/(not defined|syntaxerror|indentationerror|typeerror|valueerror|error)/i.test(msg)) {
    const et = /(\w+Error)/.exec(msg);
    if (et && ERR_TEXT[et[1]]) {
      const e = ERR_TEXT[et[1]](msg);
      return `<b>${esc(e.title)}</b><p>${esc(e.why)}</p><p>✅ ${esc(e.fix)}</p>`;
    }
    if (/indent/i.test(msg)) {
      const t = KB.find(x => x.title.startsWith("Шегініс"));
      if (t) return topicAnswer(t);
    }
    if (/syntax/i.test(msg)) {
      const t = KB.find(x => x.title.startsWith("Қос нүкте"));
      if (t) return topicAnswer(t);
    }
  }
  return (
    "Бұл сұрақты толық түсінбедім 🤔 Мен 8-сынып информатикасы бойынша көмектесемін. Мына тақырыптардың бірін жазып көр:<div class='chips'>" +
    ["if", "elif", "while", "for", "range", "break", "continue", "шегініс", "шексіз цикл", "input", "% және //", "трассировка"]
      .map(k => `<span class="chip" data-ask="${esc(k)}">${esc(k)}</span>`)
      .join("") +
    "</div>немесе «кодымды тексер», «кеңес», «жаттығу» деп жаз."
  );
}

function markdownToSafeHtml(md: string): string {
  const blocks: string[] = [];
  const raw = String(md || "").replace(/\r\n/g, "\n");
  // Extract fenced code blocks before escaping and inline formatting
  const withPlaceholders = raw.replace(/```([A-Za-z0-9_+-]*)\n?([\s\S]*?)```/g, (_m, _lang, code) => {
    const idx = blocks.length;
    blocks.push(`<pre class="code">${esc(String(code).replace(/\n$/, ""))}</pre>`);
    return `@@CODE_BLOCK_${idx}@@`;
  });

  const inlineFmt = (line: string): string => {
    let s = esc(line);
    s = s.replace(/`([^`\n]+)`/g, (_m, code) => `<code class="k">${code}</code>`);
    s = s.replace(/\*\*([^*\n]+)\*\*/g, "<b>$1</b>");
    s = s.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, "$1<em>$2</em>");
    return s;
  };

  const lines = withPlaceholders.split("\n");
  const html: string[] = [];
  let listType: "ul" | "ol" | null = null;
  const closeList = () => {
    if (listType) {
      html.push(`</${listType}>`);
      listType = null;
    }
  };

  for (const line of lines) {
    const trimmed = line.trim();
    const blockMatch = /^@@CODE_BLOCK_(\d+)@@$/.exec(trimmed);
    if (blockMatch) {
      closeList();
      html.push(blocks[Number(blockMatch[1])] || "");
      continue;
    }
    if (!trimmed) {
      closeList();
      continue;
    }
    const hMatch = /^#{1,4}\s+(.+)$/.exec(trimmed);
    if (hMatch) {
      closeList();
      html.push(`<h4>${inlineFmt(hMatch[1])}</h4>`);
      continue;
    }
    const ulMatch = /^[-*•]\s+(.+)$/.exec(trimmed);
    if (ulMatch) {
      if (listType !== "ul") {
        closeList();
        html.push("<ul>");
        listType = "ul";
      }
      html.push(`<li>${inlineFmt(ulMatch[1])}</li>`);
      continue;
    }
    const olMatch = /^\d+[.)]\s+(.+)$/.exec(trimmed);
    if (olMatch) {
      if (listType !== "ol") {
        closeList();
        html.push("<ol>");
        listType = "ol";
      }
      html.push(`<li>${inlineFmt(olMatch[1])}</li>`);
      continue;
    }
    closeList();
    html.push(`<p>${inlineFmt(trimmed)}</p>`);
  }
  closeList();
  return html.join("");
}

export interface GeminiChatParams {
  message: string;
  mode: "student" | "teacher";
  history?: { role: "user" | "model"; text: string }[];
  context?: Record<string, unknown>;
}

export type GeminiChatResult =
  | { ok: true; text: string; html: string }
  | { ok: false; error: string };

async function askGemini(params: GeminiChatParams): Promise<GeminiChatResult> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 30000);
  try {
    const res = await fetch("/api/assistant/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(params),
      signal: ctrl.signal,
    });
    let data: { reply?: string; error?: string } | null = null;
    try {
      data = (await res.json()) as { reply?: string; error?: string };
    } catch {
      data = null;
    }
    if (!res.ok || !data?.reply) {
      return {
        ok: false,
        error: data?.error || `Серверден қате жауап келді (${res.status}).`,
      };
    }
    return {
      ok: true,
      text: data.reply,
      html: markdownToSafeHtml(data.reply),
    };
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      return {
        ok: false,
        error: "Серверден жауап күту уақыты асып кетті (30 сек). Қайталап көріңіз.",
      };
    }
    return {
      ok: false,
      error: "Серверге қосылу мүмкін болмады. Интернет байланысын тексеріңіз.",
    };
  } finally {
    clearTimeout(timer);
  }
}

export const AI = {
  explain,
  analyze,
  hint,
  chat,
  askGemini,
  markdownToSafeHtml,
  studentSelfReport,
  KB,
  ERROR_ADVICE_STUDENT,
  esc,
  detectStuckLoop,
};
