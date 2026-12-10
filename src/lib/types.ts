/**
 * Domain types shared by storage, the task engine, the analysers, the graders
 * and the UI. Kept in one place so every layer agrees on the shape of a set.
 */

export type Medium = "drama" | "novel" | "essay" | "speech" | "journalism" | "film" | "poetry";

export const MEDIUMS: Medium[] = ["drama", "novel", "essay", "speech", "journalism", "film", "poetry"];

export type Theme =
  | "shakespeare"
  | "dystopia"
  | "postcolonial"
  | "american-dream"
  | "globalisation"
  | "media-ai"
  | "identity"
  | "power"
  | "language";

export const THEME_LABELS: Record<string, string> = {
  shakespeare: "Shakespeare",
  dystopia: "Dystopia",
  postcolonial: "Postcolonialism",
  "american-dream": "American Dream",
  globalisation: "Globalisation & environment",
  "media-ai": "Media, AI & identity",
  identity: "Identity",
  power: "Power & ambition",
  language: "Language & rhetoric",
  custom: "Own text",
};

export interface Passage {
  id: string;
  work: string;
  author: string;
  year?: number;
  medium: Medium;
  themes: string[];
  /** 1 = plain modern prose, 6 = dense rhetorical/archaic English. */
  difficulty: number;
  text: string;
  sentences: string[];
  /** false = our own summary/paraphrase, never presented as a quotation. */
  verbatim: boolean;
  sourceUrl?: string;
  note?: string;
  /** Group per sentence: one speech (verse) or one paragraph (prose). Spans never cross one. */
  groups?: number[];
  /** Speaker per sentence, where the medium has speakers. */
  speakers?: (string | null)[];
  /** true for passages the user pasted in themselves. */
  userAdded?: boolean;
}

export type TaskKind =
  | "combine"
  | "restructure"
  | "condense"
  | "outline"
  | "connect"
  | "register"
  | "variety"
  | "paraphrase"
  | "thesis"
  | "comment";

export const TASK_LABELS: Record<TaskKind, string> = {
  combine: "Combine",
  restructure: "Restructure",
  condense: "Summarise",
  outline: "Outline",
  connect: "Connect",
  register: "Register shift",
  variety: "Vary the shape",
  paraphrase: "Paraphrase",
  thesis: "Thesis & support",
  comment: "Comment frame",
};

export type AFB = "I" | "II" | "III";

export interface TaskConstraints {
  maxWords?: number;
  minWords?: number;
  /** Exact number of sentences required (omit = no requirement). */
  sentenceCount?: number;
  /** Words/lemmas the answer must not use (paraphrase drills, forbidden connectives). */
  bannedWords?: string[];
  /** At least one of these must appear (connect / comment frames). */
  requiredConnectives?: string[];
  /** Content lemmas from the source that should survive (summaries). */
  preserveLemmas?: string[];
  /** Task can only be judged well with an LLM (style judgement). */
  judgemental?: boolean;
  /** Every sentence must begin with a different word (variety drills). */
  distinctOpenings?: boolean;
}

export interface TaskSpec {
  id: string;
  kind: TaskKind;
  passageId: string;
  /** Instruction shown to the user. */
  prompt: string;
  /** What the task drills, in one short line. */
  skillFocus: string;
  /** The exact source sentences the user transforms. */
  sourceSpans: string[];
  /** Speaker for each span, where the medium has speakers. */
  speakers?: (string | null)[];
  constraints: TaskConstraints;
  difficulty: number;
  afb: AFB;
}

export interface Answer {
  id: string;
  taskId: string;
  setId: string;
  text: string;
  startedAt: number;
  submittedAt: number;
  secondsSpent: number;
}

/* ------------------------------------------------------------------ */
/* Analysis                                                            */
/* ------------------------------------------------------------------ */

export interface RawToken {
  v: string;
  pos: string;
  lemma: string;
  type: string;
  stop: boolean;
}

export interface RawSentence {
  text: string;
  tokens: RawToken[];
}

export interface RawFeatures {
  text: string;
  tokens: RawToken[];
  sentences: RawSentence[];
  /** Flesch reading ease reported by wink-nlp. */
  fres: number;
  complexWords: number;
  numWords: number;
  numSentences: number;
}

export interface LemmaStat {
  lemma: string;
  count: number;
  /** Surface forms seen, for the UI ("said / says / saying"). */
  forms: string[];
}

export interface RepetitionAnalysis {
  tokens: number;
  contentTokens: number;
  types: number;
  ttr: number;
  mattr: number;
  topContent: LemmaStat[];
  crutchWords: LemmaStat[];
  repeatedNgrams: { text: string; count: number }[];
  repeatedOpenings: { word: string; count: number }[];
  openingVariety: number;
}

export interface SyntaxAnalysis {
  sentences: number;
  avgWords: number;
  stdevWords: number;
  histogram: { bucket: string; count: number }[];
  skeletons: { signature: string; count: number; example: string }[];
  longestSentence: { text: string; words: number };
  passives: { text: string; marker: string }[];
  nominalisations: string[];
  clauseMarkers: number;
  fragments: string[];
}

export type ConnectiveFunction = "addition" | "contrast" | "cause" | "concession" | "result" | "example" | "sequence";

export interface CohesionAnalysis {
  connectives: { word: string; fn: ConnectiveFunction; count: number }[];
  connectiveDensity: number;
  usedFunctions: ConnectiveFunction[];
  missingFunctions: ConnectiveFunction[];
  pronouns: number;
  demonstratives: number;
  paragraphs: number;
}

export interface ConstraintCheck {
  id: string;
  label: string;
  ok: boolean;
  detail: string;
  severity: "hard" | "soft";
}

export interface StyleAnalysis {
  fres: number;
  fog: number;
  wordiness: { word: string; count: number; better: string }[];
  cliches: string[];
  adverbs: number;
  americanisms: { found: string; better: string }[];
  contractions: number;
  abstractNouns: number;
  readabilityBand: string;
}

export interface SpellingIssue {
  word: string;
  suggestions: string[];
  /** Present when the word is a known American spelling. */
  britishForm?: string;
}

export interface GrammarIssue {
  id: string;
  ruleId: string;
  message: string;
  category: "grammar" | "spelling" | "punctuation" | "style" | "typography" | "other";
  offset: number;
  length: number;
  snippet: string;
  suggestions: string[];
  source: "languagetool" | "offline";
  /** LanguageTool rule issue type where available (e.g. misspelling). */
  issueType?: string;
}

export interface AnalysisReport {
  words: number;
  sentences: number;
  chars: number;
  participation: RepetitionAnalysis;
  syntax: SyntaxAnalysis;
  cohesion: CohesionAnalysis;
  constraints: ConstraintCheck[];
  style: StyleAnalysis;
  spelling: SpellingIssue[];
}

/* ------------------------------------------------------------------ */
/* Rubric & grading                                                    */
/* ------------------------------------------------------------------ */

export type BucketId = "inhalt" | "ausdruck" | "richtigkeit";

export interface Bucket {
  id: BucketId;
  label: string;
  weight: number;
  note: string;
}

export interface BandDescriptor {
  band: [number, number];
  text: string;
}

export interface RubricCriterion {
  id: string;
  label: string;
  bucket: BucketId;
  bucketLabel: string;
  /** Share of its bucket, 0..1. */
  weight: number;
  afb: AFB[];
  guidance: string;
  descriptors: BandDescriptor[];
}

export interface Rubric {
  id: string;
  name: string;
  version: number;
  buckets: Bucket[];
  criteria: RubricCriterion[];
  /** Where the criteria came from — shown in Settings so nothing looks official that isn't. */
  source: string;
  verified: boolean;
  notes: string;
}

export type GradeMode = "offline" | "paste" | "byok";

export interface CriterionScore {
  criterionId: string;
  label: string;
  bucket: BucketId;
  score: number;
  /** Weighted contribution to the 0..100 total. */
  weighted: number;
  evidence: string[];
  rationale: string;
  source: "deterministic" | "llm" | "merged";
}

export interface PriorityFix {
  issue: string;
  evidence: string;
  fix: string;
}

export interface LlmFeedback {
  criteria: { criterionId: string; score: number; rationale: string; quotes: string[] }[];
  priorityFixes: PriorityFix[];
  modelRewrite?: { original: string; rewritten: string; why: string };
  registerNote: string;
  nextStretch: string;
  overallComment: string;
  confidence: number;
  /** Quotes the model produced that were NOT found in the answer (dropped). */
  rejectedQuotes: string[];
}

export interface GradeReport {
  id: string;
  answerId: string;
  taskId: string;
  setId: string;
  createdAt: number;
  mode: GradeMode;
  criteria: CriterionScore[];
  buckets: Record<BucketId, number>;
  total: number;
  xp: number;
  analysis: AnalysisReport;
  grammar: GrammarIssue[];
  llm?: LlmFeedback;
  warnings: string[];
  modelInfo?: string;
  /** Rough token accounting for the BYOK / paste prompt. */
  promptTokens?: number;
}

/* ------------------------------------------------------------------ */
/* Sets                                                                */
/* ------------------------------------------------------------------ */

export interface SetRecord {
  id: string;
  seed: number;
  createdAt: number;
  completedAt?: number;
  tasks: TaskSpec[];
  focus: SetFocus;
  label: string;
}

export type SetFocus = "mixed" | "sentence" | "summary" | "argument";

export interface SetProgress {
  setId: string;
  answers: Record<string, Answer>;
  reports: Record<string, GradeReport>;
}

/* ------------------------------------------------------------------ */
/* Game                                                                */
/* ------------------------------------------------------------------ */

export interface Rank {
  index: number;
  name: string;
  minXp: number;
  blurb: string;
}

export interface BadgeAward {
  id: string;
  name: string;
  description: string;
  earnedAt: number;
  setId?: string;
}

export interface GameState {
  xp: number;
  rank: Rank;
  nextRank?: Rank;
  xpToNext: number;
  badges: BadgeAward[];
  streak: number;
  lastPlayedDay?: string;
}

/* ------------------------------------------------------------------ */
/* Settings                                                            */
/* ------------------------------------------------------------------ */

export type ProviderId = "openrouter" | "google" | "anthropic" | "openai" | "ollama" | "custom";

export interface ProviderSettings {
  provider: ProviderId;
  model: string;
  apiKey: string;
  baseUrl?: string;
  /** Keep the key in memory only for this session. */
  sessionOnly: boolean;
  temperature: number;
}

export interface Settings {
  rubric: Rubric;
  provider: ProviderSettings;
  /** Use the free LanguageTool web API for real grammar/style checks. */
  languageTool: boolean;
  languageToolUrl?: string;
  /** BCP-47-ish code sent to LanguageTool. */
  languageVariant: "en-GB" | "en-US";
  /** Run wink-nlp + rules in a worker (browser only). */
  useWorker: boolean;
  /** Enabled theme filters for set generation. */
  themes: string[];
  /** Pinned works: when non-empty these override the theme filter. */
  workIds: string[];
  /** Set length. */
  setLength: number;
  playerName: string;
  theme: "dark" | "light";
}
