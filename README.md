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
