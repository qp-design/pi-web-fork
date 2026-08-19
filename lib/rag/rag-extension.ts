import { Type } from "typebox";
import type {
  AgentToolResult,
  BeforeAgentStartEventResult,
  ExtensionFactory,
} from "@earendil-works/pi-coding-agent";
import { ragManager } from "./manager";

/** Names of the tools this extension registers — single source of truth. */
export const RAG_TOOL_NAMES = ["rag_search", "rag_ingest"] as const;

/**
 * RAG as a pi extension.
 *
 * Registers two LLM-callable tools (`rag_search`, `rag_ingest`) and a
 * `before_agent_start` hook that injects a knowledge-base status hint into the
 * system prompt. `agentDir` is closure-captured because `ExtensionContext`
 * exposes `cwd` but not `agentDir`, and the global config layer lives under
 * `~/.pi/agent/rag.json`.
 */
export function createRagExtensionFactory(agentDir: string): ExtensionFactory {
  return (pi) => {
    pi.registerTool({
      name: "rag_search",
      label: "知识库检索",
      description:
        "检索当前项目知识库中的文档片段（.md/.mdx/.txt）。仅在用户明确询问「这个项目本身」时调用——例如项目的接口/字段定义、业务流程、需求约定、部署方式、历史技术决策。通用编程概念、框架或库的用法、算法原理、闲聊不要调用；不确定是否涉及项目文档时，默认不调用。",
      promptSnippet: "rag_search(query) — 检索项目知识库文档",
      promptGuidelines: [
        "调用判据：用户的问题必须明确指向「这个项目」（接口、字段、业务规则、需求、部署、历史决策）时才调用 rag_search。",
        "不要调用的情况：通用编程概念、框架/库用法、算法、通用环境配置、闲聊。能不用检索就完整回答的，直接回答。",
        "不确定是否涉及项目文档时，默认不调用。",
        "检索无结果时，直接基于通用知识回答，不要追问用户澄清检索词。",
      ],
      parameters: Type.Object({
        query: Type.String({ description: "检索关键词或问题，建议使用完整中文短语" }),
        top_k: Type.Optional(Type.Number({ description: "返回片段数量，默认 5" })),
      }),
      execute: async (_toolCallId, params, _signal, _onUpdate, ctx) => {
        const results = await ragManager.search(ctx.cwd, agentDir, params.query, params.top_k ?? 5);
        if (results.length === 0) {
          return textResult(
            { count: 0 },
            "知识库中没有与当前问题相关的文档内容。请直接基于你自己的知识回答，不要追问用户或要求澄清检索词。"
          );
        }
        const body = results
          .map((r, i) => `[${i + 1}] ${r.chunk.source}#${r.chunk.index} (score ${r.score.toFixed(3)})\n${r.chunk.text.slice(0, 800)}`)
          .join("\n\n");
        return textResult({ count: results.length }, body);
      },
    });

    pi.registerTool({
      name: "rag_ingest",
      label: "导入知识库",
      description: "导入或增量更新项目知识库文档（单个文件或目录，支持 .md/.mdx/.txt）。",
      promptSnippet: "rag_ingest(path) — 导入知识库文档",
      promptGuidelines: [
        "导入后自动分块与索引，未变更文件会被跳过。",
        "path 为相对 cwd 或绝对路径。",
      ],
      parameters: Type.Object({
        path: Type.String({ description: "要导入的文件或目录路径" }),
      }),
      execute: async (_toolCallId, params, _signal, _onUpdate, ctx) => {
        const summary = await ragManager.ingestPath(ctx.cwd, agentDir, params.path);
        return textResult(
          summary,
          `导入完成：新增 ${summary.imported} 个片段，移除 ${summary.removed} 个来源，当前共 ${summary.total} 个片段。`
        );
      },
    });

    pi.on("before_agent_start", async (event, ctx) => {
      const ragCtx = await ragManager.ensureContext(ctx.cwd, agentDir);
      if (!ragCtx) return undefined;
      const count = ragCtx.store.getChunkCount();
      if (count === 0) return undefined;
      const sources = ragCtx.store.listStoredSources();
      const shown = sources.slice(0, 8).join(", ") + (sources.length > 8 ? ` 等 ${sources.length} 个来源` : "");
      const hint = `\n\n[知识库] 已导入 ${count} 个片段（来源: ${shown}）。仅当用户明确询问本项目文档、接口、业务规则、部署或历史决策时，才调用 rag_search 检索；否则直接回答。`;
      return { systemPrompt: event.systemPrompt + hint } satisfies BeforeAgentStartEventResult;
    });
  };
}

function textResult<T>(details: T, text: string): AgentToolResult<T> {
  return { content: [{ type: "text", text }], details };
}
