(() => {
  const isPopup = document.body.classList.contains("mode-popup");

  const el = {
    providerBadge: document.getElementById("provider-badge"),
    lassoBtn: document.getElementById("lasso-btn"),
    navHistoryBtn: document.getElementById("nav-history-btn"),
    navSettingsBtn: document.getElementById("nav-settings-btn"),
    viewMain: document.getElementById("view-main"),
    viewHistory: document.getElementById("view-history"),
    viewSettings: document.getElementById("view-settings"),
    sourceText: document.getElementById("source-text"),
    clearBtn: document.getElementById("clear-btn"),
    toneGrid: document.getElementById("tone-grid"),
    fluffToggle: document.getElementById("fluff-toggle"),
    translateBtn: document.getElementById("translate-btn"),
    mainError: document.getElementById("main-error"),
    resultCard: document.getElementById("result-card"),
    resultBody: document.getElementById("result-body"),
    copyBtn: document.getElementById("copy-btn"),
    followupInput: document.getElementById("followup-input"),
    followupBtn: document.getElementById("followup-btn"),
    historyList: document.getElementById("history-list"),
    clearHistoryBtn: document.getElementById("clear-history-btn"),
    setDisplayMode: document.getElementById("set-display-mode"),
    setDefaultTone: document.getElementById("set-default-tone"),
    setFloatingPill: document.getElementById("set-floating-pill"),
    setProvider: document.getElementById("set-provider"),
    geminiFields: document.getElementById("gemini-fields"),
    ollamaFields: document.getElementById("ollama-fields"),
    comingSoonFields: document.getElementById("coming-soon-fields"),
    setGeminiKey: document.getElementById("set-gemini-key"),
    setGeminiModel: document.getElementById("set-gemini-model"),
    setOllamaUrl: document.getElementById("set-ollama-url"),
    setOllamaModel: document.getElementById("set-ollama-model"),
    settingsStatus: document.getElementById("settings-status"),
    testConnBtn: document.getElementById("test-conn-btn"),
    saveSettingsBtn: document.getElementById("save-settings-btn")
  };

  let currentView = "main";
  let currentTone = "coffee";
  let lastResultText = "";
  let lastPageMeta = { url: "", title: "" };

  function showView(name) {
    currentView = name;
    el.viewMain.classList.toggle("hidden", name !== "main");
    el.viewHistory.classList.toggle("hidden", name !== "history");
    el.viewSettings.classList.toggle("hidden", name !== "settings");
    el.navHistoryBtn.classList.toggle("active", name === "history");
    el.navSettingsBtn.classList.toggle("active", name === "settings");
    if (name === "history") renderHistory();
  }

  function escapeHtml(str) {
    return (str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  function renderMarkdown(md) {
    const lines = escapeHtml(md).split("\n");
    let html = "";
    let inList = false;
    let inSection = false;
    for (const line of lines) {
      const t = line.trim();
      if (t.startsWith("### ")) {
        if (inList) {
          html += "</ul>";
          inList = false;
        }
        if (inSection) {
          html += "</div>";
        }
        const heading = t.slice(4);
        const slug = heading.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
        html += `<div class="hs-section hs-section-${slug}"><h4>${heading}</h4>`;
        inSection = true;
      } else if (t.startsWith("- ") || t.startsWith("* ")) {
        if (!inList) {
          html += "<ul>";
          inList = true;
        }
        html += `<li>${t.slice(2).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")}</li>`;
      } else if (t === "") {
        if (inList) {
          html += "</ul>";
          inList = false;
        }
      } else {
        if (inList) {
          html += "</ul>";
          inList = false;
        }
        html += `<p>${t.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")}</p>`;
      }
    }
    if (inList) html += "</ul>";
    if (inSection) html += "</div>";
    return html;
  }

  function setActiveTone(tone) {
    currentTone = tone;
    el.toneGrid.querySelectorAll(".tone-pill").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.tone === tone);
    });
  }

  function showMainError(msg) {
    if (!msg) {
      el.mainError.classList.add("hidden");
      el.mainError.textContent = "";
    } else {
      el.mainError.classList.remove("hidden");
      el.mainError.textContent = msg;
    }
  }

  async function runTranslation(followUpQuestion = "") {
    const text = el.sourceText.value.trim();
    if (!text) {
      showMainError("Paste, highlight, or encircle some text first.");
      return;
    }

    showMainError("");
    el.translateBtn.disabled = true;
    el.translateBtn.textContent = followUpQuestion ? "Thinking…" : "Humanising…";
    if (followUpQuestion) el.followupBtn.disabled = true;

    try {
      const res = await chrome.runtime.sendMessage({
        type: "TRANSLATE_TEXT",
        text,
        tone: currentTone,
        showFluff: el.fluffToggle.checked,
        url: lastPageMeta.url,
        title: lastPageMeta.title,
        followUpQuestion: followUpQuestion || undefined,
        previousReply: followUpQuestion ? lastResultText : undefined
      });

      if (!res?.ok) {
        showMainError(res?.error || "Translation failed.");
        return;
      }

      lastResultText = res.result;
      el.resultBody.innerHTML = renderMarkdown(res.result);
      el.resultCard.classList.remove("hidden");
      if (followUpQuestion) el.followupInput.value = "";
    } catch (err) {
      showMainError(err.message || "Unexpected error.");
    } finally {
      el.translateBtn.disabled = false;
      el.translateBtn.textContent = "Humanise";
      el.followupBtn.disabled = false;
    }
  }

  async function loadSettings() {
    const s = await chrome.storage.local.get([
      "provider",
      "geminiApiKey",
      "geminiModel",
      "ollamaUrl",
      "ollamaModel",
      "displayMode",
      "defaultTone",
      "showFluffDetector",
      "showFloatingPill"
    ]);

    const provider = s.provider || "gemini";
    el.providerBadge.textContent = provider === "ollama" ? "Ollama" : "Gemini";
    el.setProvider.value = provider;
    el.geminiFields.classList.toggle("hidden", provider !== "gemini");
    el.ollamaFields.classList.toggle("hidden", provider !== "ollama");

    el.setDisplayMode.value = s.displayMode || "sidepanel";
    el.setDefaultTone.value = s.defaultTone || "coffee";
    el.setFloatingPill.checked = s.showFloatingPill !== false;
    el.fluffToggle.checked = s.showFluffDetector !== false;
    el.setGeminiKey.value = s.geminiApiKey || "";
    el.setGeminiModel.value = s.geminiModel || "gemini-3.5-flash-lite";
    el.setOllamaUrl.value = s.ollamaUrl || "http://localhost:11434";
    el.setOllamaModel.value = s.ollamaModel || "llama3.2";

    setActiveTone(s.defaultTone || "coffee");
  }

  async function consumePendingRequest() {
    const { pendingRequest } = await chrome.storage.local.get("pendingRequest");
    if (!pendingRequest?.text) return false;
    // Only auto-consume recent requests (< 60s old)
    if (Date.now() - (pendingRequest.timestamp || 0) > 60000) return false;

    await chrome.storage.local.remove("pendingRequest");
    showView("main");
    el.sourceText.value = pendingRequest.text;
    lastPageMeta = {
      url: pendingRequest.url || "",
      title: pendingRequest.title || ""
    };
    if (pendingRequest.autoRun) {
      await runTranslation();
    }
    return true;
  }

  async function tryGrabActiveSelection() {
    if (el.sourceText.value.trim()) return;
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab?.id || tab.url?.startsWith("chrome://")) return;
      const results = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: () => window.getSelection()?.toString().trim() || ""
      });
      const selected = results?.[0]?.result;
      if (selected) {
        el.sourceText.value = selected;
        lastPageMeta = { url: tab.url || "", title: tab.title || "" };
      }
    } catch {
      // Ignore restricted tabs
    }
  }

  async function renderHistory() {
    const { history = [] } = await chrome.storage.local.get("history");
    if (!history.length) {
      el.historyList.innerHTML = `<div class="hint">No translations yet. Highlight or encircle text on any page to start!</div>`;
      return;
    }
    el.historyList.innerHTML = history
      .map(
        (item) => `
        <div class="history-item" data-id="${escapeHtml(item.id)}">
          <div class="history-meta">
            <span>${escapeHtml(item.tone || "plain")}</span>
            <span>${new Date(item.createdAt).toLocaleString()}</span>
          </div>
          <div class="history-snippet">${escapeHtml(item.original)}</div>
        </div>
      `
      )
      .join("");

    el.historyList.querySelectorAll(".history-item").forEach((node) => {
      node.addEventListener("click", () => {
        const found = history.find((h) => h.id === node.dataset.id);
        if (!found) return;
        el.sourceText.value = found.original;
        setActiveTone(found.tone || "plain");
        lastResultText = found.translated;
        el.resultBody.innerHTML = renderMarkdown(found.translated);
        el.resultCard.classList.remove("hidden");
        showView("main");
      });
    });
  }

  // Event Listeners
  el.navHistoryBtn.addEventListener("click", () => {
    showView(currentView === "history" ? "main" : "history");
  });

  el.navSettingsBtn.addEventListener("click", () => {
    showView(currentView === "settings" ? "main" : "settings");
  });

  el.lassoBtn.addEventListener("click", async () => {
    await chrome.runtime.sendMessage({ type: "START_LASSO_ACTIVE_TAB" });
    if (isPopup) window.close();
  });

  el.clearBtn.addEventListener("click", () => {
    el.sourceText.value = "";
    el.resultCard.classList.add("hidden");
    lastResultText = "";
    showMainError("");
  });

  el.toneGrid.querySelectorAll(".tone-pill").forEach((btn) => {
    btn.addEventListener("click", () => {
      setActiveTone(btn.dataset.tone);
      if (el.sourceText.value.trim() && !el.resultCard.classList.contains("hidden")) {
        runTranslation();
      }
    });
  });

  el.translateBtn.addEventListener("click", () => runTranslation());

  el.copyBtn.addEventListener("click", async () => {
    if (!lastResultText) return;
    await navigator.clipboard.writeText(lastResultText);
    el.copyBtn.textContent = "Copied!";
    setTimeout(() => (el.copyBtn.textContent = "Copy"), 1500);
  });

  el.followupBtn.addEventListener("click", () => {
    const q = el.followupInput.value.trim();
    if (q) runTranslation(q);
  });

  el.followupInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      const q = el.followupInput.value.trim();
      if (q) runTranslation(q);
    }
  });

  el.clearHistoryBtn.addEventListener("click", async () => {
    await chrome.storage.local.set({ history: [] });
    renderHistory();
  });

  el.setProvider.addEventListener("change", () => {
    const p = el.setProvider.value;
    const isComingSoon = p !== "gemini" && p !== "ollama";
    el.geminiFields.classList.toggle("hidden", p !== "gemini");
    el.ollamaFields.classList.toggle("hidden", p !== "ollama");
    el.comingSoonFields.classList.toggle("hidden", !isComingSoon);
  });

  function collectSettingsForm() {
    return {
      displayMode: el.setDisplayMode.value,
      defaultTone: el.setDefaultTone.value,
      showFloatingPill: el.setFloatingPill.checked,
      provider: el.setProvider.value,
      geminiApiKey: el.setGeminiKey.value.trim(),
      geminiModel: el.setGeminiModel.value.trim() || "gemini-3.5-flash-lite",
      ollamaUrl: el.setOllamaUrl.value.trim() || "http://localhost:11434",
      ollamaModel: el.setOllamaModel.value.trim() || "llama3.2"
    };
  }

  function showSettingsStatus(msg, isError = false) {
    el.settingsStatus.classList.remove("hidden", "error", "success");
    el.settingsStatus.classList.add(isError ? "error" : "success");
    el.settingsStatus.textContent = msg;
  }

  el.saveSettingsBtn.addEventListener("click", async () => {
    const next = collectSettingsForm();
    if (next.provider !== "gemini" && next.provider !== "ollama") {
      showSettingsStatus("This provider is coming soon. Please select Google Gemini or Local Ollama.", true);
      return;
    }
    await chrome.storage.local.set(next);
    el.providerBadge.textContent = next.provider === "ollama" ? "Ollama" : "Gemini";
    setActiveTone(next.defaultTone);
    showSettingsStatus("Settings saved!");
  });

  el.testConnBtn.addEventListener("click", async () => {
    const overrideSettings = collectSettingsForm();
    if (overrideSettings.provider !== "gemini" && overrideSettings.provider !== "ollama") {
      showSettingsStatus("This provider is coming soon. Please select Google Gemini or Local Ollama.", true);
      return;
    }
    el.testConnBtn.disabled = true;
    el.testConnBtn.textContent = "Testing…";
    try {
      const res = await chrome.runtime.sendMessage({
        type: "TEST_CONNECTION",
        overrideSettings
      });
      if (res?.ok) {
        showSettingsStatus(`Connected to ${res.provider} (${res.model})!`);
      } else {
        showSettingsStatus(res?.error || "Connection failed.", true);
      }
    } catch (err) {
      showSettingsStatus(err.message || "Connection failed.", true);
    } finally {
      el.testConnBtn.disabled = false;
      el.testConnBtn.textContent = "Test Connection";
    }
  });

  chrome.runtime.onMessage.addListener((message) => {
    if (message?.type === "RUN_PENDING_REQUEST") {
      consumePendingRequest();
    }
  });

  // Init
  (async () => {
    await loadSettings();
    const consumed = await consumePendingRequest();
    if (!consumed) {
      await tryGrabActiveSelection();
    }
  })();
})();
