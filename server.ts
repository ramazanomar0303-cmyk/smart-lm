import "dotenv/config";
import express from "express";
import type { Request, Response } from "express";
import path from "path";
import { fileURLToPath } from "url";
import { GoogleGenAI } from "@google/genai";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const MODEL = "gemini-3.5-flash-lite";

interface HistoryTurn {
  role: "user" | "model";
  text: string;
}

interface AssistantRequestBody {
  message?: unknown;
  mode?: unknown;
  history?: unknown;
  context?: unknown;
}

function getAiClient(): GoogleGenAI | null {
  const apiKey = (process.env.GEMINI_API_KEY || "").trim();
  if (!apiKey || apiKey === "MY_GEMINI_API_KEY") return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      timeout: 25000,
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

function clampText(val: unknown, maxLen: number): string {
  if (typeof val !== "string") return "";
  return val.trim().slice(0, maxLen);
}

function sanitizeHistory(raw: unknown): HistoryTurn[] {
  if (!Array.isArray(raw)) return [];
  const out: HistoryTurn[] = [];
  for (const item of raw.slice(-12)) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const role = rec.role === "model" ? "model" : rec.role === "user" ? "user" : null;
    const text = clampText(rec.text, 3000);
    if (role && text) out.push({ role, text });
  }
  return out;
}

function buildSystemInstruction(mode: "student" | "teacher", contextRaw: unknown): string {
  const ctxText =
    contextRaw && typeof contextRaw === "object"
      ? JSON.stringify(contextRaw).slice(0, 6000)
      : "";

  if (mode === "teacher") {
    return [
      "Сен «Smart-бақылау» білім беру платформасындағы мұғалімнің әмбебап ЖИ-талдаушысы және әдістемелік ассистентісің.",
      "Негізгі міндеттерің:",
      "1) Сынып аналитикасы, оқушылардың қауіп балы, оқу мақсаттарын меңгеру деңгейі және жеке оқу траекториясы бойынша сұрақтарға берілген контекстке сүйеніп нақты жауап беру.",
      "2) Кез келген мектеп пәні (информатика, математика, физика, химия, биология, тарих, география, қазақ тілі мен әдебиеті, ағылшын тілі және т.б.) бойынша сабақ жоспары, БЖБ/ТЖБ тапсырмалары, сараланған оқыту әдістері және пәндік сұрақтарға кәсіби әдістемелік көмек көрсету.",
      "Жауап беру ережелері:",
      "- Қолданушы сұраған тілде (негізінен сауатты, табиғи қазақ тілінде) жауап бер.",
      "- Жауапты нақты, ықшам әрі құрылымды етіп жаз: тақырыпшалар, тармақталған тізімдер және нақты мысалдар қолдан.",
      "- Контекстте бар оқушы кодтарын, баллдар мен пайыздарды дәл келтір; жоқ деректі ойдан шығарма.",
      ctxText ? `Ағымдағы платформа контексті (JSON): ${ctxText}` : "",
    ]
      .filter(Boolean)
      .join("\n");
  }

  return [
    "Сен «Smart-бақылау» білім беру платформасының әмбебап ЖИ-көмекшісі және жеке тьюторысың.",
    "Сен тек информатика мен Python ғана емес, кез келген мектеп пәні (математика, алгебра, геометрия, физика, химия, биология, география, Қазақстан және дүниежүзі тарихы, қазақ тілі мен әдебиеті, орыс тілі, ағылшын тілі, жаратылыстану, т.б.) бойынша оқушының кез келген сұрағына жауап бере аласың.",
    "Жауап беру ережелері:",
    "- Қолданушы қай тілде жазса, сол тілде (негізінен таза, түсінікті қазақ тілінде) жауап бер.",
    "- Егер оқушы Python тренажеріндегі нақты тапсырма бойынша код жазып отырса және сұрағы сол есепке қатысты болса, дайын толық шешім кодын бірден жазып берме — қатенің себебін түсіндіріп, бағыт беретін қадамдық кеңес пен шағын мысал көрсет.",
    "- Ал басқа пәндерден (математика, физика, химия, тарих, тілдер, т.б.) немесе жалпы теориядан сұрақ қойылса, тақырыпты қарапайым әрі қызықты тілмен толық түсіндір, формула немесе мысал келтіріп, шығару жолын көрсет.",
    "- Жауапты тым ұзақ созбай, оқушыға оқуға жеңіл тармақтар мен код/мысал блоктарын қолдан.",
    ctxText ? `Оқушы мен ағымдағы тапсырма контексті (JSON): ${ctxText}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

function classifyGeminiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err || "Unknown error");
  const lower = raw.toLowerCase();

  if (lower.includes("api_key_invalid") || lower.includes("api key not valid") || (lower.includes("400") && lower.includes("key"))) {
    return {
      status: 400,
      message: "Gemini API кілті жарамсыз (API_KEY_INVALID). Settings > Secrets панелінде GEMINI_API_KEY мәнін тексеріңіз.",
    };
  }
  if (lower.includes("permission_denied") || lower.includes("403") || lower.includes("unauthorized") || lower.includes("401")) {
    return {
      status: 403,
      message: "API кілтіне рұқсат берілмеді (PERMISSION_DENIED). Settings > Secrets панелінен жарамды GEMINI_API_KEY кілтін тексеріңіз.",
    };
  }
  if (lower.includes("resource_exhausted") || lower.includes("429") || lower.includes("quota")) {
    return {
      status: 429,
      message: "Сұраныс лимиті асып кетті (429). Біраз уақыттан кейін қайталап көріңіз немесе Settings > Secrets панелінде кілтті тексеріңіз.",
    };
  }
  if (lower.includes("not_found") || lower.includes("404")) {
    return {
      status: 404,
      message: `Модель табылмады (${MODEL}). Сервер конфигурациясын тексеріңіз.`,
    };
  }
  if (lower.includes("timeout") || lower.includes("aborted")) {
    return {
      status: 504,
      message: "ЖИ серверінің жауап беру уақыты асып кетті. Сұрақты қысқарақ етіп қайта жіберіп көріңіз.",
    };
  }
  return {
    status: 502,
    message: "ЖИ қызметіне қосылу кезінде қате орын алды. API кілтін және интернет байланысын тексеріп, қайталап көріңіз.",
  };
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Request timeout")), ms);
    promise.then(
      val => {
        clearTimeout(timer);
        resolve(val);
      },
      err => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

async function generateWithRetry(
  ai: GoogleGenAI,
  contents: { role: "user" | "model"; parts: { text: string }[] }[],
  systemInstruction: string
): Promise<string> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await withTimeout(
        ai.models.generateContent({
          model: MODEL,
          contents,
          config: {
            systemInstruction,
          },
        }),
        25000
      );
      const text = (response.text || "").trim();
      if (!text) throw new Error("Empty model response");
      return text;
    } catch (err) {
      lastErr = err;
      const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
      const transient = msg.includes("503") || msg.includes("500") || msg.includes("unavailable") || msg.includes("fetch failed");
      if (!transient || attempt === 1) break;
      await new Promise(r => setTimeout(r, 500));
    }
  }
  throw lastErr;
}

async function startServer() {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "64kb" }));

  app.get("/api/health", (_req: Request, res: Response) => {
    res.json({ ok: true, hasKey: Boolean(getAiClient()) });
  });

  app.post("/api/assistant/chat", async (req: Request, res: Response) => {
    const body = (req.body || {}) as AssistantRequestBody;
    const message = clampText(body.message, 4000);
    if (!message) {
      res.status(400).json({ error: "Сұрақ мәтіні бос болмауы тиіс." });
      return;
    }

    const mode = body.mode === "teacher" ? "teacher" : "student";
    const history = sanitizeHistory(body.history);
    const ai = getAiClient();

    if (!ai) {
      res.status(503).json({
        error: "GEMINI_API_KEY серверде бапталмаған. Settings > Secrets панелінде GEMINI_API_KEY кілтін орнатыңыз.",
      });
      return;
    }

    const contents = [
      ...history.map(h => ({ role: h.role, parts: [{ text: h.text }] })),
      { role: "user" as const, parts: [{ text: message }] },
    ];
    const systemInstruction = buildSystemInstruction(mode, body.context);

    try {
      const reply = await generateWithRetry(ai, contents, systemInstruction);
      res.json({ reply, model: MODEL });
    } catch (err) {
      console.error("[assistant/chat] Gemini error:", err instanceof Error ? err.message : err);
      const mapped = classifyGeminiError(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  if (process.env.NODE_ENV === "production") {
    const distDir = path.resolve(__dirname, "dist");
    app.use(express.static(distDir));
    app.get("*", (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  } else {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Smart-бақылау server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch(err => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
