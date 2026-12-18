importScripts("schema.js", "baseline.js");

const DEFAULT_SETTINGS = {
  provider: "gemini",
  geminiApiKey: "",
  geminiModel: "gemini-3.5-flash-lite",
  ollamaUrl: "http://localhost:11434",
  ollamaModel: "llama3.2",
  displayMode: "sidepanel",
  defaultTone: "coffee",
  showFluffDetector: true,
  showFloatingPill: true
};

const MODEL_PRICING_PER_1M = {
  "gemini-3.5-flash-lite": { input: 0.10, output: 0.40 },
  "gemini-2.5-flash": { input: 0.30, output: 2.50 },
  "gemini-2.5-flash-lite": { input: 0.10, output: 0.40 },
  "gemini-2.0-flash": { input: 0.10, output: 0.40 }
};

function estimateCostUsd(model, inputTokens = 0, outputTokens = 0) {
  const pricing = MODEL_PRICING_PER_1M[model];
  if (!pricing) return 0;
  return (inputTokens * pricing.input + outputTokens * pricing.output) / 1_000_000;
}

async function getSettings() {
  const stored = await chrome.storage.local.get(Object.keys(DEFAULT_SETTINGS));
  return { ...DEFAULT_SETTINGS, ...stored };
}

async function applyDisplayMode(displayMode) {
  try {
    await chrome.sidePanel.setPanelBehavior({
      openPanelOnActionClick: displayMode !== "popup"
    });
  } catch (err) {
    console.warn("Could not set sidePanel behavior:", err);
  }
}

async function setupContextMenus() {
  await chrome.contextMenus.removeAll();
  chrome.contextMenus.create({
    id: "humanspeak-selection",
    title: "Humanise this text",
    contexts: ["selection"]
  });
  chrome.contextMenus.create({
    id: "humanspeak-lasso",
    title: "Grab Box to Humanise",
    contexts: ["page"]
  });
}

chrome.runtime.onInstalled.addListener(async () => {
  const settings = await getSettings();
  await chrome.storage.local.set(settings);
  await applyDisplayMode(settings.displayMode);
  await setupContextMenus();
});

chrome.runtime.onStartup.addListener(async () => {
  const settings = await getSettings();
  await applyDisplayMode(settings.displayMode);
  await setupContextMenus();
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.displayMode) {
    applyDisplayMode(changes.displayMode.newValue);
  }
});

async function sendToTabWithFallback(tabId, message) {
  try {
    return await chrome.tabs.sendMessage(tabId, message);
  } catch {
    try {
      await chrome.scripting.executeScript({
        target: { tabId },
        files: ["src/schema.js", "src/content.js"]
      });
      return await chrome.tabs.sendMessage(tabId, message);
    } catch (err) {
      console.warn("Cannot inject content script into this tab:", err?.message || err);
      return null;
    }
  }
}

async function handleIncomingText(text, tab, sourceUrl, sourceTitle) {
  const cleanText = (text || "").trim();
  if (!cleanText) return;

  const pendingRequest = {
    text: cleanText,
    url: sourceUrl || tab?.url || "",
    title: sourceTitle || tab?.title || "",
    timestamp: Date.now(),
    autoRun: true
  };

  await chrome.storage.local.set({ pendingRequest });

  if (tab?.id) {
    const settings = await getSettings();
    if (settings.displayMode !== "popup") {
      try {
        await chrome.sidePanel.open({ tabId: tab.id });
        chrome.runtime.sendMessage({ type: "RUN_PENDING_REQUEST" }).catch(() => {});
        return;
      } catch {
        // Fall back to on-page card if sidePanel.open requires a direct browser gesture
      }
    }

    const sent = await sendToTabWithFallback(tab.id, {
      type: "SHOW_ONPAGE_CARD",
      text: cleanText
    });
    if (!sent) {
      try {
        await chrome.sidePanel.open({ tabId: tab.id });
      } catch {}
      chrome.runtime.sendMessage({ type: "RUN_PENDING_REQUEST" }).catch(() => {});
    }
  }
}

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  try {
    if (info.menuItemId === "humanspeak-selection" && info.selectionText) {
      await handleIncomingText(info.selectionText, tab, info.pageUrl, tab?.title);
    } else if (info.menuItemId === "humanspeak-lasso" && tab?.id) {
      await sendToTabWithFallback(tab.id, { type: "START_LASSO" });
    }
  } catch (err) {
    console.warn("Context menu action failed:", err?.message || err);
  }
});

chrome.commands.onCommand.addListener(async (command) => {
  try {
    if (command === "start-lasso") {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tab?.id) {
        await sendToTabWithFallback(tab.id, { type: "START_LASSO" });
      }
    }
  } catch (err) {
    console.warn("Command action failed:", err?.message || err);
  }
});

function buildPrompts({ text, tone, showFluff, followUpQuestion, previousReply }) {
  const toneGuides = {
    plain:
      "Be ruthlessly direct and concrete. Strip every drop of corporate/AI fluff, throat-clearing, and vague hedging. State only the real-world point, facts, or actions in the shortest, simplest everyday words—like a quick, blunt Slack message to a teammate.",
    coffee:
      "Explain this naturally as if you're a sharp, friendly colleague talking over coffee. Warm, conversational, human rhythm—no stiff or robotic phrasing.",
    "zero-jargon":
      "Rewrite this with zero technical jargon, acronyms, or corporate speak. Use simple everyday words and include one brief, relatable real-world analogy if the concept is abstract."
  };

  const systemPrompt = [
    "You translate dense, jargon-heavy, corporate, or AI-generated text into clear, natural human language.",
    "STRICT STYLE RULES:",
    "- Sound like a real person talking, NEVER like an AI assistant.",
    "- NEVER use AI-cliché words like: delve, leverage, holistic, paradigm, utilize, tapestry, streamline, robust, synergy, landscape, multifaceted, 'it is important to note', or 'in summary'.",
    "- Preserve factual accuracy; do not invent details that aren't in the text.",
    "- Cover ALL paragraphs and key points in the input; do not skip later paragraphs (use \\n\\n between paragraphs when the input has multiple).",
    `TONE: ${toneGuides[tone] || toneGuides.plain}`
  ].join("\n");

  if (followUpQuestion) {
    const userPrompt = [
      "Original text:",
      `"""${text}"""`,
      "",
      "Your previous explanation:",
      `"""${previousReply || ""}"""`,
      "",
      `User's follow-up question: ${followUpQuestion}`,
      "Answer the follow-up directly in the same simple, natural human tone.",
      'Return ONLY a valid JSON object matching this schema: {"plain_english": "<your answer>"}'
    ].join("\n");
    return { systemPrompt, userPrompt };
  }

  const formatInstruction = showFluff
    ? [
        "Put \"plain_english\" as the FIRST key in the JSON object.",
        "\"plain_english\" MUST be a single JSON string (NEVER a JSON array; use \\n\\n for paragraph breaks).",
        "Return ONLY a valid JSON object (no markdown fences, no extra text) with these exact keys:",
        "{",
        '  "plain_english": "<your human-speak translation>",',
        '  "bottom_line": "<1 short sentence: the concrete fact, decision, or action here>",',
        '  "fluff_stripped": [',
        '    { "phrase": "<buzzword or vague phrase from original>", "meaning": "<plain meaning>" }',
        "  ]",
        "}",
        "Include 1-3 items in fluff_stripped (or [] only if the original has zero jargon or filler)."
      ].join("\n")
    : [
        "Return ONLY a valid JSON object (no markdown fences, no extra text) with this exact key:",
        '{ "plain_english": "<your plain-English translation>" }'
      ].join("\n");

  const userPrompt = [
    "Translate EVERY paragraph and numbered point in the following text into plain, natural human language (do not stop after the first paragraph):",
    `"""${text}"""`,
    "",
    formatInstruction
  ].join("\n");

  return { systemPrompt, userPrompt };
}

async function readSSEStream(res, onEvent) {
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  const processEvent = (rawEvent) => {
    const lines = rawEvent.split("\n");
    let eventName = "";
    const dataLines = [];
    for (const line of lines) {
      if (line.startsWith("event:")) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith("data:")) {
        dataLines.push(line.slice(5).trim());
      }
    }
    if (dataLines.length > 0) {
      onEvent(eventName, dataLines.join("\n"));
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, "\n");

    let sepIdx;
    while ((sepIdx = buffer.indexOf("\n\n")) !== -1) {
      const rawEvent = buffer.slice(0, sepIdx);
      buffer = buffer.slice(sepIdx + 2);
      if (rawEvent.trim()) processEvent(rawEvent);
    }
  }

  if (buffer.trim()) {
    processEvent(buffer);
  }
}

async function callGemini(settings, systemPrompt, userPrompt, { schema = null, onChunk = null } = {}) {
  const apiKey = (settings.geminiApiKey || "").trim();
  if (!apiKey) {
    throw new Error("Missing Gemini API key. Open Settings (gear icon) to add your key, or switch to Local Ollama.");
  }
  const model = (settings.geminiModel || "gemini-3.5-flash-lite").trim();
  const generationConfig = {
    temperature: 0.4,
    maxOutputTokens: 2048
  };
  if (schema) {
    generationConfig.responseMimeType = "application/json";
    generationConfig.responseSchema = schema;
  }

  const endpoint = onChunk ? "streamGenerateContent?alt=sse&" : "generateContent?";
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:${endpoint}key=${encodeURIComponent(apiKey)}`;

  let res;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: "user", parts: [{ text: userPrompt }] }],
        generationConfig
      })
    });
  } catch (err) {
    throw new Error(`Cannot reach Gemini API (${err.message})`);
  }

  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    const msg = data?.error?.message || `Gemini API error (${res.status})`;
    throw new Error(msg);
  }

  if (!onChunk) {
    const data = await res.json().catch(() => ({}));
    const output = data?.candidates?.[0]?.content?.parts
      ?.map((p) => p.text || "")
      .join("")
      .trim();
    if (!output) {
      throw new Error("Gemini returned an empty response.");
    }
    return {
      result: output,
      provider: "gemini",
      model,
      inputTokens: data?.usageMetadata?.promptTokenCount || 0,
      outputTokens: data?.usageMetadata?.candidatesTokenCount || 0
    };
  }

  let accumulated = "";
  let inputTokens = 0;
  let outputTokens = 0;

  await readSSEStream(res, (_event, dataStr) => {
    if (!dataStr || dataStr === "[DONE]") return;
    try {
      const chunk = JSON.parse(dataStr);
      const delta = chunk?.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("") || "";
      if (delta) {
        accumulated += delta;
        onChunk(delta, accumulated);
      }
      if (chunk?.usageMetadata) {
        inputTokens = chunk.usageMetadata.promptTokenCount || inputTokens;
        outputTokens = chunk.usageMetadata.candidatesTokenCount || outputTokens;
      }
    } catch {
      // Ignore malformed SSE keepalive frames
    }
  });

  if (!accumulated.trim()) {
    throw new Error("Gemini returned an empty response.");
  }
  return { result: accumulated.trim(), provider: "gemini", model, inputTokens, outputTokens };
}

async function callOllama(settings, systemPrompt, userPrompt, { jsonMode = false, onChunk = null } = {}) {
  const baseUrl = (settings.ollamaUrl || "http://localhost:11434").replace(/\/+$/, "");
  const model = (settings.ollamaModel || "llama3.2").trim();

  let res;
  try {
    res = await fetch(`${baseUrl}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        stream: Boolean(onChunk),
        ...(jsonMode ? { format: "json" } : {}),
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt }
        ]
      })
    });
  } catch (err) {
    throw new Error(`Cannot reach Ollama at ${baseUrl}. Is Ollama running? (${err.message})`);
  }

  if (res.status === 403) {
    throw new Error(
      "Ollama blocked the browser request (403). Start Ollama with OLLAMA_ORIGINS=\"*\" ollama serve."
    );
  }

  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    const errMsg = data?.error || `Ollama error (${res.status})`;
    if (jsonMode && /structured output/i.test(errMsg)) {
      return callOllama(settings, systemPrompt, userPrompt, { jsonMode: false, onChunk });
    }
    throw new Error(errMsg);
  }

  if (!onChunk) {
    const data = await res.json().catch(() => ({}));
    const output = (data?.message?.content || data?.response || "").trim();
    if (!output) {
      throw new Error("Ollama returned an empty response.");
    }
    return {
      result: output,
      provider: "ollama",
      model,
      inputTokens: data?.prompt_eval_count || 0,
      outputTokens: data?.eval_count || 0
    };
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let accumulated = "";
  let inputTokens = 0;
  let outputTokens = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let nlIdx;
    while ((nlIdx = buffer.indexOf("\n")) !== -1) {
      const line = buffer.slice(0, nlIdx).trim();
      buffer = buffer.slice(nlIdx + 1);
      if (!line) continue;
      try {
        const chunk = JSON.parse(line);
        const delta = chunk?.message?.content || chunk?.response || "";
        if (delta) {
          accumulated += delta;
          onChunk(delta, accumulated);
        }
        if (chunk?.done) {
          inputTokens = chunk.prompt_eval_count || inputTokens;
          outputTokens = chunk.eval_count || outputTokens;
        }
      } catch {
        // Ignore partial line
      }
    }
  }

  if (!accumulated.trim()) {
    throw new Error("Ollama returned an empty response.");
  }
  return { result: accumulated.trim(), provider: "ollama", model, inputTokens, outputTokens };
}

async function invokeProvider(settings, systemPrompt, userPrompt, opts = {}) {
  if (settings.provider === "ollama") {
    return callOllama(settings, systemPrompt, userPrompt, opts);
  }
  return callGemini(settings, systemPrompt, userPrompt, opts);
}

async function translateWithValidationAndRetry({
  settings,
  systemPrompt,
  userPrompt,
  showFluff,
  isFollowUp,
  onChunk = null,
  onRetry = null
}) {
  const schema = HumaniseSchema.getResponseSchema({ showFluff, isFollowUp });
  const startTime = Date.now();
  let totalInputTokens = 0;
  let totalOutputTokens = 0;
  let currentPrompt = userPrompt;
  let lastError = "";

  for (let attempt = 1; attempt <= 2; attempt++) {
    const res = await invokeProvider(settings, systemPrompt, currentPrompt, {
      schema,
      jsonMode: true,
      onChunk: onChunk ? (delta, acc) => onChunk(delta, acc, attempt) : null
    });

    totalInputTokens += res.inputTokens || 0;
    totalOutputTokens += res.outputTokens || 0;

    const validation = HumaniseSchema.validateHumaniseResponse(res.result, { showFluff, isFollowUp });
    if (validation.ok) {
      const latencyMs = Date.now() - startTime;
      return {
        result: HumaniseSchema.structuredToMarkdown(validation.data),
        data: validation.data,
        raw: res.result,
        provider: res.provider,
        model: res.model,
        metrics: {
          latencyMs,
          attempts: attempt,
          retried: attempt > 1,
          validJson: true,
          inputTokens: totalInputTokens,
          outputTokens: totalOutputTokens,
          costUsd: estimateCostUsd(res.model, totalInputTokens, totalOutputTokens)
        }
      };
    }

    lastError = validation.error;
    if (attempt === 1) {
      if (onRetry) onRetry(attempt + 1, lastError);
      currentPrompt = HumaniseSchema.buildRetryPrompt(userPrompt, res.result, lastError);
    }
  }

  throw new Error(`JSON schema validation failed after retry: ${lastError}`);
}

async function saveToHistory(entry) {
  const { history = [] } = await chrome.storage.local.get("history");
  const normalized = (entry.original || "").trim();
  const filtered = history.filter((item) => (item.original || "").trim() !== normalized);
  const next = [entry, ...filtered].slice(0, 20);
  await chrome.storage.local.set({ history: next });
}

async function handleTranslationRequest(message, { onChunk = null, onRetry = null } = {}) {
  const settings = await getSettings();
  const tone = message.tone || settings.defaultTone;
  const showFluff =
    typeof message.showFluff === "boolean"
      ? message.showFluff
      : settings.showFluffDetector;
  const isFollowUp = Boolean(message.followUpQuestion);

  const { systemPrompt, userPrompt } = buildPrompts({
    text: message.text,
    tone,
    showFluff,
    followUpQuestion: message.followUpQuestion,
    previousReply: message.previousReply
  });

  const response = await translateWithValidationAndRetry({
    settings,
    systemPrompt,
    userPrompt,
    showFluff,
    isFollowUp,
    onChunk,
    onRetry
  });

  if (!isFollowUp) {
    await saveToHistory({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      original: message.text,
      translated: response.result,
      tone,
      url: message.url || "",
      title: message.title || "",
      createdAt: Date.now()
    });
  }

  return { ok: true, ...response };
}

async function runBenchmark(targets, overrideSettings = {}, onProgress = null) {
  const baseSettings = { ...(await getSettings()), ...overrideSettings };
  const tasks = HumaniseBaseline.tasks;

  const totalSteps = targets.length * tasks.length;
  let step = 0;
  const rows = [];

  for (const target of targets) {
    const [provider, ...modelParts] = target.split(":");
    const model = modelParts.join(":").trim();
    if (!provider || !model) {
      throw new Error(`Invalid model spec "${target}". Use provider:model (e.g. gemini:gemini-2.5-flash).`);
    }

    const runSettings = {
      ...baseSettings,
      provider: provider.trim(),
      ...(provider.trim() === "ollama" ? { ollamaModel: model } : { geminiModel: model })
    };

    let successes = 0;
    let validFirstTry = 0;
    let validAfterRetry = 0;
    let totalLatency = 0;
    let totalCost = 0;
    let lastError = "";

    for (const task of tasks) {
      step++;
      if (onProgress) {
        onProgress({ step, totalSteps, target, taskId: task.id });
      }

      const { systemPrompt, userPrompt } = buildPrompts({
        text: task.text,
        tone: task.tone,
        showFluff: task.showFluff
      });

      const start = Date.now();
      try {
        const out = await translateWithValidationAndRetry({
          settings: runSettings,
          systemPrompt,
          userPrompt,
          showFluff: task.showFluff,
          isFollowUp: false
        });
        successes++;
        if (!out.metrics.retried) validFirstTry++;
        if (out.metrics.validJson) validAfterRetry++;
        totalLatency += out.metrics.latencyMs;
        totalCost += out.metrics.costUsd || 0;
      } catch (err) {
        lastError = err?.message || "Unknown error";
        totalLatency += Date.now() - start;
      }
    }

    const n = tasks.length;
    rows.push({
      target,
      successes,
      validFirstTry,
      validAfterRetry,
      total: n,
      avgLatencyMs: Math.round(totalLatency / n),
      costUsd: totalCost,
      isLocal: provider.trim() === "ollama",
      lastError
    });
  }

  return rows;
}

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== "humanise-stream") return;
  let disconnected = false;
  port.onDisconnect.addListener(() => {
    disconnected = true;
  });

  const safePost = (payload) => {
    if (disconnected) return;
    try {
      port.postMessage(payload);
    } catch {
      disconnected = true;
    }
  };

  port.onMessage.addListener(async (message) => {
    if (message?.type === "TRANSLATE_STREAM") {
      try {
        const response = await handleTranslationRequest(message, {
          onChunk: (delta, accumulated, attempt) => {
            safePost({ type: "STREAM_CHUNK", delta, accumulated, attempt });
          },
          onRetry: (attempt, error) => {
            safePost({ type: "STREAM_RETRY", attempt, error });
          }
        });
        safePost({ type: "STREAM_DONE", ...response });
      } catch (err) {
        safePost({ type: "STREAM_ERROR", ok: false, error: err.message || "Translation failed." });
      }
    } else if (message?.type === "RUN_BENCHMARK") {
      try {
        const rows = await runBenchmark(
          message.models || [],
          message.overrideSettings || {},
          (progress) => safePost({ type: "BENCHMARK_PROGRESS", ...progress })
        );
        safePost({ type: "BENCHMARK_DONE", ok: true, rows });
      } catch (err) {
        safePost({ type: "BENCHMARK_ERROR", ok: false, error: err.message || "Benchmark failed." });
      }
    }
  });
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === "HUMANIZE_FROM_CONTENT") {
    handleIncomingText(
      message.text,
      sender.tab,
      message.url || sender.tab?.url,
      message.title || sender.tab?.title
    )
      .then(() => sendResponse({ ok: true }))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (message?.type === "START_LASSO_ACTIVE_TAB") {
    chrome.tabs
      .query({ active: true, currentWindow: true })
      .then(([tab]) => {
        if (!tab?.id) throw new Error("No active tab found.");
        return sendToTabWithFallback(tab.id, { type: "START_LASSO" });
      })
      .then(() => sendResponse({ ok: true }))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (message?.type === "TRANSLATE_TEXT") {
    handleTranslationRequest(message)
      .then(sendResponse)
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (message?.type === "TEST_CONNECTION") {
    (async () => {
      const settings = { ...(await getSettings()), ...(message.overrideSettings || {}) };
      if (settings.provider === "ollama") {
        return await callOllama(
          settings,
          "Reply with exactly: OK",
          "Say OK"
        );
      }
      return await callGemini(
        settings,
        "Reply with exactly: OK",
        "Say OK"
      );
    })()
      .then((res) => sendResponse({ ok: true, model: res.model, provider: res.provider }))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }
});
