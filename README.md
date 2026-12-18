# Humanise — AI-Speak to Plain Human

A Chrome extension (Manifest V3) that turns dense, jargon-heavy, or AI-generated text on any webpage into clear, natural, conversational human language.

## Features
- **Highlight & Humanise:** Select text on any page and click the floating **✨ Humanise** pill (or right-click $\rightarrow$ **Humanise this text**).
- **Grab Box Mode:** Click **Grab Box** (or press `Alt+Shift+H`) and drag a comic box around any block of text on the page to grab and Humanise it.
- **3 Human Tones:**
  - **Plain & Direct:** Cuts filler and buzzwords down to what's actually being said.
  - **Over Coffee:** Natural, conversational explanation like a colleague talking.
  - **Zero-Jargon:** Everyday words and simple analogies with no acronyms.
- **Bottom Line & Fluff Stripped:** Separates the concrete takeaway from vague corporate/AI filler, plus supports follow-up questions.
- **Live Streaming:** Streams replies incrementally as tokens arrive from Gemini or Ollama.
- **Structured JSON & Auto-Retry:** Enforces a strict JSON response schema (`plain_english`, `bottom_line`, `fluff_stripped`), validates every reply, and automatically retries once with the validation error if a model returns malformed output.
- **Under the Hood Benchmark:** Built-in Settings panel (and CLI script) to compare two models across a 6-task baseline set for success rate, valid-JSON rate, latency, and estimated cost.
- **Side Panel (Default) or Popup + On-Page Card:** Switchable in Settings.
- **Gemini API or Local Ollama:** Bring your own Gemini API key or run 100% locally with Ollama.

## Install in Chrome
1. Open `chrome://extensions` in Chrome.
2. Enable **Developer mode** (top-right toggle).
3. Click **Load unpacked** and select this repository folder.
4. Click the **Humanise** icon in the Chrome toolbar to open the Side Panel, click **⚙️ Settings**, and either:
   - Paste your **Gemini API key** (default model: `gemini-3.5-flash-lite`), or
   - Switch **Provider** to **Local Ollama** (default: `http://localhost:11434`, model `llama3.2`).
     - *Note:* If Ollama returns a `403` browser origin error, start Ollama with:
       ```bash
       OLLAMA_ORIGINS="*" ollama serve
       ```
5. Click **Test Connection** $\rightarrow$ **Save Settings**.

## Benchmark & Tests
- **In Chrome:** Open **⚙️ Settings $\rightarrow$ Under the hood** to view the 6 baseline test cases, run the benchmark on two models (default: `gemini:gemini-3.5-flash-lite` vs `ollama:llama3.2`), and copy the Markdown results table.
- **CLI Benchmark (Node 22+):**
  ```bash
  GEMINI_API_KEY="your-key" node eval/benchmark.mjs --models gemini:gemini-3.5-flash-lite,ollama:llama3.2
  ```
- **Unit Tests:**
  ```bash
  node --test tests/schema.test.mjs
  ```
