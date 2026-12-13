import type { CheckResult, ErrorCategory, RunResult, Task, TestCaseResult } from "./types";

declare global {
  interface Window {
    PYODIDE_URL?: string;
  }
}

const PY_URL = (typeof window !== "undefined" && window.PYODIDE_URL) || "https://cdn.jsdelivr.net/pyodide/v0.26.4/full/";

const PY_HARNESS = `
import sys, io, traceback

class _StepLimit(Exception):
    pass

def __run(code, stdin):
    out = io.StringIO()
    lines = stdin.split("\\n") if stdin else []
    pos = [0]
    def _input(prompt=""):
        if pos[0] >= len(lines):
            raise EOFError("Енгізу деректері таусылды")
        v = lines[pos[0]]; pos[0] += 1
        return v
    steps = [0]
    def tracer(frame, event, arg):
        if frame.f_code.co_filename != "<code>":
            return tracer
        if event == "line":
            steps[0] += 1
            if steps[0] > 200000 or out.tell() > 60000:
                raise _StepLimit()
        return tracer
    g = {"__name__": "__main__", "input": _input}
    old = sys.stdout
    etype = None; err = None; line = None
    try:
        compiled = compile(code, "<code>", "exec")
    except SyntaxError as e:
        return {"out": "", "etype": type(e).__name__, "err": str(e.msg), "line": e.lineno or 0, "steps": 0}
    sys.stdout = out
    try:
        sys.settrace(tracer)
        exec(compiled, g)
    except _StepLimit:
        etype = "StepLimit"
    except BaseException as e:
        etype = type(e).__name__; err = str(e)
        for fr in traceback.extract_tb(e.__traceback__):
            if fr.filename == "<code>":
                line = fr.lineno
    finally:
        sys.settrace(None)
        sys.stdout = old
    return {"out": out.getvalue(), "etype": etype, "err": err, "line": line or 0, "steps": steps[0]}
`;

const WORKER_SRC = `
let py = null, ready = null;
self.onmessage = async (e) => {
  const m = e.data;
  if (m.type === "init") {
    try {
      importScripts(m.url + "pyodide.js");
      ready = loadPyodide({ indexURL: m.url });
      py = await ready;
      py.runPython(m.harness);
      self.postMessage({ type: "ready" });
    } catch (err) { self.postMessage({ type: "fail", error: String(err) }); }
    return;
  }
  if (m.type === "run") {
    try {
      py.globals.set("__c", m.code); py.globals.set("__s", m.stdin || "");
      const r = py.runPython("__run(__c, __s)");
      const res = r.toJs({ dict_converter: Object.fromEntries }); r.destroy();
      self.postMessage({ type: "result", id: m.id, res });
    } catch (err) {
      self.postMessage({ type: "result", id: m.id, res: { out: "", etype: "InternalError", err: String(err), line: 0 } });
    }
  }
};`;

export type RunnerState = "idle" | "loading" | "ready" | "error";

let worker: Worker | null = null;
let state: RunnerState = "idle";
let readyPromise: Promise<void> | null = null;
let seq = 0;

const pending = new Map<number, { resolve: (res: RunResult) => void; t: ReturnType<typeof setTimeout> }>();
const listeners = new Set<(s: RunnerState) => void>();

const setState = (s: RunnerState) => {
  state = s;
  listeners.forEach(f => f(s));
};

function start(): Promise<void> {
  if (readyPromise) return readyPromise;
  setState("loading");
  readyPromise = new Promise((resolve, reject) => {
    try {
      const url = URL.createObjectURL(new Blob([WORKER_SRC], { type: "text/javascript" }));
      worker = new Worker(url);
    } catch (e) {
      setState("error");
      readyPromise = null;
      reject(e instanceof Error ? e : new Error(String(e)));
      return;
    }
    const timer = setTimeout(() => {
      setState("error");
      readyPromise = null;
      reject(new Error("Python жүктелу уақыты асып кетті"));
    }, 90000);
    worker.onmessage = (e: MessageEvent) => {
      const m = e.data;
      if (m.type === "ready") {
        clearTimeout(timer);
        setState("ready");
        resolve();
      } else if (m.type === "fail") {
        clearTimeout(timer);
        setState("error");
        readyPromise = null;
        reject(new Error(m.error));
      } else if (m.type === "result") {
        const p = pending.get(m.id);
        if (p) {
          pending.delete(m.id);
          clearTimeout(p.t);
          p.resolve(m.res);
        }
      }
    };
    worker.onerror = (e: ErrorEvent) => {
      clearTimeout(timer);
      setState("error");
      readyPromise = null;
      reject(new Error(e.message || "Worker қатесі"));
    };
    worker.postMessage({ type: "init", url: PY_URL, harness: PY_HARNESS });
  });
  return readyPromise;
}

function restart() {
  try {
    worker?.terminate();
  } catch {
    // ignore
  }
  worker = null;
  readyPromise = null;
  for (const p of pending.values()) {
    clearTimeout(p.t);
    p.resolve({ out: "", etype: "Timeout", err: "", line: 0 });
  }
  pending.clear();
  start().catch(() => {});
}

async function run(code: string, stdin = "", timeoutMs = 4000): Promise<RunResult> {
  await start();
  const id = ++seq;
  return new Promise(resolve => {
    const t = setTimeout(() => {
      pending.delete(id);
      resolve({ out: "", etype: "Timeout", err: "", line: 0 });
      restart();
    }, timeoutMs);
    pending.set(id, { resolve, t });
    worker!.postMessage({ type: "run", id, code, stdin });
  });
}

const norm = (s: string) =>
  String(s ?? "")
    .replace(/\r/g, "")
    .split("\n")
    .map(l => l.replace(/\s+$/, ""))
    .join("\n")
    .replace(/\n+$/, "")
    .trim();

function categorize(r: TestCaseResult | null): ErrorCategory | null {
  if (!r) return null;
  if (r.etype === "Timeout" || r.etype === "StepLimit") return "infinite";
  if (r.etype === "IndentationError" || r.etype === "TabError") return "indentation";
  if (r.etype === "SyntaxError") return "syntax";
  if (r.etype) return "runtime";
  return "logic";
}

async function check(task: Task, code: string): Promise<CheckResult> {
  const results: TestCaseResult[] = [];
  for (const [stdin, expected, desc] of task.tests) {
    const r = await run(code, stdin);
    const got = norm(r.out);
    const exp = norm(expected);
    const ok = !r.etype && got === exp;
    results.push({ stdin, expected: exp, got, desc, ok, etype: r.etype, err: r.err, line: r.line });
    if (r.etype === "Timeout" || r.etype === "StepLimit" || (r.etype && /Syntax|Indentation|TabError/.test(r.etype))) break;
  }
  const passed = results.length === task.tests.length && results.every(x => x.ok);
  const firstBad = results.find(x => !x.ok) || null;
  return { passed, results, firstBad, category: passed ? null : categorize(firstBad) };
}

export const Runner = {
  start,
  run,
  check,
  norm,
  onState(f: (s: RunnerState) => void) {
    listeners.add(f);
    f(state);
    return () => {
      listeners.delete(f);
    };
  },
  get state() {
    return state;
  },
};
