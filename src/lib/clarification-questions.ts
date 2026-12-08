import type { ClarificationAnswer } from "@/types/workbench";

interface ClarifyQuestionItem {
  question: string;
  options: string[];
}

const MAX_QUESTIONS_PER_ROUND = 5;
const MAX_OPTIONS_PER_QUESTION = 4;

function normalizeQuestions(raw: unknown): ClarifyQuestionItem[] | null {
  if (!Array.isArray(raw)) return null;
  const items: ClarifyQuestionItem[] = [];
  for (const entry of raw) {
    if (typeof entry === "string") {
      const question = entry.trim();
      if (!question) return null;
      items.push({ question, options: [] });
      continue;
    }
    if (entry && typeof entry === "object" && typeof (entry as { question?: unknown }).question === "string") {
      const question = (entry as { question: string }).question.trim();
      if (!question) return null;
      const rawOptions = (entry as { options?: unknown }).options;
      const seenOption = new Set<string>();
      const options: string[] = [];
      if (Array.isArray(rawOptions)) {
        for (const opt of rawOptions) {
          if (typeof opt !== "string") continue;
          const trimmed = opt.trim();
          if (!trimmed || seenOption.has(trimmed)) continue;
          seenOption.add(trimmed);
          options.push(trimmed);
          if (options.length >= MAX_OPTIONS_PER_QUESTION) break;
        }
      }
      items.push({ question, options });
      continue;
    }
    return null;
  }
  return items;
}

export function parseClarificationQuestions(result: string, answered: ClarificationAnswer[]) {
  const fence = result.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = (fence ? fence[1] : result).trim();
  let rawQuestions: unknown;
  try {
    rawQuestions = JSON.parse(candidate);
  } catch (parseErr) {
    const arrayMatch = candidate.match(/\[[\s\S]*\]/);
    if (!arrayMatch) throw parseErr;
    rawQuestions = JSON.parse(arrayMatch[0]);
  }
  const parsedQuestions = normalizeQuestions(rawQuestions);
  if (!parsedQuestions) {
    throw new Error("AI 代理返回的问题格式有误，请重试");
  }
  const seen = new Set(answered.map(({ question }) => question.trim()));
  const newQuestions = parsedQuestions
    .filter(({ question }) => {
      if (seen.has(question)) return false;
      seen.add(question);
      return true;
    })
    .slice(0, MAX_QUESTIONS_PER_ROUND);
  return newQuestions;
}
