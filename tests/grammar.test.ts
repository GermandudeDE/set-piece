import { afterEach, describe, expect, it, vi } from "vitest";
import { checkGrammar, offlineRules } from "../src/lib/grammar/languagetool";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("offline rules", () => {
  it("catches mechanical slips", () => {
    const issues = offlineRules("The  state was corrupt. it ended badly");
    const ids = issues.map((i) => i.ruleId);
    expect(ids).toContain("DOUBLE_SPACE");
    expect(ids).toContain("LOWERCASE_SENTENCE_START");
    expect(ids).toContain("NO_FINAL_PUNCT");
  });

  it("does not flag clean prose", () => {
    expect(offlineRules("The state controls the past.")).toHaveLength(0);
  });
});

describe("LanguageTool client", () => {
  it("falls back to offline rules when disabled", async () => {
    const result = await checkGrammar("The  state controls the past.", { enabled: false });
    expect(result.source).toBe("offline");
    expect(result.note).toContain("switched off");
    expect(result.issues.length).toBeGreaterThan(0);
  });

  it("reports rate limiting instead of failing silently", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 429 })));
    const result = await checkGrammar("The state controls the past.", { enabled: true });
    expect(result.rateLimited).toBe(true);
    expect(result.source).toBe("offline");
    expect(result.note).toContain("rate-limited");
  });

  it("maps a successful response into issues with categories", async () => {
    const payload = {
      matches: [
        {
          message: "Possible spelling mistake.",
          offset: 4,
          length: 5,
          replacements: [{ value: "state" }],
          rule: { id: "MORFOLOGIK_RULE_EN_GB", issueType: "misspelling", category: { id: "TYPOS" } },
        },
        {
          message: "This is a style suggestion.",
          offset: 10,
          length: 6,
          rule: { id: "PASSIVE_VOICE", issueType: "style", category: { id: "STYLE" } },
        },
      ],
    };
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(payload), { status: 200 })));
    const result = await checkGrammar("The sttate is controlled.", { enabled: true, language: "en-GB" });
    expect(result.source).toBe("languagetool");
    expect(result.issues).toHaveLength(2);
    expect(result.issues[0]?.category).toBe("spelling");
    expect(result.issues[1]?.category).toBe("style");
    expect(result.issues[0]?.suggestions[0]).toBe("state");
  });

  it("survives a network failure", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => {
      throw new Error("network down");
    }));
    const result = await checkGrammar("The state controls the past.", { enabled: true });
    expect(result.source).toBe("offline");
    expect(result.note).toContain("could not be reached");
  });
});