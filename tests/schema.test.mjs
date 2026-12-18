import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const HumaniseSchema = require("../src/schema.js");

test("validateHumaniseResponse accepts valid full payload", () => {
  const raw = JSON.stringify({
    plain_english: "We need to work together better.",
    bottom_line: "Teams should align before Q4.",
    fluff_stripped: [{ phrase: "synergies", meaning: "working together" }]
  });
  const res = HumaniseSchema.validateHumaniseResponse(raw, { showFluff: true });
  assert.equal(res.ok, true);
  assert.equal(res.data.plain_english, "We need to work together better.");
  assert.equal(res.data.fluff_stripped.length, 1);
});

test("validateHumaniseResponse rejects invalid JSON and missing fields", () => {
  const badJson = HumaniseSchema.validateHumaniseResponse("{not json", { showFluff: true });
  assert.equal(badJson.ok, false);
  assert.match(badJson.error, /Invalid JSON/);

  const missingBottomLine = HumaniseSchema.validateHumaniseResponse(
    JSON.stringify({ plain_english: "Hi", fluff_stripped: [] }),
    { showFluff: true }
  );
  assert.equal(missingBottomLine.ok, false);
  assert.match(missingBottomLine.error, /bottom_line/);
});

test("validateHumaniseResponse supports showFluff=false", () => {
  const res = HumaniseSchema.validateHumaniseResponse(
    JSON.stringify({ plain_english: "Short version." }),
    { showFluff: false }
  );
  assert.equal(res.ok, true);
  assert.equal(res.data.plain_english, "Short version.");
});

test("buildRetryPrompt includes previous output and validation error", () => {
  const retry = HumaniseSchema.buildRetryPrompt("Translate this", "{bad}", "Invalid JSON");
  assert.match(retry, /Validation error: Invalid JSON/);
  assert.match(retry, /\{bad\}/);
});

test("extractPartialPlainEnglish extracts streaming text incrementally", () => {
  const partial = '{"plain_english": "We are switching\\nto v2';
  assert.equal(HumaniseSchema.extractPartialPlainEnglish(partial), "We are switching\nto v2");
});

test("structuredToMarkdown formats all 3 sections", () => {
  const md = HumaniseSchema.structuredToMarkdown({
    plain_english: "Hello.",
    bottom_line: "Say hi.",
    fluff_stripped: [{ phrase: "synergy", meaning: "teamwork" }]
  });
  assert.match(md, /### Plain English/);
  assert.match(md, /### Bottom Line/);
  assert.match(md, /### Fluff Stripped/);
  assert.match(md, /"synergy" → teamwork/);
});
