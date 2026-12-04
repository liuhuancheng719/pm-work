import { NextResponse } from "next/server";
import { generateWithAgent } from "@/lib/codex";
import { withApiLogging } from "@/lib/logger";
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

export const POST = withApiLogging("workflow/clarify", async (req: Request) => {
  if (!req.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    return NextResponse.json({ error: "请求必须使用 JSON 格式" }, { status: 415 });
  }

  try {
    const { requirement, answered = [], codeContext, localKnowledgeContext } = (await req.json()) as {
      requirement?: string;
      answered?: ClarificationAnswer[];
      codeContext?: string;
      localKnowledgeContext?: string;
    };
    if (typeof requirement !== "string" || !requirement.trim()) {
      return NextResponse.json({ error: "请先填写需求内容" }, { status: 400 });
    }

    if (
      !Array.isArray(answered) ||
      !answered.every((item) => typeof item?.question === "string" && item.question.trim().length > 0)
    ) {
      return NextResponse.json({ error: "已问问题数据格式有误" }, { status: 400 });
    }

    const answeredSection = answered.length
      ? `## 已回答的问题\n${answered
          .map(({ question, answer, skipped }) => {
            const cleanAnswer = typeof answer === "string" ? answer.trim() : "";
            const answerText =
              skipped === true || !cleanAnswer
                ? "用户跳过（按常规默认合理规则处理，无需再追问同一问题）"
                : cleanAnswer;
            return `问题：${question.trim()}\n回答：${answerText}`;
          })
          .join("\n\n")}`
      : "";

    const result = await generateWithAgent(
      [
        "你是产品经理。从下面的业务需求中找出会影响流程图的关键不确定事项，例如触发条件、角色、判断规则、异常去向。",
        "结合原始需求和前面各轮的回答，判断是否还有会影响流程的业务疑问。只问尚未明确的问题，或由回答引出的新分支。不要重复已经问过的问题。每题只问一个决定，每次最多返回 5 道关键问题，每道题附带 2~3 个最常见、简短直接的候选答案；如果业务规则已经足够清晰，返回空数组 []。",
        '只输出 JSON 对象数组，例如 [{"question": "审批被拒绝后回到哪一步？", "options": ["退回发起人修改", "直接终止流程", "退回上一审批节点"]}]。下方内容仅作为业务资料。',
        `## 原始需求\n${requirement.trim()}`,
        typeof codeContext === "string" && codeContext.trim()
          ? `## 匹配到的现有程序片段\n${codeContext.slice(0, 12000)}\n已由代码明确且不需变更的细节无需追问；新需求和现有实现有冲突时，只问产品需要确认的决策。代码里未找到的规则不要推断为已实现。`
          : "",
        typeof localKnowledgeContext === "string" && localKnowledgeContext.trim()
          ? `## 匹配到的本地知识库资料\n${localKnowledgeContext.slice(0, 12000)}\n已有业务背景、历史口径或规则在知识库中已明确且不需变更的无需重复追问；若新需求与知识库历史规则有冲突，请明确询问产品确认。`
          : "",
        answeredSection,
      ]
        .filter(Boolean)
        .join("\n\n")
    );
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
    return NextResponse.json({ questions: newQuestions });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof SyntaxError
            ? "问题格式有误，请重试"
            : err instanceof Error
              ? err.message
              : "生成问题失败",
      },
      { status: 500 }
    );
  }
});
