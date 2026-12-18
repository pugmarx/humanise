(function (root) {
  function getResponseSchema({ showFluff = true, isFollowUp = false } = {}) {
    if (!showFluff || isFollowUp) {
      return {
        type: "object",
        properties: {
          plain_english: {
            type: "string",
            description: "Clear, natural human translation or direct answer."
          }
        },
        required: ["plain_english"]
      };
    }

    return {
      type: "object",
      properties: {
        plain_english: {
          type: "string",
          description: "Complete plain-English translation covering EVERY paragraph and numbered point in the input (separated by \\n\\n)."
        },
        bottom_line: {
          type: "string",
          description: "One short sentence stating the concrete fact, decision, or action."
        },
        fluff_stripped: {
          type: "array",
          description: "1 to 3 buzzwords, jargon, or vague phrases from the original text and their plain meanings.",
          items: {
            type: "object",
            properties: {
              phrase: { type: "string" },
              meaning: { type: "string" }
            },
            required: ["phrase", "meaning"]
          }
        }
      },
      required: ["plain_english", "bottom_line", "fluff_stripped"]
    };
  }

  function validateHumaniseResponse(rawText, { showFluff = true, isFollowUp = false } = {}) {
    if (typeof rawText !== "string" || !rawText.trim()) {
      return { ok: false, error: "Response is empty." };
    }

    let parsed;
    try {
      parsed = JSON.parse(rawText.trim());
    } catch (err) {
      return { ok: false, error: `Invalid JSON: ${err.message}` };
    }

    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { ok: false, error: "Root JSON value must be an object." };
    }

    if (typeof parsed.plain_english !== "string" || !parsed.plain_english.trim()) {
      return { ok: false, error: "Missing or empty string field: plain_english." };
    }

    if (showFluff && !isFollowUp) {
      if (typeof parsed.bottom_line !== "string" || !parsed.bottom_line.trim()) {
        return { ok: false, error: "Missing or empty string field: bottom_line." };
      }

      if (!Array.isArray(parsed.fluff_stripped)) {
        return { ok: false, error: "Field fluff_stripped must be an array." };
      }

      for (let i = 0; i < parsed.fluff_stripped.length; i++) {
        const item = parsed.fluff_stripped[i];
        if (!item || typeof item !== "object" || Array.isArray(item)) {
          return { ok: false, error: `fluff_stripped[${i}] must be an object with phrase and meaning.` };
        }
        if (typeof item.phrase !== "string" || !item.phrase.trim()) {
          return { ok: false, error: `fluff_stripped[${i}].phrase must be a non-empty string.` };
        }
        if (typeof item.meaning !== "string" || !item.meaning.trim()) {
          return { ok: false, error: `fluff_stripped[${i}].meaning must be a non-empty string.` };
        }
      }
    }

    return {
      ok: true,
      data: {
        plain_english: parsed.plain_english.trim(),
        bottom_line: typeof parsed.bottom_line === "string" ? parsed.bottom_line.trim() : "",
        fluff_stripped: Array.isArray(parsed.fluff_stripped)
          ? parsed.fluff_stripped.map((item) => ({
              phrase: item.phrase.trim(),
              meaning: item.meaning.trim()
            }))
          : []
      }
    };
  }

  function buildRetryPrompt(originalUserPrompt, invalidOutput, validationError) {
    return [
      originalUserPrompt,
      "",
      "PREVIOUS ATTEMPT FAILED VALIDATION.",
      `Validation error: ${validationError}`,
      "Your previous output was:",
      `"""${(invalidOutput || "").slice(0, 1500)}"""`,
      "",
      "Return ONLY valid JSON matching the required schema. Do not include markdown code fences or extra text."
    ].join("\n");
  }

  function structuredToMarkdown(data) {
    if (!data || typeof data !== "object") return "";
    if (!data.bottom_line && (!data.fluff_stripped || data.fluff_stripped.length === 0)) {
      return data.plain_english || "";
    }
    const parts = [
      "### Plain English",
      data.plain_english || "",
      "",
      "### Bottom Line",
      data.bottom_line || "",
      "",
      "### Fluff Stripped"
    ];
    if (Array.isArray(data.fluff_stripped) && data.fluff_stripped.length > 0) {
      for (const item of data.fluff_stripped) {
        parts.push(`- "${item.phrase}" → ${item.meaning}`);
      }
    } else {
      parts.push("- None");
    }
    return parts.join("\n");
  }

  function extractPartialPlainEnglish(rawStreamText) {
    if (!rawStreamText) return "";
    const match = rawStreamText.match(/"plain_english"\s*:\s*"((?:\\.|[^"\\])*)/);
    if (!match) return "";
    return match[1]
      .replace(/\\n/g, "\n")
      .replace(/\\t/g, "\t")
      .replace(/\\"/g, '"')
      .replace(/\\\\/g, "\\");
  }

  const api = {
    getResponseSchema,
    validateHumaniseResponse,
    buildRetryPrompt,
    structuredToMarkdown,
    extractPartialPlainEnglish
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  root.HumaniseSchema = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
