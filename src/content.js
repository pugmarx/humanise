(() => {
  if (window.__humanSpeakLoaded) return;
  window.__humanSpeakLoaded = true;

  let pillHost = null;
  let lassoHost = null;
  let cardHost = null;
  let undoPillHost = null;
  let undoHideTimer = null;
  const replacedUndoMap = new WeakMap();
  let showFloatingPill = true;
  let lastAnchor = null;
  let lastSelectionRange = null;

  chrome.storage.local.get({ showFloatingPill: true }).then((res) => {
    showFloatingPill = res.showFloatingPill !== false;
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.showFloatingPill) {
      showFloatingPill = changes.showFloatingPill.newValue !== false;
      if (!showFloatingPill) removePill();
    }
  });

  const NO_ROBOT_SVG = `
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <line x1="12" y1="3" x2="12" y2="6" stroke="#262522" stroke-width="2" stroke-linecap="round"/>
      <circle cx="12" cy="2.5" r="1.3" fill="#262522"/>
      <rect x="6.5" y="6" width="11" height="9.5" rx="2.2" fill="#262522"/>
      <circle cx="9.8" cy="10" r="1.15" fill="#fcf8e3"/>
      <circle cx="14.2" cy="10" r="1.15" fill="#fcf8e3"/>
      <rect x="9.2" y="12.6" width="5.6" height="1.4" rx="0.7" fill="#fcf8e3"/>
      <circle cx="12" cy="12" r="10.2" stroke="#e05a47" stroke-width="2.2"/>
      <line x1="5" y1="19" x2="19" y2="5" stroke="#e05a47" stroke-width="2.2" stroke-linecap="round"/>
    </svg>
  `;

  function removeUndoPill() {
    if (undoHideTimer) {
      clearTimeout(undoHideTimer);
      undoHideTimer = null;
    }
    if (undoPillHost) {
      undoPillHost.remove();
      undoPillHost = null;
    }
  }

  function scheduleRemoveUndoPill() {
    if (undoHideTimer) clearTimeout(undoHideTimer);
    undoHideTimer = setTimeout(removeUndoPill, 220);
  }

  function showUndoPillForSpan(span) {
    if (!replacedUndoMap.has(span)) return;
    if (undoHideTimer) {
      clearTimeout(undoHideTimer);
      undoHideTimer = null;
    }
    if (undoPillHost && undoPillHost.__targetSpan === span) return;

    removeUndoPill();
    const rect = span.getBoundingClientRect();
    undoPillHost = document.createElement("div");
    undoPillHost.id = "humanspeak-undo-host";
    undoPillHost.__targetSpan = span;
    undoPillHost.style.cssText = "all: initial; position: fixed; z-index: 2147483646;";
    undoPillHost.style.top = `${Math.max(8, rect.top - 32)}px`;
    undoPillHost.style.left = `${Math.max(8, Math.min(window.innerWidth - 90, rect.left))}px`;

    const shadow = undoPillHost.attachShadow({ mode: "open" });
    shadow.innerHTML = `
      <style>
        button {
          all: unset;
          padding: 4px 10px;
          border-radius: 999px;
          background: #fcf8e3;
          color: #262522;
          border: 2px solid #262522;
          box-shadow: 2px 2px 0 #262522;
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
          font-size: 11.5px;
          font-weight: 700;
          cursor: pointer;
          user-select: none;
        }
        button:hover { background: #efe8c8; }
      </style>
      <button type="button" id="hs-undo-btn">↩ Undo</button>
    `;

    undoPillHost.addEventListener("mouseenter", () => {
      if (undoHideTimer) {
        clearTimeout(undoHideTimer);
        undoHideTimer = null;
      }
    });
    undoPillHost.addEventListener("mouseleave", scheduleRemoveUndoPill);

    shadow.getElementById("hs-undo-btn").addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      const undoFn = replacedUndoMap.get(span);
      removeUndoPill();
      if (undoFn) undoFn();
    });

    document.documentElement.appendChild(undoPillHost);
  }

  function removePill() {
    if (pillHost) {
      pillHost.remove();
      pillHost = null;
    }
  }

  function showReloadNotice() {
    const note = document.createElement("div");
    note.textContent = "Humanise was reloaded — refresh this page to continue.";
    Object.assign(note.style, {
      position: "fixed",
      top: "16px",
      right: "16px",
      zIndex: "2147483647",
      background: "#2f343a",
      color: "#f6f5f1",
      padding: "10px 14px",
      borderRadius: "8px",
      fontFamily: "-apple-system, BlinkMacSystemFont, sans-serif",
      fontSize: "13px",
      boxShadow: "0 4px 14px rgba(0,0,0,0.25)"
    });
    document.documentElement.appendChild(note);
    setTimeout(() => note.remove(), 3500);
  }

  function sendHumanize(text) {
    if (!chrome.runtime?.id) {
      showReloadNotice();
      return;
    }
    try {
      chrome.runtime.sendMessage(
        {
          type: "HUMANIZE_FROM_CONTENT",
          text,
          url: location.href,
          title: document.title
        },
        () => {
          if (chrome.runtime.lastError?.message?.includes("invalidated")) {
            showReloadNotice();
          }
        }
      );
    } catch {
      showReloadNotice();
    }
  }

  function showPillForSelection() {
    if (!showFloatingPill || lassoHost) return;
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed) {
      removePill();
      return;
    }

    const text = sel.toString().trim();
    if (text.length < 12) {
      removePill();
      return;
    }

    let rect;
    let selRange;
    try {
      selRange = sel.getRangeAt(0);
      rect = selRange.getBoundingClientRect();
    } catch {
      removePill();
      return;
    }

    if (!rect || (rect.width === 0 && rect.height === 0)) {
      removePill();
      return;
    }

    lastSelectionRange = selRange.cloneRange();

    removePill();
    pillHost = document.createElement("div");
    pillHost.id = "humanspeak-pill-host";
    pillHost.style.cssText = "all: initial; position: fixed; z-index: 2147483646;";

    const top = Math.max(8, Math.min(window.innerHeight - 44, rect.bottom + 8));
    const left = Math.max(8, Math.min(window.innerWidth - 130, rect.right - 95));
    pillHost.style.top = `${top}px`;
    pillHost.style.left = `${left}px`;
    lastAnchor = { top, left };

    const shadow = pillHost.attachShadow({ mode: "open" });
    shadow.innerHTML = `
      <style>
        @keyframes hs-pill-pop {
          0% { opacity: 0; transform: scale(0.75) translateY(4px); }
          100% { opacity: 1; transform: scale(1) translateY(0); }
        }
        button {
          all: unset;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          width: 34px;
          height: 34px;
          border-radius: 50%;
          background: #fcf8e3;
          border: 2px solid #262522;
          box-shadow: 2px 3px 0 #262522;
          cursor: pointer;
          animation: hs-pill-pop 0.2s cubic-bezier(0.34, 1.56, 0.64, 1);
          transition: transform 0.12s ease, box-shadow 0.12s ease, background 0.12s ease;
          user-select: none;
        }
        button:hover {
          background: #f5eed0;
          transform: translate(-1px, -2px) rotate(-6deg);
          box-shadow: 3px 5px 0 #262522;
        }
        button:active {
          transform: translate(1px, 2px);
          box-shadow: 1px 1px 0 #262522;
        }
      </style>
      <button type="button" id="hs-pill-btn" title="Humanise">${NO_ROBOT_SVG}</button>
    `;

    shadow.getElementById("hs-pill-btn").addEventListener("mousedown", (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
    shadow.getElementById("hs-pill-btn").addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      removePill();
      sendHumanize(text);
    });

    document.documentElement.appendChild(pillHost);
  }

  document.addEventListener("mouseup", (e) => {
    if (pillHost && pillHost.contains(e.target)) return;
    if (cardHost && cardHost.contains(e.target)) return;
    setTimeout(showPillForSelection, 20);
  });

  document.addEventListener("mousedown", (e) => {
    if (pillHost && !pillHost.contains(e.target)) {
      removePill();
    }
  });

  document.addEventListener("scroll", () => {
    removePill();
    removeUndoPill();
  }, { passive: true });

  // ---------- Comic-Box Selection Mode ----------
  function extractTextInBox(box) {
    if (box.width < 12 || box.height < 12) return "";
    const minX = box.left;
    const minY = box.top;
    const maxX = box.left + box.width;
    const maxY = box.top + box.height;

    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (!node.nodeValue || !node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
        const el = node.parentElement;
        if (!el) return NodeFilter.FILTER_REJECT;
        const tag = el.tagName;
        if (tag === "SCRIPT" || tag === "STYLE" || tag === "NOSCRIPT") {
          return NodeFilter.FILTER_REJECT;
        }
        if (el.closest("#humanspeak-lasso-host, #humanspeak-pill-host, #humanspeak-card-host, #humanspeak-undo-host")) {
          return NodeFilter.FILTER_REJECT;
        }
        const style = window.getComputedStyle(el);
        if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") {
          return NodeFilter.FILTER_REJECT;
        }
        return NodeFilter.FILTER_ACCEPT;
      }
    });

    const chunks = [];
    const range = document.createRange();
    let node;
    while ((node = walker.nextNode())) {
      range.selectNodeContents(node);
      const rects = range.getClientRects();
      let hit = false;
      for (const rect of rects) {
        if (rect.width === 0 || rect.height === 0) continue;
        const rcx = rect.left + rect.width / 2;
        const rcy = rect.top + rect.height / 2;
        if (rcx >= minX && rcx <= maxX && rcy >= minY && rcy <= maxY) {
          hit = true;
          break;
        }
      }
      if (hit) {
        chunks.push(node.nodeValue.replace(/\s+/g, " ").trim());
      }
    }
    return chunks.join(" ").replace(/\s+/g, " ").trim();
  }

  function stopLasso() {
    if (lassoHost) {
      lassoHost.remove();
      lassoHost = null;
    }
    document.removeEventListener("keydown", onLassoKeyDown, true);
  }

  function onLassoKeyDown(e) {
    if (e.key === "Escape") {
      e.preventDefault();
      stopLasso();
    }
  }

  function startLasso() {
    removePill();
    stopLasso();

    lassoHost = document.createElement("div");
    lassoHost.id = "humanspeak-lasso-host";
    lassoHost.style.cssText =
      "all: initial; position: fixed; inset: 0; z-index: 2147483647; cursor: crosshair;";

    const shadow = lassoHost.attachShadow({ mode: "open" });
    shadow.innerHTML = `
      <style>
        .overlay {
          position: fixed;
          inset: 0;
          background: rgba(15, 23, 42, 0.16);
          user-select: none;
        }
        .banner {
          position: fixed;
          top: 14px;
          left: 50%;
          transform: translateX(-50%);
          background: #26292e;
          color: #f6f5f1;
          padding: 7px 15px;
          border-radius: 999px;
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
          font-size: 12.5px;
          font-weight: 500;
          box-shadow: 0 6px 20px rgba(0, 0, 0, 0.22);
          pointer-events: none;
        }
        svg {
          position: fixed;
          inset: 0;
          width: 100%;
          height: 100%;
          pointer-events: none;
        }
        rect.comic-box {
          fill: rgba(252, 248, 227, 0.28);
          stroke: #262522;
          stroke-width: 2.5;
          stroke-dasharray: 7 4;
        }
      </style>
      <div class="overlay" id="overlay">
        <div class="banner">Drag a comic box around any text • Esc to cancel</div>
        <svg><rect class="comic-box" id="lasso-box" x="0" y="0" width="0" height="0" rx="12" ry="12"></rect></svg>
      </div>
    `;

    const overlay = shadow.getElementById("overlay");
    const boxEl = shadow.getElementById("lasso-box");
    let drawing = false;
    let startPt = null;
    let currentBox = { left: 0, top: 0, width: 0, height: 0 };

    function updateBox(x2, y2) {
      if (!startPt) return;
      const left = Math.min(startPt.x, x2);
      const top = Math.min(startPt.y, y2);
      const width = Math.abs(x2 - startPt.x);
      const height = Math.abs(y2 - startPt.y);
      currentBox = { left, top, width, height };
      boxEl.setAttribute("x", left);
      boxEl.setAttribute("y", top);
      boxEl.setAttribute("width", width);
      boxEl.setAttribute("height", height);
    }

    overlay.addEventListener("mousedown", (e) => {
      e.preventDefault();
      drawing = true;
      startPt = { x: e.clientX, y: e.clientY };
      updateBox(e.clientX, e.clientY);
    });

    overlay.addEventListener("mousemove", (e) => {
      if (!drawing) return;
      updateBox(e.clientX, e.clientY);
    });

    overlay.addEventListener("mouseup", () => {
      if (!drawing) return;
      drawing = false;
      const box = { ...currentBox };
      stopLasso();
      if (box.width >= 12 && box.height >= 12) {
        lastSelectionRange = null;
        lastAnchor = { top: box.top + box.height + 10, left: box.left };
        const text = extractTextInBox(box);
        if (text) {
          sendHumanize(text);
        }
      }
    });

    document.addEventListener("keydown", onLassoKeyDown, true);
    document.documentElement.appendChild(lassoHost);
  }

  // ---------- Optional On-Page Floating Card (Popup Mode) ----------
  function escapeHtml(str) {
    return str
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  function extractPlainEnglish(md) {
    if (!md) return "";
    const match = md.match(/###\s*Plain English\s*\n([\s\S]*?)(?=\n###\s|$)/i);
    const raw = match ? match[1] : md;
    return raw
      .replace(/^###\s.*$/gm, "")
      .replace(/\*\*(.+?)\*\*/g, "$1")
      .replace(/\*(.+?)\*/g, "$1")
      .replace(/\n{2,}/g, " ")
      .trim();
  }

  function renderSimpleMarkdown(md) {
    const lines = escapeHtml(md).split("\n");
    let html = "";
    let inList = false;
    let inSection = false;
    for (const line of lines) {
      const trimmed = line.trim();
      if (trimmed.startsWith("### ")) {
        if (inList) {
          html += "</ul>";
          inList = false;
        }
        if (inSection) {
          html += "</div>";
        }
        const heading = trimmed.slice(4);
        const slug = heading.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
        html += `<div class="hs-section hs-section-${slug}"><h4>${heading}</h4>`;
        inSection = true;
      } else if (trimmed.startsWith("- ") || trimmed.startsWith("* ")) {
        if (!inList) {
          html += "<ul>";
          inList = true;
        }
        html += `<li>${trimmed.slice(2).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")}</li>`;
      } else if (trimmed === "") {
        if (inList) {
          html += "</ul>";
          inList = false;
        }
      } else {
        if (inList) {
          html += "</ul>";
          inList = false;
        }
        html += `<p>${trimmed.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")}</p>`;
      }
    }
    if (inList) html += "</ul>";
    if (inSection) html += "</div>";
    return html;
  }

  async function showOnPageCard(text) {
    if (cardHost) cardHost.remove();
    const { defaultTone = "coffee" } = await chrome.storage.local.get("defaultTone");
    let currentTone = defaultTone;
    let lastResult = "";

    const cardWidth = Math.min(370, window.innerWidth - 24);
    const startLeft = lastAnchor
      ? Math.max(12, Math.min(window.innerWidth - cardWidth - 12, lastAnchor.left))
      : Math.max(12, window.innerWidth - cardWidth - 20);
    const startTop = lastAnchor
      ? Math.max(12, Math.min(window.innerHeight - 280, lastAnchor.top))
      : 20;

    cardHost = document.createElement("div");
    cardHost.id = "humanspeak-card-host";
    cardHost.style.cssText = `all: initial; position: fixed; top: ${startTop}px; left: ${startLeft}px; z-index: 2147483647;`;

    const shadow = cardHost.attachShadow({ mode: "open" });
    shadow.innerHTML = `
      <style>
        @keyframes hs-card-pop {
          0% { opacity: 0; transform: scale(0.86) translateY(10px); }
          100% { opacity: 1; transform: scale(1) translateY(0); }
        }
        @keyframes hs-fade-in {
          from { opacity: 0; transform: translateY(3px); }
          to { opacity: 1; transform: translateY(0); }
        }
        .card {
          width: ${cardWidth}px;
          max-height: 76vh;
          display: flex;
          flex-direction: column;
          background: #fcf8e3;
          color: #262522;
          border: 2px solid #262522;
          border-radius: 12px;
          box-shadow: 4px 5px 0 #262522;
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
          overflow: hidden;
          animation: hs-card-pop 0.24s cubic-bezier(0.34, 1.56, 0.64, 1);
        }
        .header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 8px 12px;
          background: #f5eed0;
          border-bottom: 2px solid #262522;
          color: #262522;
          cursor: move;
          user-select: none;
        }
        .title-wrap {
          display: flex;
          align-items: center;
          gap: 7px;
        }
        .title { font-weight: 700; font-size: 13.5px; letter-spacing: -0.01em; }
        .close {
          all: unset;
          cursor: pointer;
          font-size: 17px;
          font-weight: 700;
          line-height: 1;
          padding: 2px 6px;
          border-radius: 6px;
          color: #262522;
        }
        .close:hover { background: #e6dec0; }
        .tones {
          display: flex;
          gap: 6px;
          padding: 8px 12px;
          border-bottom: 1.5px solid #262522;
          background: #faf4da;
        }
        .tone-btn {
          all: unset;
          flex: 1;
          text-align: center;
          font-size: 11.5px;
          font-weight: 600;
          padding: 5px 6px;
          border-radius: 7px;
          border: 1.5px solid #262522;
          cursor: pointer;
          color: #262522;
          background: #fcf8e3;
          transition: transform 0.1s ease, background 0.12s ease;
        }
        .tone-btn:hover { background: #efe8c8; transform: translateY(-1px); }
        .tone-btn.active {
          background: #262522;
          color: #fcf8e3;
        }
        .body {
          padding: 12px 14px;
          overflow-y: auto;
          font-size: 13.5px;
          line-height: 1.55;
        }
        .body-content {
          animation: hs-fade-in 0.2s ease;
        }
        .body h4 {
          margin: 10px 0 4px;
          font-size: 10.5px;
          text-transform: uppercase;
          letter-spacing: 0.05em;
          color: #6b6658;
        }
        .body .hs-section:first-child h4 { margin-top: 0; }
        .body h4:first-child { margin-top: 0; }
        .body p { margin: 0 0 8px; }
        .body ul { margin: 4px 0 8px; padding-left: 18px; }
        .hs-section-bottom-line {
          margin-top: 10px;
          padding: 7px 9px;
          background: #f5eed0;
          border-left: 3px solid #262522;
          border-radius: 0 6px 6px 0;
          font-size: 12.5px;
          color: #36342f;
        }
        .hs-section-bottom-line h4 { margin-top: 0; color: #524e42; }
        .hs-section-bottom-line p:last-child { margin-bottom: 0; }
        .hs-section-fluff-stripped {
          margin-top: 10px;
          padding-top: 8px;
          border-top: 1px dashed #d6cca8;
          font-size: 11.5px;
          line-height: 1.45;
          color: #78716c;
        }
        .hs-section-fluff-stripped h4 {
          margin-top: 0;
          font-size: 10px;
          color: #8c8275;
        }
        .hs-section-fluff-stripped ul { margin: 2px 0 0; }
        .hs-section-fluff-stripped li { margin-bottom: 2px; }
        .loading {
          display: flex;
          align-items: center;
          gap: 8px;
          color: #262522;
          font-size: 13px;
          font-weight: 600;
          padding: 8px 0;
        }
        .dots {
          display: inline-flex;
          gap: 5px;
          align-items: center;
        }
        .dots span {
          width: 6px;
          height: 6px;
          border-radius: 50%;
          background: #e05a47;
          border: 1px solid #262522;
          animation: hs-bounce 0.9s infinite ease-in-out;
        }
        .dots span:nth-child(2) { animation-delay: 0.15s; }
        .dots span:nth-child(3) { animation-delay: 0.3s; }
        @keyframes hs-bounce {
          0%, 80%, 100% { transform: translateY(0); opacity: 0.5; }
          40% { transform: translateY(-5px); opacity: 1; }
        }
        .error {
          color: #991b1b;
          background: #fee2e2;
          border: 1.5px solid #262522;
          padding: 9px 10px;
          border-radius: 7px;
          font-size: 12.5px;
        }
        .footer {
          display: flex;
          justify-content: flex-end;
          gap: 8px;
          padding: 8px 12px;
          border-top: 1.5px solid #262522;
          background: #faf4da;
        }
        .action-btn {
          all: unset;
          font-size: 12px;
          font-weight: 600;
          padding: 4px 12px;
          border-radius: 7px;
          border: 1.5px solid #262522;
          box-shadow: 1.5px 2px 0 #262522;
          cursor: pointer;
          background: #fcf8e3;
          color: #262522;
          transition: transform 0.1s ease;
        }
        .action-btn:hover { background: #efe8c8; transform: translateY(-1px); }
        .action-btn:active { transform: translate(1px, 1px); box-shadow: none; }
      </style>
      <div class="card">
        <div class="header" id="drag-handle">
          <div class="title-wrap">${NO_ROBOT_SVG}<span class="title">Humanise</span></div>
          <button class="close" id="close-btn" title="Close">×</button>
        </div>
        <div class="tones">
          <button class="tone-btn" data-tone="plain">Plain &amp; Direct</button>
          <button class="tone-btn" data-tone="coffee">Over Coffee</button>
          <button class="tone-btn" data-tone="zero-jargon">Zero-Jargon</button>
        </div>
        <div class="body" id="card-body"></div>
        <div class="footer">
          <button class="action-btn" id="replace-btn" style="display:none;">Replace</button>
          <button class="action-btn" id="copy-btn">Copy</button>
        </div>
      </div>
    `;

    const bodyEl = shadow.getElementById("card-body");
    const copyBtn = shadow.getElementById("copy-btn");
    const replaceBtn = shadow.getElementById("replace-btn");
    const toneBtns = shadow.querySelectorAll(".tone-btn");
    const dragHandle = shadow.getElementById("drag-handle");

    const activeRange = lastSelectionRange ? lastSelectionRange.cloneRange() : null;
    if (!activeRange) {
      const sel = window.getSelection();
      if (sel && !sel.isCollapsed && sel.rangeCount > 0) {
        try {
          lastSelectionRange = sel.getRangeAt(0).cloneRange();
        } catch {}
      }
    }
    const replaceRange = activeRange || (lastSelectionRange ? lastSelectionRange.cloneRange() : null);
    let replacedSpan = null;
    let originalFragment = null;

    // Make Post-it card draggable by its header
    let dragging = false;
    let offsetX = 0;
    let offsetY = 0;
    dragHandle.addEventListener("mousedown", (e) => {
      if (e.target.id === "close-btn") return;
      dragging = true;
      const rect = cardHost.getBoundingClientRect();
      offsetX = e.clientX - rect.left;
      offsetY = e.clientY - rect.top;
    });
    const onMove = (e) => {
      if (!dragging || !cardHost) return;
      const x = Math.max(8, Math.min(window.innerWidth - cardWidth - 8, e.clientX - offsetX));
      const y = Math.max(8, Math.min(window.innerHeight - 60, e.clientY - offsetY));
      cardHost.style.left = `${x}px`;
      cardHost.style.top = `${y}px`;
    };
    const onUp = () => {
      dragging = false;
    };
    document.addEventListener("mousemove", onMove);
    document.addEventListener("mouseup", onUp);

    function updateToneUI() {
      toneBtns.forEach((b) => {
        b.classList.toggle("active", b.dataset.tone === currentTone);
      });
    }

    async function run() {
      updateToneUI();
      bodyEl.innerHTML = `<div class="loading"><span>Humanising</span><span class="dots"><span></span><span></span><span></span></span></div>`;
      try {
        const res = await new Promise((resolve, reject) => {
          let settled = false;
          const port = chrome.runtime.connect({ name: "humanise-stream" });

          port.onMessage.addListener((msg) => {
            if (msg.type === "STREAM_CHUNK") {
              const partial = window.HumaniseSchema
                ? window.HumaniseSchema.extractPartialPlainEnglish(msg.accumulated)
                : "";
              const preview = partial || (msg.accumulated || "").trim();
              if (preview) {
                bodyEl.innerHTML = `<div class="body-content"><p>${escapeHtml(preview)}▍</p></div>`;
              }
            } else if (msg.type === "STREAM_RETRY") {
              bodyEl.innerHTML = `<div class="loading"><span>Retrying (${escapeHtml(msg.error)})</span></div>`;
            } else if (msg.type === "STREAM_DONE") {
              settled = true;
              port.disconnect();
              resolve(msg);
            } else if (msg.type === "STREAM_ERROR") {
              settled = true;
              port.disconnect();
              reject(new Error(msg.error || "Translation failed."));
            }
          });

          port.onDisconnect.addListener(() => {
            if (!settled) {
              reject(new Error(chrome.runtime.lastError?.message || "Stream disconnected."));
            }
          });

          port.postMessage({
            type: "TRANSLATE_STREAM",
            text,
            tone: currentTone,
            url: location.href,
            title: document.title
          });
        });

        lastResult = res.result;
        const paraCount = text.split(/\n+/).filter((p) => p.trim()).length;
        const inputInfo = `<div style="margin-top:8px;font-size:11px;color:#6b6658;">Captured ${paraCount} paragraph${paraCount === 1 ? "" : "s"} (${text.length} chars) · ${escapeHtml(res.model || "")}</div>`;
        bodyEl.innerHTML = `<div class="body-content">${renderSimpleMarkdown(res.result)}${inputInfo}</div>`;
        if (replaceRange && !replacedSpan) {
          replaceBtn.style.display = "inline-block";
        }
      } catch (err) {
        bodyEl.innerHTML = `<div class="error">${escapeHtml(err?.message || "Translation failed.")}</div>`;
      }
    }

    toneBtns.forEach((btn) => {
      btn.addEventListener("click", () => {
        currentTone = btn.dataset.tone;
        run();
      });
    });

    replaceBtn.addEventListener("click", () => {
      if (replacedSpan && replacedUndoMap.has(replacedSpan)) {
        const undoFn = replacedUndoMap.get(replacedSpan);
        removeUndoPill();
        undoFn();
        return;
      }

      if (!lastResult || !replaceRange) return;
      const plainText = extractPlainEnglish(lastResult);
      if (!plainText) return;

      try {
        originalFragment = replaceRange.extractContents();
        const span = document.createElement("span");
        span.className = "humanise-inline-replaced";
        span.textContent = plainText;
        span.title = "Hover to Undo replacement";
        span.style.cssText =
          "background: rgba(252, 248, 227, 0.9); color: #262522; border-bottom: 1.5px dashed #262522; padding: 0 3px; border-radius: 3px; cursor: pointer;";

        const undoFn = () => {
          const parent = span.parentNode;
          if (parent && originalFragment) {
            parent.replaceChild(originalFragment, span);
          }
          replacedUndoMap.delete(span);
          if (replacedSpan === span) {
            replacedSpan = null;
            originalFragment = null;
            replaceBtn.textContent = "Replace";
          }
        };

        replacedUndoMap.set(span, undoFn);
        span.addEventListener("mouseenter", () => showUndoPillForSpan(span));
        span.addEventListener("mouseleave", scheduleRemoveUndoPill);

        replaceRange.insertNode(span);
        replacedSpan = span;
        replaceBtn.textContent = "Undo";
      } catch (err) {
        console.warn("Inline replace failed:", err);
      }
    });

    copyBtn.addEventListener("click", async () => {
      if (!lastResult) return;
      await navigator.clipboard.writeText(lastResult);
      copyBtn.textContent = "Copied!";
      setTimeout(() => (copyBtn.textContent = "Copy"), 1500);
    });

    shadow.getElementById("close-btn").addEventListener("click", () => {
      document.removeEventListener("mousemove", onMove);
      document.removeEventListener("mouseup", onUp);
      cardHost.remove();
      cardHost = null;
    });

    document.documentElement.appendChild(cardHost);
    run();
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type === "START_LASSO") {
      startLasso();
      sendResponse({ ok: true });
    } else if (message?.type === "SHOW_ONPAGE_CARD") {
      showOnPageCard(message.text);
      sendResponse({ ok: true });
    }
  });
})();
