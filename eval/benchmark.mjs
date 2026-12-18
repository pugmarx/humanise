import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const HumaniseSchema = require("../src/schema.js");
const HumaniseBaseline = require("../src/baseline.js");

const PRICING_PER_1M = {
  "gemini-3.5-flash-lite": { input: 0.10, output: 0.40 },
  "gemini-2.5-flash": { input: 0.30, output: 2.50 },
  "gemini-2.5-flash-lite": { input: 0.10, output: 0.40 },
  "gemini-2.0-flash": { input: 0.10, output: 0.40 }
};

function buildPrompt(task) {
  const systemPrompt = [
    "You translate dense, jargon-heavy, corporate, or AI-generated text into clear, natural human language.",
    `TONE: ${task.tone}`
  ].join("\n");

  const formatInstruction = task.showFluff
    ? 'Return ONLY valid JSON: {"plain_english":"...","bottom_line":"...","fluff_stripped":[{"phrase":"...","meaning":"..."}]}'
    : 'Return ONLY valid JSON: {"plain_english":"..."}';

  const userPrompt = `Translate the following text into plain, natural human language:\n"""${task.text}"""\n\n${formatInstruction}`;
  return { systemPrompt, userPrompt };
}

async function callModel(target, systemPrompt, userPrompt, schema) {
  const [provider, model] = target.split(":");
  if (provider === "gemini") {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) throw new Error("GEMINI_API_KEY env var is required for gemini:* targets");
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: "user", parts: [{ text: userPrompt }] }],
        generationConfig: {
          temperature: 0.4,
          maxOutputTokens: 1024,
          responseMimeType: "application/json",
          responseSchema: schema
        }
      })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.error?.message || `Gemini ${res.status}`);
    return {
      text: data?.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("").trim() || "",
      inputTokens: data?.usageMetadata?.promptTokenCount || 0,
      outputTokens: data?.usageMetadata?.candidatesTokenCount || 0
    };
  }

  if (provider === "ollama") {
    const baseUrl = (process.env.OLLAMA_URL || "http://localhost:11434").replace(/\/+$/, "");
    const res = await fetch(`${baseUrl}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        stream: false,
        format: "json",
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt }
        ]
      })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.error || `Ollama ${res.status}`);
    return {
      text: (data?.message?.content || "").trim(),
      inputTokens: data?.prompt_eval_count || 0,
      outputTokens: data?.eval_count || 0
    };
  }

  throw new Error(`Unsupported provider in target "${target}". Use gemini:<model> or ollama:<model>.`);
}

async function runTarget(target, tasks) {
  const [, modelName] = target.split(":");
  const pricing = PRICING_PER_1M[modelName];
  let successes = 0;
  let validFirstTry = 0;
  let validAfterRetry = 0;
  let totalLatency = 0;
  let totalCost = 0;

  for (const task of tasks) {
    const { systemPrompt, userPrompt } = buildPrompt(task);
    const schema = HumaniseSchema.getResponseSchema({ showFluff: task.showFluff });
    const start = Date.now();
    let prompt = userPrompt;
    let passed = false;

    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const res = await callModel(target, systemPrompt, prompt, schema);
        if (pricing) {
          totalCost += (res.inputTokens * pricing.input + res.outputTokens * pricing.output) / 1_000_000;
        }
        const validation = HumaniseSchema.validateHumaniseResponse(res.text, { showFluff: task.showFluff });
        if (validation.ok) {
          if (attempt === 1) validFirstTry++;
          validAfterRetry++;
          successes++;
          passed = true;
          break;
        }
        if (attempt === 1) {
          prompt = HumaniseSchema.buildRetryPrompt(userPrompt, res.text, validation.error);
        }
      } catch (err) {
        if (attempt === 2 || !err.message.includes("JSON")) {
          console.error(`[${target}] ${task.id} attempt ${attempt} error:`, err.message);
          break;
        }
      }
    }

    totalLatency += Date.now() - start;
    if (!passed) {
      console.warn(`[${target}] ${task.id} failed after retry.`);
    }
  }

  const n = tasks.length;
  return {
    target,
    successRate: `${successes}/${n} (${Math.round((successes / n) * 100)}%)`,
    validFirstRate: `${validFirstTry}/${n} (${Math.round((validFirstTry / n) * 100)}%)`,
    validRetryRate: `${validAfterRetry}/${n} (${Math.round((validAfterRetry / n) * 100)}%)`,
    avgLatencyMs: Math.round(totalLatency / n),
    cost: pricing ? `$${totalCost.toFixed(5)}` : "$0.00000 (local)"
  };
}

const args = process.argv.slice(2);
const modelsArgIdx = args.indexOf("--models");
const targets =
  modelsArgIdx !== -1 && args[modelsArgIdx + 1]
    ? args[modelsArgIdx + 1].split(",").map((s) => s.trim())
    : ["gemini:gemini-3.5-flash-lite", "ollama:llama3.2"];

const tasks = HumaniseBaseline.tasks;

const rows = [];
for (const target of targets) {
  rows.push(await runTarget(target, tasks));
}

console.log("\n| Model | Success | Valid JSON (1st Try) | Valid JSON (After Retry) | Avg Latency (ms) | Est. Cost |");
console.log("|---|---|---|---|---|---|");
for (const r of rows) {
  console.log(`| ${r.target} | ${r.successRate} | ${r.validFirstRate} | ${r.validRetryRate} | ${r.avgLatencyMs} | ${r.cost} |`);
}
