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
        files: ["src/content.js"]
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
      "Answer the follow-up directly in the same simple, natural human tone."
    ].join("\n");
    return { systemPrompt, userPrompt };
  }

  const formatInstruction = showFluff
    ? [
        "Always output ALL 3 sections using these exact markdown headings (never leave any section empty):",
        "### Plain English",
        "<your human-speak translation>",
        "",
        "### Bottom Line",
        "<1 short sentence: the concrete fact, decision, or action here>",
        "",
        "### Fluff Stripped",
        "<bullet list of 1-3 specific buzzwords, jargon, or vague phrases from the original text and what they mean in plain words, e.g. '- \"synergistic alignment\" → working together'. Only write '- None' if the original has zero jargon or filler.>"
      ].join("\n")
    : "Respond directly with the plain-English translation only—no preamble or meta-commentary.";

  const userPrompt = [
    "Translate the following text into plain, natural human language:",
    `"""${text}"""`,
    "",
    formatInstruction
  ].join("\n");

  return { systemPrompt, userPrompt };
}

async function callGemini(settings, systemPrompt, userPrompt) {
  const apiKey = (settings.geminiApiKey || "").trim();
  if (!apiKey) {
    throw new Error("Missing Gemini API key. Open Settings (gear icon) to add your key, or switch to Local Ollama.");
  }
  const model = (settings.geminiModel || "gemini-3.5-flash-lite").trim();
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents: [{ role: "user", parts: [{ text: userPrompt }] }],
      generationConfig: {
        temperature: 0.4,
        maxOutputTokens: 1024
      }
    })
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = data?.error?.message || `Gemini API error (${res.status})`;
    throw new Error(msg);
  }

  const output = data?.candidates?.[0]?.content?.parts
    ?.map((p) => p.text || "")
    .join("")
    .trim();

  if (!output) {
    throw new Error("Gemini returned an empty response.");
  }
  return { result: output, provider: "gemini", model };
}

async function callOllama(settings, systemPrompt, userPrompt) {
  const baseUrl = (settings.ollamaUrl || "http://localhost:11434").replace(/\/+$/, "");
  const model = (settings.ollamaModel || "llama3.2").trim();

  let res;
  try {
    res = await fetch(`${baseUrl}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        stream: false,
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

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `Ollama error (${res.status})`);
  }

  const output = (data?.message?.content || data?.response || "").trim();
  if (!output) {
    throw new Error("Ollama returned an empty response.");
  }
  return { result: output, provider: "ollama", model };
}

async function saveToHistory(entry) {
  const { history = [] } = await chrome.storage.local.get("history");
  const next = [entry, ...history].slice(0, 20);
  await chrome.storage.local.set({ history: next });
}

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
    (async () => {
      const settings = await getSettings();
      const tone = message.tone || settings.defaultTone;
      const showFluff =
        typeof message.showFluff === "boolean"
          ? message.showFluff
          : settings.showFluffDetector;

      const { systemPrompt, userPrompt } = buildPrompts({
        text: message.text,
        tone,
        showFluff,
        followUpQuestion: message.followUpQuestion,
        previousReply: message.previousReply
      });

      const response =
        settings.provider === "ollama"
          ? await callOllama(settings, systemPrompt, userPrompt)
          : await callGemini(settings, systemPrompt, userPrompt);

      if (!message.followUpQuestion) {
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
    })()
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
