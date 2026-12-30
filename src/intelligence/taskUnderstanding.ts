import { TaskProfile, TaskType } from '../types';

interface TaskPatternRule {
  taskType: TaskType;
  keywords: RegExp[];
  complexityScore: number;
  recommendedBudgetMultiplier: number;
  minRetentionThreshold: number;
  description: string;
}

// ─── Keyword rules ────────────────────────────────────────────────────────────
// Every pattern uses \b word-boundary anchors on both sides so keywords only
// match whole words. This prevents false matches like:
//   "unmodified" matching \bmodify\b  → no match (correct)
//   "re-architect" matching \barchitecture\b → no match (correct)
//   "extended" matching \bextend\b → no match (correct)
//   "rebuild" matching \bbuild\b → no match (correct)

const TASK_RULES: TaskPatternRule[] = [
  {
    taskType: 'architecture_design',
    keywords: [
      /\barchitecture\b/i,
      /\bdesign\s+system\b/i,
      /\bcomponent\s+structure\b/i,
      /\bsystem\s+design\b/i,
      /\bhigh[- ]level\b/i,
      /\bschema\s+design\b/i,
      /\bmodule\s+boundary\b/i,
      /\bhandoff\b/i,
      /\bblueprint\b/i,
      /\barchitectural\b/i,
    ],
    complexityScore: 0.9,
    recommendedBudgetMultiplier: 1.5,
    minRetentionThreshold: 0.95,
    description: 'High-level architectural design or system structuring request.',
  },
  {
    taskType: 'bug_investigation',
    keywords: [
      /\bbug\b/i,
      /\bfix\b/i,
      /\berror\b/i,
      /\bexception\b/i,
      /\bcrash\b/i,
      /\bfailing\b/i,
      /\bstack\s*trace\b/i,
      /\bdebug\b/i,
      /\broot\s+cause\b/i,
      /\binvestigate\b/i,
      /\bbroken\b/i,
      /\bregressed\b/i,
      /\bregression\b/i,
    ],
    complexityScore: 0.8,
    recommendedBudgetMultiplier: 1.3,
    minRetentionThreshold: 0.90,
    description: 'Debugging, failure diagnosis, or error resolution request.',
  },
  {
    taskType: 'refactoring',
    keywords: [
      /\brefactor\b/i,
      /\bclean\s*up\b/i,
      /\brestructure\b/i,
      /\bdecouple\b/i,
      /\bextract\s+function\b/i,
      /\boptimize\s+code\b/i,
      /\brename\b/i,
      /\bsimplify\b/i,
      /\bmodularize\b/i,
    ],
    complexityScore: 0.7,
    recommendedBudgetMultiplier: 1.1,
    minRetentionThreshold: 0.85,
    description: 'Code quality enhancement, restructuring, or decoupling.',
  },
  {
    taskType: 'new_feature',
    keywords: [
      /\badd\s+feature\b/i,
      /\bimplement\b/i,
      /\bcreate\s+new\b/i,
      /\b(?<!re)build\b/i,      // "build" but NOT "rebuild"
      /\badd\s+support\b/i,
      /\b(?<!over)extend(?:s|ed|ing)?\b/i,  // "extend/extends/extended/extending" but NOT "overextend"
      /\bnew\s+endpoint\b/i,
      /\bnew\s+tool\b/i,
      /\badd\s+new\b/i,
      /\bfeature\b/i,
    ],
    complexityScore: 0.75,
    recommendedBudgetMultiplier: 1.2,
    minRetentionThreshold: 0.85,
    description: 'New feature implementation or capability extension.',
  },
  {
    taskType: 'one_off_query',
    keywords: [
      /\bexplain\b/i,
      /\bwhat\s+is\b/i,
      /\bhow\s+does\b/i,
      /\bwhere\s+is\b/i,
      /\bcount\b/i,
      /\blist\s+all\b/i,
      /\bshow\s+me\b/i,
      /\bfind\b/i,
      /\bsearch\s+for\b/i,
    ],
    complexityScore: 0.3,
    recommendedBudgetMultiplier: 0.7,
    minRetentionThreshold: 0.70,
    description: 'Information retrieval, query, or explanation request.',
  },
];

/**
 * Classifies a user prompt into a structured TaskProfile using deterministic
 * keyword matching. Requires zero LLM calls, operates in under 1 millisecond.
 *
 * Tiebreaker: when two task types match the same number of keywords, the type
 * with the HIGHER minRetentionThreshold wins (most conservative = safest).
 * This prevents a keyword tie from ever selecting a task type that allows
 * more aggressive compression than the actual task warrants.
 */
export function classifyTask(userPrompt: string): TaskProfile {
  if (!userPrompt || userPrompt.trim().length === 0) {
    return {
      taskType: 'unknown',
      complexityScore: 0.5,
      confidence: 0.5,
      detectedKeywords: [],
      recommendedBudgetMultiplier: 1.0,
      minRetentionThreshold: 0.85,
      reasoning: 'Empty prompt provided, using default fallback profile.',
    };
  }

  const matches: Array<{
    rule: TaskPatternRule;
    matchedKeywords: string[];
    count: number;
  }> = [];

  for (const rule of TASK_RULES) {
    const matchedKeywords: string[] = [];
    for (const regex of rule.keywords) {
      const match = userPrompt.match(regex);
      if (match) {
        matchedKeywords.push(match[0].toLowerCase());
      }
    }
    if (matchedKeywords.length > 0) {
      matches.push({ rule, matchedKeywords, count: matchedKeywords.length });
    }
  }

  if (matches.length === 0) {
    return {
      taskType: 'unknown',
      complexityScore: 0.5,
      confidence: 0.5,
      detectedKeywords: [],
      recommendedBudgetMultiplier: 1.0,
      minRetentionThreshold: 0.85,
      reasoning:
        'No specific task type keywords matched; defaulted to general task profile.',
    };
  }

  // Sort by:
  //   1. Highest keyword match count (primary — more evidence wins).
  //   2. Highest minRetentionThreshold (tiebreaker — most conservative wins).
  //      This ensures a tie never silently allows more aggressive compression.
  matches.sort((a, b) => {
    if (b.count !== a.count) return b.count - a.count;
    // Conservative tiebreaker: prefer higher retention threshold.
    return b.rule.minRetentionThreshold - a.rule.minRetentionThreshold;
  });

  const bestMatch = matches[0];
  const uniqueKeywords = Array.from(new Set(bestMatch.matchedKeywords));

  let confidence = 0.75;
  if (uniqueKeywords.length >= 3) confidence = 0.95;
  else if (uniqueKeywords.length === 2) confidence = 0.85;

  return {
    taskType: bestMatch.rule.taskType,
    complexityScore: bestMatch.rule.complexityScore,
    confidence,
    detectedKeywords: uniqueKeywords,
    recommendedBudgetMultiplier: bestMatch.rule.recommendedBudgetMultiplier,
    minRetentionThreshold: bestMatch.rule.minRetentionThreshold,
    reasoning: `Matched ${bestMatch.rule.taskType} profile based on keywords: [${uniqueKeywords.join(', ')}]. ${bestMatch.rule.description}`,
  };
}
