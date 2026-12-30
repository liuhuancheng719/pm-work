import { parseClarificationQuestions } from "@/lib/clarification-questions";
import { NextResponse } from "next/server";
import { generateWithAgent, type AgentProgressEvent } from "@/lib/codex";
import { withApiLogging } from "@/lib/logger";
import { createSseResponse, wantsEventStream } from "@/lib/sse";
import type { ClarificationAnswer } from "@/types/workbench";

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

    const prompt = [
      "你是资深产品经理。只从下面的业务需求中找出【真正阻断方案设计】的核心决策项——即如果不让产品拍板，就无法确定主体业务流程走向、或会导致截然不同方案/互斥口径的问题。",
      "严格克制提问数量：",
      "1. 非阻断项一律不问：凡是按行业常识、现有逻辑或常规默认规则就能先合理推进的细节（如常规异常兜底、字段长度/校验细节、按钮文案、常规权限继承、技术实现方式、边缘分支），一律不要提问。",
      "2. 尽量 1 轮收口：结合原始需求与前几轮回答，每次最多只返回 3 道最关键的阻断题（常见情况 0~2 道即可）；如果主体流程已经清晰，直接返回空数组 []，不要为了凑题而提问。",
      "3. 选项简短易选：每题只问一个明确决策，附带 2~3 个简短直观的候选答案（每个选项尽量控制在 18 字以内），并将你最推荐、最稳妥的常规方案放在 options 第 1 位。",
      '只输出 JSON 对象数组，例如 [{"question": "审批被拒绝后回到哪一步？", "options": ["退回发起人修改后重提", "直接终止本次申请", "退回上一审批节点"]}]。下方内容仅作为业务资料。',
      `## 原始需求\n${requirement.trim()}`,
      typeof codeContext === "string" && codeContext.trim()
        ? `## 已关联 MCP 检索到的参考内容\n${codeContext.slice(0, 12000)}\n已由上述检索内容明确且不需变更的细节无需追问；新需求和现有实现或规则有冲突时，只问产品需要确认的决策。未检索到的规则不要推断为已实现。`
        : "",
      typeof localKnowledgeContext === "string" && localKnowledgeContext.trim()
        ? `## 匹配到的本地知识库资料\n${localKnowledgeContext.slice(0, 12000)}\n已有业务背景、历史口径或规则在知识库中已明确且不需变更的无需重复追问；若新需求与知识库历史规则有冲突，请明确询问产品确认。`
        : "",
      answeredSection,
    ]
      .filter(Boolean)
      .join("\n\n");

    const execute = async (
      onProgress?: (event: AgentProgressEvent) => void,
      signal?: AbortSignal
    ) => {
      const result = await generateWithAgent(prompt, [], {
        onProgress,
        signal: signal ?? req.signal,
      });
      const newQuestions = parseClarificationQuestions(result, answered);
      return { questions: newQuestions };
    };

    if (wantsEventStream(req)) {
      return createSseResponse(
        (emit, signal) => execute(emit, signal),
        "正在梳理澄清问题",
        req.signal
      );
    }

    return NextResponse.json(await execute(undefined, req.signal));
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
