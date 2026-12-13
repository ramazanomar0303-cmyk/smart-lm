export type LevelCode = "A" | "B" | "C";
export type ErrorCategory = "syntax" | "indentation" | "infinite" | "runtime" | "logic";
export type RiskZone = "red" | "yellow" | "green" | "none";

export interface Objective {
  code: string;
  short: string;
  title: string;
  topic: string;
  description: string;
  assessment: string;
  focus: string;
}

export interface Task {
  id: string;
  obj: string;
  level: LevelCode;
  title: string;
  prompt: string;
  starter: string;
  tests: [string, string, string][];
  hints: string[];
  solution: string;
}

export interface DiagnosticQuestion {
  id: string;
  obj: string;
  q: string;
  code: string;
  options: string[];
  correct: number;
}

export interface Attempt {
  taskId: string;
  obj: string;
  level: LevelCode;
  ok: boolean;
  cat: ErrorCategory | null;
  msg?: string;
  ts: number;
  time: number;
  hints: number;
  code?: string;
}

export interface HintRecord {
  ts: number;
  taskId: string;
  step: number;
}

export interface LevelHistoryEntry {
  ts: number;
  level: LevelCode;
  why: string;
}

export interface AssignedTask {
  taskId: string;
  note: string;
  ts: number;
  done: boolean;
  doneTs?: number;
}

export interface DiagResult {
  answers: Record<string, number>;
  total: number;
  max: number;
  percent: number;
  byObj: Record<string, { correct: number; max: number; percent: number }>;
  date: number;
  level: LevelCode;
}

export interface StudentRecord {
  code: string;
  cls: string;
  created: number;
  lastActive: number;
  level: LevelCode | null;
  levelHistory: LevelHistoryEntry[];
  diag: DiagResult | null;
  attempts: Attempt[];
  hints: HintRecord[];
  chats: number;
  assigned: AssignedTask[];
  notes: string;
  currentTask: string | null;
  seeded: boolean;
}

export interface TeacherAccount {
  name: string;
  login: string;
  pass: string;
  created: number;
}

export interface Session {
  role: "student" | "teacher";
  code?: string;
  name?: string;
  demo?: boolean;
}

export interface RunResult {
  out: string;
  etype: string | null;
  err: string | null;
  line: number;
  steps?: number;
}

export interface TestCaseResult {
  stdin: string;
  expected: string;
  got: string;
  desc: string;
  ok: boolean;
  etype: string | null;
  err: string | null;
  line: number;
}

export interface CheckResult {
  passed: boolean;
  results: TestCaseResult[];
  firstBad: TestCaseResult | null;
  category: ErrorCategory | null;
}
