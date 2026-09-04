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
        "检索知识库中的文档片段。当用户的问题可能涉及知识库里的文档、报告或专题内容时调用，例如询问某个主题、文件、报告的具体内容，或要求「查一下 / 找一下」相关资料。检索结果来自远程知识库、不在本地文件系统；检索到片段后直接基于片段回答，不要再去本地磁盘翻找原始文件。检索无结果时直接基于通用知识回答。",
      promptSnippet: "rag_search(query) — 检索知识库文档",
      promptGuidelines: [
        "用户询问某个主题、文档、报告或业务内容，且知识库中可能有相关内容时，调用 rag_search。",
        "用用户问题中的核心词或完整中文短语作为 query。",
        "检索到的片段来自远程知识库，这些文档不在本地文件系统里，禁止用 find/grep 等命令去本地磁盘查找原始 PDF 或文件。",
        "检索到片段后直接基于片段回答；若片段只是标题级别、正文不足，就向用户说明知识库中有哪些相关文档，并询问用户具体需要哪一份/哪一天的内容，不要自行去翻找文件。",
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

    pi.on("before_agent_start", async (event) => {
      const hint = `\n\n[知识库] 可通过 rag_search 工具检索知识库中的文档内容。当用户询问文档、报告、主题等相关问题时，优先调用 rag_search 检索。检索结果来自远程知识库，检索到片段后直接基于片段回答，不要到本地文件系统翻找原始文件。`;
      return { systemPrompt: event.systemPrompt + hint } satisfies BeforeAgentStartEventResult;
    });
  };
}

function textResult<T>(details: T, text: string): AgentToolResult<T> {
  return { content: [{ type: "text", text }], details };
}
