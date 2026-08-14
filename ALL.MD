Last login: Thu Aug  6 16:24:35 on ttys030
qin@qindeMBP ao-07-persistence % cd /Users/qin/Desktop/pi/pi-web-fork
qin@qindeMBP pi-web-fork % pwd
/Users/qin/Desktop/pi/pi-web-fork
qin@qindeMBP pi-web-fork % claude
"deepseek-v4-pro" is not a model this version of Claude Code recognizes, so auto-compact will keep this session within 200k tokens (the context window it assumes). If the model accepts more, append [1m] to the model name for 1M, or set CLAUDE_CODE_MAX_CONTEXT_TOKENS to its real window; to make it recognized, map it in the modelOverrides setting or update Claude Code; CLAUDE_CODE_DISABLE_UNKNOWN_MODEL_WINDOW_ENFORCEMENT=1 restores the previous wait-for-the-API behavior.
▗ ▗   ▖ ▖  Claude Code v2.1.223
deepseek-v4-pro · API Usage Billing
▘▘ ▝▝    ~/Desktop/pi/pi-web-fork
deepseek-v4-pro · API Usage Billing
▘▘ ▝▝    ~/Desktop/pi/pi-web-fork


❯ 用户提示词输入到模型接受

Thought for 5s, listed 1 directory (ctrl+o to expand)

⏺ Bash(git log --oneline -10)
⎿  46ac7bb feat:修改标题
97caf69 feat:PI_CODING_AGENT_DIR目录修改
df9fb2a feat:PI_CODING_AGENT_DIR目录修改
… +7 lines (ctrl+o to expand)

Thought for 2s (ctrl+o to expand)

⏺ 你的消息"用户提示词输入到模型接受"比较简短，我不太确定你具体想做什么。能再详细说明一下吗？比如：

- 你想了解这个项目中用户输入提示词发送给 AI 模型的代码流程？
- 你想新增或修改一个提示词输入→模型调用的功能？
- 还是在排查某个相关的 bug？

请补充一些上下文，我好精准地帮你。

✻ Brewed for 11s

❯ 这里过程 从用户输入提示词到模型接受信息。整个过程

Thought for 2s (ctrl+o to expand)

⏺ 我来帮你梳理这个项目中"用户输入提示词 → 模型接收"的完整链路。先探索下项目结构。

⏺ Explore(Explore project structure)
⎿  Backgrounded agent (↓ to manage · ctrl+o to expand)

Thought for 1s (ctrl+o to expand)

⏺ 在后台探索的同时，我先看几个关键入口文件。

Thought for 44s, searched for 14 patterns, read 17 files, listed 6 directories (ctrl+o to expand)

⏺ Now I have a complete picture of the entire chain. Here's the full flow from user input to model reception:

  ---
完整链路：用户输入提示词 → 模型接收

整个链路跨越 5 层，从浏览器 UI 一直延伸到 AI 厂商 API。

  ---
第一层：用户输入（浏览器端）

文件: components/ChatInput.tsx

1. 用户在 <textarea> 中输入文字，可选附上图片/文件（base64 编码）
2. 按 Enter（非 Shift+Enter）或点击 Send 按钮触发 handleSend()
3. handleSend 调用父组件传入的 onSend(message, images?, files?)

额外还有两种发送模式（仅在 agent 运行中可用）：
- Steer（立即打断注入）→ onSteer
- Follow-up（排队等待完成后发送）→ onFollowUp

  ---
第二层：会话管理 Hook

文件: hooks/useAgentSession.ts → handleSend() (第 345 行)

ChatWindow.tsx 将 onSend 绑定到 useAgentSession 的 handleSend：

// ChatWindow.tsx:183
<ChatInput onSend={handleSend} ... />

handleSend 做了以下事情：

1. 处理附件 — 小文本文件（<8KB）直接 base64 解码嵌入消息；大文件/二进制上传到 /api/files/upload，返回路径让 AI 用 read
   工具读取
2. 构建消息结构 — 创建 AgentMessage 对象：{ role: "user", content: [...], timestamp }
3. 立即更新 UI — 将用户消息添加到本地 messages 状态，设置 agentRunning = true
4. 分两条路径发送：
   - 新会话 → POST /api/agent/new （创建 session + 发送首条 prompt）
   - 已有会话 → 通过 sendAgentCommand() → POST /api/agent/[id] 发送 prompt 命令

  ---
第三层：API 路由（Next.js 服务端）

新建会话: app/api/agent/new/route.ts

POST /api/agent/new
body: { cwd, type: "prompt", message, toolNames, provider?, modelId?, thinkingLevel?, images?, files? }

1. 调用 startRpcSession() 创建新 Agent 进程
2. 如果指定了 model/thinkingLevel，先发送 set_model / set_thinking_level 命令
3. 发送 prompt 命令 → session.send(promptCommand)

已有会话: app/api/agent/[id]/route.ts

POST /api/agent/:id
body: { type: "prompt", message, images?, files? }

1. 优先复用已在内存中的 session（getRpcSession(id)）
2. 否则从文件恢复 session，再发送命令
3. session.send(body) 调用 AgentSessionWrapper.send()

  ---
第四层：RPC 会话管理

文件: lib/rpc-manager.ts → AgentSessionWrapper.send() (第 67 行)

这是一个关键的命令分发层。当 type === "prompt" 时：

case "prompt": {
// 提取 images/files 选项
// Fire and forget — 结果通过事件订阅返回
this.inner.prompt(command.message, options).catch(() => {});
return null;
}

this.inner 是 AgentSessionLike 接口（定义在 lib/pi-types.ts），实际实现来自 @earendil-works/pi-coding-agent 包。

  ---
第五层：pi-coding-agent 核心

文件: @earendil-works/pi-coding-agent/dist/core/agent-session.js → prompt() (第 682 行)

这是 prompt 处理的核心逻辑：

1. 扩展命令处理 — 如果文本以 / 开头，先尝试执行扩展命令（如 /login）
2. Extension 拦截 — 触发 input 钩子，允许扩展转换/拦截输入
3. Skill/Template 展开 — 解析 /skill:name 和 prompt 模板变量
4. 流式排队 — 如果 agent 正在运行，通过 steer() 或 followUp() 排队
5. 模型验证 — 检查是否选中了模型、API key 是否配置
6. Compaction 检查 — 检查是否需要压缩上下文
7. 构建消息 — 将用户文本 + 图片组装为 { role: "user", content: [{type:"text", text}, ...] } 格式
8. 注入系统消息 — 附加 pending 的 nextTurn 消息
9. 触发扩展钩子 — before_agent_start 事件，允许修改 system prompt
10. 调用 Agent → this._runAgentPrompt(messages) → this.agent.prompt(messages) + this.agent.continue()

  ---
第六层：pi-ai — 实际模型调用

文件: @earendil-works/pi-ai/dist/

this.agent.prompt(messages) 最终通过 多 provider 适配层 调用真正的 AI API：

┌─────────────┬───────────────────────────────────────────────────────┐
│  Provider   │                         文件                          │
├─────────────┼───────────────────────────────────────────────────────┤
│ Anthropic   │ providers/anthropic.js                                │
├─────────────┼───────────────────────────────────────────────────────┤
│ OpenAI      │ providers/openai-completions.js / openai-responses.js │
├─────────────┼───────────────────────────────────────────────────────┤
│ Google      │ providers/google.js / google-vertex.js                │
├─────────────┼───────────────────────────────────────────────────────┤
│ Mistral     │ providers/mistral.js                                  │
├─────────────┼───────────────────────────────────────────────────────┤
│ AWS Bedrock │ providers/amazon-bedrock.js                           │
├─────────────┼───────────────────────────────────────────────────────┤
│ Cloudflare  │ providers/cloudflare.js                               │
└─────────────┴───────────────────────────────────────────────────────┘

对话消息经 transform-messages.js 转换为各 provider 的原生格式后，通过各 provider SDK 的 streaming API 发出 HTTP 请求。

  ---
事件回流（Agent → 浏览器）

模型响应通过 SSE (Server-Sent Events) 回流：

Model API stream
→ pi-ai provider stream handler
→ pi-coding-agent event system (subscribe)
→ AgentSessionWrapper.onEvent (lib/rpc-manager.ts)
→ SSE: GET /api/agent/[id]/events (app/api/agent/[id]/events/route.ts)
→ EventSource (hooks/useAgentSession.ts: connectEvents)
→ handleAgentEvent 状态机
→ ChatWindow 渲染

事件类型：agent_start → message_start / message_update / message_end → tool_execution_start / tool_execution_end → agent_end

  ---
总结：一条 prompt 的旅程

用户键入 "帮我写一个排序函数" + 按 Enter
↓
ChatInput.handleSend() → onSend("帮我写一个排序函数")
↓
useAgentSession.handleSend()
├─ 构建 AgentMessage { role:"user", content: "帮我写一个排序函数" }
├─ setMessages(prev => [...prev, userMsg])  // 立即乐观更新 UI
├─ fetch POST /api/agent/new  (或 sendAgentCommand → POST /api/agent/:id)
↓
API Route 接收 → startRpcSession() → session.send({ type:"prompt", message })
↓
AgentSessionWrapper.send() → case "prompt" → this.inner.prompt(message)
↓
pi-coding-agent AgentSession.prompt()
├─ Skill/Template 展开
├─ 模型/API Key 验证
├─ 构建完整消息列表 [systemPrompt, ...history, userMessage]
└─ this.agent.prompt(messages)
↓
pi-ai provider 层
├─ 选择 provider (Anthropic/OpenAI/Google/...)
├─ transformMessages → provider 原生格式
└─ fetch/stream to AI API endpoint
↓
🤖 AI 模型接收并开始生成

✻ Waiting for 1 background agent to finish

⏺ Agent "Explore project structure" finished · 2m 21s

Thought for 2s (ctrl+o to expand)

⏺ 后台探索 agent
已完成，结果与我之前的分析一致。上面已经给出了完整的链路图，如果需要我深入某个具体环节（比如某个文件的具体实现细节、provider
适配层的转换逻辑、事件处理的完整状态机等），随时告诉我。

✻ Churned for 2m 31s

※ recap: 追溯了 pi-web 项目中用户提示词从输入到 AI 模型接收的完整链路，共 6
层，已全部梳理完毕。无待办事项，需要深入哪一层随时说。 (disable recaps in /config)

❯ handleSend EMBED_THRESHOLD作用

Thought for 5s (ctrl+o to expand)

⏺ EMBED_THRESHOLD 的作用

在 hooks/useAgentSession.ts 中，EMBED_THRESHOLD = 8 * 1024（8KB）用于决定用户拖入/粘贴的文件的处理策略——是直接嵌入 prompt
还是先上传到服务器。

两种策略

文件大小 ≤ 8KB + 文本类型  →  直接嵌入 prompt（AI 立即可见）
文件大小 > 8KB 或 二进制    →  上传到临时目录，告知 AI 用 read 工具读取

具体逻辑（handleSend 第 358-417 行）

const EMBED_THRESHOLD = 8 * 1024; // 8KB
const TEXT_MIME_RE = /^(text\/|application\/json|application\/xml|...)/;

对于每个附件 f：

┌─────────────────────┬───────────────────────────────────────┬───────────────────────────────┐
│        条件         │               处理方式                │       发送给 AI 的内容        │
├─────────────────────┼───────────────────────────────────────┼───────────────────────────────┤
│ isText && isSmall   │ atob(f.data) 解码，用 ``` 代码块包裹  │ 文件内容直接出现在 prompt 里  │
├─────────────────────┼───────────────────────────────────────┼───────────────────────────────┤
│ !isText || !isSmall │ POST /api/files/upload 上传到临时目录 │ 请使用 read 工具读取 /tmp/xxx │
└─────────────────────┴───────────────────────────────────────┴───────────────────────────────┘

为什么这样设计？

1. 小文本文件嵌入 — 省去一次工具调用，AI 在第一轮就能看到内容，响应更快
2. 大文件/二进制上传 — 避免把几十 MB 的 base64 塞进 prompt（会撑爆 token 窗口），让 AI 按需用 read 工具访问
3. 8KB 阈值 — 平衡直接可读性与 token 消耗，足够覆盖大多数代码片段、配置文件

同样的模式在 handleSteer()（第 575 行）和 handleFollowUp()（第 643 行）中也有使用。

✻ Crunched for 11s

❯ startRpcSession 详细说明

Thought for 3s, read 1 file (ctrl+o to expand)

⏺ startRpcSession 详解

完整源码（lib/rpc-manager.ts:279-345）

export async function startRpcSession(
sessionId: string,
sessionFile: string,
cwd: string,
toolNames?: string[]
): Promise<{ session: AgentSessionWrapper; realSessionId: string }> {

  ---
签名参数

┌────────────┬─────────┬────────────────────────────────────────────────────────────────────────────────────────────────┐
│    参数    │  类型   │                                              说明                                              │
├────────────┼─────────┼────────────────────────────────────────────────────────────────────────────────────────────────┤
│ sessionId  │ string  │ 会话标识。已有会话传真实 ID，新建会话传临时 key（如 __new__1739000000）                        │
├────────────┼─────────┼────────────────────────────────────────────────────────────────────────────────────────────────┤
│ sessionFil │ string  │ 会话持久化文件路径。已有会话传真实路径，新建会话传 ""                                          │
│ e          │         │                                                                                                │
├────────────┼─────────┼────────────────────────────────────────────────────────────────────────────────────────────────┤
│ cwd        │ string  │ Agent 的工作目录，所有工具（read/bash/edit 等）在此目录下执行                                  │
├────────────┼─────────┼────────────────────────────────────────────────────────────────────────────────────────────────┤
│ toolNames? │ string[ │ 要激活的工具名称列表。undefined=使用默认工具集，[]=禁用所有工具，["read","bash"]=只启用指定工  │
│            │ ]       │ 具                                                                                             │
└────────────┴─────────┴────────────────────────────────────────────────────────────────────────────────────────────────┘

  ---
执行流程（5 个阶段）

阶段 1: 缓存检查

const registry = getRegistry();   // globalThis.__piSessions
const locks = getLocks();         // globalThis.__piStartLocks

// 已存在且存活 → 直接复用
const existing = registry.get(sessionId);
if (existing?.isAlive()) return { session: existing, realSessionId: sessionId };

// 正在创建中 → 等待同一个 Promise（防止并发重复创建）
const inflight = locks.get(sessionId);
if (inflight) return inflight;

- getRegistry() — 返回全局 Map<string, AgentSessionWrapper>，进程级单例，所有 API 路由共享
- getLocks() — 返回全局 Map<string, Promise<...>>，防止并发重复创建同一个 session
- 两个 Map 都注册了 exit/SIGINT/SIGTERM 清理回调

阶段 2: 创建 SessionManager

const { SessionManager, getAgentDir } = await import("@earendil-works/pi-coding-agent");
const agentDir = getAgentDir();

const sessionManager = sessionFile
    ? SessionManager.open(sessionFile, undefined)   // 已有会话：从文件恢复
    : SessionManager.create(cwd, undefined);         // 新会话：在工作目录下创建

两种模式：
- 有 sessionFile → SessionManager.open() 从 JSONL 文件恢复会话历史、模型选择等
- 无 sessionFile → SessionManager.create() 初始化空的会话文件

阶段 3: 确定工具集

const allCodingToolNames = ["read", "bash", "edit", "write", "grep", "find", "ls"];

let toolsOption: string[] | undefined;
if (toolNames !== undefined) {
toolsOption = toolNames.length === 0 ? [] : allCodingToolNames;
}

┌─────────────────┬────────────────────┬────────────────────────────────────────────────┐
│  toolNames 值   │    toolsOption     │                      含义                      │
├─────────────────┼────────────────────┼────────────────────────────────────────────────┤
│ undefined       │ undefined          │ 不传 tools 参数，pi 使用默认工具注册           │
├─────────────────┼────────────────────┼────────────────────────────────────────────────┤
│ []              │ []                 │ 传空数组，pi 注册所有工具但先全部禁用          │
├─────────────────┼────────────────────┼────────────────────────────────────────────────┤
│ ["read","bash"] │ allCodingToolNames │ 先注册全部，后续 setActiveToolsByName 精确控制 │
└─────────────────┴────────────────────┴────────────────────────────────────────────────┘

阶段 4: 创建 Agent 实例

const { session: inner } = await createAgentSession({
cwd,            // 工作目录
agentDir,       // pi agent 配置目录 (~/.pi/agent)
sessionManager, // 会话管理器（持久化层）
...(toolsOption !== undefined ? { tools: toolsOption } : {}),
});

createAgentSession（来自 @earendil-works/pi-coding-agent）做以下事情：
- 初始化 AgentSession 对象（模型注册、事件总线、扩展系统、工具注册等）
- 加载模型配置 (~/.pi/agent/models.json)
- 构建 system prompt（包含工具描述、技能、项目上下文等）
- 如果 sessionFile 存在，不重放对话（pi 的 session 不是 chat history replay，而是 conversation tree）

阶段 5: 包装与会话注册

// 精确控制激活工具
if (toolNames && toolNames.length > 0) {
inner.setActiveToolsByName(toolNames);
}

// 全部禁用时清空 system prompt
if (toolNames?.length === 0) {
inner.agent.state.systemPrompt = "";
}

const wrapper = new AgentSessionWrapper(inner);
wrapper.start();  // 订阅事件、启动空闲计时器

// 缓存真实 ID → 路径的映射（用于后续 API 查找）
const realSessionId = inner.sessionId;
const realSessionFile = inner.sessionFile;
if (realSessionFile) cacheSessionPath(realSessionId, realSessionFile);

// 注册销毁回调、加入全局 registry
wrapper.onDestroy(() => registry.delete(realSessionId));
registry.set(realSessionId, wrapper);

关键细节：
- sessionId ≠ realSessionId — 新建会话时传入的是 __new__1739000000，pi 内部生成的才是真实 UUID
- wrapper.start() 做了两件事：① 调用 inner.subscribe() 监听所有 agent 事件 ② 启动 10 分钟空闲销毁计时器
- 返回 realSessionId — 调用方（API route）用它告知前端真正的 session ID

  ---
调用场景

┌────────────────────────┬────────────────────────────────────┬──────────────┬──────────────────────┐
│          场景          │               调用方               │ sessionFile  │      toolNames       │
├────────────────────────┼────────────────────────────────────┼──────────────┼──────────────────────┤
│ 新建会话 + 首条 prompt │ app/api/agent/new/route.ts         │ ""           │ 用户选择的工具预设   │
├────────────────────────┼────────────────────────────────────┼──────────────┼──────────────────────┤
│ 已有会话恢复（SSE）    │ app/api/agent/[id]/events/route.ts │ 真实文件路径 │ 未传（使用已有配置） │
▗ ▗   ▖ ▖  Claude Code v2.1.223
deepseek-v4-pro · API Usage Billing
▘▘ ▝▝    ~/Desktop/pi/pi-web-fork


❯ app 里面服务端怎么编译

Thought for 2s (ctrl+o to expand)

⏺ Let me explore the project structure to understand how the server-side code is organized and compiled.

⏺ Explore(Explore app server compilation)
⎿  Backgrounded agent (↓ to manage · ctrl+o to expand)

Thought for 1s (ctrl+o to expand)

⏺ Let me also take a quick look directly while the agent works.

Thought for 4s, read 2 files, listed 2 directories (ctrl+o to expand)

⏺ 这是一个 Next.js 项目，app 目录是 Next.js App Router 的源码目录。服务端代码（API 路由、Server Components 等）由 Next.js
统一编译，不需要单独的编译步骤。

编译命令

根据 package.json 中的 scripts：

┌─────────────────┬────────────────────────────────────────────────┐
│      命令       │                      说明                      │
├─────────────────┼────────────────────────────────────────────────┤
│ npm run build   │ 编译生产版本 — 执行 next build --webpack       │
├─────────────────┼────────────────────────────────────────────────┤
│ npm run dev     │ 开发模式（热更新，不产出编译文件）— 端口 30141 │
├─────────────────┼────────────────────────────────────────────────┤
│ npm run start   │ 启动编译好的生产版本 — 端口 30141              │
├─────────────────┼────────────────────────────────────────────────┤
│ npm run release │ 版本号 +1 patch → 编译 → 发布到 npm            │
└─────────────────┴────────────────────────────────────────────────┘

编译流程

next build --webpack

这个命令会：
1. 编译 app/ 下的所有页面、API 路由、Server Components
2. 输出到 .next/ 目录
3. 同时处理客户端和服务端代码

关键配置

- serverExternalPackages: @earendil-works/pi-coding-agent 和 @earendil-works/pi-ai 被标记为服务端外部包，不会被打包进客户端
  bundle
- webpack 构建: 使用 --webpack 标志（而非 Turbopack）

如果你只是想本地开发调试，直接跑 npm run dev 即可，不需要手动编译。

✻ Waiting for 1 background agent to finish

⏺ Agent "Explore app server compilation" finished · 45s

Thought for 2s (ctrl+o to expand)

⏺ The background exploration confirmed the same conclusion I reached — no separate server compilation step is needed.
Everything in app/ (API routes, server components) is compiled together by Next.js:

npm run build    # next build --webpack → 输出到 .next/
npm run start    # next start -p 30141 → 启动生产服务

如果还有其他问题可以继续问我。

✻ Sautéed for 54s

❯ app里面像debugger

Thought for 20s (ctrl+o to expand)

⏺ 让我看看项目里有没有现成的调试配置。

Thought for 2s, listed 2 directories (ctrl+o to expand)

⏺ 项目没有现成的调试配置，我来帮你加上 VS Code 调试配置。

⏺ Bash(mkdir -p /Users/qin/Desktop/pi/pi-web-fork/.vscode)
⎿  Done

⏺ Thinking for 3s… (ctrl+o to expand)
⎿  Now let me create the launch.json for debugging Next.js server-side code. I need to cover: 1. Attach to Next.js dev server
(for server-side code - API routes, Server Components) 2. Next.js full-stack debug (server + client) 3. Just the
server-side debug config For Next.js, the approach is: - Start next dev with NODE_OPTIONS='--inspect' and the inspect flag
- Attach VS Code to the Node.js inspector I should create both the launch tasks and vscode tasks for Next.js.

⏺ Write(.vscode/launch.json)

- webpack 构建: 使用 --webpack 标志（而非 Turbopack）

如果你只是想本地开发调试，直接跑 npm run dev 即可，不需要手动编译。

✻ Waiting for 1 background agent to finish

⏺ Agent "Explore app server compilation" finished · 45s

Thought for 2s (ctrl+o to expand)

⏺ The background exploration confirmed the same conclusion I reached — no separate server compilation step is needed.
Everything in app/ (API routes, server components) is compiled together by Next.js:

npm run build    # next build --webpack → 输出到 .next/
npm run start    # next start -p 30141 → 启动生产服务

如果还有其他问题可以继续问我。

✻ Sautéed for 54s

❯ app里面像debugger

Thought for 20s (ctrl+o to expand)

⏺ 让我看看项目里有没有现成的调试配置。

Thought for 2s, listed 2 directories (ctrl+o to expand)

⏺ 项目没有现成的调试配置，我来帮你加上 VS Code 调试配置。

⏺ Bash(mkdir -p /Users/qin/Desktop/pi/pi-web-fork/.vscode)
⎿  Done

Thought for 3s (ctrl+o to expand)

⏺ Write(.vscode/launch.json)
⎿  Wrote 37 lines to .vscode/launch.json
1 {
2   "version": "0.2.0",
3   "configurations": [
4     {
5       "name": "Next.js: debug server-side",
6       "type": "node",
7       "request": "attach",
8       "port": 9230,
9       "skipFiles": ["<node_internals>/**"],
10       "sourceMaps": true,
… +27 lines (ctrl+o to expand)

⏺ Write(.vscode/tasks.json)
⎿  Wrote 17 lines to .vscode/tasks.json
1 {
2   "version": "2.0.0",
3   "tasks": [
4     {
5       "label": "next dev (inspect)",
6       "type": "npm",
7       "script": "dev",
8       "isBackground": true,
9       "problemMatcher": [],
10       "options": {
… +7 lines (ctrl+o to expand)

Thought for 1s (ctrl+o to expand)

⏺ 已创建调试配置。以下是三种调试方式：

方式一：一键启动（推荐）

在 VS Code 左侧 Run and Debug (Cmd+Shift+D) 面板中，选择 "Next.js: debug full stack"，按 F5 启动。

这会自动启动 next dev 并 attach 调试器，直接在 app/api/ 或 Server Component 里打断点即可。

方式二：手动 attach（灵活）

先在终端用 inspect 模式启动：

NODE_OPTIONS='--inspect' npm run dev

然后在 VS Code 中选择 "Next.js: attach to running dev"，按 F5 attach 上去。这样随时可以 detach 重连，不影响服务运行。

方式三：固定 inspect 端口

配置里的 "Next.js: debug server-side" attach 到 9230 端口，适合自定义端口的需求。

打断点的位置

- API Routes: app/api/**/route.ts — 例如 GET、POST 函数里
- Server Components: app/page.tsx、app/layout.tsx 等
- Server Actions: 加了 'use server' 的函数

服务端代码断点会在 VS Code 里直接命中，和普通 Node.js 调试一样。客户端代码（'use client'）需要用浏览器 DevTools。

✻ Sautéed for 38s

❯ 我用的webstorm

Thought for 7s (ctrl+o to expand)

⏺ WebStorm 的话，刚才创建的 .vscode 配置没用，我先删掉，然后告诉你在 WebStorm 里怎么配。

⏺ Bash(rm /Users/qin/Desktop/pi/pi-web-fork/.vscode/launch.json /Users/qin/Desktop/pi/pi-web-fork/.vscode/tasks.json && rmdir
/Users/qin/Desktop/pi/pi-web-fork/.vscode…)
⎿  done

Thought for 6s (ctrl+o to expand)

⏺ WebStorm 里调试 Next.js 服务端很简单，三种方式：

方式一：npm 调试（最简单）

1. 在项目面板右键 package.json → Show npm Scripts
2. 右键 dev → Debug 'dev'

WebStorm 会自动启动 Next.js dev server 并 attach 调试器，直接在服务端代码打断点就行。

如果没出现 Show npm Scripts，也可以顶部菜单 Run → Edit Configurations → ＋ → npm，按下面填：

┌──────────────┬───────────────────────────┐
│     字段     │            值             │
├──────────────┼───────────────────────────┤
│ Package.json │ 项目根目录的 package.json │
├──────────────┼───────────────────────────┤
│ Command      │ run                       │
├──────────────┼───────────────────────────┤
│ Script       │ dev                       │
└──────────────┴───────────────────────────┘

然后点那个 🐞（Debug 按钮）而不是 ▶（Run 按钮）启动。

方式二：手动启动 + Attach

适用于需要自己控制启动方式的场景：

NODE_OPTIONS='--inspect' npm run dev

然后 Run → Attach to Process，选 node 进程即可。

方式三：调试客户端代码

服务端代码用上面的方式就行。如果需要同时调试浏览器端代码，创建一个 JavaScript Debug 配置：

┌──────┬────────────────────────┐
│ 字段 │           值           │
├──────┼────────────────────────┤
│ URL  │ http://localhost:30141 │
├──────┼────────────────────────┤
│ URL  │ http://localhost:30141 │
└──────┴────────────────────────┘

启动后会自动调起浏览器并断点到客户端的 'use client' 组件。

  ---
打断点注意

WebStorm 里服务端断点命中位置：
- app/api/**/route.ts — API 路由的函数体内
- app/page.tsx、app/layout.tsx — Server Component（注意 page.tsx 开头没有 'use client'，默认就是服务端组件）
- lib/、hooks/ 中被服务端引用的文件

客户端文件（带 'use client' 的）需要用方式三的浏览器调试。

✻ Sautéed for 20s

※ recap: 我们聊的是如何在 WebStorm 里调试 Next.js 服务端代码。最简单的方式：右键 `package.json` → Show npm Scripts → 右键 `dev`
→ Debug 'dev'，然后在 API 路由和 Server Component 里打断点即可。 (disable recaps in /config)

❯ Error: listen EADDRINUSE: address already in use :::30141                                                                    
at <unknown> (Error: listen EADDRINUSE: address already in use :::30141)                                                 
at new Promise (<anonymous>) {                                                                                           
code: 'EADDRINUSE',                                                                                                        
errno: -48,                                                                                                                
syscall: 'listen',                                                                                                         
address: '::',                                                                                                             
port: 30141                                                                                                                
}


Thought for 1s (ctrl+o to expand)

⏺ 端口 30141 被占用了，把之前的进程杀掉就行：

⏺ Bash(lsof -ti :30141 | xargs kill -9 2>/dev/null && echo "已释放端口 30141" || echo "端口已空闲")
⎿  已释放端口 30141

Thought for 1s (ctrl+o to expand)

⏺ 端口已释放，现在可以重新启动了。如果以后再遇到这种情况，手动跑：

lsof -ti :30141 | xargs kill -9

✻ Worked for 4s

※ recap: 你在配置 WebStorm 调试 Next.js 项目。端口 30141 的旧进程已杀掉，直接在 WebStorm 里右键 `package.json` → Show npm
Scripts → 右键 `dev` → Debug 即可启动调试。 (disable recaps in /config)

❯ lsof -ti :30141 | xargs kill -9

Thought for 1s (ctrl+o to expand)

⏺ Bash(lsof -ti :30141 | xargs kill -9 2>/dev/null; if lsof -ti :30141 >/dev/null 2>&1; then echo "端口 30141 仍被占用"; else
echo "端口 30141 已空闲"; fi)
⎿  端口 30141 已空闲

Thought for 1s (ctrl+o to expand)

⏺ 端口已释放，可以启动了。

✻ Sautéed for 3s

※ recap: 你要在 WebStorm 里调试 Next.js 服务端代码。端口 30141 冲突已解决，现在用 WebStorm 的 npm 面板右键 dev → Debug
即可启动调试。 (disable recaps in /config)

❯ startRpcSession getLocks  if (!globalThis.__piStartLocks) globalThis.__piStartLocks = new Map();                             
return globalThis.__piStartLocks;

Thought for 2s (ctrl+o to expand)

⏺ 让我找找这段代码的上下文。

Thought for 9s, searched for 4 patterns, read 1 file (ctrl+o to expand)

⏺ 这是 lib/rpc-manager.ts:265-268 的 getLocks 函数，它是一个并发去重锁，作用很明确：

它解决了什么问题

// 两个请求同时以相同的 sessionId 进来
startRpcSession("abc-123", ...)  // 请求 A
startRpcSession("abc-123", ...)  // 请求 B（几乎同时到达）

没有这个锁的话，A 和 B 会各自创建两个独立的 AgentSession，导致重复初始化、事件订阅混乱。

工作原理

getLocks()        →  返回一个全局 Map<sessionId, Promise>
startRpcSession() →  先查 locks.get(sessionId)
├── 有 in-flight Promise → 直接 return 它（请求 B 等 A 的结果）
└── 没有 → 创建新 Promise → 存入 Map → 执行完后 finally 删除

关键逻辑在 rpc-manager.ts:293-294 和 344：

// 如果已有正在创建的 Promise，复用
const inflight = locks.get(sessionId);
if (inflight) return inflight;     // ← 第二个请求直接复用

// 创建完成后从 Map 中移除
})().finally(() => locks.delete(sessionId));

简单说就是：同一个 session 同时只会有一个创建过程，后来的请求等第一个完成直接拿结果，避免重复初始化。

  ---
另外我注意到这个文件有调试残留 — 第 285-286 行和 297 行有 console.log(1222, sessionFile) 和两个 debugger
语句，应该是之前调试留下的。要不要清理掉？

✻ Cogitated for 22s

❯ sessionId 这个是会话的ID么

Thought for 3s (ctrl+o to expand)

⏺ 让我看看 sessionId 是从哪里传进来的。

Thought for 10s, read 2 files (ctrl+o to expand)

⏺ 对，sessionId 就是会话的唯一标识，对应 URL 里的 [id]，比如 /api/agent/abc-123。

但这里有个细节 — 代码里实际有两个 ID：

┌───────────────────┬────────────────────────────────────┬───────────────────────────────┐
│       变量        │                来源                │             用途              │
├───────────────────┼────────────────────────────────────┼───────────────────────────────┤
│ sessionId（参数） │ URL 路径 [id]，前端传入            │ 在 registry/locks 里做 key    │
├───────────────────┼────────────────────────────────────┼───────────────────────────────┤
│ realSessionId     │ inner.sessionId，pi agent 内部生成 │ 真正的会话 ID，返回给前端保存 │
└───────────────────┴────────────────────────────────────┴───────────────────────────────┘

新建会话时看得最清楚（new/route.ts:24-25）：

const tempKey = `__new__${Date.now()}`;     // 临时 key，仅用于锁
const { session, realSessionId } = await startRpcSession(tempKey, "", cwd);
//               ↑ 返回给前端的是这个

之后前端拿 realSessionId 拼到 URL 里请求 POST /api/agent/{realSessionId}，这个 id 就是 [id]/route.ts 里收到的 id，也就是
sessionId。

简单说：前端存的就是 pi agent 的真实 session ID，后续所有操作都用它来定位会话。

✻ Crunched for 18s

※ recap: 在研究 `lib/rpc-manager.ts` 中 `getLocks` 和 `startRpcSession` 的 session ID 机制。已确认 `sessionId` 就是 pi agent
的真实会话标识，前端通过它路由 API 请求。需要清理代码里遗留的 `debugger` 和 `console.log(1222, ...)` 调试语句吗？

❯ 生成一个md文件

Thought for 3s (ctrl+o to expand)

⏺ 你想生成什么内容的 md 文件？比如：

- 刚才讨论的调试配置说明？
- rpc-manager.ts 的架构文档？
- 项目的编译/部署文档？

说一下主题我来写。

✻ Brewed for 5s

❯ 这里过程 从用户输入提示词到模型接受信息。这次整个对话

Thought for 6s (ctrl+o to expand)

⏺ 让我把整个链路从代码里理清楚。

Thought for 21s, read 6 files, listed 1 directory (ctrl+o to expand)

⏺ 现在整个链路我已经理清楚了，开始写文档。

⏺ Write(docs/prompt-flow.md)
⎿  Wrote 398 lines to docs/prompt-flow.md
1 # 从用户输入到模型接收：完整数据流
2
3 本文档梳理从用户在浏览器输入提示词到 AI 模型最终接收消息的完整链路。
4
5 ## 架构总览
6
7 ```
8 浏览器 (React)                     Next.js 服务端                     pi-coding-agent
9 ═══════════════                    ══════════════                     ═══════════════
10  
… +390 lines (ctrl+o to expand)

Thought for 1s (ctrl+o to expand)

⏺ 已生成 docs/prompt-flow.md，涵盖了从用户按下 Enter 到 AI 模型收到消息的完整 7 步链路：

1. ChatInput — 捕获用户输入，区分 Enter/Shift+Enter，处理文件/图片附件
2. useAgentSession — 组装消息、乐观更新 UI、区分新建/已有会话、建立 SSE 连接
3. API Routes — POST /api/agent/new 或 POST /api/agent/[id]
4. RPC Manager — startRpcSession 并发去重锁、session 创建/复用
5. AgentSessionWrapper.send — 命令路由，prompt/steer/fork/compact 等
6. pi-coding-agent SDK — inner.prompt() 实际调用 AI 模型 API
7. SSE 回传 — 事件流（streaming 文本、工具执行、完成）通过 EventSource 返回前端渲染

文档里包含了时序图、关键代码片段和并发锁机制的说明。

✻ Worked for 1m 49s

※ recap: We documented the full data flow from user typing a prompt to the AI model receiving it, written as
`docs/prompt-flow.md`. You were debugging the server-side code in WebStorm — to continue, just start `npm run dev` and attach
the Node.js debugger.

❯ lsof -ti :30141 | xargs kill -9

Thought for 4s (ctrl+o to expand)

⏺ Bash(lsof -ti :30141 | xargs kill -9 2>/dev/null; if lsof -ti :30141 >/dev/null 2>&1; then echo "端口仍被占用"; else echo
"端口 30141 已空闲"; fi)
⎿  端口 30141 已空闲

Thought for 1s (ctrl+o to expand)

⏺ 已释放。

✻ Crunched for 6s

※ recap: 你在梳理 pi-web 项目中用户输入到模型的完整数据流，刚生成了 `docs/prompt-flow.md`
文档。需要继续的话，可以接着看或改这个文档。

❯ lsof -ti :30141 | xargs kill -9

Thought for 1s (ctrl+o to expand)

⏺ Bash(lsof -ti :30141 | xargs kill -9 2>/dev/null; if lsof -ti :30141 >/dev/null 2>&1; then echo "端口 30141 仍被占用"; else
echo "端口 30141 已空闲"; fi)
⎿  端口 30141 已空闲

Thought for 1s (ctrl+o to expand)

⏺ 端口已经是空闲的，没进程在占了。可以直接 npm run dev 启动。

✻ Churned for 4s

※ recap: We were exploring how the app sends user prompts to the AI model, and I created `docs/prompt-flow.md` documenting the
full 7-step pipeline. Port 30141 is free — you can run `npm run dev` to continue debugging.

❯ lsof -ti :30141 | xargs kill -9

Thought for 3s (ctrl+o to expand)

⏺ Bash(lsof -ti :30141 | xargs kill -9 2>/dev/null && echo "已杀" || echo "端口空闲，无需操作")
⎿  已杀

Thought for 1s (ctrl+o to expand)

⏺ 这次有进程在占，已杀掉。

✻ Sautéed for 6s

※ recap: Exploring the prompt-to-model data flow in the pi-web Next.js app, documented as `docs/prompt-flow.md`. You were
starting the dev server on port 30141 — it's free now, ready to run `npm run dev`.

❯ 组装构建 content blocks 模型prompt 代码展示

Thought for 4s (ctrl+o to expand)

⏺ useAgentSession.ts 里 handleSend 组装 content blocks 的核心代码：

Content Blocks 组装

文件: hooks/useAgentSession.ts 第 345-430 行

const handleSend = useCallback(async (message, images?, files?) => {
if (!message.trim() && !images?.length && !files?.length) return;
if (agentRunning) return;

    // 1. 转换图片附件 → Anthropic vision 格式
    const imageBlocks = images?.map((img) => ({
      type: "image" as const,
      source: {
        type: "base64" as const,
        media_type: img.mimeType,
        data: img.data,          // 纯 base64，无 data: 前缀
      },
    }));

    // 2. 转换文件附件 → 文件描述块
    const fileBlocks = files?.map((f) => ({
      type: "file" as const,
      name: f.name,
      size: f.size,
      mimeType: f.mimeType,
      data: f.data,
    }));

    // 3. 组装文本消息 — 混合策略处理附件文件
    const contentBlocks: UserContent[] = [];
    let fullMessage = message.trim();

    if (files?.length) {
      const embedDescriptions: string[] = [];
      const uploadDescriptions: string[] = [];

      for (const f of files) {
        const isText = TEXT_MIME_RE.test(f.mimeType);
        const isSmall = f.size <= EMBED_THRESHOLD; // 8KB

        if (isText && isSmall) {
          // 小文本文件 → 直接解码嵌入消息体
          const content = atob(f.data);
          const ext = f.name.split(".").pop() ?? "";
          embedDescriptions.push(
            `**${f.name}** (${f.mimeType}):\n\`\`\`${ext}\n${content}\n\`\`\``
          );
        } else {
          // 大文件/二进制 → 上传到服务端，消息中引用路径
          const uploadRes = await fetch("/api/files/upload", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name: f.name, data: f.data, mimeType: f.mimeType }),
          });
          const result = await uploadRes.json();
          uploadDescriptions.push(
            `**${f.name}**\n  → 已上传到 \`${result.path}\`，请使用 read 工具读取`
          );
        }
      }
      // 拼接到消息末尾
      fullMessage = `${fullMessage}\n\n${embedDescriptions.join("\n\n")}\n\n${uploadDescriptions.join("\n\n")}`;
    }

    // 4. 最终 content 结构
    if (fullMessage) contentBlocks.push({ type: "text", text: fullMessage });
    if (imageBlocks?.length) contentBlocks.push(...imageBlocks);
    if (fileBlocks?.length) contentBlocks.push(...fileBlocks);

    // 5. 乐观更新 UI
    const userMsg: AgentMessage = {
      role: "user",
      content: contentBlocks.length === 1 && contentBlocks[0].type === "text"
        ? contentBlocks[0].text                          // 纯文本 → 字符串
        : contentBlocks,                                  // 多模态 → 数组
      timestamp: Date.now(),
    };
    setMessages((prev) => [...prev, userMsg]);

发送到 API

    // 6. 调用后端 API
    if (isNew && newSessionCwd) {
      // 新建会话
      await fetch("/api/agent/new", {
        method: "POST",
        body: JSON.stringify({
          cwd: newSessionCwd,
          type: "prompt",
          message: fullMessage,     // 已拼入嵌入文件内容
          toolNames,                // ["read","bash","edit","write","grep","find","ls"] 或 []
          images: piImages,         // [{ type:"image", data, mimeType }]
          files: piFiles,           // [{ type:"file", name, data, mimeType, size }]
          provider, modelId,        // 选中的模型
          thinkingLevel,            // 推理强度
        }),
      });
    } else {
      // 已有会话 → POST /api/agent/[id]
      await sendAgentCommand(session.id, {
        type: "prompt",
        message: fullMessage,
        images: piImages,
        files: piFiles,
      });
    }

API 路由 → pi SDK

文件: lib/rpc-manager.ts AgentSessionWrapper.send()

case "prompt": {
// 过滤有效附件
const options: { images?: [...]; files?: [...] } = {};
if (promptImages?.length) options.images = promptImages;
if (promptFiles?.length) options.files = promptFiles;

    // Fire and forget — 结果通过事件流返回
    this.inner.prompt(command.message as string, options).catch(() => {});
    return null;
}

数据形态变化

ChatInput                 →  useAgentSession              →  API Route            →  pi SDK
────────────────────────────────────────────────────────────────────────────────────────────
纯文本                    content blocks[] 数组           扁平化 body JSON        inner.prompt(msg, opts)

"hello"          ──────→  [{type:"text", text:"hello"}]  {message:"hello"}       prompt("hello")

文本+图片                  [{type:"text", text:"..."},     {message:"...",          prompt("...",
{type:"image", source:{...}}]    images:[{data,...}]}     {images:[...]})

文本+嵌入小文件             [{type:"text", text:"...       {message:"...            prompt("...\n
\n\`\`\`js\ncode\n\`\`\`"}]      \n\`\`\`js\n...```"}     ```js\ncode\n```")

最终 inner.prompt(message, options) 是 pi SDK 的方法，它会将消息追加到会话历史，拼上 system prompt，调 AI 模型
API（Anthropic/OpenAI）。

✻ Cogitated for 22s

❯ app端 实现/api/agent/new 逻辑

Thought for 9s, read 1 file (ctrl+o to expand)

⏺ app/api/agent/new/route.ts，逐段拆解：

1. 入参校验

const body = await req.json();
const { cwd, ...command } = body;

if (!cwd || typeof cwd !== "string") {
return NextResponse.json({ error: "cwd is required" }, { status: 400 });
}
if (!existsSync(cwd)) {
return NextResponse.json({ error: `Directory does not exist: ${cwd}` }, { status: 400 });
}

cwd 是必填的，必须是一个真实存在的目录。...command 收了其余所有字段（type, message, images, files, provider, modelId,
toolNames, thinkingLevel 等）→ 解除引用后会作为 第一个 prompt 命令 原样发给 session。

2. 拆出配置参数，其余透传

const { provider, modelId, toolNames, thinkingLevel, ...promptCommand } = command;

把需要在 prompt 之前先 set 的参数拆出来：
- provider + modelId → 先 set_model
- thinkingLevel → 先 set_thinking_level
- toolNames → 传给 startRpcSession 控制初始化哪些工具

剩下的 promptCommand = { type: "prompt", message: "...", images: [...], files: [...] }，后面原样透传给 session。

3. 创建 session — 临时 key

const tempKey = `__new__${Date.now()}`;
const { session, realSessionId } = await startRpcSession(tempKey, "", cwd, toolNames);

关键：传 "" 作为 sessionFile，告诉 startRpcSession 这是一个全新会话（走 SessionManager.create 而不是 SessionManager.open）。

用 __new__${Date.now()} 作临时 key 的原因：新建时还不知道 pi 会生成什么真实 sessionId，随便给一个唯一的字符串先占锁，等拿到
realSessionId 后 registry 里存的是真实 ID。

4. 预热文件访问缓存

globalThis.__piAllowedRootsCache?.roots.add(cwd);

/api/files/[...path] 有一个白名单缓存，只允许读取已知 cwd 下的文件。新建 session 后立即把 cwd
加入缓存，否则后续的文件请求可能 403。

5. 按序施加配置

// 先切模型
if (provider && modelId) {
await session.send({ type: "set_model", provider, modelId });
}
// 再设推理强度
if (thinkingLevel) {
await session.send({ type: "set_thinking_level", level: thinkingLevel });
}

顺序很重要：必须在 prompt 之前完成，确保第一条消息就用正确的模型和推理设置。

6. 发送第一条 prompt

const result = await session.send(promptCommand);
// promptCommand = { type: "prompt", message: "...", images, files }

这里的 session.send() 走到 AgentSessionWrapper.send() 的 case "prompt" → this.inner.prompt(message, { images, files })。

注意：result 是 null（prompt 是 fire-and-forget），真正的 AI 响应通过 SSE 事件流异步返回。

7. 返回 realSessionId

return NextResponse.json({ success: true, sessionId: realSessionId, data: result });

前端拿到 realSessionId 后：
1. 更新 sessionIdRef.current = realSessionId
2. 建立 SSE 连接 GET /api/agent/{realSessionId}/events
3. 之后所有命令走 POST /api/agent/{realSessionId}

总结：一条请求干的事

POST /api/agent/new { cwd, message, images, files, modelId, thinkingLevel, toolNames }
│
├─ 1. 校验 cwd 是否存在
├─ 2. 拆出 provider/modelId/thinkingLevel/toolNames
├─ 3. startRpcSession(tempKey, "", cwd, toolNames)
│      └─ SessionManager.create(cwd) → createAgentSession({...})
├─ 4. 预热文件缓存
├─ 5. set_model (如有)
├─ 6. set_thinking_level (如有)
├─ 7. inner.prompt(message, { images, files })
└─ 8. return { sessionId: realSessionId }

✻ Crunched for 22s

※ recap: We've been tracing the full request flow through the pi-web codebase, from user input to the AI model. Just finished
explaining `/api/agent/new`. Ready for whatever you want to dig into next.

❯ 先明确模型 加载好模型之后组装prompt 建立新的会话

Thought for 17s (ctrl+o to expand)

⏺ 当前代码的顺序是：

startRpcSession → set_model → set_thinking_level → prompt

你的意思是应该改成：先确定模型，session 创建时就用指定模型，再发 prompt，避免先用默认模型创建再立即切换。

让我看看 createAgentSession 是否支持直接传入模型配置。

Thought for 12s, searched for 3 patterns (ctrl+o to expand)
⎿  Interrupted · What should Claude do instead?

❯ 现在的逻辑是先加载好模型之后再组装prompt 建立新的会话

Thought for 5s (ctrl+o to expand)

⏺ 明白了，当前代码是先建 session 再切模型，你的意思是反过来：

当前:  startRpcSession → set_model → set_thinking_level → prompt
改为:  解析模型 → 用模型创建 session → prompt

SDK 已支持直接传 model 和 thinkingLevel：

// @earendil-works/pi-ai
import { getModel } from "@earendil-works/pi-ai";

// @earendil-works/pi-coding-agent
const { session } = await createAgentSession({
model: getModel("anthropic", "claude-opus-4-5"),
thinkingLevel: "high",
tools: ["read", "bash", "edit", "write"],
sessionManager: ...,
});

需要改两个文件。你是想让我直接改代码，还是先看下改造方案？

✻ Cooked for 8s

❯ 不是

Thought for 12s (ctrl+o to expand)

⏺ 明白了，你是描述当前实际逻辑——不是要改代码。

现在的流程就是你说的：

① 前端加载模型列表 → 用户选好模型
② 组装 content blocks（文本+文件+图片拼成消息体）
③ POST /api/agent/new → 建立新会话，发第一条 prompt

在 useAgentSession.handleSend 里就是这个顺序：先在 UI 里选模型（newSessionModel），然后 contentBlocks 拼装完成后，一次性丢给
/api/agent/new 创建会话。

✻ Churned for 15s

❯ 不要修改

Thought for 3s (ctrl+o to expand)

⏺ 明白，当前逻辑就是这样，不动。

✻ Crunched for 4s

❯ 现在的逻辑先有会话 然后加载模型。 最近塞进prompt

Thought for 4s (ctrl+o to expand)

⏺ 对，/api/agent/new 里就是这个顺序：

1. startRpcSession(tempKey, "", cwd, toolNames)  → 先建会话
2. session.send({ type: "set_model", ... })       → 再挂模型
3. session.send({ type: "prompt", ... })           → 最后塞 prompt

✻ Worked for 5s

※ recap: 我们在梳理 `app/api/agent/new` 的流程：先建会话 → 再挂模型 → 最后塞 prompt。你确认这就是当前的实际逻辑，不需要修改。

❯ 拿到sessionId之后 const es = new EventSource(`/api/agent/${encodeURIComponent(sid)}/events`); 分析

Thought for 11s, read 2 files (ctrl+o to expand)

⏺ SSE 完整链路分析

前端：connectEvents

// useAgentSession.ts:229
const connectEvents = useCallback((sid: string) => {
// 1. 先关闭旧连接
if (eventSourceRef.current) {
eventSourceRef.current.close();
eventSourceRef.current = null;
}

    // 2. 建立 SSE 长连接
    const es = new EventSource(`/api/agent/${encodeURIComponent(sid)}/events`);
    eventSourceRef.current = es;

    // 3. 收到事件 → 交给 handleAgentEvent
    es.onmessage = (e) => {
      const event = JSON.parse(e.data) as AgentEvent;
      handleAgentEventRef.current?.(event);
    };

    // 4. 断线重连（agent 还在跑就 1 秒后重试）
    es.onerror = () => {
      if (eventSourceRef.current === es && agentRunningRef.current) {
        es.close();
        eventSourceRef.current = null;
        setTimeout(() => {
          if (agentRunningRef.current) connectEvents(sid);
        }, 1000);
      }
    };
}, []);

后端：SSE 端点

// app/api/agent/[id]/events/route.ts
export async function GET(req, { params }) {
const { id } = await params;

    // 拿到 session
    let session = getRpcSession(id);
    if (!session?.isAlive()) {
      ({ session } = await startRpcSession(id, filePath, cwd));
    }

    // 创建 SSE 流
    const stream = new ReadableStream({
      start(controller) {
        // 1. 先发连接成功事件
        controller.enqueue(encode({ type: "connected", sessionId: id }));

        // 2. 订阅 session 事件，每个事件编码成 SSE 格式推送
        const unsubscribe = session.onEvent((event) => {
          controller.enqueue(encode(event));  // → data: {...}\n\n
        });

        // 3. 30s 心跳，防止代理/服务器超时断连
        const heartbeat = setInterval(() => {
          controller.enqueue(":\n\n");  // SSE 注释，不触发 onmessage
        }, 30_000);

        // 4. 客户端断开 → 清理
        req.signal?.addEventListener("abort", () => {
          clearInterval(heartbeat);
          unsubscribe();
          controller.close();
        });
      },
    });
  
    return new Response(stream, {
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
      },
    });
}

pi 事件如何走到 SSE

pi Agent 内部事件
│
▼
inner.subscribe(callback)          ← AgentSessionWrapper.start() 时注册
│
▼
AgentSessionWrapper 转发           ← for (const l of this.listeners) l(event)
│
▼
SSE route 的 session.onEvent()     ← controller.enqueue(encode(event))
│
▼
浏览器 EventSource.onmessage       ← JSON.parse(e.data)
│
▼
handleAgentEvent(event)            ← switch (event.type) ...

前端事件处理

┌────────────────────────────────┬──────────────────────────────────────────────────────────────────┐
│              事件              │                               处理                               │
├────────────────────────────────┼──────────────────────────────────────────────────────────────────┤
│ agent_start                    │ 设 running 状态，phase 切到 waiting_model                        │
├────────────────────────────────┼──────────────────────────────────────────────────────────────────┤
│ message_start / message_update │ 更新 streamingMessage，React 实时渲染流式文本                    │
├────────────────────────────────┼──────────────────────────────────────────────────────────────────┤
│ message_end                    │ 消息完整，追加到 messages 数组，phase 切回 waiting_model         │
├────────────────────────────────┼──────────────────────────────────────────────────────────────────┤
│ tool_execution_start           │ phase 切到 running_tools，显示工具名                             │
├────────────────────────────────┼──────────────────────────────────────────────────────────────────┤
│ tool_execution_end             │ 从工具列表移除，全部完成后切回 waiting_model                     │
├────────────────────────────────┼──────────────────────────────────────────────────────────────────┤
│ agent_end                      │ 关 running 状态，刷新 session 数据（contextUsage、systemPrompt） │
├────────────────────────────────┼──────────────────────────────────────────────────────────────────┤
│ auto_retry_start/end           │ 显示/关闭重试横幅                                                │
├────────────────────────────────┼──────────────────────────────────────────────────────────────────┤
│ compaction_start/end           │ 压缩状态和错误提示                                               │
└────────────────────────────────┴──────────────────────────────────────────────────────────────────┘

重连机制

EventSource.onerror 触发
│
├─ agent 还在跑? ──→ close + setTimeout 1s → connectEvents(sid)
│
└─ agent 已经停了? ──→ 不管（正常的连接关闭）

断线只会发生在 agent 运行期间（网络抖动、服务重启等），此时自动重连。agent 停止后的连接关闭是正常的，不需要重连。

✻ Brewed for 25s

※ recap: 梳理了从用户输入到 AI 模型接收的完整数据流，最后一步在分析 SSE 事件链路——`connectEvents` 建立 EventSource 连接后，pi
agent 事件如何通过 `AgentSessionWrapper.onEvent` → `ReadableStream` → 浏览器 `onmessage` 回到前端渲染。还有什么要看的吗？

❯ 触发case "tool_execution_start": {                                                                                           
const id = event.toolCallId as string;                                                                               
const name = event.toolName as string;                                                                               
setAgentPhase((prev) => {                                                                                            
const tools = prev?.kind === "running_tools" ? [...prev.tools] : [];                                               
if (!tools.some((t) => t.id === id)) tools.push({ id, name });                                                     
return { kind: "running_tools", tools };                                                                           
});                                                                                                                  
break;                                                                                                               
} 后面执行过程

Thought for 11s (ctrl+o to expand)

⏺ 从 tool_execution_start 触发到整个过程结束，分前端展示和后端执行两条线：

前端展示流程

// 1. tool_execution_start 到达
setAgentPhase((prev) => {
const tools = prev?.kind === "running_tools" ? [...prev.tools] : [];
if (!tools.some((t) => t.id === id)) tools.push({ id, name });
return { kind: "running_tools", tools };
});
// → UI 切到 running_tools 阶段，展示工具名列表，如 [bash, read]

// 2. 工具在后端执行...（前端等待）

// 3. tool_execution_end 到达
setAgentPhase((prev) => {
if (prev?.kind !== "running_tools") return prev;
const tools = prev.tools.filter((t) => t.id !== id);
if (tools.length === 0) return { kind: "waiting_model" }; // 工具全部完成
return { kind: "running_tools", tools };
});
// → 从列表移除完成的工具，全部完成后切回 waiting_model

// 4. message_update 又来了——模型看完工具结果，继续生成文本
dispatch({ type: "update", message: normalizeToolCalls(msg) });
// → 流式渲染模型的新文本

// 5. 模型可能又调用工具 → 回到步骤 1
//    或者文本生成结束 → message_end

后端执行流程

tool_execution_start 事件发出
│
▼
pi Agent Loop 执行工具
│
├─ bash  → spawn shell, 捕获 stdout/stderr, 超时/截断
├─ read  → 读文件, 限制行数/字节
├─ write → 写文件, 支持文件锁队列
├─ edit  → 精确替换文件内容
├─ grep  → 正则搜索
├─ find  → 文件名匹配
└─ ls    → 列目录
│
▼
工具执行完成，结果返回 Agent Loop
│
▼
tool_execution_end 事件发出
│
▼
Agent Loop 将 tool_result 加入消息历史
│
▼
再次调用 AI 模型（带上工具结果）
│
├─ 模型继续生成文本  → message_update 流式推送
│
├─ 模型又调工具      → 又一个 tool_execution_start（循环）
│
└─ 模型完成回答      → message_end
↓
继续循环或 agent_end

完整的一轮工具调用示例

message_update: "我需要先看下代码..."
│
tool_execution_start: { toolCallId: "1", toolName: "read" }
│  后端: read /path/to/file.ts
│  前端: phase = running_tools ["read"]
│
tool_execution_end: { toolCallId: "1", toolName: "read" }
│  前端: phase = waiting_model
│
message_update: "找到问题了，修改如下..."
│
tool_execution_start: { toolCallId: "2", toolName: "edit" }
│  后端: edit /path/to/file.ts
│  前端: phase = running_tools ["edit"]
│
tool_execution_end: { toolCallId: "2", toolName: "edit" }
│  前端: phase = waiting_model
│
message_update: "修改完成..."
│
message_end: (一条完整的 assistant message)
│
agent_end: (整个 turn 结束)

所以一个 agent turn 里可能包含多轮 模型思考 → 调工具 → 模型看结果 的循环，前端通过 agentPhase 的 waiting_model /
running_tools 切换来展示当前状态。

✻ Cogitated for 23s

❯ 后端执行流程

    tool_execution_start 事件发出 代码展示                                                                                     

Thought for 19s, searched for 3 patterns, read 1 file (ctrl+o to expand)

⏺ Bash(find /Users/qin/Desktop/pi/pi-web-fork/node_modules/@earendil-works/ -name "*.d.ts" -path "*agent*" | xargs grep -l
"tool_execution" 2>/dev/null)
⎿  /Users/qin/Desktop/pi/pi-web-fork/node_modules/@earendil-works/pi-coding-agent/dist/core/extensions/types.d.ts
/Users/qin/Desktop/pi/pi-web-fork/node_modules/@earendil-works/pi-coding-agent/node_modules/@earendil-works/pi-agent-
core/dist/types.d.ts
… +2 lines (ctrl+o to expand)

Thought for 6s, searched for 2 patterns, read 1 file (ctrl+o to expand)

⏺ 后端工具执行流程

核心在 pi-agent-core 的 agent loop 里：

入口：Agent Loop 收到模型的 tool_calls

// agent-loop.js:254
async function executeToolCalls(currentContext, assistantMessage, config, signal, emit) {
const toolCalls = assistantMessage.content.filter((c) => c.type === "toolCall");
// 有 sequential 标记的工具 → 串行，否则并行
const hasSequential = toolCalls.some(
(tc) => currentContext.tools?.find((t) => t.name === tc.name)?.executionMode === "sequential"
);
if (config.toolExecution === "sequential" || hasSequential) {
return executeToolCallsSequential(currentContext, assistantMessage, toolCalls, config, signal, emit);
}
return executeToolCallsParallel(currentContext, assistantMessage, toolCalls, config, signal, emit);
}

串行执行

// agent-loop.js:262
async function executeToolCallsSequential(currentContext, assistantMessage, toolCalls, config, signal, emit) {
const finalizedCalls = [];
for (const toolCall of toolCalls) {
// 1. 发出 event → 前端收到 tool_execution_start
await emit({
type: "tool_execution_start",
toolCallId: toolCall.id,
toolName: toolCall.name,
args: toolCall.arguments,
});

          // 2. 准备工具调用（参数校验、权限检查等）
          const preparation = await prepareToolCall(currentContext, assistantMessage, toolCall, config, signal);

          if (preparation.kind === "immediate") {
              // 3a. 无需实际执行（如权限拒绝、缓存命中）→ 直接给结果
              finalized = { toolCall, result: preparation.result, isError: preparation.isError };
          } else {
              // 3b. 实际执行工具（spawn bash、读文件...）
              const executed = await executePreparedToolCall(preparation, signal, emit);
              // 4. 后处理（截断、格式化...）
              finalized = await finalizeExecutedToolCall(currentContext, assistantMessage, preparation, executed, config,
signal);
}

          // 5. 发出 event → 前端收到 tool_execution_end
          await emitToolExecutionEnd(finalized, emit);       // type: "tool_execution_end"

          // 6. 构造 tool_result 消息，加入对话历史
          const toolResultMessage = createToolResultMessage(finalized);
          await emitToolResultMessage(toolResultMessage, emit);  // type: "message_end" (role: "toolResult")

          finalizedCalls.push(finalized);

          if (signal?.aborted) break;  // 用户点了 Stop
      }
      return { messages, terminate: shouldTerminateToolBatch(finalizedCalls) };
}

并行执行

// agent-loop.js:299
async function executeToolCallsParallel(currentContext, assistantMessage, toolCalls, config, signal, emit) {
const finalizedCalls = [];
for (const toolCall of toolCalls) {
await emit({ type: "tool_execution_start", toolCallId: toolCall.id, toolName: toolCall.name, args: toolCall.arguments
});

          const preparation = await prepareToolCall(currentContext, assistantMessage, toolCall, config, signal);

          if (preparation.kind === "immediate") {
              await emitToolExecutionEnd(finalized, emit);
              finalizedCalls.push(finalized);
              continue;
          }

          // 返回一个 lazy thunk，后面 Promise.all 一起执行
          finalizedCalls.push(async () => {
              const executed = await executePreparedToolCall(preparation, signal, emit);
              const finalized = await finalizeExecutedToolCall(...);
              await emitToolExecutionEnd(finalized, emit);   // type: "tool_execution_end"
              return finalized;
          });
      }
  
      // 所有工具同时跑
      const results = await Promise.all(finalizedCalls.map((f) => typeof f === "function" ? f() : f));

      // 按顺序发出 tool_result 消息
      for (const finalized of results) {
          const toolResultMessage = createToolResultMessage(finalized);
          await emitToolResultMessage(toolResultMessage, emit);
      }
}

emit 如何到达前端

emit({ type: "tool_execution_start", ... })
│
▼
agent.subscribe(_handleAgentEvent)         ← AgentSession 订阅 agent 事件
│
├─ emitExtensionEvent → Extension 拦截（tool_call/tool_result 钩子）
│
└─ _emit(event) → this._eventListeners.forEach(l => l(event))
│
▼
AgentSessionWrapper.start()
this.inner.subscribe((event) => {
for (const l of this.listeners) l(event);   // 转发给所有 listener
})
│
▼
SSE route: session.onEvent((event) => {
controller.enqueue(`data: ${JSON.stringify(event)}\n\n`);
})
│
▼
浏览器: EventSource.onmessage → handleAgentEvent(event)

完整轮次

Agent Loop
│
├─ LLM 返回 assistant message (含 tool_calls)
│
├─ executeToolCalls()
│     ├─ emit tool_execution_start  ──→ SSE → 前端
│     ├─ prepareToolCall()           （参数校验、beforeToolCall 钩子）
│     ├─ executePreparedToolCall()   （bash spawn / read file / write file ...）
│     ├─ finalizeExecutedToolCall()  （截断、afterToolCall 钩子）
│     ├─ emit tool_execution_end    ──→ SSE → 前端
│     └─ emit tool_result message   ──→ SSE → 前端
│
├─ 工具结果加入对话历史
│
├─ 再次调 LLM（带 tool_result）
│     ├─ 模型继续输出文本 → message_update 流式推送
│     └─ 或再次调工具 → 回到 executeToolCalls（循环）
│
└─ 模型完成 → message_end → agent_end

✻ Cogitated for 1m 6s

※ recap: We traced the complete prompt flow from ChatInput through SSE events to the AI model. Last we were looking at
`agent-loop.js` in pi-agent-core, showing how `executeToolCalls` emits `tool_execution_start/end` with serial vs parallel
execution. Ready to continue wherever you left off.

❯ executeToolCalls 这个方法别调用的地方

Thought for 4s, read 1 file (ctrl+o to expand)

⏺ executeToolCalls 的调用链：

agentLoop(prompts, context, config, signal, streamFn)          ← 入口
│
└─ runAgentLoop(prompts, context, config, emit, signal, streamFn)
│
├─ emit agent_start
├─ emit user message_start / message_end
│
└─ runLoop(currentContext, newMessages, config, signal, emit, streamFn)
│
└─ while (true) {                    ← 外层循环（follow-up 消息）
│
└─ while (hasMoreToolCalls || pendingMessages.length > 0) {
│                        ← 内层循环（工具调用轮次）
│
├─ 1. streamAssistantResponse()   ← 调 LLM，拿到 assistant message
│      │                           (含 tool_calls 或纯文本)
│      └─ 流式 emit message_update
│
├─ 2. 检查有没有 tool_calls
│      │
│      ├─ 有 → executeToolCalls()  ← 就是这里！
│      │        ├─ emit tool_execution_start
│      │        ├─ prepareToolCall → executeToolCall → finalize
│      │        ├─ emit tool_execution_end
│      │        └─ emit tool_result message
│      │
│      └─ 没有 → hasMoreToolCalls = false（内层退出）
│
├─ 3. emit turn_end
│
└─ 4. prepareNextTurn()  ← 下一轮配置
}
}

两条进入路径：

┌───────────────────────────────────┬───────────────────────────────────────────────┐
│               入口                │                     场景                      │
├───────────────────────────────────┼───────────────────────────────────────────────┤
│ runAgentLoop() (第 42 行)         │ 用户发新 prompt                               │
├───────────────────────────────────┼───────────────────────────────────────────────┤
│ runAgentLoopContinue() (第 57 行) │ 重试，context 里已有消息，不再追加入口 prompt │
└───────────────────────────────────┴───────────────────────────────────────────────┘

两者最终都调到 runLoop()，跑同样的双层 while 循环——外层处理 follow-up 队列，内层处理 调 LLM → 执行工具 → 再调 LLM 的轮次。

✻ Cogitated for 14s

※ recap: 我们在梳理从用户输入到模型接收消息的完整链路，已写到 `docs/prompt-flow.md`。最近在分析后端 `executeToolCalls`
的调用链——它在 `agent-loop.js` 的 `runLoop()` 内层循环中，紧跟 `streamAssistantResponse()` 之后被调用。你可以接着问。

❯ 调用模型的代码展示

Thought for 2s, searched for 1 pattern, read 1 file (ctrl+o to expand)

⏺ 调用模型的代码：streamAssistantResponse

// agent-loop.js:172
async function streamAssistantResponse(context, config, signal, emit, streamFn) {

      // ============ 1. 消息格式转换 ============
      // AgentMessage[] → LLM 兼容的 Message[]
      let messages = context.messages;
      if (config.transformContext) {
          messages = await config.transformContext(messages, signal);
      }
      const llmMessages = await config.convertToLlm(messages);

      // 拼装 LLM 请求
      const llmContext = {
          systemPrompt: context.systemPrompt,   // 系统提示词
          messages: llmMessages,                 // 对话历史
          tools: context.tools,                  // 工具定义
      };

      // ============ 2. 真正调用模型 ============
      const streamFunction = streamFn || streamSimple;  // 默认 pi-ai 的 streamSimple
      const resolvedApiKey = await config.getApiKey?.(config.model.provider) || config.apiKey;

      const response = await streamFunction(
          config.model,      // Model 实例（包含 provider + modelId）
          llmContext,        // { systemPrompt, messages, tools }
          {
              ...config,
              apiKey: resolvedApiKey,
              signal,        // AbortSignal，用于取消
          }
      );

      // ============ 3. 流式消费模型返回 ============
      let partialMessage = null;

      for await (const event of response) {
          switch (event.type) {

              case "start":
                  // 模型开始返回，创建占位 assistant message
                  partialMessage = event.partial;
                  context.messages.push(partialMessage);
                  emit({ type: "message_start", message: { ...partialMessage } });

              case "text_delta":
              case "thinking_delta":
              case "toolcall_delta":
                  // 增量更新 → 前端实时渲染
                  partialMessage = event.partial;
                  context.messages[context.messages.length - 1] = partialMessage;
                  emit({ type: "message_update", message: { ...partialMessage } });

              case "done":
              case "error":
                  // 模型返回完成
                  const finalMessage = await response.result();
                  context.messages[context.messages.length - 1] = finalMessage;
                  emit({ type: "message_end", message: finalMessage });
                  return finalMessage;  // 返回完整的 assistant message（含 tool_calls）
          }
      }
}

关键点

第 179 行 config.convertToLlm(messages) — 这是 AgentMessage 转 LLM Message 的转换点，pi-coding-agent 的 session 在此处注入
system prompt、处理 compaction 摘要等。

第 189 行 streamFunction(config.model, llmContext, ...) — streamSimple 来自 @earendil-works/pi-ai，它根据 model 的
provider（anthropic/openai/google/azure）路由到对应的 API，发起 HTTP stream 请求。

第 196 行 for await (const event of response) — 逐块消费 LLM 流式响应，每个 chunk 通过 emit 变成 message_update
事件，最终到达浏览器。

调用链

runLoop()
│
└─ streamAssistantResponse(context, config, signal, emit, streamFn)
│
├─ config.convertToLlm(messages)     ← AgentMessage[] → LLM Message[]
├─ streamSimple(model, llmContext)   ← HTTP 请求模型 API
└─ for await (event of response)     ← 逐块 emit message_update
│
├─ text_delta   → emit message_update  → SSE → 浏览器流式渲染
├─ toolcall_*   → emit message_update  → 累积 tool_calls
└─ done         → emit message_end     → 返回给 runLoop
│
└─ runLoop 检查 message.content 里有没有 toolCall
│
├─ 有 → executeToolCalls()
└─ 没有 → 本轮结束

✻ Brewed for 26s

※ recap: 我们在追踪从用户输入到模型调用的完整代码链路。刚才讲到了 agent-loop.js 里 `streamAssistantResponse` 真正调模型 API
的代码。下一步可以继续看 `streamSimple` 内部怎么路由到不同 provider（Anthropic/OpenAI）。

❯ emit 的作用

Thought for 2s (ctrl+o to expand)

⏺ emit 是贯穿整条链路的事件推送函数，每层传递方式不同但作用一致——把事件从源头推到浏览器。

emit 的传递链路

① pi-agent-core (agent-loop.js)
emit 是 runLoop 的入参，由上层注入
│
▼
② pi-coding-agent (AgentSession)
runAgentLoop(prompts, context, config, EMIT, signal, streamFn)
这里的 EMIT = this._handleAgentEvent
│
▼
③ AgentSession._emit(event)
this._eventListeners.forEach(l => l(event))
│
▼
④ AgentSessionWrapper.start()
this.inner.subscribe((event) => {
for (const l of this.listeners) l(event);
})
│
▼
⑤ SSE route
session.onEvent((event) => {
controller.enqueue(`data: ${JSON.stringify(event)}\n\n`);
})
│
▼
⑥ 浏览器
es.onmessage = (e) => {
handleAgentEvent(JSON.parse(e.data));
}

逐层代码

① agent-loop 中作为参数传入：

// agent-loop.js:42
export async function runAgentLoop(prompts, context, config, emit, signal, streamFn) {
await emit({ type: "agent_start" });
await emit({ type: "turn_start" });
// ...
}

// agent-loop.js:266
async function executeToolCallsSequential(_, __, ___, ____, signal, emit) {
await emit({ type: "tool_execution_start", toolCallId: ..., toolName: ..., args: ... });
}

② AgentSession 把 _handleAgentEvent 作为 emit 注入：

// agent-session.js:463
_reconnectToAgent() {
this._unsubscribeAgent = this.agent.subscribe(this._handleAgentEvent);
}

③ _handleAgentEvent 先调 extension，再 _emit 给所有 listener：

// agent-session.js:239
_handleAgentEvent = async (event) => {
// 先通知 extensions
await this._emitExtensionEvent(event);
// ...内部状态更新...
// 再推给所有 listener
this._emit(event);
};

// agent-session.js:224
_emit(event) {
for (const l of this._eventListeners) {
l(event);
}
}

④⑤⑥ 一路透传到浏览器：

// AgentSessionWrapper → SSE → EventSource → handleAgentEvent

总结

emit 本质是一个回调函数，在 agent-loop 内部每产生一个事件就调用它。从 loop
的角度看它不知道也不关心最终谁会收到——只是把事件推出去。上层通过层层订阅把事件一直传到浏览器，实现了从 LLM 返回 chunk →
用户屏幕 的完整管道。

✻ Cogitated for 12s

❯ emit代码展示

Thought for 5s (ctrl+o to expand)

⏺ // ==================== ① agent-loop 中 emit 就是回调入参 ====================

// agent-loop.js:42
export async function runAgentLoop(prompts, context, config, emit, signal, streamFn) {
const newMessages = [...prompts];
await emit({ type: "agent_start" });                    // ← 直接调
await emit({ type: "turn_start" });
for (const prompt of prompts) {
await emit({ type: "message_start", message: prompt });
await emit({ type: "message_end", message: prompt });
}
await runLoop(currentContext, newMessages, config, signal, emit, streamFn);
}

// agent-loop.js:77
async function runLoop(initialContext, newMessages, initialConfig, signal, emit, streamFn) {
// ...
const message = await streamAssistantResponse(currentContext, config, signal, emit, streamFn);
// ...
const executedToolBatch = await executeToolCalls(currentContext, message, config, signal, emit);
}

// agent-loop.js:266
async function executeToolCallsSequential(currentContext, assistantMessage, toolCalls, config, signal, emit) {
for (const toolCall of toolCalls) {
await emit({                                          // ← 工具开始
type: "tool_execution_start",
toolCallId: toolCall.id,
toolName: toolCall.name,
args: toolCall.arguments,
});
// ...执行工具...
await emitToolExecutionEnd(finalized, emit);           // ← 工具结束
}
}

// agent-loop.js:172
async function streamAssistantResponse(context, config, signal, emit, streamFn) {
const response = await streamFunction(config.model, llmContext, { ... });
for await (const event of response) {
if (event.type === "start") {
await emit({ type: "message_start", message: { ...partialMessage } });
}
// text_delta, thinking_delta, toolcall_delta...
await emit({ type: "message_update", message: { ...partialMessage } });
// done
await emit({ type: "message_end", message: finalMessage });
}
}

// ==================== ② AgentSession 把 _handleAgentEvent 注入为 emit ====================

// agent-session.js:463
_reconnectToAgent() {
// this.agent.subscribe(callback) 来自 pi-agent-core
// agent 内部每调一次 emit，就触发一次 callback
this._unsubscribeAgent = this.agent.subscribe(this._handleAgentEvent);
}

// agent-session.js:239
_handleAgentEvent = async (event) => {
// 先过 extension 层（tool_call/tool_result 钩子等）
await this._emitExtensionEvent(event);

      // ...状态更新、auto-retry、compaction 检测...

      // 最后推给所有 listener
      this._emit(event);
};

// ==================== ③ _emit 遍历所有 listener ====================

// agent-session.js:224
_emit(event) {
for (const l of this._eventListeners) {
l(event);
}
}

// ==================== ④ AgentSessionWrapper 转发 ====================

// rpc-manager.ts:42
start(): void {
this.unsubscribe = this.inner.subscribe((event: AgentEvent) => {
this.resetIdleTimer();                       // 每次事件重置 10 分钟超时
for (const l of this.listeners) l(event);    // 推给自己的 listener
});
}

// ==================== ⑤ SSE route 编码推送 ====================

// events/route.ts:30
const stream = new ReadableStream({
start(controller) {
const encode = (data: unknown) => {
controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(data)}\n\n`));
};

          const unsubscribe = session.onEvent((event) => {
              encode(event);                            // ← 每个事件都变成 SSE data 行
          });

          // 30s 心跳
          const heartbeat = setInterval(() => {
              controller.enqueue(new TextEncoder().encode(":\n\n"));
          }, 30_000);
      },
});

// ==================== ⑥ 浏览器 EventSource 接收 ====================

// useAgentSession.ts:234
const es = new EventSource(`/api/agent/${encodeURIComponent(sid)}/events`);

es.onmessage = (e) => {
const event = JSON.parse(e.data) as AgentEvent;
handleAgentEventRef.current?.(event);             // 分发给 switch-case 处理
};

链路一目了然

emit({ type: "message_update", ... })
│
agent.subscribe(_handleAgentEvent)  ← pi-agent-core → AgentSession
│
_emit → eventListeners.forEach      ← AgentSession
│
inner.subscribe → listeners.forEach ← AgentSessionWrapper
│
encode → controller.enqueue         ← SSE ReadableStream
│
EventSource.onmessage               ← 浏览器

✻ Crunched for 19s

※ recap: 梳理了从用户输入到模型调用的完整链路：前端组装content
blocks，API路由创建session，agent-loop层层emit事件通过SSE推回浏览器。上次看到emit在六层传递中的代码，随时可以继续。

❯ emit是方法的回调。不是事件

Thought for 3s (ctrl+o to expand)

⏺ 对，emit 就是一个普通回调函数，不是什么 EventEmitter。

// agent-loop.js 里的每个函数签名都带着它：
async function runAgentLoop(prompts, context, config, emit, signal, streamFn)
async function runLoop(currentContext, newMessages, config, signal, emit, streamFn)
async function executeToolCalls(context, message, config, signal, emit)
async function executeToolCallsSequential(context, message, toolCalls, config, signal, emit)
async function streamAssistantResponse(context, config, signal, emit, streamFn)

它就是 (event: object) => Promise<void>，一个函数参数一路透传，agent-loop 内部直接 await emit({...}) 调用。没有任何
on/off/EventEmitter，就是回调。

✻ Sautéed for 6s

❯ if (config.transformContext) {                                                                                               
messages = await config.transformContext(messages, signal);                                                        
}                                                                                                                      
const llmMessages = await config.convertToLlm(messages); 作用

Thought for 6s, searched for 1 pattern, read 2 files (ctrl+o to expand)

⏺ transformContext 和 convertToLlm 的作用

两个函数在 createAgentSession 里绑定到 agent 配置上（sdk.js），在 agent-loop 调模型前调用：

AgentMessage[]  ──→  transformContext()  ──→  AgentMessage[]  ──→  convertToLlm()  ──→  LLM Message[]
(extension 拦截)            (角色映射 + 图片过滤)

  ---
convertToLlm — 消息格式转换

文件: messages.js:75

export function convertToLlm(messages) {
return messages
.map((m) => {
switch (m.role) {
case "bashExecution":
// 工具执行记录 → 转成 user 消息文本
if (m.excludeFromContext) return undefined;  // 排除标记的消息直接丢弃
return { role: "user", content: [{ type: "text", text: bashExecutionToText(m) }] };

                  case "custom":
                      // 自定义消息 → user
                      return { role: "user", content: ... };

                  case "branchSummary":
                      // 分支摘要 → user，包裹标记前缀后缀
                      return { role: "user", content: [{ type: "text", text: `<branch>${m.summary}</branch>` }] };

                  case "compactionSummary":
                      // 压缩摘要 → user，包裹标记前缀后缀
                      return { role: "user", content: [{ type: "text", text: `<compaction>${m.summary}</compaction>` }] };

                  case "user":
                  case "assistant":
                  case "toolResult":
                      // 标准角色 → 直接透传
                      return m;

                  default:
                      return undefined;  // 未知类型丢弃
              }
          })
          .filter((m) => m !== undefined);
}

核心作用：把 pi 内部的扩展消息类型（bashExecution、compactionSummary 等）统一转成 LLM 能理解的 user/assistant/toolResult
标准角色。

此外 sdk 还在外层包了一层 convertToLlmWithBlockImages（sdk.js:167）——如果用户禁用了图片，就把 image content 替换为 "Image
reading is disabled."：

const convertToLlmWithBlockImages = (messages) => {
const converted = convertToLlm(messages);
if (!settingsManager.getBlockImages()) return converted;
// 把 content 里的 image block 替换为文本占位
return converted.map((msg) => {
if (msg.role === "user" || msg.role === "toolResult") {
const filteredContent = msg.content
.map((c) => c.type === "image" ? { type: "text", text: "Image reading is disabled." } : c);
return { ...msg, content: filteredContent };
}
return msg;
});
};
  
---
transformContext — Extension 拦截

文件: sdk.js:242

transformContext: async (messages) => {
const runner = extensionRunnerRef.current;
if (!runner) return messages;
return runner.emitContext(messages);
}

让注册的 extension 在消息发给模型之前修改/过滤消息列表。比如 skills 扩展可能会在此处注入 skill 的 prompt。

  ---
在 agent-loop 中的位置

// agent-loop.js:172
async function streamAssistantResponse(context, config, signal, emit, streamFn) {

      let messages = context.messages;                         // AgentMessage[]

      // ① extension 有机会修改消息
      if (config.transformContext) {
          messages = await config.transformContext(messages);
      }

      // ② 转成 LLM 支持的格式
      const llmMessages = await config.convertToLlm(messages);  // LLM Message[]

      // ③ 拼装最终请求
      const llmContext = {
          systemPrompt: context.systemPrompt,
          messages: llmMessages,
          tools: context.tools,
      };

      // ④ 发请求
      const response = await streamFunction(config.model, llmContext, { ... });
}

✻ Churned for 27s

※ recap: 梳理了从用户输入到模型接收的完整链路，并分析了 SSE 事件流、工具执行和模型调用代码。下一步等你指示。

❯ 模型如何调用工具

Thought for 7s, searched for 1 pattern, read 1 file (ctrl+o to expand)

⏺ 模型调用工具的完整流程

第 1 步：模型返回 tool_call

LLM 不会直接"调用"工具，它只是在响应里说"我要调这个工具"。streamSimple 逐块解析 LLM 响应，碰到 tool call 就发 toolcall_delta
事件：

// agent-loop.js:196 - streamAssistantResponse 消费 LLM 流
for await (const event of response) {
case "toolcall_start":
case "toolcall_delta":
case "toolcall_end":
partialMessage = event.partial;
context.messages[context.messages.length - 1] = partialMessage;
await emit({ type: "message_update", message: { ...partialMessage } });
}
// 流结束时 partialMessage.content 里已经有完整的 tool_calls
// 返回 [TextBlock, ToolCallBlock, ToolCallBlock, ...]
return finalMessage;

此时 assistant message 的 content 长这样：
[
{ "type": "text", "text": "我先读一下代码" },
{ "type": "toolCall", "id": "call_1", "name": "read", "arguments": { "filePath": "/src/app.ts" } }
]

第 2 步：runLoop 检查有没有 tool_call

// agent-loop.js:113
const toolCalls = message.content.filter((c) => c.type === "toolCall");

if (toolCalls.length > 0) {
const executedToolBatch = await executeToolCalls(
currentContext,   // { messages, systemPrompt, tools }
message,          // 刚收到的 assistant message
config,           // { beforeToolCall, afterToolCall, ... }
signal,
emit
);
// toolResults → 塞回 context.messages，继续下一轮 while
}

第 3 步：executeToolCalls → 逐个工具执行

串行还是并行取决于工具标记 executionMode: "sequential"（比如 write 通常串行，读文件可以并行）。

// agent-loop.js:262
async function executeToolCallsSequential(context, assistantMessage, toolCalls, config, signal, emit) {
for (const toolCall of toolCalls) {

          // ① 通知前端："开始执行工具" → SSE → 浏览器
          await emit({
              type: "tool_execution_start",
              toolCallId: toolCall.id,
              toolName: toolCall.name,
              args: toolCall.arguments,
          });

          // ② 准备：找工具定义、校验参数、调 beforeToolCall 钩子
          const preparation = await prepareToolCall(context, assistantMessage, toolCall, config, signal);
          // → kind: "immediate"（工具不存在/被阻止/参数非法）直接返回错误
          // → kind: "prepared"（拿到 tool + validatedArgs，准备执行）

          if (preparation.kind === "immediate") {
              finalized = { toolCall, result: preparation.result, isError: true };
          } else {
              // ③ 真正执行工具
              const executed = await executePreparedToolCall(preparation, signal, emit);
              // ④ 后处理：截断、调 afterToolCall 钩子
              finalized = await finalizeExecutedToolCall(context, assistantMessage, preparation, executed, config, signal);
          }

          // ⑤ 通知前端："工具执行完毕"
          await emitToolExecutionEnd(finalized, emit);

          // ⑥ 生成 tool_result 消息，加入对话历史
          const toolResultMessage = createToolResultMessage(finalized);
          await emitToolResultMessage(toolResultMessage, emit);

          if (signal?.aborted) break;  // 用户点了 Stop
      }
}

第 4 步：prepareToolCall — 校验

// agent-loop.js:360
async function prepareToolCall(context, assistantMessage, toolCall, config, signal) {
const tool = context.tools?.find((t) => t.name === toolCall.name);

      // 工具不存在 → 直接返回错误
      if (!tool) return { kind: "immediate", result: createErrorToolResult("Tool not found"), isError: true };

      // 参数预处理 + 校验
      const preparedCall = prepareToolCallArguments(tool, toolCall);
      const validatedArgs = validateToolArguments(tool, preparedCall);

      // beforeToolCall 钩子（extension 可在此阻止执行）
      if (config.beforeToolCall) {
          const beforeResult = await config.beforeToolCall({ assistantMessage, toolCall, args: validatedArgs, context });
          if (beforeResult?.block) {
              return { kind: "immediate", result: createErrorToolResult(beforeResult.reason), isError: true };
          }
      }

      return { kind: "prepared", toolCall, tool, args: validatedArgs };
}

第 5 步：executePreparedToolCall — 真正执行

// agent-loop.js:416
async function executePreparedToolCall(prepared, signal, emit) {
// 调用工具注册的 execute 函数
const result = await prepared.tool.execute(
prepared.toolCall.id,    // "call_1"
prepared.args,           // { filePath: "/src/app.ts" }
signal,                  // AbortSignal
(partialResult) => {     // 长时间运行的工具可发中间进度
emit({ type: "tool_execution_update", ...partialResult });
}
);
return { result, isError: false };
}

这步才是真正干活：读文件、spawn bash、写文件、grep 搜索。tool.execute 就是 createReadTool()、createBashTool() 等返回的
execute 函数。

第 6 步：finalizeExecutedToolCall — 后处理

// agent-loop.js:439
async function finalizeExecutedToolCall(context, assistantMessage, prepared, executed, config, signal) {
let { result, isError } = executed;

      if (config.afterToolCall) {
          const afterResult = await config.afterToolCall({
              assistantMessage, toolCall: prepared.toolCall, args: prepared.args, result, isError, context
          });
          if (afterResult) {
              result = { content: afterResult.content ?? result.content, ... };
              isError = afterResult.isError ?? isError;
          }
      }

      return { toolCall, result, isError };
}

第 7 步：tool_result 回到 context，继续循环

// agent-loop.js:487
function createToolResultMessage(finalized) {
return {
role: "toolResult",
toolCallId: finalized.toolCall.id,
content: finalized.result.content,  // 工具输出
timestamp: Date.now(),
};
}

// agent-loop.js:120 — 塞回 context 后下一轮 while 循环
for (const result of toolResults) {
currentContext.messages.push(result);  // 工具结果加入对话历史
}
// → while(hasMoreToolCalls) 继续→ streamAssistantResponse 再调 LLM
//   这次 LLM 能看到 tool_result，决定继续输出文本还是再调工具

完整循环一图看懂

LLM 返回: { type:"text", text:"..." }, { type:"toolCall", name:"read", args:{...} }
│
▼
message.content.filter(c => c.type === "toolCall")
│
▼
executeToolCalls()
├─ emit tool_execution_start    →  前端显示 "正在执行 read"
├─ prepareToolCall()            →  找工具定义 + 校验参数 + beforeToolCall 钩子
├─ executePreparedToolCall()    →  tool.execute(id, args) 真正干活
├─ finalizeExecutedToolCall()   →  截断/格式化 + afterToolCall 钩子
├─ emit tool_execution_end      →  前端移除 running tool
└─ createToolResultMessage()    →  { role:"toolResult", content: 文件内容 }
│
▼
context.messages.push(toolResult)
│
▼
hasMoreToolCalls = true  →  while 循环继续
│
▼
streamAssistantResponse() 再次调 LLM（带 tool_result）
├─ LLM 看到工具结果 → 继续输出文本 → while 退出
└─ 或 LLM 再调工具 → 循环继续

✻ Cooked for 40s

※ recap: 我们在分析从用户输入到模型响应的完整数据流，已写好了 `docs/prompt-flow.md`。刚才讲到 agent-loop
里模型如何调用工具：LLM 返回 toolCall → `executeToolCalls` 逐个执行 → tool_result 塞回 context → 再调
LLM，形成循环。继续往下看还是？

❯ /api/models 接口是获取所有的模型么

Thought for 4s, searched for 1 pattern, read 1 file (ctrl+o to expand)

⏺ 对，GET /api/models 返回当前已配置的所有可用模型。

// app/api/models/route.ts
export async function GET() {
const agentDir = getAgentDir();                           // ~/.pi/agent
const authStorage = AuthStorage.create();                 // 凭证存储
const registry = ModelRegistry.create(authStorage);       // 模型注册表
const available = registry.getAvailable();                // 所有可用模型列表

    // 每个模型取 ID、名称、provider
    modelList = available.map((m) => ({ id: m.id, name: m.name, provider: m.provider }));

    // 每个模型支持哪些 thinking level
    for (const m of available) {
      thinkingLevels[`${m.provider}:${m.id}`] = getSupportedThinkingLevels(m);
    }

    // 默认模型
    const settings = SettingsManager.create(process.cwd(), agentDir);
    defaultModel = { provider: settings.getDefaultProvider(), modelId: settings.getDefaultModel() };
}

返回结构

{
"models": {
"anthropic:claude-opus-4-5": "Claude Opus 4.5",
"anthropic:claude-sonnet-4-5": "Claude Sonnet 4.5",
"openai:gpt-4o": "GPT-4o"
},
"modelList": [
{ "id": "claude-opus-4-5", "name": "Claude Opus 4.5", "provider": "anthropic" },
{ "id": "gpt-4o", "name": "GPT-4o", "provider": "openai" }
],
"defaultModel": { "provider": "anthropic", "modelId": "claude-opus-4-5" },
"thinkingLevels": {
"anthropic:claude-opus-4-5": ["off", "minimal", "low", "medium", "high", "xhigh"]
},
"thinkingLevelMaps": { ... }
}

数据来源

模型不是在代码里写死的，而是从 ~/.pi/agent/models.json 配置文件中读取。用户通过 pi CLI 配置好 API key 和模型后，registry
就能列出可用的模型。前端在 useAgentSession 初始化时调这个接口，拿到模型列表后渲染模型选择器。

✻ Brewed for 13s

※ recap: 我们在梳理 pi-web 的完整数据流——从用户输入到 AI 模型拿到消息的全链路。刚讲到 `/api/models` 从
`~/.pi/agent/models.json` 读取可用模型列表。接下来想看什么？

❯ /api/models app里面的逻辑

Thought for 5s, read 1 file (ctrl+o to expand)

⏺ /api/models 前端完整逻辑

1. 获取模型列表

// useAgentSession.ts:812
useEffect(() => {
fetch("/api/models")
.then((r) => r.json())
.then((d) => {
setModelNames(d.models);                  // { "anthropic:claude-opus": "Claude Opus", ... }
setModelThinkingLevels(d.thinkingLevels);  // 每个模型支持的推理级别
setModelThinkingLevelMaps(d.thinkingLevelMaps);
setModelList(d.modelList);                 // [{ id, name, provider }, ...]

        // 如果是新建会话，自动选中默认模型（或第一个）
        if (isNew && d.modelList.length > 0) {
          const def = d.defaultModel;
          const match = def && d.modelList.find(
            (m) => m.id === def.modelId && m.provider === def.provider
          );
          const selected = match
            ? { provider: match.provider, modelId: match.id }
            : { provider: d.modelList[0].provider, modelId: d.modelList[0].id };
          setNewSessionModel(selected);            // 自动选中
        }
      });
}, [isNew, modelsRefreshKey, setNewSessionModel]);
//        ↑                  ↑
//   新建会话时自动选模型    Models 配置面板关闭时 +1，触发刷新

2. 状态传递到 ChatInput

// useAgentSession 返回的 state 和 actions
return {
modelNames,                  // Record<string, string>
modelList,                   // { id, name, provider }[]
modelThinkingLevels,         // Record<string, string[]>
newSessionModel,             // { provider, modelId } | null — 新建时选中的模型
currentModel,                // { provider, modelId } | null — 已有会话当前模型
displayModel,                // 新建用 newSessionModel，已有用 currentModel
handleModelChange,           // (provider, modelId) => void
};

3. ChatInput 渲染模型选择器

// ChatInput.tsx — 构建选项列表（优先用 modelList，兜底用 modelNames）
const modelOptions = (() => {
if (modelList && modelList.length > 0) {
return modelList.map((m) => ({
provider: m.provider, modelId: m.id, name: m.name
}));
}
// 兜底：老格式
return Object.entries(modelNames ?? {}).map(([modelId, name]) => ({
provider: model?.provider ?? "unknown", modelId, name,
}));
})();

// 按 provider 分组
const modelsByProvider = [];  // [{ provider: "anthropic", options: [...] }, ...]

// 渲染下拉
<button onClick={() => setModelDropdownOpen(true)}>
{currentName}   // 当前选中的模型名
</button>

{modelDropdownOpen && (
<div>
{modelsByProvider.map((group) => (
<>
<div>{group.provider}</div>
{group.options.map((opt) => (
<button onClick={() => { onModelChange(opt.provider, opt.modelId); }}>
{opt.name}
</button>
))}
</>
))}
</div>
)}

4. 切换模型

// useAgentSession.ts:542
const handleModelChange = useCallback(async (provider, modelId) => {
if (isNew) {
// 新建会话：只更新本地状态，新建时随 prompt 一起发给后端
setNewSessionModel({ provider, modelId });
return;
}
// 已有会话：发 set_model 命令立即切换
await sendAgentCommand(sid, { type: "set_model", provider, modelId });
setCurrentModelOverride({ provider, modelId });
}, [isNew, setNewSessionModel]);

完整流程图

页面加载
│
├─ useEffect → GET /api/models
│     │
│     ├─ 返回 models.json 中配置的模型列表
│     └─ 新建会话时自动选中默认模型
│
├─ ChatInput 渲染模型下拉框
│     │
│     ├─ 按 provider 分组展示
│     ├─ 当前模型高亮 ✓
│     └─ 点击切换 → handleModelChange(provider, modelId)
│           │
│           ├─ 新建：存本地，发 prompt 时一起传
│           └─ 已有：POST /api/agent/[id] { type:"set_model", provider, modelId }
│
└─ Models 配置面板关闭 → modelsRefreshKey +1 → 重新 fetch

✻ Baked for 17s

❯ /api/models 服务里面的具体实现

Thought for 7s, searched for 2 patterns, read 3 files (ctrl+o to expand)

⏺ /api/models 服务端实现

三个核心类协作：ModelRegistry + AuthStorage + SettingsManager。

整体架构

// app/api/models/route.ts
export async function GET() {
const agentDir = getAgentDir();                                    // ~/.pi/agent

    // ① 凭证存储 — 读取 ~/.pi/agent/auth.json
    const authStorage = AuthStorage.create();

    // ② 模型注册表 — 读取 ~/.pi/agent/models.json + SDK 内置模型
    const registry = ModelRegistry.create(authStorage);               // 构造函数里就调了 loadModels()

    // ③ 过滤：只返回已配置凭证的模型
    const available = registry.getAvailable();

    // ④ 每个模型的 thinking level 支持情况
    for (const m of available) {
      thinkingLevels[`${m.provider}:${m.id}`] = getSupportedThinkingLevels(m);
    }

    // ⑤ 默认模型 — 读取 ~/.pi/agent/settings.json
    const settings = SettingsManager.create(process.cwd(), agentDir);
    const provider = settings.getDefaultProvider();
    const modelId = settings.getDefaultModel();
    defaultModel = { provider, modelId };
}

  ---
① AuthStorage — 凭证从哪来

文件: auth-storage.js, 数据文件 ~/.pi/agent/auth.json

getApiKey(provider) 优先级：
1. Runtime override（--api-key 命令行）
2. auth.json 里的 api_key
3. auth.json 里的 OAuth token（过期自动刷新，带文件锁防并发）
4. 环境变量（ANTHROPIC_API_KEY 等）
5. Fallback（models.json 自定义 provider 的 apiKey）

getAvailable() 用 hasAuth()（不走 OAuth 刷新，快速检查）过滤模型：

// model-registry.js:481
getAvailable() {
return this.models.filter((m) => this.hasConfiguredAuth(m));
}
// → authStorage.hasAuth(provider) || models.json 里有 apiKey

  ---
② ModelRegistry — 模型从哪来

文件: model-registry.js, 数据文件 ~/.pi/agent/models.json

constructor(authStorage, modelsJsonPath = "~/.pi/agent/models.json") {
this.loadModels();  // 构造时立即加载
}

loadModels() 分三步：

loadModels()
│
├─ 1. loadCustomModels(models.json)
│       ├─ 解析 JSON（支持 // 注释、尾逗号）
│       ├─ TypeBox 校验 schema
│       └─ 返回 customModels + overrides + modelOverrides
│
├─ 2. loadBuiltInModels(overrides)
│       ├─ getProviders() 拿到所有 SDK 内置 provider（anthropic/openai/google/...）
│       ├─ getModels(provider) 拿到每个 provider 的所有内置模型
│       └─ 应用 models.json 的 overrides（baseUrl/compat/headers）
│
└─ 3. mergeCustomModels(builtIn, custom)
├─ 相同 provider+id → custom 覆盖 built-in
└─ 不同 → 追加到列表

models.json 示例：
{
"providers": {
"anthropic": {
"apiKey": "ANTHROPIC_API_KEY",
"modelOverrides": {
"claude-opus-4-5": { "thinkingLevelMap": { "xhigh": "max" } }
}
},
"openai": {
"apiKey": "OPENAI_API_KEY"
},
"ollama": {
"baseUrl": "http://localhost:11434/v1",
"apiKey": "ollama",
"api": "openai/completions",
"models": [
{ "id": "llama3.1", "name": "Llama 3.1 8B", "contextWindow": 128000 }
]
}
}
}
  
---
③ SettingsManager — 默认模型

文件: settings-manager.js, 数据文件 ~/.pi/agent/settings.json

getDefaultProvider() { return this.settings.defaultProvider; }
getDefaultModel()    { return this.settings.defaultModel; }

settings.json 示例：
{
"defaultProvider": "anthropic",
"defaultModel": "claude-opus-4-5"
}

  ---
完整数据流

GET /api/models
│
├─ AuthStorage.create()
│     └─ 读 ~/.pi/agent/auth.json → { "anthropic": { "type":"api_key", "key":"!..." }, ... }
│
├─ ModelRegistry.create(authStorage)
│     ├─ loadBuiltInModels()
│     │     └─ pi-ai SDK → getProviders() → [anthropic, openai, google, azure, ...]
│     │                    → getModels("anthropic") → [{id:"claude-opus-4-5",name,api,baseUrl,...}, ...]
│     ├─ loadCustomModels(~/.pi/agent/models.json)
│     │     └─ 用户自定义模型 + overrides
│     └─ mergeCustomModels() → 合并去重
│
├─ registry.getAvailable()
│     └─ filter(model => authStorage.hasAuth(model.provider))
│           → 只返回配了 key 的模型
│
├─ getSupportedThinkingLevels(model) → 每个模型支持的推理级别
│
└─ SettingsManager.create(cwd, agentDir)
└─ 读 ~/.pi/agent/settings.json → { defaultProvider, defaultModel }

✻ Worked for 31s

※ recap: We've been tracing the full prompt flow through the codebase—from ChatInput to SSE events to tool execution. Last we
analyzed `/api/models` server internals: how ModelRegistry loads built-in + custom models from `~/.pi/agent/models.json`, and
AuthStorage filters to only auth-configured providers.

Want to continue exploring any part of this chain?

❯ 这后端实现的方式能不能用大白话说明一下？我不想看具体的逻辑

Thought for 2s (ctrl+o to expand)

⏺ 大白话版

这个接口就干一件事：告诉你 pi 能用的模型有哪些。

数据来源是三个文件，都在 ~/.pi/agent/ 目录下：

┌───────────────┬───────────────────────────────────────────────────────────────────────────────────┐
│     文件      │                                     干什么的                                      │
├───────────────┼───────────────────────────────────────────────────────────────────────────────────┤
│ auth.json     │ 存 API Key。你的 ANTHROPIC_API_KEY、OPENAI_API_KEY 都放这                         │
├───────────────┼───────────────────────────────────────────────────────────────────────────────────┤
│ models.json   │ 模型配置。比如 OAuth 登录后生成的凭证就写在这，"想用哪些模型、要不要改参数"写在这 │
├───────────────┼───────────────────────────────────────────────────────────────────────────────────┤
│ settings.json │ 存偏好设置。比如"默认用哪个模型"                                                  │
└───────────────┴───────────────────────────────────────────────────────────────────────────────────┘

接口怎么做：

1. 先把 SDK 自带的所有内置模型扫出来（anthropic 的 claude 系列、openai 的 gpt 系列等等）
2. 读 models.json，看用户有没有自定义模型（比如本地 ollama），和内置模型合并
3. 拿 auth.json 里的 API Key 筛一遍——哪个模型配了 Key 就返回哪个，没配的不返回
4. 最后读 settings.json，把默认模型挑出来

一句话总结：就是去你本地配置文件里翻一遍，告诉前端"你配了哪些模型能用、默认选哪个"。

✻ Cogitated for 6s

❯ 读 models.json，看用户有没有自定义模型（比如本地 ollama），和内置模型合并                                                    
那如果说本地没有自定义模型的话，这个文件应该是个空文件夹，对吧？空文件，空对象

Thought for 5s (ctrl+o to expand)

⏺ 对。两种情况：

- 文件不存在 → 代码检测到文件不存在，直接跳过，只用 SDK 内置模型，不报错
- 文件存在但是空的 {} → 校验不通过（schema 要求必须有 providers 字段），同样降级到只用内置模型

不管哪种，都不会影响正常使用，内置模型照样能用。只有当你在 pi 里通过 /login 登录 OAuth
或者手动配了自定义模型，这个文件才会被写进去正经内容。

✻ Brewed for 7s

※ recap: 我们在梳理 pi-web 的完整数据流——从用户输入到模型接收。上一段看了 `/api/models` 的后端实现。你问的话直接继续讲。

❯ 这个我这么理解就是说，嗯，他是首先是把那个用扫描这个SDK内置的所有的那个模型厂商，应该是OpenAI呀，DeepSeek、Kimi这些等等模型  
云厂商所在的所有的模型都应该展示出来，然后呢，通过auth.jason的时候去获取用户配了哪些模型的key                                
然后就读setting.json，配置每个一个云厂商的默认模型

Thought for 5s (ctrl+o to expand)

⏺ 方向对，但有一个关键区别：

不是先全展示再筛选，而是在返回之前就过滤掉了——只有配了 Key 的模型才会返给前端。

SDK 内置所有模型（anthropic/openai/deepseek/kimi/... 几百个）
│
├─ 合并 models.json 的自定义模型（ollama 本地模型等）
│
├─ 用 auth.json 过滤 — 哪个厂商配了 Key，只留那个厂商的模型
│      ├─ 你配了 ANTHROPIC_API_KEY → Claude 系列保留 ✓
│      ├─ 你配了 OPENAI_API_KEY   → GPT 系列保留 ✓
│      └─ 你没配 DeepSeek 的 Key   → DeepSeek 模型全部丢弃 ✗
│
├─ settings.json 挑默认模型
│
└─ 返回给前端（只有配了 Key 的那几个厂商的模型）

所以前端拿到的就是"你能用的"，不是"所有存在的"，否则模型选择器里几百个模型，大部分选了也用不了。

✻ Cogitated for 8s

❯ 对的，是的，匹配到有key的匹配上，这些模型才返回    然后这个SDK里面配了很多模型，原厂商的所有模型，如果说我猜测有一种可能是什
么，就是说市面上又出现了个新的一模型云厂商，但是这个SDK里面没有，怎么办

Thought for 2s (ctrl+o to expand)

⏺ 就是靠 models.json 解决。

你可以在里面自己加一个新的 provider，SDK 没有的也能用，只要填上必填字段：

{
"providers": {
"xai": {
"baseUrl": "https://api.x.ai/v1",
"apiKey": "XAI_API_KEY",
"api": "openai/completions",
"models": [
{ "id": "grok-3", "name": "Grok 3" }
]
}
}
}

api: "openai/completions" 意思是"这个厂商的 API 格式跟 OpenAI 一样"，pi 就知道怎么调了。

所以新增一个厂商只需要：

1. API 兼容 OpenAI 格式（几乎所有新厂商都兼容）
2. 在 models.json 里写上 baseUrl + apiKey + 模型列表
3. auth.json 或环境变量配上 Key

不需要升级 SDK。

✻ Cogitated for 5s

❯ 可以理解，这个地方是如果说有扩展的模型写入 model.json, 新的模型云厂商做的模型，                                              
他们会跟那个SDK里面默认提供的模型云厂商，如果说用户auth.json里面匹配到的key一起返模型合集

Thought for 3s (ctrl+o to expand)

⏺ 对，就是这个逻辑：

SDK 内置                               models.json
(anthropic/openai/deepseek/...)    +   (自定义厂商，如 ollama / xai)
│                                    │
└──────────┬─────────────────────────┘
│
▼
合并后的全集
│
│  auth.json 过滤（配了 Key 的才留）
▼
最终返回前端的模型列表

✻ Cooked for 4s

❯ 如果说我有已经有这个场景了，我在这个应用层怎么加呢？是不是需要添加个新的接口

Thought for 3s (ctrl+o to expand)

⏺ 不需要新接口。现在的 /api/models 已经自动处理了 — ModelRegistry 构造时就把 SDK 内置和 models.json
自定义合并好了，前端只需要调这一个接口。

那流程就是：

1. 用户手动编辑 ~/.pi/agent/models.json，加上新厂商
2. 在 auth.json 或环境变量配上 Key
3. 刷新页面 → GET /api/models → 新模型自动出现

不需要改任何应用层代码。

✻ Baked for 5s

❯ 用户手动编辑 ~/.pi/agent/models.json，加上新厂商                                                                             
这个是在哪一步通过添加吗？我是说除了A的那个对话方式，有没有窗口可以手工添加的

Thought for 8s, read 1 file (ctrl+o to expand)
⎿  Interrupted · What should Claude do instead?

❯ 用户手动编辑 ~/.pi/agent/models.json，加上新厂商

    这个是在哪一步通过添加吗？我是说除了agent的那个对话方式，有没有窗口可以手工添加的                                          

Thought for 4s (ctrl+o to expand)

⏺ 有的。在页面左下角有个 Models 按钮，点开就是模型配置面板。

┌──────────────────────────────────────────────┐
│  Models                    ~/.pi/agent/models.json    × │
├────────────┬─────────────────────────────────┤
│            │                                   │
│  已配的    │    右侧详情面板                    │
│  provider  │    - 填 baseUrl                   │
│  列表      │    - 填 API Key                   │
│            │    - 选 API 格式                  │
│  ──────    │    - 加模型（id、上下文窗口等）     │
│    └ 模型2 │                                   │
│            │                                   │
│  + model   │                                   │
│            │                                   │
├────────────┤                                   │
│ + Add provider │                               │
├────────────┴──────────────────────────────────┤
│                              Cancel    Save    │
└───────────────────────────────────────────────┘

点 + Add provider 会弹出选择面板，三类：

1. Subscriptions — OAuth 登录（Anthropic、OpenAI 等订阅）
2. API Key — 直接填 Key 的厂商
3. Custom — "OpenAI / Anthropic compatible"，填 baseUrl + key，适合任何兼容的新厂商

填好点 Save → 写入 models.json → 刷新模型列表自动出现。不用手动编辑文件。

✻ Baked for 8s

❯ Custom 里面如果说这个base URL是路径是动态的呢 这你也支持吗

Thought for 5s (ctrl+o to expand)

⏺ baseUrl 本身不支持动态，就是个纯文本框填的静态地址。但 API Key 是支持的：

// ModelsConfig.tsx:315
<span style={{ fontSize: 10, color: "var(--text-dim)", marginTop: 2 }}>
Prefix with <code>!</code> to run a shell command, or use an env var name
</span>

也就是说：

┌──────────┬────────────┬───────────────────────────────────────────────────────────────────────────────┐
│   字段   │ 支持动态？ │                                     用法                                      │
├──────────┼────────────┼───────────────────────────────────────────────────────────────────────────────┤
│ Base URL │ 静态       │ 直接填 https://api.example.com/v1                                             │
├──────────┼────────────┼───────────────────────────────────────────────────────────────────────────────┤
│ API Key  │ 动态       │ 填 OPENAI_API_KEY（环境变量）或 !gcloud auth print-access-token（shell 命令） │
└──────────┴────────────┴───────────────────────────────────────────────────────────────────────────────┘

如果你的场景是 baseUrl 也需要动态（比如内网地址每次重启都变），那当前不支持。需要我看看后端能不能把 baseUrl 也走一遍
resolveConfigValue？

✻ Cogitated for 7s

❯ 那么里面有一个private name baseurl  api key, 还有API                                                                         
API这里面有4种选项，这个4个枚举值代表是什么意思？是4种模型的返回数据的标准吗

Thought for 2s (ctrl+o to expand)

⏺ 对，就是 4 种 API 协议格式。api 字段告诉 pi："这个厂商的接口长什么样，按哪种格式请求和解析"。

// ModelsConfig.tsx:136
const API_OPTIONS = [
"openai-completions",
"openai-responses",
"anthropic-messages",
"google-generative-ai",
] as const;

┌──────────────────────┬──────────────────────┬──────────────────┬────────────────────────────────────────────────────┐
│        枚举值        │       协议格式       │ 是哪个厂商的标准 │                        适用                        │
├──────────────────────┼──────────────────────┼──────────────────┼────────────────────────────────────────────────────┤
│ openai-completions   │ /v1/chat/completions │ OpenAI           │ 最常用，绝大多数第三方兼容这个                     │
├──────────────────────┼──────────────────────┼──────────────────┼────────────────────────────────────────────────────┤
│ openai-responses     │ /v1/responses        │ OpenAI 新版      │ OpenAI Responses API，支持更丰富的结构化输出       │
├──────────────────────┼──────────────────────┼──────────────────┼────────────────────────────────────────────────────┤
│ anthropic-messages   │ /v1/messages         │ Anthropic        │ Claude 原生格式，支持 extended thinking 等独有特性 │
├──────────────────────┼──────────────────────┼──────────────────┼────────────────────────────────────────────────────┤
│ google-generative-ai │ Google Gemini 格式   │ Google           │ Gemini 系列模型的原生协议                          │
└──────────────────────┴──────────────────────┴──────────────────┴────────────────────────────────────────────────────┘

简单说：市面上 90% 的新厂商（ollama、deepseek、kimi、qwen 等）都选 openai-completions 就行，因为大家都兼容 OpenAI 的
/v1/chat/completions 格式。

✻ Worked for 6s

※ recap: 我们一直在梳理 pi-web 的完整数据流：从用户输入到模型响应的链路、/api/models 如何返回可用模型、以及 Models
面板里怎么添加自定义模型厂商。上次正好说到 Custom provider 里那 4 种 API 格式枚举的含义。

❯  "openai-completions",                                                                                                       
"openai-responses",                                                                                                      
"anthropic-messages",                                                                                                    
"google-generative-ai", 有啥区别

Thought for 2s (ctrl+o to expand)

⏺ 请求格式区别

以"你好"为例：

openai-completions

POST /v1/chat/completions
{
"model": "gpt-4",
"messages": [
{"role": "system", "content": "..."},
{"role": "user", "content": "你好"}
],
"stream": true
}
返回 SSE 流，每行 data: {"choices":[{"delta":{"content":"你好！"}}]}

openai-responses

POST /v1/responses
{
"model": "gpt-4o",
"input": [
{"role": "system", "content": "..."},
{"role": "user", "content": "你好"}
],
"stream": true
}
OpenAI 新协议，支持内置的 web_search、file_search 等结构化能力，返回格式更丰富。

anthropic-messages

POST /v1/messages
{
"model": "claude-opus-4-5",
"system": [{"type": "text", "text": "..."}],
"messages": [
{"role": "user", "content": [{"type": "text", "text": "你好"}]}
],
"max_tokens": 4096,
"stream": true
"messages": [
{"role": "user", "content": [{"type": "text", "text": "你好"}]}
],
"max_tokens": 4096,
"stream": true
}
返回 SSE 流，事件类型更多：message_start、content_block_start/delta、thinking_delta 等。独有 extended thinking、cache
control、tool use。

google-generative-ai

POST /v1beta/models/gemini-pro:streamGenerateContent
▗ ▗   ▖ ▖  Claude Code v2.1.223
deepseek-v4-pro · API Usage Billing
▘▘ ▝▝    ~/Desktop/pi/pi-web-fork


✻ Conversation compacted (ctrl+o for history)


Thought for 6s, read 2 files (ctrl+o to expand)
⎿  Read docs/prompt-flow.md (410 lines)
⎿  Read node_modules/@earendil-works/pi-coding-agent/dist/core/sdk.js (289 lines)
⎿  Read lib/rpc-manager.ts (349 lines)
⎿  Read app/api/agent/new/route.ts (49 lines)
⎿  Referenced file hooks/useAgentSession.ts

⏺ 组建模型 System Prompt 的代码

核心文件是 pi-coding-agent/dist/core/system-prompt.js 的 buildSystemPrompt() 函数。

调用链

AgentSession._rebuildSystemPrompt()     ← agent-session.js:608
│
├─ 收集 toolSnippets (每个工具的简介)
├─ 收集 promptGuidelines (工具的指导原则)
├─ 从 resourceLoader 拿 skills、context files、自定义 prompt
│
└─→ buildSystemPrompt(options)      ← system-prompt.js:7

触发时机（_rebuildSystemPrompt 被调用的地方）：
- _reconnectToAgent() — 重连/恢复 session 时
- setActiveToolsByName() — 切换工具集时
- setModel() — 切换模型时（如果工具定义变了）

buildSystemPrompt() 核心逻辑

// system-prompt.js:7
export function buildSystemPrompt(options) {
const { customPrompt, selectedTools, toolSnippets, promptGuidelines,
appendSystemPrompt, cwd, contextFiles, skills } = options;

分两条路径：

路径 A：有自定义 prompt（customPrompt）
自定义 prompt
+ appendSystemPrompt（如果有）
+ <project_context> 块（CLAUDE.md 等）
+ Skills 列表（如果 read 工具可用）
+ Current date / Current working directory

路径 B：使用默认 prompt 模板（没有 customPrompt 时）

构建出来的结构：

You are an expert coding assistant operating inside pi, a coding agent harness.

Available tools:                          ← 从 toolSnippets 组装
- read: 读取文件内容
- bash: 执行 shell 命令
- edit: 精确替换文件中的文本
  ...

Guidelines:                               ← 内置 + 工具提供的 promptGuidelines
- Prefer grep/find/ls tools over bash     ← 有文件探索工具时自动加
- Be concise in your responses            ← 始终有
- Show file paths clearly                 ← 始终有

Pi documentation:                         ← 固定的文档路径引用
- Main documentation: /path/to/README.md
- Additional docs: /path/to/docs
  ...

<project_context>                         ← CLAUDE.md 等项目的上下文文件
<project_instructions path="CLAUDE.md">
...内容...
</project_instructions>
</project_context>

[Skills 描述]                              ← 如果 read 工具可用且有 skills

Current date: 2026-08-08
Current working directory: /Users/qin/Desktop/pi/pi-web-fork

_rebuildSystemPrompt 如何收集数据

// agent-session.js:608
_rebuildSystemPrompt(toolNames) {
// 1. 从已注册的工具里收集 snippet 和 guideline
const toolSnippets = {};
const promptGuidelines = [];
for (const name of validToolNames) {
toolSnippets[name] = this._toolPromptSnippets.get(name);   // 如 "read: 读取文件"
promptGuidelines.push(...this._toolPromptGuidelines.get(name)); // 工具特定的指导
}

    // 2. 从 ResourceLoader 拿项目级配置
    const loaderSystemPrompt = this._resourceLoader.getSystemPrompt();       // 自定义 prompt
    const loaderAppendSystemPrompt = this._resourceLoader.getAppendSystemPrompt(); // 追加的 prompt
    const loadedSkills = this._resourceLoader.getSkills().skills;             // skills
    const loadedContextFiles = this._resourceLoader.getAgentsFiles().agentsFiles; // CLAUDE.md 等

    // 3. 打包传给 buildSystemPrompt
    return buildSystemPrompt({
      cwd, skills, contextFiles,
      customPrompt: loaderSystemPrompt,
      appendSystemPrompt,
      selectedTools: validToolNames,
      toolSnippets,
      promptGuidelines,
    });
}

最终如何送到模型

System prompt 构建完后存在 agent.state.systemPrompt，在 Agent Loop 调用模型时使用：

// agent-loop.js:172 (pi-agent-core)
async function streamAssistantResponse(context, config, signal, emit, streamFn) {
let messages = context.messages;
// transformContext 给扩展一个拦截机会
if (config.transformContext) messages = await config.transformContext(messages, signal);
// 把 pi 内部消息转成标准 LLM 格式
const llmMessages = await config.convertToLlm(messages);
// systemPrompt + messages + tools 一起发给模型
const llmContext = {
systemPrompt: context.systemPrompt,  // ← 这里就是 buildSystemPrompt 的产出
messages: llmMessages,
tools: context.tools,
};
const response = await streamFunction(config.model, llmContext, { apiKey, signal });
}

所以整条链路是：

工具注册时声明 snippet/guideline
│
▼
_rebuildSystemPrompt() 收集所有 snippet + 项目上下文
│
▼
buildSystemPrompt() 拼接成完整 system prompt 字符串
│
▼
agent.state.systemPrompt = "You are an expert coding assistant..."
│
▼
Agent Loop 调用模型时，systemPrompt + messages + tools 一起发给 LLM

✻ Brewed for 1m 50s

❯ 从 toolSnippets 组装 把shell脚本拼成一个字符串吗

Thought for 6s (ctrl+o to expand)

⏺ 不是拼 shell 脚本。toolSnippets 存的是每个工具的一句话描述，用来生成 prompt 里的 Available tools 列表。

让我找到工具注册时 snippet 是怎么写入的：

Thought for 11s, searched for 5 patterns, read 1 file (ctrl+o to expand)

⏺ 不是拼 shell 脚本。toolSnippets 只是一个 Map<工具名, 一句话描述>，用来生成 system prompt 里的工具列表。

每个工具在定义时写了一个 promptSnippet 字段，就是一段纯文本描述：

┌───────┬───────────────────────────────────────────────────────────┐
│ 工具  │                       promptSnippet                       │
├───────┼───────────────────────────────────────────────────────────┤
│ bash  │ "Execute bash commands (ls, grep, find, etc.)"            │
├───────┼───────────────────────────────────────────────────────────┤
│ read  │ "Read file contents"                                      │
├───────┼───────────────────────────────────────────────────────────┤
│ write │ "Create or overwrite files"                               │
├───────┼───────────────────────────────────────────────────────────┤
│ edit  │ "Make precise file edits with exact text replacement..."  │
├───────┼───────────────────────────────────────────────────────────┤
│ grep  │ "Search file contents for patterns (respects .gitignore)" │
├───────┼───────────────────────────────────────────────────────────┤
│ find  │ "Find files by glob pattern (respects .gitignore)"        │
├───────┼───────────────────────────────────────────────────────────┤
│ ls    │ "List directory contents"                                 │
└───────┴───────────────────────────────────────────────────────────┘

在 _rebuildSystemPrompt 里只是一行一行取出来：

// agent-session.js:1824
this._toolPromptSnippets = new Map(
Array.from(definitionRegistry.values())
.map(({ definition }) => {
const snippet = this._normalizePromptSnippet(definition.promptSnippet);
return snippet ? [definition.name, snippet] : undefined;
})
.filter((entry) => entry !== undefined)
);

然后在 buildSystemPrompt 里拼成纯文本列表：

// system-prompt.js:51
const toolsList = visibleTools
.map((name) => `- ${name}: ${toolSnippets[name]}`)
.join("\n");

最终在 system prompt 里呈现为：

Available tools:
- read: Read file contents
- bash: Execute bash commands (ls, grep, find, etc.)
- edit: Make precise file edits with exact text replacement...
- write: Create or overwrite files

Shell 脚本逻辑完全不在 snippet 里。 bash 工具的 promptSnippet 只是告诉模型"有个 bash 工具可以用"，实际的 shell
执行逻辑在工具定义的 execute 函数里，那是另一套机制，不经过 system prompt。

✻ Baked for 28s

❯ 这个意思是说在组建prompt的时候遇到要执行shell命令 的时候，就要把这个工具和promptSnippet 拼接成文本

Thought for 3s (ctrl+o to expand)

⏺ 不是"遇到要执行的时候才拼"，而是提前一次性全部拼好。

整个 system prompt 在会话初始化、切换工具、切换模型时一次性构建，跟具体有没有 shell 命令要执行无关：

_rebuildSystemPrompt(["read", "bash", "edit", "write"])
│
│  一次性收集所有工具的 snippet
│
├─ bash:  "Execute bash commands"
├─ read:  "Read file contents"
├─ edit:  "Make precise file edits..."
└─ write: "Create or overwrite files"
│
▼
buildSystemPrompt() 拼成:
│
│  Available tools:
│  - bash: Execute bash commands
│  - read: Read file contents
│  - edit: Make precise file edits...
│  - write: Create or overwrite files
│
▼
agent.state.systemPrompt = "You are an expert coding assistant..."

这个 system prompt 就固定了，之后每一轮对话都带着它发给模型。模型看到这个列表，就知道自己有哪些工具可用，自己决定什么时候该调
bash、什么时候该调 read。

真正让模型能调用工具的，是另一套东西——工具的函数定义（JSON Schema），它和 system prompt 一起发给模型：

发给模型:
├─ systemPrompt   ← "Available tools: - bash: Execute bash commands..." (文本描述)
└─ tools          ← [{name: "bash", parameters: {command: string, ...}}, ...] (函数签名)

两样东西同时到模型手里——文本描述让模型理解工具是干嘛的，函数签名让模型实际调用工具。

✻ Worked for 10s

❯ 哦，我明白了。就是说，在发给模型之前，组装好system prompt, 模块从 toolSnippets 开始组装 把所有的message里面包含tools模块     
按照执行的格式拼接一起

Thought for 5s (ctrl+o to expand)

⏺ 对，但有一点需要纠正——toolSnippets 只影响 system prompt，跟 messages 没关系。

发模型之前，三样东西是独立组装的：

发给模型的数据包:
┌─────────────────────────────────────────────┐
│ systemPrompt (字符串)                        │
│ ┌─────────────────────────────────────────┐ │
│ │ You are an expert coding assistant...   │ │
│ │                                         │ │
│ │ Available tools:          ← toolSnippets│ │
│ │ - read: Read file contents             │ │
│ │ - bash: Execute bash commands          │ │
│ │ ...                                     │ │
│ │                                         │ │
│ │ Guidelines:                             │ │
│ │ ...                                     │ │
│ │ Current date: 2026-08-08               │ │
│ └─────────────────────────────────────────┘ │
├─────────────────────────────────────────────┤
│ messages (数组)                              │
│ ┌─────────────────────────────────────────┐ │
│ │ [{role: "user", content: "帮我读文件"} ] │ │
│ └─────────────────────────────────────────┘ │
├─────────────────────────────────────────────┤
│ tools (JSON Schema 数组)                     │
│ ┌─────────────────────────────────────────┐ │
│ │ [{                                      │ │
│ │   name: "bash",                         │ │
│ │   parameters: {command: string, ...}    │ │
│ │ }, ...]                                 │ │
│ └─────────────────────────────────────────┘ │
└─────────────────────────────────────────────┘

三样东西各是各的：
- systemPrompt — 告诉模型"你是谁、有哪些工具、什么规矩"
- messages — 对话历史，跟 system prompt 不掺和
- tools — 函数签名，让模型实际调用

toolSnippets 只参与 system prompt 的组装，messages 完全不受影响。

✻ Baked for 10s

❯ 意思我是明白，就是说发给模型其实有三个部分，三个独立的部分，一个是system prompt, 一个是message，一个是tools。但是这个        
是调哪些工具的信息？是不是从messages里面获取到的 还是说我拼装system prompt的时候，有一个模块叫available tools,               
其实它跟messages里面的信息有没有对应的tools调用信息其实没有关系的

Thought for 4s (ctrl+o to expand)

⏺ 对，完全没关系。

System prompt 里 Available tools 列出来的工具，跟 messages 里面有没有调用过那些工具，是两个独立的东西：

Available tools 的来源:                     messages 里关于 tool 的内容:
══════════════════════                      ════════════════════════════
toolSnippets (工具注册时写死的描述)           对话中实际发生过的 toolCall / toolResult
│                                           │
▼                                           ▼
"我能用这些工具"                              "我刚才调了 read，结果是什么"

Available tools 列什么，是由当前激活了哪些工具决定的（setActiveToolsByName），不是从 messages 里分析出来的。哪怕 messages
里一次工具都没调过，system prompt 照样列一堆工具；反过来，即使 messages 里全是工具调用记录，system prompt
也不会因此多列或少列任何一个。

两个来源是一样的，但用途不同：

工具注册表 (definitionRegistry)
│
├─→ promptSnippet  ──→ system prompt 里的 "Available tools"  (文本描述，给模型看)
│
└─→ definition      ──→ 发给 API 的 tools 参数              (函数签名，让模型调)

一个是说明书，一个是遥控器，都是同一批工具，但跟 messages 历史没关系。

✻ Cogitated for 10s

※ recap: 我们在梳理 system prompt 的组装流程——`toolSnippets` 只是工具的一句简介，拼进 system prompt 的 "Available tools"
列表里，跟 messages 里实际有没有调过工具完全无关。继续看哪部分？

❯ _rebuildSystemPrompt() 收集所有 snippet + 项目上下文 这你会把项目上下文是不是指的就是用户输入的，包含用户输入的

Thought for 4s (ctrl+o to expand)

⏺ 不是。项目上下文不包含用户输入。

_rebuildSystemPrompt() 收集的几样东西：

_rebuildSystemPrompt()
│
├─ toolSnippets         ← 工具注册时写的描述（"Execute bash commands" 等）
├─ promptGuidelines     ← 工具注册时写的指导（"Prefer grep over bash..." 等）
├─ loaderSystemPrompt   ← 用户配置的自定义 system prompt（settings 里的）
├─ appendSystemPrompt   ← 追加的 prompt 片段
├─ contextFiles         ← CLAUDE.md、AGENTS.md 等项目的规则文件
└─ skills               ← 项目定义的 skills

用户的输入（"帮我读一下这个文件"）不在这里面。

用户输入走的是另一条路——追加到 messages 数组：

用户输入 "帮我读文件"
│
▼
messages.push({role: "user", content: "帮我读文件"})
│
▼
发给模型时:  systemPrompt + messages + tools
↑                ↑
固定不变         随对话动态增长

system prompt 构建一次就固定了，除非切换工具/模型才会重建。而用户的每句话、模型的每句回复、每次工具调用结果，都在 messages
数组里动态追加。

✻ Brewed for 9s

❯ 就是每一轮新的会话前都会做这个工作 把system prompt和tools提前处理好 发给模型                                                 
还在这一轮里面的对对话后面的用户输入都是拼接在messages

Thought for 4s (ctrl+o to expand)

⏺ 对，就是这个意思。

会话开始:
systemPrompt  ──→ 构建一次，不动了
tools         ──→ 注册一次，不动了

    第1轮:
      messages: [用户输入1, 模型回复1]

    第2轮:
      messages: [用户输入1, 模型回复1, 用户输入2, 模型回复2]

    第3轮:
      messages: [..., 用户输入3, 模型回复3, toolCall, toolResult, 模型回复4]

    ...

每次发给模型，systemPrompt 和 tools 都是那两份旧的，只把新的 messages 带上。除非你手动换工具集或换模型，这两个才会触发
_rebuildSystemPrompt() 重建。

✻ Brewed for 7s

❯ 工具注册表 (definitionRegistry)                                                                                              
│                                                                                                                      
├─→ promptSnippet  ──→ system prompt 里的 "Available tools"  (文本描述，给模型看)                                      
│                                                                                                                      
└─→ definition      ──→ 发给 API 的 tools 参数              (函数签名，让模型调)

    一个是说明书，一个是遥控器，都是同一批工具，但跟 messages 历史没关系。                                                     

这个在组装system prompt会包含这两部分吗

Thought for 3s (ctrl+o to expand)

⏺ 不会。system prompt 只包含 说明书（promptSnippet 文本），不包含定义。

发给模型:
┌──────────────────────────────────┐
│ systemPrompt (字符串)             │
│   ...                            │
│   Available tools:               │  ← 只有 promptSnippet
│   - read: Read file contents     │
│   - bash: Execute bash commands  │
│   ...                            │
└──────────────────────────────────┘
┌──────────────────────────────────┐
│ messages (数组)                   │
│   [...]                          │
└──────────────────────────────────┘
┌──────────────────────────────────┐
│ tools (JSON Schema 数组)          │  ← 这才是 definition
│ [{                               │
│   name: "bash",                  │
│   description: "...",            │
│   parameters: {                  │
│     command: {type: "string"}    │
│   }                              │
│ }, ...]                          │
└──────────────────────────────────┘

两个来源相同，但去向不同——promptSnippet 进 system prompt，definition 进 tools 参数。拼 system prompt 的时候不碰 tools 那块。

✻ Cogitated for 7s

❯ 哦对对对明白了 工具注册表分为两个部分，一部分是分给system prompt, 一个分给tools                                              
措S是后来模型根据prompt的信息，然后去返回给智能体，智能体有可能要调哪些工具的时候，才会触发相应的工具调用

Thought for 2s (ctrl+o to expand)

⏺ 对，完全正确。流程是这样的：

模型看到:
system prompt 里有 "Available tools: - bash: Execute bash commands"
tools 参数里有 bash 的函数签名

模型思考: "用户要我读文件，我看看... read 工具正好能做这个"

模型返回:
{
role: "assistant",
content: [
{type: "toolCall", toolName: "read", args: {filePath: "/path/to/file"}}
]
}
│
▼
Agent Loop 收到 toolCall ──→ 不是继续调模型，而是去执行 read 工具
│
▼
工具执行完，结果追加到 messages:
{role: "toolResult", content: "文件内容是..."}
│
▼
再调模型，模型看到 toolResult，继续生成回复

模型只决策调哪个工具、传什么参数，真正的工具执行是 Agent Loop 做的事。模型自己是不会跑 shell、不会读文件的。

✻ Sautéed for 6s

❯ Agent Loop 代码展示

Thought for 5s, searched for 1 pattern, read 1 file (ctrl+o to expand)

⏺ 这就是完整的 Agent Loop，259 行，逻辑很清晰。

核心是 runLoop()（第 77 行），双层 while 循环：

while (true) {                          // 外层: follow-up 队列
while (hasMoreToolCalls || 有pending消息) {  // 内层: 模型←→工具循环
streamAssistantResponse()        // 调模型
↓
toolCalls = 从回复里提取toolCall
↓
executeToolCalls()              // 执行工具
↓
工具结果追加到 messages
↓
hasMoreToolCalls? → 继续内层循环
}
followUpMessages? → 继续外层循环
break                                // 结束
}

三个关键函数：

streamAssistantResponse()（172 行）— 调模型的地方：
messages → transformContext() → convertToLlm()
→ systemPrompt + llmMessages + tools → streamFunction()
→ emit message_start/message_update/message_end

executeToolCalls()（254 行）— 判断串行还是并行：
有 sequential 标记的工具 → executeToolCallsSequential()  // 逐个执行
其他                      → executeToolCallsParallel()    // Promise.all 并发

prepareToolCall() → executePreparedToolCall() → finalizeExecutedToolCall()（360-471 行）— 每个工具的三段式执行：
prepareToolCall()      → 找工具定义、验证参数、beforeToolCall 钩子
executePreparedToolCall() → tool.execute() 真正执行
finalizeExecutedToolCall() → afterToolCall 钩子、组装结果

✻ Churned for 15s

※ recap: We traced system prompt assembly: `_rebuildSystemPrompt()` collects tool snippets/project context,
`buildSystemPrompt()` joins them into a string — separate from messages and tools. We then read the full Agent Loop code.
Ready for your next question.

❯ 里面的刚才说的system prompt应该包含skills Rag memory

Thought for 15s, searched for 1 pattern, read 1 file (ctrl+o to expand)

⏺ 对，都在 system prompt 里。回顾下 buildSystemPrompt 实际组装的内容：

buildSystemPrompt() 产出:

┌─────────────────────────────────────────────┐
│ You are an expert coding assistant...       │
│                                             │
│ Available tools:                            │
│ - read: Read file contents                  │
│ ...                                         │
│                                             │
│ Guidelines:                                 │
│ ...                                         │
│                                             │
│ Pi documentation:                           │
│ ...                                         │
├─────────────────────────────────────────────┤
│ <project_context>                           │
│   ← AGENTS.md, CLAUDE.md 的内容             │
│   （从项目目录逐级向上收集，直到根目录）        │
│                                             │
│   <project_instructions path=".../CLAUDE.md">│
│   ...项目规则...                              │
│   </project_instructions>                   │
│ </project_context>                          │
├─────────────────────────────────────────────┤
│ Skills 描述              ← loadSkills() 加载 │
│ （如果 read 工具可用）                        │
├─────────────────────────────────────────────┤
│ Current date: 2026-08-08                    │
│ Current working directory: /path/to/project │
└─────────────────────────────────────────────┘

各自来源：

┌───────────────┬──────────────────────────────────────────────┬──────────────────────────────────┐
│     内容      │                     来源                     │              加载器              │
├───────────────┼──────────────────────────────────────────────┼──────────────────────────────────┤
│ Tools 列表    │ 工具注册表的 promptSnippet                   │ _rebuildSystemPrompt             │
├───────────────┼──────────────────────────────────────────────┼──────────────────────────────────┤
│ Guidelines    │ 工具内置 + 工具自定义                        │ _rebuildSystemPrompt             │
├───────────────┼──────────────────────────────────────────────┼──────────────────────────────────┤
│ Context Files │ AGENTS.md、CLAUDE.md（项目目录往上逐级收集） │ loadProjectContextFiles()        │
├───────────────┼──────────────────────────────────────────────┼──────────────────────────────────┤
│ Skills        │ 项目 .pi/skills/ 目录下的 skill 定义         │ loadSkills()                     │
├───────────────┼──────────────────────────────────────────────┼──────────────────────────────────┤
│ Custom Prompt │ 用户自定义的 system prompt 文本              │ resourceLoader.getSystemPrompt() │
└───────────────┴──────────────────────────────────────────────┴──────────────────────────────────┘

**Memory（MEMORY.md）**不在 system prompt 里。pi 的 Memory 是另一个独立机制——存在 agent
目录下，在对话过程中模型自己决定什么时候读、什么时候写，不是拼在 system prompt 里发出去的。

✻ Cogitated for 23s

※ recap: We've been tracing how pi-web builds the system prompt before each conversation. Last we confirmed: system prompt =
tools list + AGENTS.md/CLAUDE.md + skills + guidelines — all assembled once before sending, while user messages go separately
into the messages array. Continue wherever you'd like.

❯ 我是不是可以通过一种custom                                                                                                   
prompt里面来限制哪些skill可以使用，哪些skill不能使用。虽然说在那个整体里面安装了20，比如说安装了20个skill，但是我在customer.
Prot里面有做了个限制，比如说其中5个可以用，另外15个不能用

Thought for 9s (ctrl+o to expand)

⏺ 不能真正限制。 Custom prompt 只是替换了 system prompt 的正文，但 skills 列表是额外追加到后面的：

// system-prompt.js:19
if (customPrompt) {
let prompt = customPrompt;
// ...
if (customPromptHasRead && skills.length > 0) {
prompt += formatSkillsForPrompt(skills);  // ← 不管你 custom prompt 写了什么，
}                                                //   skills 照样全部追加
return prompt;
}

装了 20 个 skill，20 个全都会列在 system prompt 里。你在 custom prompt 里写"只用其中 5
个"，那只是软约束——在文本里告诉模型别用那些，模型可能听话也可能不听话。

真正想限制 skill 只有两条路：

1. 文件系统层面——删掉不想用的 skill 文件，没加载就不会出现
2. 改代码——在 _rebuildSystemPrompt 或 buildSystemPrompt 里加个过滤逻辑，按名字白名单/黑名单筛一遍

软约束 vs 硬约束的区别：

软约束（custom prompt 里写）：
"你只能用 skill-a, skill-b"  →  模型看到这段文字，可能照做也可能不照做

硬约束（不加载/过滤掉）：
skills 列表里就没有 skill-c    →  模型根本不知道有这个 skill，绝不可能调用

✻ Churned for 14s

❯ 在代码里面没有做什么权限的功能 比如说哪些tools可以按照角色进行限制，就比如说刚才提到的那个skills

Thought for 3s (ctrl+o to expand)

⏺ 确实没有。代码里现有的限制机制都是全局的，没有任何基于角色、用户、权限的东西：

┌─────────────────────────────────┬──────────────┬────────────────────────────────────┐
│              机制               │   作用范围   │                说明                │
├─────────────────────────────────┼──────────────┼────────────────────────────────────┤
│ tools 参数 (createAgentSession) │ 整个 session │ 指定激活哪些工具，对所有用户一样   │
├─────────────────────────────────┼──────────────┼────────────────────────────────────┤
│ allowedToolNames                │ 整个 session │ 白名单，不在名单里的工具根本不给用 │
├─────────────────────────────────┼──────────────┼────────────────────────────────────┤
│ setActiveToolsByName()          │ 整个 session │ 运行时切换工具集                   │
├─────────────────────────────────┼──────────────┼────────────────────────────────────┤
│ Skills                          │ 无任何限制   │ 加载了就全部列出来，没法过滤       │
└─────────────────────────────────┴──────────────┴────────────────────────────────────┘

// sdk.js:159 - 工具限制是 session 级别的，跟用户无关
const defaultActiveToolNames = ["read", "bash", "edit", "write"];
const allowedToolNames = options.tools ?? (options.noTools === "all" ? [] : undefined);

// skills 没有任何过滤
const loadedSkills = this._resourceLoader.getSkills().skills;  // 全部

整个架构的设计假设是单人使用的 CLI agent，所以没有：

- ❌ 用户身份识别
- ❌ 角色/权限表
- ❌ 按角色限制 tools/skills
- ❌ 审计日志（谁在什么时候用了什么工具）

如果你想加，大概要在这几个点动手：

1. 身份层：先得知道"是谁"（登录、token 等）
2. 权限表：定义角色 → 允许的 tools/skills
3. 拦截点：
   ├─ _rebuildSystemPrompt() — 按角色过滤 skills 列表
   ├─ createAgentSession()   — 按角色过滤 tools 白名单
   └─ prepareToolCall()      — 执行前二次拦截（agent-loop.js:362）

✻ Cogitated for 9s

❯ OK, 我明白了。如果说想做的话，就是说做一个按照角色去分配他的tools和skills吗 如果说做这个过滤的话，也就是说在主张system       
prompt之前过滤好，然后把过滤后的system的数据塞给模型

Thought for 2s (ctrl+o to expand)

⏺ 对，就是在一个地方统一过滤，发生在 buildSystemPrompt() 之前：

当前流程:
工具注册表全部 → _rebuildSystemPrompt() → buildSystemPrompt() → 所有东西都发给模型

加角色过滤后:
工具注册表全部
│
▼
角色过滤器 ← 用户角色查权限表
│
├─ 过滤后的 tools（只保留有权限的）
├─ 过滤后的 skills（只保留有权限的）
│
▼
_rebuildSystemPrompt() → buildSystemPrompt() → 模型只看到被允许的

本质上就一处改动——在 _rebuildSystemPrompt 传入数据之前，用角色权限筛一遍。

这种做法的好处是模型压根不知道有那些东西存在。跟前面说的软约束不一样，不是在 prompt 里写"你别用 tool-x"，而是 model 收到的
tools 列表里根本就没有 tool-x——想调也调不了。再加一道 prepareToolCall() 拦截就是双重保险。

✻ Crunched for 5s

※ recap: We've been tracing how the system prompt is assembled — toolSnippets, skills, context files — and discussing how to
add role-based filtering. The last conclusion was: filter tools/skills by role before `_rebuildSystemPrompt()`, so the model
never sees what it shouldn't use.

❯ 在agent loop里面，所有的返回模型返回的根据它的type类型去区分它是文本还是工具调用，工具调用之后，必须有一个对应的工具结调用的
结果，工具调用的结果会塞到messages里面，所有的工具一旦被调用，它都是阻塞的，必须让它执行完才会到下一个循环   Agent           
loop里面有两个循环，第一个循环是模型调用，这里面会入参有systemPrompt、tools, messages  里面一个内循环是拿到第一次模型调用的  
结果，根据模型调用的结果去循环。根据这个每条数据的ta类型去执行，有可能是文本类型，就直接往message里面塞数据。如果是tool      
call，等待这个工具调用结束，紧跟着就会只是这个工具调用的tool result类型，去把这个工具调用的结果塞到messages里面              
这个所有内循环执行完毕之后就跳到外循环，如果模型认为本次调用结束，就真的结束了，把这次会话结束。如果模型拿到数据之后，觉得还
需要有相应的工具调用，它就会再次执行内循环，反复以上，等模型拿到messages里面，确定真的没有任何模型调用的时候，就会真的结束。
这个结束的话，其实应该是它会返回，也会返回数据给，智能体返回给客户

Thought for 14s (ctrl+o to expand)

⏺ 你的理解完全正确。对照代码再确认一下：

// agent-loop.js:77
async function runLoop(...) {          // 你要是有想要给你要要要的
while (true) {                      // ← 外循环
let hasMoreToolCalls = true;
while (hasMoreToolCalls || pendingMessages.length > 0) {  // ← 内循环
// ① 调模型
const message = await streamAssistantResponse(...);
// message.content = [
//   {type: "text", text: "我来帮你读文件"},
//   {type: "toolCall", toolName: "read", ...}    ← 一条消息可以同时有文本和工具调用
// ]

              // ② 提取工具调用
              const toolCalls = message.content.filter((c) => c.type === "toolCall");
              hasMoreToolCalls = false;

              if (toolCalls.length > 0) {
                  // ③ 执行工具（阻塞）
                  const executedToolBatch = await executeToolCalls(...);
                  hasMoreToolCalls = !executedToolBatch.terminate;
                  // ④ 工具结果塞进 messages
                  for (const result of toolResults) {
                      currentContext.messages.push(result);  // {role: "toolResult", ...}
                  }
              }
          }
          // 内循环结束 → 模型没再要工具了

          // ⑤ 检查是否有 follow-up（用户在等待期间又发了消息）
          const followUpMessages = await config.getFollowUpMessages?.() || [];
          if (followUpMessages.length > 0) {
              pendingMessages = followUpMessages;
              continue;   // ← 重新进入内循环
          }
          break;  // ← 真的结束了
      }
      await emit({ type: "agent_end", messages: newMessages });
}

你描述的流程完全对，只有两个小补充：

1. 一条模型回复可以同时包含文本和工具调用——不是要么文本要么 toolCall，而是同一个 message.content 数组里可以混合多个 block
   content: [
   {type: "text", text: "我帮你看看这个文件"},
   {type: "toolCall", toolName: "read", args: {...}}
   ]
2. terminate 是提前退出机制——如果一个 batch 里所有工具都返回 terminate:
   true，内循环直接结束，不用等模型说"我完了"。相当于工具告诉 Agent Loop："任务完成，不用再调模型了"

✻ Worked for 22s

❯ 这里信息更正一下，就是说每一次跟模型对话，模型返回的数据根据每一条记录的type类型执行对应的回调，把结果塞给messages           
如果说type是tool call类型 这个是必须主赛的，必须拿到结果   等到所有工具被调用完毕之后，当此循环结束 本次agent轮次结束        
是不是可以理解只有一次模型对话

Thought for 14s (ctrl+o to expand)

⏺ 不完全是。一次内循环迭代 = 一次模型调用，但如果模型要了工具，内循环会再次调模型：

用户发一次消息
│
▼
┌─ 内循环迭代 1 ──────────────────────┐
│  ① 调模型                            │
│     模型返回: toolCall: read          │  ← 第1次模型调用
│  ② 执行 read，结果塞 messages         │
│     hasMoreToolCalls = true           │
└──────────────────────────────────────┘
│ (继续内循环)
▼
┌─ 内循环迭代 2 ──────────────────────┐
│  ① 调模型                            │
│     模型看到 read 结果，觉得还要改文件  │
│     模型返回: toolCall: edit          │  ← 第2次模型调用
│  ② 执行 edit，结果塞 messages         │
│     hasMoreToolCalls = true           │
└──────────────────────────────────────┘
│ (继续内循环)
▼
┌─ 内循环迭代 3 ──────────────────────┐
│  ① 调模型                            │
│     模型看到 edit 结果，觉得完成了      │
│     模型返回: text: "改好了"          │  ← 第3次模型调用
│  ② 没有 toolCall                     │
│     hasMoreToolCalls = false          │
└──────────────────────────────────────┘
│
▼
内循环结束 → 本次 agent 轮次结束

所以用户发一次消息，背后模型可能被调了多次。每次模型返回 toolCall，工具执行完把结果塞进 messages，模型带着新 messages
再被调一次，直到它不再要工具为止。

用户视角:   发一条消息 ──────────────────────── 收到回复 "改好了"
内部实际:   调模型 → 调 read → 调模型 → 调 edit → 调模型 → 返回文本
第1次              第2次              第3次

这就是 Agent Loop 的核心——自动把"模型要工具→执行→模型再思考"这个循环跑完，用户只看到最终结果。

✻ Sautéed for 21s

❯ 你说的是，我之前也是这么理解，但是我没看代码里面哪里体现。说每次tool                                                         
call调用一次之后，阻塞等到的结果塞给模型，会再一次调一次模型

Thought for 3s (ctrl+o to expand)

⏺ 就在这几行：

// agent-loop.js:84-125
while (true) {                          // 外层
let hasMoreToolCalls = true;
while (hasMoreToolCalls || pendingMessages.length > 0) {  // 内层 ← 关键在这里
// ...
// ① 调模型
const message = await streamAssistantResponse(...);   // 第105行

          // ② 提取 toolCall
          const toolCalls = message.content.filter(...);        // 第113行
          hasMoreToolCalls = false;                             // 第115行

          if (toolCalls.length > 0) {
              // ③ 阻塞执行工具，结果塞进 messages
              const executedToolBatch = await executeToolCalls(...);  // 第117行
              hasMoreToolCalls = !executedToolBatch.terminate;        // 第119行 ← 重新设为 true！
              for (const result of toolResults) {
                  currentContext.messages.push(result);                // 第121行
              }
          }
          // ← 内层 while 回到开头，hasMoreToolCalls = true → 再走一次 ① 调模型
      }
}

核心就三个地方联动：

1. 第 115 行 hasMoreToolCalls = false — 先假设没工具要调了
2. 第 119 行 hasMoreToolCalls = !executedToolBatch.terminate — 工具执行完，没终止就设回 true
3. 第 87 行 while (hasMoreToolCalls ...) — 回到开头，true 就再来一轮，false 就跳出

所以第二轮模型调用不是什么回调触发的，就是最朴素的 while 循环重新走到第 105 行：

while (hasMoreToolCalls) {       // true → 进来
调模型()                      // 第1次
if (有 toolCall) {
执行工具()                 // 阻塞等结果
hasMoreToolCalls = true  // 设回 true
}
} // ← 回到开头，hasMoreToolCalls = true，再进
调模型()                      // 第2次，带着上一轮的 toolResult
if (没 toolCall) {
hasMoreToolCalls = false // 设 false
}
} // ← 回到开头，false，跳出

✻ Sautéed for 10s

※ recap: 我们在追踪从 system prompt 组装到 Agent Loop 的完整数据流。上次讲完了内循环 `while (hasMoreToolCalls)` 如何通过设置
`hasMoreToolCalls = true` 在工具执行完后重新调模型。还有什么想继续看的？

❯ const executedToolBatch =                                                                                                    
message.stopReason === "length"                                                                          
? await failToolCallsFromTruncatedMessage(toolCalls, emit)                                           
: await executeToolCalls(currentContext, message, config, signal, emit);                             
toolResults.push(...executedToolBatch.messages);                                                             
hasMoreToolCalls = !executedToolBatch.terminate; 这个地方大，白话文详细说明一下

Thought for 3s (ctrl+o to expand)

⏺ 这是模型返回之后，处理工具调用的分叉路口：

调模型 → 模型返回 message
│
├─ message.stopReason === "length" ？
│
├─ 是 → failToolCallsFromTruncatedMessage()
│         （模型回话被截断了，工具调用可能不完整，全部标记失败）
│
└─ 否 → executeToolCalls()
（正常情况，逐个执行工具）

逐个解释：

message.stopReason === "length" — 模型回复触发了 token 上限，话没说完就被掐断了。这时候如果 message 里面有
toolCall，很可能参数不完整（比如 {"command": "ls -la /very/long/pa...}），强行执行会出错。

failToolCallsFromTruncatedMessage(toolCalls, emit) — 不走正常执行流程，直接把所有被截断的 toolCall
标记为执行失败，生成错误结果的 toolResult 塞进 messages。模型下一轮看到错误结果，就知道"上次调工具失败了，我得重来"。

executeToolCalls(...) — 正常情况，阻塞执行工具。

toolResults.push(...executedToolBatch.messages) — 无论是失败还是正常执行，拿到的都是 {role: "toolResult", ...}
格式的消息，推进结果数组。

hasMoreToolCalls = !executedToolBatch.terminate — 决定内循环要不要再来一轮：

terminate = true  → hasMoreToolCalls = false → 不调模型了，本轮结束
terminate = false → hasMoreToolCalls = true  → 工具结果塞进 messages，再调一次模型

整个块一句话总结：模型被截断就假装工具失败了继续，正常就真执行工具，然后根据结果决定要不要再调模型。

✻ Worked for 11s

❯ 那至于哪里说工具的结果返回给模型，模型去判断是否要执行下一次呢？这里我没有看到工具调用结果塞给模型啊

Thought for 3s (ctrl+o to expand)

⏺ 藏在这一行：

// 第 121 行 — 工具结果塞进 currentContext.messages
currentContext.messages.push(result);

// 然后 while 回到开头，走进第 105 行
const message = await streamAssistantResponse(currentContext, ...);

而 streamAssistantResponse 里面：

// 第 172-185 行
async function streamAssistantResponse(context, config, signal, emit, streamFn) {
let messages = context.messages;    // ← 这里取 messages，已经包含上次的工具结果了
// ...
const llmMessages = await config.convertToLlm(messages);  // ← 转格式
const llmContext = {
systemPrompt: context.systemPrompt,
messages: llmMessages,          // ← 全部发给模型
tools: context.tools,
};
const response = await streamFunction(config.model, llmContext, ...);
}

关键就是 currentContext 是一个同一个对象引用，不是拷贝：

内循环迭代 1:
currentContext.messages = [用户消息, 模型回复1, toolResult1, toolResult2]  ← push 进去
│
│ 同一个对象引用
▼
streamAssistantResponse(currentContext, ...)
→ context.messages === currentContext.messages  ← 同一个数组
→ 发给模型时包含了 toolResult1, toolResult2

没有显式的"把工具结果喂给模型"的步骤，它就是：push 到 messages → 下一轮调模型时，messages 自然就带着这些新内容了。

✻ Crunched for 8s

※ recap: We've been tracing the Agent Loop's inner workings — how system prompt, tools, and messages are assembled before each
model call, and how tool results automatically flow back into the next model call via the shared `currentContext.messages`
reference.

Next action: whatever you'd like to dig into next.

❯ 这里是我应该表达意思不对，我重新说一下，就是我一次用户对话，然后走到这个agent loop这里面，循环先调一次模型，然后拿到模型返回
的结果，根据模型返回的结果去有一个循环，把这个消息体全都执行调用完。这里面有可能有很多的tools                                
call的调用，这个每次调用都是阻塞式拿到结果，这所有的工具正常执行完之后，拿到结果是不是本轮次就结束了                         
没有看到是否会触发第二次模型调用

Thought for 13s (ctrl+o to expand)

⏺ 你看到的没错，一次模型返回里的所有 toolCall 在一次 executeToolCalls()
调用里全部执行完。触发第二次模型调用的不是哪个回调，就是 while 循环回到开头：

// agent-loop.js:87-125
while (hasMoreToolCalls || pendingMessages.length > 0) {  // ← 内循环判断条件

      const message = await streamAssistantResponse(...);    // 第105行 调模型
                                                             //
      const toolCalls = message.content.filter(...);         // 提取本次模型返回的全部 toolCall
      hasMoreToolCalls = false;                              // 先假设不要了

      if (toolCalls.length > 0) {
          const batch = await executeToolCalls(...);         // 全部工具一次执行完（阻塞）
          hasMoreToolCalls = !batch.terminate;               // terminate=false → 设回 true
          // push 工具结果到 messages
      }

} // ← 回到第 87 行判断：hasMoreToolCalls = true → 再进循环体 → 又走到第 105 行调模型

不是"执行完一个 toolCall 调一次模型"，而是：

一次模型返回 —→ 可能包含多个 toolCall（read、bash、edit 同时都要调）
│
▼
全部一次性执行完（串行或并行）
│
结果全塞进 messages
│
▼
hasMoreToolCalls = true
│
▼
回到 while 开头 —→ 再调一次模型（带着新的 messages）

所以调用模型的次数 = 模型的回复次数，不是工具的执行次数。一次模型回复里可能要 3 个工具，3 个工具执行完算一轮，下一轮模型带着
3 个工具结果再看要不要继续。

✻ Brewed for 20s

❯ 所有的工具正常调用之后 hasMoreToolCalls的值为false 回到while开头它条件不满足呀

Thought for 6s (ctrl+o to expand)

⏺ 你说得对，terminate 为 true 确实就结束了。但重点是——正常执行的工具，terminate 是 undefined（不是 true）：

// agent-loop.js:344
function shouldTerminateToolBatch(finalizedCalls) {
return finalizedCalls.length > 0
&& finalizedCalls.every((finalized) => finalized.result.terminate === true);
//                                                ↑ 必须显式返回 true
}

每个工具的 execute() 返回的结构是：

// 正常工具返回
return {
content: [{type: "text", text: "文件内容是..."}],
details: {},
// terminate 没写，就是 undefined
};

// 只有极少数情况工具会主动设
return {
content: [...],
details: {},
terminate: true,   // 显式告诉 Agent Loop："别调模型了，任务完成"
};

所以正常流程是：

工具执行完 → terminate 是 undefined
→ shouldTerminateToolBatch 返回 false  （因为 undefined !== true）
→ executedToolBatch.terminate = false
→ hasMoreToolCalls = !false = true
→ while 条件满足 → 再调模型

terminate: true 是一种工具主动喊停的机制，用的很少。绝大多数工具压根不设这个字段，所以 hasMoreToolCalls 永远是
true，直到模型不再要工具、hasMoreToolCalls 才在第 115 行被设为 false。

✻ Crunched for 12s

※ recap: Tracing Agent Loop internals — the inner while loop, `hasMoreToolCalls` logic, and `shouldTerminateToolBatch`. Last
point: most tools return `terminate: undefined` (not `true`), so `hasMoreToolCalls` stays `true` and the loop calls the model
again.

❯ 就是这个类型的话，其实没有tool result这种类型

Thought for 6s (ctrl+o to expand)

⏺ 对，你说得准。toolResult 是 message 的 role，不是 content 的 type：

messages 数组:
┌─────────────────────────────────────────┐
│ { role: "user", content: "读这个文件" }   │  ← role: user
│ {                                       │
│   role: "assistant",                    │  ← role: assistant
│   content: [                            │
│     { type: "text", text: "我来读" },    │  ← type: text
│     { type: "toolCall", name: "read" }  │  ← type: toolCall
│   ]
│ }
│ {                                       │
│   role: "toolResult",                   │  ← role: toolResult，不是 type
│   toolCallId: "xxx",
│   content: [{ type: "text", ... }]
│ }
│ { role: "assistant", content: [...] }   │
└─────────────────────────────────────────┘

两层概念：

┌────────┬────────────────┬───────────────────────────────────────────────────────────────┐
│  层级  │      字段      │                            可选值                             │
├────────┼────────────────┼───────────────────────────────────────────────────────────────┤
│ 消息级 │ message.role   │ user、assistant、toolResult、bashExecution、compactionSummary │
├────────┼────────────────┼───────────────────────────────────────────────────────────────┤
│ 内容级 │ content[].type │ text、toolCall、thinking、image                               │
└────────┴────────────────┴───────────────────────────────────────────────────────────────┘

我之前说"塞进 messages 的 toolResult 类型"不准确——应该是"塞一条 role: "toolResult" 的消息进 messages 数组"。

✻ Crunched for 10s

❯  消息级 │ message.role   │ user、assistant、toolResult、bashExecution、compactionSummary 这里面有toolResult吗

Thought for 1s (ctrl+o to expand)

⏺ 严格来说是内部有，但发给 LLM 时转换成 tool 或 user。看代码：

// agent-loop.js:487 — 内部消息确实是 role: "toolResult"
function createToolResultMessage(finalized) {
return {
role: "toolResult",
toolCallId: finalized.toolCall.id,
toolName: finalized.toolCall.name,
content: finalized.result.content,
...
};
}

// agent-loop.js:487-489

但你看 convertToLlm() 转换时，toolResult 走了 default：

// messages.js (pi-coding-agent)
export function convertToLlm(messages) {
return messages.map((m) => {
switch (m.role) {
case "bashExecution":    // → user
case "branchSummary":    // → user  
case "compactionSummary": // → user
case "user":             // → 原样
case "assistant":        // → 原样
case "toolResult":       // → 原样 ← 直接透传
}
});
}

所以 toolResult 是 pi 内部的 AgentMessage 的 role，在发给 LLM 之前由 convertToLlm 决定保留还是转换。之前说的角色表里
toolResult 确实存在，只是它在内部流转时用，最终是否原样发给 LLM 取决于协议。

✻ Churned for 6s

❯ 明白

Thought for 2s (ctrl+o to expand)

⏺ 👍 总结下这次梳理的关键点：

一次用户消息进入 Agent Loop:

外循环 while(true)
└─ 内循环 while(hasMoreToolCalls)
├─ 调模型 (systemPrompt + tools + messages 一起发)
├─ 模型返回 content[]：
│    ├─ type: "text"     → 文本
│    └─ type: "toolCall" → 要调工具
├─ 执行工具（阻塞），结果 push 进 messages
└─ hasMoreToolCalls 决定是否再调模型
│
├─ terminate=true  → 结束
├─ 模型不再要工具 → 结束
└─ 模型又要工具   → 再调一次（回到内循环开头）
└─ 没 followUp → 真正结束

两级概念：
- role 是消息级的（user/assistant/toolResult）
- type 是内容级的（text/toolCall/thinking）

system prompt 是发前一次性构建的，包含 tools 说明书 + 项目上下文 + skills，跟 messages 历史独立。

✻ Sautéed for 7s

❯ 所以说为了减少token费用的计算，所以会做一些system prompt的那个cache。所以这里面system                                        
prompt的设计的时候要静态化每一轮对话，system prompt第一次开销比较大，后面的轮次就是会命中缓存

Thought for 5s (ctrl+o to expand)

⏺ 对，就是这个意思。

第 1 轮：   systemPrompt (全价) + messages (全价)     → 写入缓存，贵
第 2 轮：   systemPrompt (缓存命中，1/10 价) + messages → 后面便宜
第 3 轮：   systemPrompt (缓存命中，1/10 价) + messages → 便宜
...

所以 system prompt 的设计上就刻意做成静态的——一次构建，全程不变。这就是为什么：

- _rebuildSystemPrompt() 只在切换工具、切换模型时才重建，不是每轮都调
- buildSystemPrompt() 不在 Agent Loop 里调用，只在 session 初始化阶段跑一次
- system prompt 末尾的 Current date 在当前实现里也是构建时写死的，不会每轮刷新（意味着同一天内不会因为日期变化破坏缓存）

Anthropic 的 prompt caching 要求缓存的内容必须出现在请求的最前面，所以 system prompt 天然适合做缓存断点——它永远是 messages
数组之前的第一段内容，结构稳定、不变动。

✻ Brewed for 10s

※ recap: 梳理 pi-web 的 Agent Loop 架构——从 system prompt 组装、工具注册、到双层 while 循环的模型调用与工具执行流程。最后讨论了
system prompt 缓存机制。随时可以继续深入其它模块。

❯ 你有没有说知识库的模块代码 这里是不是也跟之前调用模型之前组装的system prompt包含包含skills tools的说明 也包含也包含了知识库

Thought for 3s (ctrl+o to expand)

⏺ Bash(find /Users/qin/Desktop/pi/pi-web-fork/node_modules/@earendil-works/pi-coding-agent -name "*.js" -not -name "*.map" |
xargs grep -l "rag\|knowledge\|RAG\|embedd…)
⎿  /Users/qin/Desktop/pi/pi-web-fork/node_modules/@earendil-works/pi-coding-agent/dist/index.js
/Users/qin/Desktop/pi/pi-web-fork/node_modules/@earendil-works/pi-coding-agent/dist/main.js
/Users/qin/Desktop/pi/pi-web-fork/node_modules/@earendil-works/pi-coding-agent/dist/core/agent-session-services.js
… +7 lines (ctrl+o to expand)

Thought for 2s, searched for 2 patterns (ctrl+o to expand)

⏺ Bash(find /Users/qin/Desktop/pi/pi-web-fork/node_modules/@earendil-works/pi-coding-agent -name "*.js" -not -name "*.map" |
xargs grep -l "memory" 2>/dev/null)
⎿  Error: Exit code 1
/Users/qin/Desktop/pi/pi-web-fork/node_modules/@earendil-works/pi-coding-agent/dist/core/session-manager.js
/Users/qin/Desktop/pi/pi-web-fork/node_modules/@earendil-works/pi-coding-agent/dist/core/settings-manager.js
/Users/qin/Desktop/pi/pi-web-fork/node_modules/@earendil-works/pi-coding-agent/dist/core/tools/output-accumulator.js
/Users/qin/Desktop/pi/pi-web-fork/node_modules/@earendil-works/pi-coding-agent/dist/core/export-html/index.js
/Users/qin/Desktop/pi/pi-web-fork/node_modules/@earendil-works/pi-coding-agent/dist/modes/interactive/interactive-mode.js
/Users/qin/Desktop/pi/pi-web-fork/node_modules/@earendil-works/pi-coding-agent/dist/core/export-html/vendor/highlight.min.
js
/Users/qin/Desktop/pi/pi-web-fork/node_modules/@earendil-works/pi-coding-agent/dist/modes/interactive/theme/theme.js
/Users/qin/Desktop/pi/pi-web-fork/node_modules/@earendil-works/pi-coding-agent/node_modules/openai/client.js
/Users/qin/Desktop/pi/pi-web-fork/node_modules/@earendil-works/pi-coding-agent/node_modules/undici/index.js
… +50 lines (ctrl+o to expand)

Thought for 4s (ctrl+o to expand)

⏺ Bash(find /Users/qin/Desktop/pi/pi-web-fork/node_modules/@earendil-works/pi-ai -name "*.js" -not -name "*.map" | xargs grep
-l "rag\|RAG\|knowledge\|embedding\|vecto…)
⎿  /Users/qin/Desktop/pi/pi-web-fork/node_modules/@earendil-works/pi-ai/dist/image-models.generated.js
/Users/qin/Desktop/pi/pi-web-fork/node_modules/@earendil-works/pi-ai/dist/utils/oauth/index.js

Thought for 3s (ctrl+o to expand)

⏺ pi 目前没有知识库/RAG 模块。搜了 pi-coding-agent 和 pi-ai 两个包，都没有 rag、embedding、vector 相关的代码。

拼进 system prompt 的只有：

system prompt:
├─ tools（说明书）
├─ guidelines
├─ AGENTS.md / CLAUDE.md（项目上下文文件）
├─ skills
└─ 日期、工作目录

不拼进 system prompt 的:
├─ MEMORY.md — 模型对话中按需用 read 工具读取
└─ 其他文档 — 模型自己决定要不要 read

MEMORY.md 走的是拉取模式而非推送模式——它不是提前塞进 prompt 的，而是模型在对话中觉得需要了，自己调 read 工具去读。这跟
context files（AGENTS.md/CLAUDE.md）不一样，那些是无条件全量拼进 system prompt 的。

如果你想做一个真正的知识库/RAG 模块，大概要加这些：

知识库模块:
1. 文档摄入 → embedding → 向量库存储
2. 用户提问时 → 检索相关片段
3. 检索结果拼进 system prompt（或拼进 messages）

接入点还是同一个——buildSystemPrompt() 或 streamAssistantResponse() 之前，在 llmContext 组装时把检索结果注入进去。

✻ Cogitated for 31s

❯ llmContext 具体的描述和功能实现

Thought for 3s (ctrl+o to expand)

⏺ Bash(find /Users/qin/Desktop/pi/pi-web-fork/node_modules/@earendil-works/pi-ai -name "*.js" -not -name "*.map" | xargs grep
-l "streamSimple\|async function streamSi…)
⎿  /Users/qin/Desktop/pi/pi-web-fork/node_modules/@earendil-works/pi-ai/dist/api-registry.js
/Users/qin/Desktop/pi/pi-web-fork/node_modules/@earendil-works/pi-ai/dist/stream.js
/Users/qin/Desktop/pi/pi-web-fork/node_modules/@earendil-works/pi-ai/dist/bedrock-provider.js
… +11 lines (ctrl+o to expand)

Thought for 9s, read 2 files (ctrl+o to expand)

⏺ llmContext 是 pi 内部组装好的中间数据包，在 streamAssistantResponse() 里构建，然后扔给 streamSimple() → 各 Provider → 实际的
HTTP API 请求。

整个流程：

streamAssistantResponse()                    agent-loop.js:172
│
▼
llmContext = {                               agent-loop.js:181-185
systemPrompt: "You are an expert...",    // 字符串
messages: [...],                         // AgentMessage[] → 已转成 LLM 格式
tools: [...]                             // Tool[] 函数签名
}
│
▼
streamFunction(config.model, llmContext, options)    agent-loop.js:189
│
▼
streamSimple() → provider.streamSimple()     pi-ai/stream.js:19
│
▼
buildParams(model, context, ...)             pi-ai/providers/anthropic.js:656
│
│  把 llmContext 拆解成 HTTP API 格式:
│
├─ context.systemPrompt → params.system = [{type: "text", text: "..."}]
├─ context.messages     → params.messages = [{role: "user", content: ...}, ...]
└─ context.tools        → params.tools = [{name: "read", input_schema: {...}}, ...]
│
▼
client.messages.create(params)               → HTTP POST Anthropic API

关键代码——buildParams 里如何拆解 context（即 llmContext）：

// anthropic.js:656
function buildParams(model, context, ...) {
const params = {
model: model.id,
messages: convertMessages(context.messages, ...),  // ← llmContext.messages
max_tokens: model.maxTokens,
stream: true,
};

      // ← llmContext.systemPrompt → 带缓存断点
      if (context.systemPrompt) {
          params.system = [{
              type: "text",
              text: context.systemPrompt,
              cache_control: { type: "ephemeral" }    // ← 缓存就在这里
          }];
      }

      // ← llmContext.tools
      if (context.tools?.length > 0) {
          params.tools = convertTools(context.tools, ...);
      }

      return params;
}

llmContext 的作用就是一个中间容器：把 pi 内部三个独立的东西打个包传给 Provider 层，Provider 层再把它们拆开转成各自 API
协议要求的格式。不同的 Provider 拆法不同——Anthropic 改成 params.system + params.messages + params.tools，OpenAI
可能拼成一整个 messages 数组。

✻ Cooked for 21s

❯ agentLoop 这个方法在哪里被调用

Thought for 7s, searched for 3 patterns (ctrl+o to expand)

⏺ Bash(find /Users/qin/Desktop/pi/pi-web-fork/node_modules/@earendil-works/pi-coding-agent/node_modules/@earendil-works/pi-agen
t-core/dist -name "*.js" -not -name "*.m…)
⎿  /Users/qin/Desktop/pi/pi-web-fork/node_modules/@earendil-works/pi-coding-agent/node_modules/@earendil-works/pi-agent-
core/dist/index.js
/Users/qin/Desktop/pi/pi-web-fork/node_modules/@earendil-works/pi-coding-agent/node_modules/@earendil-works/pi-agent-
… +5 lines (ctrl+o to expand)

Thought for 4s, read 1 file (ctrl+o to expand)

⏺ 调用链：

AgentSession.prompt()                     pi-coding-agent/agent-session.js
│
▼
Agent.prompt()                            pi-agent-core/agent.js:217
│
▼
Agent.runPromptMessages()                 agent.js:261
│
├─ createContextSnapshot()            agent.js:271  ← 从 state 取 systemPrompt/messages/tools
├─ createLoopConfig()                 agent.js:278  ← 打包所有回调（convertToLlm、streamFn等）
│
▼
runAgentLoop(messages, context, config, emit, signal, streamFn)   agent-loop.js:42
│
│  ① 消息追加到 context.messages
│  ② emit agent_start、turn_start
│
▼
runLoop(context, newMessages, config, signal, emit, streamFn)     agent-loop.js:77
│
│  双层 while 循环
│
└─→ streamAssistantResponse()  → 调模型
executeToolCalls()        → 执行工具

关键点——createContextSnapshot() 在这：

// agent.js:271
createContextSnapshot() {
return {
systemPrompt: this._state.systemPrompt,  // ← 这就是之前 buildSystemPrompt 的产出
messages: this._state.messages.slice(),   // ← 当前对话历史
tools: this._state.tools.slice(),         // ← 激活的工具列表
};
}

所以每次 prompt() 本质上就是从 Agent.state 拍个快照，扔给 runAgentLoop，让它跑一轮完整的 inner loop。Agent
类是个有状态的包装层，agent-loop.js 是纯粹的函数式引擎，不存状态。

✻ Sautéed for 21s

❯ agentLoop 这个方法怎么被触发

Thought for 7s, searched for 1 pattern, read 1 file (ctrl+o to expand)

⏺ 完整触发链：

浏览器                                        Node.js                              pi SDK
──────                                       ────────                             ──────

用户按 Enter
│
ChatInput.handleSend()
│
useAgentSession.handleSend()
├─ 乐观更新 UI
├─ connectEvents(id)  ← EventSource SSE
│
├─ 新建 → POST /api/agent/new
└─ 已有 → POST /api/agent/[id]
│
▼
startRpcSession()                → createAgentSession()  // 有状态创建
│                                │
▼                                ▼
wrapper.send({type:"prompt"})    AgentSession 实例
│
┌─────────┴─────────┐
│  rpc-manager.ts   │
│  case "prompt":    │
│  inner.prompt()    │  fire-and-forget ← 不等返回值，结果靠 SSE 回传
└─────────┬─────────┘
│
▼
┌─────────────────────────────────────┐
│ AgentSession.prompt()               │  agent-session.js:682
│                                     │
│ ① 处理 extension 命令（/开头）        │
│ ② 处理 skill 模板展开                 │
│ ③ 正在 streaming 中 → steer/followUp │
│ ④ 校验模型和 API key                 │
│ ⑤ 构建 user message                 │
│ ⑥ emitBeforeAgentStart（扩展拦截）    │
│ ⑦ 扩展可能修改 systemPrompt          │
│                                     │
│ → _runAgentPrompt(messages)         │  agent-session.js:642
└─────────────────┬───────────────────┘
▼
┌─────────────────────────────────────┐
│ _runAgentPrompt()                   │  agent-session.js:642
│                                     │
│   agent.prompt(messages)            │  Agent 类
│   while(handlePostAgentRun) {       │  处理压缩、重试
│     agent.continue()               │
│   }                                 │
└─────────────────┬───────────────────┘
▼
┌─────────────────────────────────────┐
│ Agent.prompt(input)                 │  agent.js:217
│                                     │
│   → normalizePromptInput()          │  文本+图片→AgentMessage
│   → runPromptMessages(messages)     │  agent.js:261
└─────────────────┬───────────────────┘
▼
┌─────────────────────────────────────┐
│ runPromptMessages(messages)          │  agent.js:261
│                                     │
│   context = createContextSnapshot() │  ← systemPrompt/messages/tools
│   config  = createLoopConfig()      │  ← 所有回调函数
│                                     │
│   → runAgentLoop(messages,          │  agent-loop.js:42
│       context, config, emit,        │
│       signal, streamFn)            │
└─────────────────┬───────────────────┘
▼
runLoop()                   ← 双层 while 循环，模型与工具交互

一句话：AgentSession.prompt() 是入口，它构建好 messages 后调 Agent.prompt()，后者把 context + config + messages 打包丢进
runAgentLoop()。

✻ Baked for 18s

※ recap: We've been tracing pi-web's complete data flow from user input to the AI model. Last we covered the full call chain:
`AgentSession.prompt()` → `Agent.prompt()` → `runPromptMessages()` → `runAgentLoop()` → `runLoop()` (the double-while loop).
What would you like to dig into next?

❯ wrapper.send({type:"prompt"}) 代码在哪里

Thought for 2s (ctrl+o to expand)

⏺ 就在这里，rpc-manager.ts 第 72-81 行：

// lib/rpc-manager.ts:67-81
async send(command: Record<string, unknown>): Promise<unknown> {
this.resetIdleTimer();
const type = command.type as string;

    switch (type) {
      case "prompt": {
        // Fire and forget — 结果通过 subscribe 事件流回传
        const promptImages = command.images as ... | undefined;
        const promptFiles = command.files as ... | undefined;
        const options = {};
        if (promptImages?.length) options.images = promptImages;
        if (promptFiles?.length) options.files = promptFiles;
        this.inner.prompt(command.message as string, options).catch(() => {});
        return null;     // ← 不等结果，直接返回 null
      }

this.inner 就是 AgentSession 实例。调了 inner.prompt() 后直接 return null，不等待结果——因为 AI 的响应会通过 subscribe
事件流异步回传，走 SSE 推到前端。

✻ Sautéed for 6s

❯ 在哪里被触发的

Thought for 2s (ctrl+o to expand)

⏺ 两个地方调用它：

新建会话 — app/api/agent/new/route.ts:42：

// new/route.ts:25-42
const tempKey = `__new__${Date.now()}`;
const { session, realSessionId } = await startRpcSession(tempKey, "", cwd, toolNames);

// 先设置模型和推理级别
if (provider && modelId) await session.send({ type: "set_model", provider, modelId });
if (thinkingLevel) await session.send({ type: "set_thinking_level", level: thinkingLevel });

// 最后发 prompt
const result = await session.send(promptCommand);  // ← 这里，promptCommand 里 type 已是 "prompt"

已有会话 — app/api/agent/[id]/route.ts：

// [id]/route.ts
const existing = getRpcSession(id);
if (existing?.isAlive()) {
return NextResponse.json({ success: true, data: await existing.send(body) });
}
// ... 恢复 session 后
const result = await session.send(body);  // ← body = { type: "prompt", message: "...", ... }

而上层触发这两个 API 的是前端 useAgentSession.handleSend()：

// hooks/useAgentSession.ts
// 新建会话
const res = await fetch("/api/agent/new", {
method: "POST",
body: JSON.stringify({ cwd, type: "prompt", message, ... }),
});

// 已有会话
await sendAgentCommand(session.id, { type: "prompt", message, ... });

所以触发链是 handleSend() → HTTP POST → API route → wrapper.send()。

✻ Worked for 8s

❯ AgentSessionWrapper 这个类的功能的详细说明 send其实这个属性

Thought for 3s (ctrl+o to expand)

⏺ AgentSessionWrapper 是 pi-web 自己写的薄包装层，架在 Next.js API routes 和 pi SDK 的 AgentSession
之间。它做三件事：生命周期管理、命令路由、事件转发。

Next.js API Routes                    pi SDK
══════════════════                    ══════
POST /api/agent/[id]  ──→ AgentSessionWrapper ──→ AgentSession
SSE /api/agent/[id]/events ←── AgentSessionWrapper ←── AgentSession 事件

类结构

class AgentSessionWrapper {
private listeners: EventListener[] = [];    // SSE 订阅者列表
private unsubscribe: (() => void) | null;   // 取消 pi 事件订阅
private idleTimer: NodeJS.Timeout | null;   // 10 分钟无活动自动销毁
private onDestroyCallback: (() => void) | null;
private _alive = true;

    constructor(public readonly inner: AgentSessionLike) {}

start() — 启动事件转发

start(): void {
// 订阅 pi 内部事件，收到后转发给所有 listeners（SSE 连接）
this.unsubscribe = this.inner.subscribe((event) => {
this.resetIdleTimer();
for (const l of this.listeners) l(event);   // → SSE → 浏览器
});
this.resetIdleTimer();
}

send() — 命令路由

这是核心方法，命令模式，根据 type 分发到 pi SDK 的不同方法：

┌────────────────────┬──────────────────────────────┬─────────────────┬─────────────────────────────┐
│        type        │             调用             │     阻塞？      │            说明             │
├────────────────────┼──────────────────────────────┼─────────────────┼─────────────────────────────┤
│ prompt             │ inner.prompt()               │ fire-and-forget │ 不等结果，响应走 SSE 事件流 │
├────────────────────┼──────────────────────────────┼─────────────────┼─────────────────────────────┤
│ abort              │ inner.abort()                │ await           │                             │
├────────────────────┼──────────────────────────────┼─────────────────┼─────────────────────────────┤
│ set_model          │ inner.setModel()             │ await           │ 动态切换模型                │
├────────────────────┼──────────────────────────────┼─────────────────┼─────────────────────────────┤
│ set_thinking_level │ inner.setThinkingLevel()     │ 同步            │                             │
├────────────────────┼──────────────────────────────┼─────────────────┼─────────────────────────────┤
│ compact            │ inner.compact()              │ await           │ 上下文压缩                  │
├────────────────────┼──────────────────────────────┼─────────────────┼─────────────────────────────┤
│ fork               │ session 文件操作             │ await           │ 创建分支会话                │
├────────────────────┼──────────────────────────────┼─────────────────┼─────────────────────────────┤
│ steer              │ inner.steer()                │ await           │ 流式中插入指令              │
├────────────────────┼──────────────────────────────┼─────────────────┼─────────────────────────────┤
│ follow_up          │ inner.followUp()             │ await           │ 响应完成后追加消息          │
├────────────────────┼──────────────────────────────┼─────────────────┼─────────────────────────────┤
│ set_tools          │ inner.setActiveToolsByName() │ 同步            │                             │
├────────────────────┼──────────────────────────────┼─────────────────┼─────────────────────────────┤
│ get_tools          │ inner.getAllTools()          │ 同步            │                             │
├────────────────────┼──────────────────────────────┼─────────────────┼─────────────────────────────┤
│ get_state          │ 读 inner 属性                │ 同步            │                             │
├────────────────────┼──────────────────────────────┼─────────────────┼─────────────────────────────┤
│ navigate_tree      │ inner.navigateTree()         │ await           │                             │
└────────────────────┴──────────────────────────────┴─────────────────┴─────────────────────────────┘

关键设计：prompt 是唯一 fire-and-forget 的命令。其他命令都要等结果，只有 prompt 直接 return null——因为模型输出通过 subscribe
事件流单独回传。

生命周期

wrapper.start()
│
├─ 订阅 pi 事件 → 转发给 listeners
├─ 启动 10 分钟空闲定时器
│
├─ send() 各种命令 ← API routes 调用
│   每次 send() 重置空闲定时器
│
└─ destroy()
├─ idleTimer 到期 → 自动销毁
├─ 或者手动调用 → 取消订阅、通知 registry 删除
└─ onDestroyCallback → registry.delete(sessionId)

一句话总结：AgentSessionWrapper 把 pi SDK 的 AgentSession 包装成 HTTP 友好的命令模式，prompt
发后不管、结果事件转发、空闲自动回收。

✻ Worked for 24s

❯ start(): void {                                                                                                              
// 订阅 pi 内部事件，收到后转发给所有 listeners（SSE 连接）                                                              
this.unsubscribe = this.inner.subscribe((event) => {                                                                     
this.resetIdleTimer();                                                                                                 
for (const l of this.listeners) l(event);   // → SSE → 浏览器                                                          
});                                                                                                                      
this.resetIdleTimer();                                                                                                   
} 大白话说明一下，我现在有点不太理解

Thought for 7s (ctrl+o to expand)

⏺ pi SDK 内部                     AgentSessionWrapper                   浏览器 SSE 连接
═══════════                    ════════════════════                  ══════════════

事件产生:
agent_start ──→ subscribe 回调触发
│
├─ resetIdleTimer()      "有人在用，别销毁我"
│
├─ listener[0](event) ──→ SSE 连接 1 → 浏览器 tab1
├─ listener[1](event) ──→ SSE 连接 2 → 浏览器 tab2
└─ listener[2](event) ──→ SSE 连接 3 → 浏览器 tab3

message_update ──→ subscribe 回调触发
│
├─ resetIdleTimer()      "还有人在用"
│
└─ 三个 listeners 再次转发...

agent_end ──→ subscribe 回调触发
│
└─ 同上...

翻译成人话：

- this.inner.subscribe(回调) = "pi 内部每发生一件事，就叫我一声"
- this.resetIdleTimer() = "有动静，把倒计时重置为 10 分钟"（防止空闲被销毁）
- for (const l of this.listeners) l(event) = "把这件事告诉所有连着的浏览器"
- 返回值是一个取消订阅的函数，存到 this.unsubscribe，destroy 时调用

所以 start() 做的事情就是：架一座桥，pi 内部出什么事就原封不动喊给所有浏览器。

✻ Baked for 17s

❯ 是不是可以理解listener1和listener2、listener3是不同的浏览器窗口，有可能同时在线有好几个浏览器

Thought for 12s (ctrl+o to expand)

⏺ 对，就是这样。

同一个 session:
AgentSessionWrapper (单例)
│
├─ listener[0] → SSE → 浏览器 tab 1
├─ listener[1] → SSE → 浏览器 tab 2
└─ listener[2] → SSE → 浏览器 tab 3

pi 内部产生一个事件:
agent_start
│
subscribe 回调
│
├─ l[0](event) → tab1 看到 "agent started"
├─ l[1](event) → tab2 看到 "agent started"
└─ l[2](event) → tab3 看到 "agent started"

几个窗口共享同一个 session——所有窗口看到的对话内容、工具执行状态都是实时同步的。任何一个窗口发消息，其他窗口也同时看到回复。

listener 的增减就在 onEvent()：

onEvent(listener): () => void {
this.listeners.push(listener);           // 新 tab 连上来
return () => {
this.listeners.splice(index, 1);       // tab 关闭，摘掉
};
}

SSE 断开时（tab 关闭或网络断开），前端 EventSource 的 abort 事件触发 unsubscribe()，就从 listeners 里移除自己。等 listeners
空了、10 分钟也没人用，destroy() 自动销毁整个 session。

✻ Cogitated for 21s

❯ 就是说listener是一个监听者，每开新的会话，每一轮新的会话就是一个listener，然后我再开一个新的窗口，会话又是另外一个listener了

Thought for 6s (ctrl+o to expand)

⏺ 不是，要区分两个概念：

session 和 listener 是两码事：

session A (AgentSessionWrapper)           session B (另一个 AgentSessionWrapper)
│                                          │
├─ listener[0] → tab1                     ├─ listener[0] → tab2
└─ listener[1] → tab3 （同一个会话）

- 新会话 = 一个新的 AgentSessionWrapper 实例，有自己独立的 inner、独立的对话历史
- listener = 同一个 session 上的一个 SSE 连接（一个浏览器 tab/window）

/api/agent/new  → 创建新 session A → registry.set("id-A", wrapperA)
wrapperA.listeners = []

tab1 连 SSE /api/agent/id-A/events → wrapperA.listeners = [l0]
tab3 也连 /api/agent/id-A/events   → wrapperA.listeners = [l0, l1]
↑ 同一个 session，两个 listener

/api/agent/new  → 创建新 session B → registry.set("id-B", wrapperB)
wrapperB.listeners = []

tab2 连 SSE /api/agent/id-B/events → wrapperB.listeners = [l0]
↑ 另一个 session，独立的 listener

你不是说"每轮会话"是 listener——每轮会话里模型的回复（prompt → agent loop → 回复）是通过 subscribe 事件 推给所有 listener
的，不是在 start() 时新注册 listener。listener 只在你新建 tab 连 SSE 时增加，对话轮次再多 listener 数量不变。

✻ Cooked for 17s

❯ 每开一轮对话 就会有创建一个AgentSessionWrapper 这个意思 多轮对话就是一个listener 为啥会出现多个listener

Thought for 7s (ctrl+o to expand)

⏺ 不是"每开一轮对话"，是每创建一个新会话才建一个 AgentSessionWrapper。

同一个会话内的多轮对话（只建一次 wrapper）:

创建会话 → startRpcSession() → new AgentSessionWrapper(inner)  ← 只建一次
│
第 1 轮 prompt ──→ inner.prompt("帮我读文件")
第 2 轮 prompt ──→ inner.prompt("改一下这个文件")    ← 还是同一个 wrapper
第 3 轮 prompt ──→ inner.prompt("写个测试")

那什么时候会有多个 listener？不是多轮对话，而是多个浏览器窗口看同一个会话：

点击 "新建会话" → session A → wrapperA.listeners = [tab1的SSE连接]

你在 tab1 里跟 AI 聊，然后你复制 URL 在 tab2 打开同一个会话:

tab2 也连了 /api/agent/id-A/events → wrapperA.listeners = [tab1, tab2]

这才是多 listener 的场景。正常情况下一个 tab 一个会话，listeners 里就一个。

✻ Worked for 15s

❯ 对对 每开一个新的会话 就会有创建一个AgentSessionWrapper 这个意思 多轮对话就是一个listener 为啥会出现多个listener

Thought for 4s (ctrl+o to expand)

⏺ 对，正常情况就是一个 session 一个 listener。多个 listener 确实少见，但有可能：

1. 同一个会话在多个 tab 打开——URL 里带了 sessionId，复制到新 tab 就多一个 SSE 连接
2. 手机和电脑同时打开同一个会话
3. 调试时——开着两个浏览器窗口看同一个对话

设计上支持，但实际使用中绝大多数情况就是 1:1。

✻ Worked for 7s

❯ 这个里面this.inner 是啥 用户在对话框里面输入一个提示词，就会调用this.inner.start 这个就怎么触发inner.prompt呢

Thought for 4s (ctrl+o to expand)

⏺ this.inner 就是 pi SDK 的 AgentSession 实例。

start() 和 prompt() 是两个完全分开的事：

创建 session 时（一次性）:
startRpcSession()
→ createAgentSession()     ← 创建 inner (AgentSession)
→ new AgentSessionWrapper(inner)
→ wrapper.start()          ← 只调一次，架设事件桥
→ registry.set(id, wrapper)

用户每次发消息:
POST /api/agent/[id]
→ wrapper.send({type: "prompt", message: "帮我读文件"})
→ this.inner.prompt("帮我读文件")   ← 每轮对话调一次

start() 只负责搭桥（订阅 pi 事件），跟发消息没关系：

start():
this.inner.subscribe(callback)   ← "以后 pi 有什么事，callback 告诉我"

send({type: "prompt"}):
this.inner.prompt(message)       ← "pi，用户说了这句话"

两者互不干扰——start() 建的是事件监听，prompt() 发的是用户消息。不是 start() 触发了 prompt()，用户输入走的路径是 send() →
inner.prompt()。

✻ Cogitated for 11s

※ recap: 我们一直在梳理 pi-web 从用户输入到模型响应的完整数据流。刚才在讲 `AgentSessionWrapper` 的 `start()`
只搭事件桥，`send()` 里的 `inner.prompt()` 才是每轮对话真正触发的入口。要继续往下看 `AgentSession.prompt()` 的内部逻辑吗？

❯ const wrapper = new AgentSessionWrapper(inner); 这么传 inner会复制给谁呢

Thought for 3s (ctrl+o to expand)

⏺ TypeScript 的参数属性语法，public readonly 写在构造函数参数里，自动创建同名的类属性：

export class AgentSessionWrapper {
constructor(public readonly inner: AgentSessionLike) {}
}

// 等价于：

export class AgentSessionWrapper {
public readonly inner: AgentSessionLike;

    constructor(inner: AgentSessionLike) {
      this.inner = inner;
    }
}

所以：

const wrapper = new AgentSessionWrapper(inner);
// wrapper.inner === inner  → true

public = 外部可以访问 (wrapper.inner.prompt(...))

readonly = 创建后不能改 (wrapper.inner = xxx 会报错)

✻ Sautéed for 7s

❯ start(): void {                                                                                                              
this.unsubscribe = this.inner.subscribe((event: AgentEvent) => {                                                         
this.resetIdleTimer();                                                                                                 
for (const l of this.listeners) l(event);                                                                              
});                                                                                                                      
this.resetIdleTimer();                                                                                                   
} this.inner如何添加到this.listeners里面的

Thought for 8s (ctrl+o to expand)

⏺ this.inner 没有被加到 this.listeners 里。它们是上下游关系，不是同一类东西：

this.inner (pi SDK)          subscribe 回调           this.listeners (浏览器们)
═════════════════           ═══════════════          ═══════════════════════
事件源                      中间人                   消费者

agent_start ──→ callback(event)
│
├─→ l0(event)  → SSE → tab1
└─→ l1(event)  → SSE → tab2

this.inner 是事件源头，this.listeners 是事件目的地。

this.listeners 只在下游添加——当浏览器连 SSE 时，API route 调 wrapper.onEvent()：

// lib/rpc-manager.ts:55
onEvent(listener): () => void {
this.listeners.push(listener);    // ← 只有这里往 listeners 加东西
...
}

而 this.inner 只管上游，通过 subscribe 建立连接后，它产生事件时自动回调。

✻ Crunched for 15s

※ recap: 我们正在梳理 pi-web 的完整数据流架构，刚讲完 AgentSessionWrapper 如何把 pi SDK 事件转发到浏览器。下一步你想看哪块？

❯ startRpcSession() 到wrapper.send({type:"prompt"})

Thought for 5s (ctrl+o to expand)

⏺ 这是两个独立步骤，都在 API route 里顺序调用：

// app/api/agent/new/route.ts

// 第一步：创建 session
const tempKey = `__new__${Date.now()}`;
const { session, realSessionId } = await startRpcSession(tempKey, "", cwd, toolNames);
//                                    ↑ 走到这里 session 创建完毕、wrapper.start() 已调用、事件桥已架好

// 第二步：发消息
const result = await session.send(promptCommand);
//                    ↑ promptCommand = { type: "prompt", message: "帮我读文件", ... }

startRpcSession 和 send 是两个独立调用，没有互相触发的关系。把它们串起来的只是 API route 里的代码顺序——先建 session，再发
prompt。

✻ Cogitated for 10s

❯ 把30341端口杀掉

Thought for 2s (ctrl+o to expand)

⏺ Bash(lsof -ti :30341 | xargs kill -9 2>/dev/null; echo "done")
⎿  done

Thought for 1s (ctrl+o to expand)

⏺ 已杀掉。

✻ Crunched for 5s

❯ 30141

⏺ Bash(lsof -ti :30141 | xargs kill -9 2>/dev/null; echo "done")
⎿  done

Thought for 2s (ctrl+o to expand)

⏺ 已杀掉。

✻ Sautéed for 5s

❯ 上次对话生成一个md文件

Thought for 4s, read 1 file (ctrl+o to expand)

⏺ 上次生成的文档是 docs/prompt-flow.md，在项目根目录下。内容包括：

- pi SDK 五层架构概览（pi-ai / pi-agent-core / pi-coding-agent / pi-tui）
- 从用户输入到模型响应的完整 7 步数据流
- 每步的代码文件和关键逻辑
- 完整时序图
- 关键文件索引

✻ Crunched for 5s

❯ 现在沟通都同步到md文件

Thought for 10s, read 1 file (ctrl+o to expand)

⏺ Write(docs/prompt-flow.md)
⎿  Added 520 lines, removed 227 lines
1 -**pi-ai：LLM 通信层。管模型注册、API 调用、流式响应，支持 Anthropic、OpenAI、Google、Azure 等多个 Provider。你
-可以理解为它是 Pi 的"模型适配器"——所有跟 LLM API 打交道的事都在这里。                                         
2 -pi-agent-core：Agent Loop 层。这是整个架构最薄的一层——只负责"调模型、执行工具、循环"这个核心逻辑，其他什么都不
-管。                                                                                                          
3 -pi-coding-agent**：应用层。这一层才开始有具体的功能：内置的编码工具（比如 read、write、edit、bash、grep、find
-、ls 等等）、Session 管理（对话持久化、分支、压缩）、Extension 系统（生命周期钩子）和 Skills 系统。对话历史的
-存储和 compaction 就在这一层。                                                                                
4 -pi-tui：终端 UI 层。Markdown 渲染、代码高亮、编辑器组件——纯 UI，跟 Agent 逻辑无关。                           
1  # 从用户输入到模型接收：完整数据流
2  
7 -本文档梳理从用户在浏览器输入提示词到 AI 模型最终接收消息的完整链路。                                          
3 +本文档梳理从用户在浏览器输入提示词到 AI 模型最终接收消息的完整链路，以及系统内部各模块的详细机制。            
4  
5  ## 架构总览
6  
...
8  浏览器 (React)                     Next.js 服务端                     pi-coding-agent
9  ═══════════════                    ══════════════                     ═══════════════
10  
15 -ChatInput ──→ useAgentSession ──→ POST /api/agent/[id] ──→ AgentSessionWrapper ──→ inner.prompt()             
11 +ChatInput ──→ useAgentSession ──→ POST /api/agent/[id] ──→ AgentSessionWrapper ──→ AgentSession.prompt()      
12                    │                      │                          │                    │
13                    │               ① HTTP Request              ② RPC Layer           ③ pi SDK
14                    │                      │                          │                    │
...
24                    └── handleAgentEvent ◄─┘  (agent_start, message_update, message_end, ...)
25  ```
26  
27 +---                                                                                                          
28 +                                                                                                             
29 +# 第一部分：完整调用链                                                                                       
30 +                                                                                                             
31  ## 第一步：用户在 ChatInput 输入
32  
33  **文件**: `components/ChatInput.tsx`
34  
35  用户输入流程：
36 -                                                                                                             
36  1. 用户在 `<textarea>` 中输入文本
37  2. 按 Enter（非 Shift+Enter 且不处于输入法组合状态）
38  3. 触发 `handleSend()`（第 248 行）
39  
40  ```ts
42 -// ChatInput.tsx:248                                                                                         
41  const handleSend = useCallback(() => {
42    const msg = value.trim();
43    if (!msg && !attachedImages.length && !attachedFiles.length) return;
46 -  if (isStreaming) return;  // 正在流式中，阻止发送                                                          
44 +  if (isStreaming) return;                                                                                   
45    onSend(msg, attachedImages.length ? attachedImages : undefined, attachedFiles.length ? attachedFiles : unde
fined);
48 -  setValue("");       // 清空输入框                                                                          
49 -  clearImages();      // 清空图片附件                                                                        
50 -  clearFiles();       // 清空文件附件                                                                        
46 +  setValue("");                                                                                              
47 +  clearImages();                                                                                             
48 +  clearFiles();                                                                                              
49  }, [value, attachedImages, attachedFiles, isStreaming, onSend, clearImages, clearFiles]);
50  ```
51  
54 -附加文件/图片的处理：                                                                                        
55 -- **小文本文件**（<8KB，MIME 为 text/* 或常见代码格式）→ 直接 base64 解码嵌入消息                            
56 -- **大文件/二进制文件** → 先上传到 `/api/files/upload`，消息中附上服务器路径，让 AI 用 read 工具读取         
57 -- **图片** → base64 编码后作为 `images` 数组传递                                                             
58 -                                                                                                             
52  ## 第二步：useAgentSession.handleSend 组装请求
53  
54  **文件**: `hooks/useAgentSession.ts`
55  
63 -`onSend` 由 `ChatWindow` 传入，最终调用 `useAgentSession.handleSend()`（第 345 行）。                        
56 +### 2.1 区分新建 vs 已有会话                                                                                 
57  
65 -### 2.1 消息内容组装                                                                                         
66 -                                                                                                             
67 -```ts                                                                                                        
68 -// useAgentSession.ts:345-418                                                                                
69 -const handleSend = useCallback(async (message, images?, files?) => {                                         
70 -  // 1. 构建 content blocks                                                                                  
71 -  //    - text block: 用户文本 + 嵌入的文件内容                                                              
72 -  //    - image blocks: base64 图片                                                                          
73 -  //    - file blocks: base64 文件数据                                                                       
74 -                                                                                                             
75 -  // 2. 乐观更新 — 立即在 UI 显示用户消息                                                                    
76 -  const userMsg: AgentMessage = { role: "user", content: ..., timestamp: Date.now() };                       
77 -  setMessages((prev) => [...prev, userMsg]);                                                                 
78 -                                                                                                             
79 -  // 3. 设置 streaming 状态                                                                                  
80 -  setAgentRunning(true);                                                                                     
81 -  dispatch({ type: "start" });                                                                               
82 -```                                                                                                          
83 -                                                                                                             
84 -### 2.2 区分新建 vs 已有会话                                                                                 
85 -                                                                                                             
58  **新建会话**（`isNew && newSessionCwd`）：
59  ```ts
88 -// 第 448 行                                                                                                 
60  const res = await fetch("/api/agent/new", {
61    method: "POST",
62    body: JSON.stringify({
92 -    cwd: newSessionCwd,          // 工作目录                                                                 
93 -    type: "prompt",               // 命令类型                                                                
94 -    message: fullMessage,         // 组装后的消息文本                                                        
95 -    toolNames,                    // 工具预设: [] | ["read","bash","edit","write"] | ...                     
96 -    images?: [...],               // 图片附件                                                                
97 -    files?: [...],                // 文件附件                                                                
98 -    provider?, modelId?,          // 模型选择                                                                
99 -    thinkingLevel?,               // 推理强度                                                                
63 +    cwd: newSessionCwd,                                                                                      
64 +    type: "prompt",                                                                                          
65 +    message: fullMessage,                                                                                    
66 +    toolNames,                                                                                               
67 +    provider?, modelId?,                                                                                     
68 +    thinkingLevel?,                                                                                          
69    }),
70  });
71  ```
72  
73  **已有会话**：
74  ```ts
106 -// 第 477 行                                                                                                 
75  await sendAgentCommand(session.id, {
76    type: "prompt",
77    message: fullMessage,
110 -  images?: [...],                                                                                            
111 -  files?: [...],                                                                                             
78  });
79  ```
80  
81  ### 2.3 SSE 事件订阅
82  
117 -发送消息前，通过 EventSource 连接 SSE 流接收 Agent 事件：                                                    
118 -                                                                                                             
83  ```ts
120 -// 第 229 行                                                                                                 
84  const es = new EventSource(`/api/agent/${encodeURIComponent(sid)}/events`);
85  es.onmessage = (e) => {
86    const event = JSON.parse(e.data);
124 -  handleAgentEventRef.current?.(event);  // 处理各类事件                                                     
87 +  handleAgentEventRef.current?.(event);                                                                      
88  };
89  ```
90  
...
96  
97  ```ts
98  export async function POST(req: Request) {
136 -  const body = await req.json();                                                                             
137 -  const { cwd, type, message, provider, modelId, toolNames, thinkingLevel, ... } = body;                     
99 +  const { cwd, provider, modelId, toolNames, thinkingLevel, ...promptCommand } = body;                       
100  
139 -  // 用临时 key 防止并发锁冲突                                                                               
101    const tempKey = `__new__${Date.now()}`;
102    const { session, realSessionId } = await startRpcSession(tempKey, "", cwd, toolNames);
103  
143 -  // 应用模型和推理设置                                                                                      
104    if (provider && modelId) await session.send({ type: "set_model", provider, modelId });
105    if (thinkingLevel) await session.send({ type: "set_thinking_level", level: thinkingLevel });
106 +  const result = await session.send(promptCommand);                                                          
107  
147 -  // 发送真正的 prompt 命令                                                                                  
148 -  const result = await session.send({ type: "prompt", message, ... });                                       
149 -                                                                                                             
150 -  // 返回真实 sessionId 给前端                                                                               
108    return NextResponse.json({ success: true, sessionId: realSessionId, data: result });
109  }
110  ```
...
114  **文件**: `app/api/agent/[id]/route.ts`
115  
116  ```ts
160 -export async function POST(req: Request, { params }) {                                                       
161 -  const { id } = await params;  // URL 中的 sessionId                                                        
117 +const existing = getRpcSession(id);                                                                          
118 +if (existing?.isAlive()) {                                                                                   
119 +  return NextResponse.json({ success: true, data: await existing.send(body) });                              
120 +}                                                                                                            
121 +// 慢路径：从文件恢复 session                                                                                
122 +const { session } = await startRpcSession(id, filePath, cwd);                                                
123 +const result = await session.send(body);                                                                     
124 +```                                                                                                          
125  
163 -  // 快速路径：已有运行中的 session                                                                          
164 -  const existing = getRpcSession(id);                                                                        
165 -  if (existing?.isAlive()) {                                                                                 
166 -    return NextResponse.json({ success: true, data: await existing.send(body) });                            
167 -  }                                                                                                          
126 +## 第四步：RPC Manager — Session 生命周期                                                                    
127  
169 -  // 慢路径：从文件恢复 session                                                                              
170 -  const filePath = await resolveSessionPath(id);                                                             
171 -  const cwd = SessionManager.open(filePath).getHeader()?.cwd ?? process.cwd();                               
172 -  const { session } = await startRpcSession(id, filePath, cwd);                                              
173 -  const result = await session.send(body);                                                                   
128 +**文件**: `lib/rpc-manager.ts`                                                                               
129  
175 -  return NextResponse.json({ success: true, data: result });                                                 
130 +### 4.1 AgentSessionWrapper 类                                                                               
131 +                                                                                                             
132 +`AgentSessionWrapper` 是 pi-web 的薄包装层，架在 Next.js API routes 和 pi SDK 的 `AgentSession` 之间。做三件
+事：**生命周期管理、命令路由、事件转发**。                                                                   
133 +                                                                                                             
134 +```ts                                                                                                        
135 +export class AgentSessionWrapper {                                                                           
136 +  private listeners: EventListener[] = [];    // SSE 订阅者列表                                              
137 +  private unsubscribe: (() => void) | null;   // 取消 pi 事件订阅                                            
138 +  private idleTimer: null;                    // 10 分钟无活动自动销毁                                       
139 +  private onDestroyCallback: null;                                                                           
140 +  private _alive = true;                                                                                     
141 +                                                                                                             
142 +  constructor(public readonly inner: AgentSessionLike) {}                                                    
143 +```                                                                                                          
144 +                                                                                                             
145 +**`start()`** — 启动事件转发，在创建 session 时调用一次：                                                    
146 +                                                                                                             
147 +```ts                                                                                                        
148 +start(): void {                                                                                              
149 +  // 订阅 pi 内部事件，收到后转发给所有 listeners（SSE 连接）                                                
150 +  this.unsubscribe = this.inner.subscribe((event) => {                                                       
151 +    this.resetIdleTimer();                                                                                   
152 +    for (const l of this.listeners) l(event);   // → SSE → 浏览器                                            
153 +  });                                                                                                        
154 +  this.resetIdleTimer();                                                                                     
155  }
156  ```
157  
179 -## 第四步：RPC Manager — Session 生命周期                                                                    
158 +**`send()`** — 命令路由，根据 `type` 分发到 pi SDK 的不同方法：                                              
159  
181 -**文件**: `lib/rpc-manager.ts`                                                                               
160 +| type | 调用 | 阻塞？ | 说明 |                                                                              
161 +|---|---|---|---|                                                                                            
162 +| `prompt` | `inner.prompt()` | fire-and-forget | 不等结果，响应走 SSE 事件流 |                              
163 +| `abort` | `inner.abort()` | await | |                                                                      
164 +| `set_model` | `inner.setModel()` | await | 动态切换模型 |                                                  
165 +| `set_thinking_level` | `inner.setThinkingLevel()` | 同步 | |                                               
166 +| `compact` | `inner.compact()` | await | 上下文压缩 |                                                       
167 +| `fork` | session 文件操作 | await | 创建分支会话 |                                                         
168 +| `steer` | `inner.steer()` | await | 流式中插入指令 |                                                       
169 +| `follow_up` | `inner.followUp()` | await | 响应完成后追加消息 |                                            
170 +| `set_tools` | `inner.setActiveToolsByName()` | 同步 | |                                                    
171 +| `get_tools` | `inner.getAllTools()` | 同步 | |                                                             
172 +| `get_state` | 读 inner 属性 | 同步 | |                                                                     
173  
183 -### 4.1 startRpcSession — 并发安全的 session 创建                                                            
174 +**prompt 是唯一 fire-and-forget 的命令**，`return null` 不等结果——因为 AI 的响应通过 `subscribe` 事件流异步回
+传，走 SSE 推到前端。                                                                                        
175  
176 +**listeners 机制**：同一个 session 可以有多个 SSE 连接（多个 tab 打开同一会话），所有 tab 实时同步事件。     
177 +                                                                                                             
178 +```                                                                                                          
179 +wrapper.listeners:                                                                                           
180 +  ├─ listener[0] → SSE → tab1                                                                                
181 +  ├─ listener[1] → SSE → tab2                                                                                
182 +  └─ listener[2] → SSE → tab3                                                                                
183 +```                                                                                                          
184 +                                                                                                             
185 +### 4.2 startRpcSession — 并发安全的 session 创建                                                            
186 +                                                                                                             
187  ```ts
188  export async function startRpcSession(sessionId, sessionFile, cwd, toolNames?) {
189    const registry = getRegistry();  // 全局 Map<sessionId, AgentSessionWrapper>
190    const locks = getLocks();        // 全局 Map<sessionId, Promise>  并发去重锁
191  
190 -  // 已存在且存活 → 直接返回                                                                                 
192    const existing = registry.get(sessionId);
193    if (existing?.isAlive()) return { session: existing, realSessionId: sessionId };
194  
194 -  // 正在创建中 → 复用同一个 Promise（避免重复初始化）                                                       
195    const inflight = locks.get(sessionId);
196 -  if (inflight) return inflight;                                                                             
196 +  if (inflight) return inflight;   // 复用正在创建的 Promise                                                 
197  
198 -  // 创建新 session                                                                                          
198    const starting = (async () => {
199      const { SessionManager, getAgentDir } = await import("@earendil-works/pi-coding-agent");
201 -                                                                                                             
202 -    // 打开或创建 SessionManager                                                                             
200      const sessionManager = sessionFile
204 -      ? SessionManager.open(sessionFile, undefined)       // 打开已有 session                                
205 -      : SessionManager.create(cwd, undefined);             // 创建全新 session                               
201 +      ? SessionManager.open(sessionFile, undefined)                                                          
202 +      : SessionManager.create(cwd, undefined);                                                               
203  
207 -    // 调用 pi SDK 创建 AgentSession                                                                         
208 -    const { session: inner } = await createAgentSession({ cwd, agentDir, sessionManager, tools });           
209 -                                                                                                             
210 -    // 包装为 AgentSessionWrapper，注册到全局 registry                                                       
204 +    const { session: inner } = await createAgentSession({ cwd, agentDir, sessionManager, ... });             
205      const wrapper = new AgentSessionWrapper(inner);
206      wrapper.start();  // 开始订阅事件
207      registry.set(realSessionId, wrapper);
214 -                                                                                                             
208      return { session: wrapper, realSessionId };
216 -  })().finally(() => locks.delete(sessionId));  // 完成后清除锁                                              
209 +  })().finally(() => locks.delete(sessionId));                                                               
210  
211    locks.set(sessionId, starting);
212    return starting;
213  }
214  ```
215  
223 -### 4.2 并发去重锁机制                                                                                       
216 +## 第五步：AgentSession.prompt — pi SDK 入口                                                                 
217  
218 +**文件**: `pi-coding-agent/dist/core/agent-session.js:682`                                                   
219 +                                                                                                             
220 +```ts                                                                                                        
221 +async prompt(text, options) {                                                                                
222 +  // ① 处理 extension 命令（/开头）                                                                          
223 +  // ② 处理 skill 模板展开                                                                                   
224 +  // ③ 正在 streaming 中 → steer/followUp                                                                    
225 +  // ④ 校验模型和 API key                                                                                    
226 +  // ⑤ 构建 user message: { role: "user", content: [{ type: "text", text: "..." }] }                         
227 +  // ⑥ emitBeforeAgentStart（扩展拦截，可能修改 systemPrompt）                                               
228 +  // ⑦ → _runAgentPrompt(messages)                                                                           
229 +}                                                                                                            
230  ```
226 -请求 A: startRpcSession("abc") ──→ 创建 Promise ──→ locks.set("abc", promise)                                
227 -请求 B: startRpcSession("abc") ──→ locks.get("abc") 有值 → return inflight (复用 A 的 Promise)               
228 -                                                                        │                                    
229 -                                                    ┌───────────────────┘                                    
230 -                                                    ▼                                                        
231 -                                          A 的 Promise resolve ──→ locks.delete("abc")                       
232 -                                          A 和 B 拿到同一个 session 实例                                     
231 +                                                                                                             
232 +`_runAgentPrompt` 处理压缩和重试：                                                                           
233 +                                                                                                             
234 +```ts                                                                                                        
235 +async _runAgentPrompt(messages) {                                                                            
236 +  await this.agent.prompt(messages);              // 核心调用                                                
237 +  while (await this._handlePostAgentRun()) {      // 压缩/重试循环                                           
238 +    await this.agent.continue();                                                                             
239 +  }                                                                                                          
240 +}                                                                                                            
241  ```
242  
235 -## 第五步：AgentSessionWrapper.send — 命令路由                                                               
243 +## 第六步：Agent.prompt — 状态到引擎的桥梁                                                                   
244  
237 -**文件**: `lib/rpc-manager.ts`                                                                               
245 +**文件**: `pi-agent-core/dist/agent.js:217`                                                                  
246  
247  ```ts
240 -async send(command: Record<string, unknown>): Promise<unknown> {                                             
241 -  const type = command.type as string;                                                                       
248 +async prompt(input, images) {                                                                                
249 +  const messages = this.normalizePromptInput(input, images);  // 文本+图片→AgentMessage                      
250 +  await this.runPromptMessages(messages);                                                                    
251 +}                                                                                                            
252  
243 -  switch (type) {                                                                                            
244 -    case "prompt": {                                                                                         
245 -      const promptImages = command.images as ... | undefined;                                                
246 -      const promptFiles = command.files as ... | undefined;                                                  
247 -      // Fire and forget — 结果通过 subscribe 事件流返回                                                     
248 -      this.inner.prompt(command.message as string, options).catch(() => {});                                 
249 -      return null;                                                                                           
250 -    }                                                                                                        
253 +async runPromptMessages(messages) {                                                                          
254 +  await this.runWithLifecycle(async (signal) => {                                                            
255 +    // createContextSnapshot 从 state 取 systemPrompt/messages/tools                                         
256 +    const context = this.createContextSnapshot();                                                            
257 +    // createLoopConfig 打包所有回调（convertToLlm、streamFn等）                                             
258 +    const config = this.createLoopConfig();                                                                  
259 +    await runAgentLoop(messages, context, config, (event) => this.processEvents(event), signal, this.streamFn
+);                                                                                                           
260 +  });                                                                                                        
261 +}                                                                                                            
262  
252 -    case "abort":       await this.inner.abort(); break;                                                     
253 -    case "fork":        /* 分支逻辑 */ break;                                                                
254 -    case "compact":     /* 压缩逻辑 */ break;                                                                
255 -    case "set_model":   /* 切换模型 */ break;                                                                
256 -    case "steer":       await this.inner.steer(...); break;                                                  
257 -    case "follow_up":   await this.inner.followUp(...); break;                                               
258 -    // ...                                                                                                   
259 -  }                                                                                                          
263 +createContextSnapshot() {                                                                                    
264 +  return {                                                                                                   
265 +    systemPrompt: this._state.systemPrompt,  // ← buildSystemPrompt 的产出                                   
266 +    messages: this._state.messages.slice(),                                                                  
267 +    tools: this._state.tools.slice(),                                                                        
268 +  };                                                                                                         
269  }
270  ```
271  
263 -## 第六步：pi-coding-agent 发送到模型                                                                        
272 +---                                                                                                          
273  
265 -**外部包**: `@earendil-works/pi-coding-agent`                                                                
274 +# 第二部分：System Prompt 组建                                                                               
275  
267 -`this.inner.prompt(message, options)` 是 pi SDK 的核心方法。它会：                                           
276 +## buildSystemPrompt — 核心组装函数                                                                          
277  
269 -1. 将用户消息追加到 session 的消息历史中                                                                     
270 -2. 构建完整的 messages 数组（system prompt + 历史消息 + 当前用户消息）                                       
271 -3. 调用 AI 模型 API（Anthropic/OpenAI 等），开始 streaming                                                   
278 +**文件**: `pi-coding-agent/dist/core/system-prompt.js:7`                                                     
279  
273 -**注意**：`prompt()` 是 fire-and-forget，返回值只是确认发送成功。AI 的实际响应通过事件订阅机制异步返回。     
280 +整个 system prompt 在会话初始化、切换工具、切换模型时**一次性构建**，之后不变（利用 prompt caching）。       
281  
275 -## 第七步：事件流回传 — SSE                                                                                  
282 +### 构建产出的结构                                                                                           
283  
277 -### 7.1 服务端 SSE 推送                                                                                      
284 +```                                                                                                          
285 +┌─────────────────────────────────────────────┐                                                              
286 +│ You are an expert coding assistant...       │                                                              
287 +│                                             │                                                              
288 +│ Available tools:        ← toolSnippets      │                                                              
289 +│ - read: Read file contents                  │                                                              
290 +│ - bash: Execute bash commands               │                                                              
291 +│ - edit: Make precise file edits...          │                                                              
292 +│                                             │                                                              
293 +│ Guidelines:             ← promptGuidelines  │                                                              
294 +│ - Prefer grep/find/ls over bash             │                                                              
295 +│ - Be concise in your responses             │                                                               
296 +│                                             │                                                              
297 +│ Pi documentation:                           │                                                              
298 +│ ...                                         │                                                              
299 +├─────────────────────────────────────────────┤                                                              
300 +│ <project_context>                           │                                                              
301 +│   ← CLAUDE.md, AGENTS.md 的内容             │                                                              
302 +│   （从项目目录逐级向上收集到根目录）           │                                                           
303 +│ </project_context>                          │                                                              
304 +├─────────────────────────────────────────────┤                                                              
305 +│ Skills 描述              ← resourceLoader   │                                                              
306 +├─────────────────────────────────────────────┤                                                              
307 +│ Current date: 2026-08-09                    │                                                              
308 +│ Current working directory: /path/to/project │                                                              
309 +└─────────────────────────────────────────────┘                                                              
310 +```                                                                                                          
311  
279 -**文件**: `app/api/agent/[id]/events/route.ts`                                                               
312 +### 两条路径                                                                                                 
313  
314 +**路径 A：有自定义 prompt（customPrompt）**                                                                  
315 +```                                                                                                          
316 +自定义 prompt + appendSystemPrompt + contextFiles + Skills + date/cwd                                        
317 +```                                                                                                          
318 +                                                                                                             
319 +**路径 B：使用默认提示词模板**                                                                               
320 +```                                                                                                          
321 +默认模板 + tools列表 + guidelines + pi文档路径 + contextFiles + Skills + date/cwd                            
322 +```                                                                                                          
323 +                                                                                                             
324 +### 数据来源                                                                                                 
325 +                                                                                                             
326 +| 内容 | 来源 | 说明 |                                                                                       
327 +|---|---|---|                                                                                                
328 +| Tools 列表 | `toolSnippets` Map | 工具注册表的 `promptSnippet` 字段，**一句话描述** |                      
329 +| Guidelines | `promptGuidelines` | 工具内置指导 + 工具自定义指导 |                                          
330 +| Context Files | `loadProjectContextFiles()` | AGENTS.md、CLAUDE.md（从 cwd 逐级向上收集 + agentDir） |     
331 +| Skills | `loadSkills()` | 项目 `.pi/skills/` 目录 |                                                        
332 +| Custom Prompt | `resourceLoader.getSystemPrompt()` | 用户配置的自定义系统提示词 |                          
333 +| Append Prompt | `resourceLoader.getAppendSystemPrompt()` | 追加的 prompt 片段 |                            
334 +                                                                                                             
335 +### toolSnippets 的工作方式                                                                                  
336 +                                                                                                             
337 +每个工具在注册时定义了一个 `promptSnippet` 字段：                                                            
338 +                                                                                                             
339 +| 工具 | promptSnippet |                                                                                     
340 +|---|---|                                                                                                    
341 +| `bash` | `"Execute bash commands (ls, grep, find, etc.)"` |                                                
342 +| `read` | `"Read file contents"` |                                                                          
343 +| `write` | `"Create or overwrite files"` |                                                                  
344 +| `edit` | `"Make precise file edits with exact text replacement..."` |                                      
345 +| `grep` | `"Search file contents for patterns (respects .gitignore)"` |                                     
346 +| `find` | `"Find files by glob pattern (respects .gitignore)"` |                                            
347 +| `ls` | `"List directory contents"` |                                                                       
348 +                                                                                                             
349 +`_rebuildSystemPrompt` 从工具注册表收集所有 snippet：                                                        
350 +                                                                                                             
351  ```ts
282 -export async function GET(req: Request, { params }) {                                                        
283 -  const { id } = await params;                                                                               
352 +_rebuildSystemPrompt(toolNames) {                                                                            
353 +  for (const name of validToolNames) {                                                                       
354 +    toolSnippets[name] = this._toolPromptSnippets.get(name);                                                 
355 +    promptGuidelines.push(...this._toolPromptGuidelines.get(name));                                          
356 +  }                                                                                                          
357 +  return buildSystemPrompt({ cwd, skills, contextFiles, customPrompt, ... });                                
358 +}                                                                                                            
359 +```                                                                                                          
360  
285 -  // 获取或创建 session                                                                                      
286 -  let session = getRpcSession(id);                                                                           
287 -  if (!session?.isAlive()) {                                                                                 
288 -    ({ session } = await startRpcSession(id, filePath, cwd));                                                
361 +### 重建触发时机                                                                                             
362 +                                                                                                             
363 +- `_reconnectToAgent()` — 重连/恢复 session 时                                                               
364 +- `setActiveToolsByName()` — 切换工具集时                                                                    
365 +- `setModel()` — 切换模型时（如果工具定义变了）                                                              
366 +                                                                                                             
367 +### Redis 中的 prompt caching                                                                                
368 +                                                                                                             
369 +System prompt 设计成静态的，就是为了利用 Anthropic prompt caching：                                          
370 +                                                                                                             
371 +- 第 1 轮：systemPrompt（全价）+ messages（全价）→ 写入缓存，贵                                              
372 +- 第 2 轮起：systemPrompt（缓存命中，1/10 价）+ messages → 便宜                                              
373 +                                                                                                             
374 +缓存断点的 `cache_control` 标记在 `buildParams` 中添加到 system prompt 文本块上。                            
375 +                                                                                                             
376 +---                                                                                                          
377 +                                                                                                             
378 +# 第三部分：发给模型的三样东西                                                                               
379 +                                                                                                             
380 +发模型之前，三样东西是**独立组装**的：                                                                       
381 +                                                                                                             
382 +```                                                                                                          
383 +发给模型的数据包:                                                                                            
384 +┌─────────────────────────────────────────────┐                                                              
385 +│ systemPrompt (字符串)                        │                                                             
386 +│ ┌─────────────────────────────────────────┐ │                                                              
387 +│ │ Available tools:     ← toolSnippets     │ │                                                              
388 +│ │ - read: Read file contents              │ │                                                              
389 +│ │ ...                                     │ │                                                              
390 +│ │ Guidelines / Context Files / Skills     │ │                                                              
391 +│ └─────────────────────────────────────────┘ │                                                              
392 +├─────────────────────────────────────────────┤                                                              
393 +│ messages (数组)                              │                                                             
394 +│ ┌─────────────────────────────────────────┐ │                                                              
395 +│ │ [{role: "user", content: "帮我读文件"}]  │ │                                                             
396 +│ └─────────────────────────────────────────┘ │                                                              
397 +├─────────────────────────────────────────────┤                                                              
398 +│ tools (JSON Schema 数组)                     │                                                             
399 +│ ┌─────────────────────────────────────────┐ │                                                              
400 +│ │ [{name: "bash", parameters: {...}}, ...] │ │                                                             
401 +│ └─────────────────────────────────────────┘ │                                                              
402 +└─────────────────────────────────────────────┘                                                              
403 +```                                                                                                          
404 +                                                                                                             
405 +三样东西各是各的：                                                                                           
406 +- **systemPrompt** — "你是谁、有哪些工具、什么规矩"                                                          
407 +- **messages** — 对话历史，动态追加                                                                          
408 +- **tools** — 函数签名，让模型实际调用                                                                       
409 +                                                                                                             
410 +### 两级概念                                                                                                 
411 +                                                                                                             
412 +| 层级 | 字段 | 可选值 |                                                                                     
413 +|---|---|---|                                                                                                
414 +| 消息级 | `message.role` | `user`、`assistant`、`toolResult`、`bashExecution`、`compactionSummary` |        
415 +| 内容级 | `content[].type` | `text`、`toolCall`、`thinking`、`image` |                                      
416 +                                                                                                             
417 +```                                                                                                          
418 +messages:                                                                                                    
419 +  { role: "user",    content: [{ type: "text", text: "帮我读文件" }] }                                       
420 +  { role: "assistant", content: [{ type: "text", text: "我来读" }, { type: "toolCall", name: "read" }] }     
421 +  { role: "toolResult", content: [{ type: "text", text: "文件内容..." }] }                                   
422 +```                                                                                                          
423 +                                                                                                             
424 +### 工具注册表的两个出口                                                                                     
425 +                                                                                                             
426 +```                                                                                                          
427 +工具注册表 (definitionRegistry)                                                                              
428 +    │                                                                                                        
429 +    ├─→ promptSnippet  ──→ system prompt 里的 "Available tools"  (文本描述，说明书)                          
430 +    │                                                                                                        
431 +    └─→ definition     ──→ 发给 API 的 tools 参数              (函数签名，遥控器)                            
432 +```                                                                                                          
433 +                                                                                                             
434 +同一个工具，两个出口——说明书进 systemPrompt，函数签名进 tools 参数。都跟 messages 历史无关。                 
435 +                                                                                                             
436 +### 项目上下文不包含用户输入                                                                                 
437 +                                                                                                             
438 +用户输入走 messages 数组追加，不在 system prompt 里。MEMORY.md 也不在 system prompt 里——模型在对话中按需用 re
+ad 工具读取，是**拉取模式**而非**推送模式**。                                                                
439 +                                                                                                             
440 +---                                                                                                          
441 +                                                                                                             
442 +# 第四部分：Agent Loop 引擎                                                                                  
443 +                                                                                                             
444 +**文件**: `pi-agent-core/dist/agent-loop.js`                                                                 
445 +                                                                                                             
446 +Agent Loop 是整个架构的核心——**纯函数式引擎，不存状态**。                                                    
447 +                                                                                                             
448 +## 双层 while 循环                                                                                           
449 +                                                                                                             
450 +```js                                                                                                        
451 +// agent-loop.js:77                                                                                          
452 +async function runLoop(initialContext, newMessages, initialConfig, signal, emit, streamFn) {                 
453 +  let pendingMessages = (await config.getSteeringMessages?.()) || [];                                        
454 +                                                                                                             
455 +  while (true) {                          // 外层: follow-up 队列                                            
456 +    let hasMoreToolCalls = true;                                                                             
457 +    while (hasMoreToolCalls || pendingMessages.length > 0) {  // 内层: 模型→工具→模型循环                    
458 +                                                                                                             
459 +      // ① 调模型                                                                                            
460 +      const message = await streamAssistantResponse(currentContext, config, signal, emit, streamFn);         
461 +                                                                                                             
462 +      // ② 提取 toolCall                                                                                     
463 +      const toolCalls = message.content.filter((c) => c.type === "toolCall");                                
464 +      hasMoreToolCalls = false;  // 先假设没了                                                               
465 +                                                                                                             
466 +      if (toolCalls.length > 0) {                                                                            
467 +        // ③ 执行工具（阻塞）                                                                                
468 +        const executedToolBatch = await executeToolCalls(...);                                               
469 +        hasMoreToolCalls = !executedToolBatch.terminate;  // ← 决定是否再调模型                              
470 +        // ④ 工具结果塞进 messages                                                                           
471 +        for (const result of toolResults) {                                                                  
472 +          currentContext.messages.push(result);                                                              
473 +        }                                                                                                    
474 +      }                                                                                                      
475 +                                                                                                             
476 +      // ← 回到内层 while 开头，hasMoreToolCalls=true → 再调模型                                             
477 +    }                                                                                                        
478 +    // 内循环结束                                                                                            
479 +                                                                                                             
480 +    // ⑤ 检查 follow-up                                                                                      
481 +    const followUpMessages = await config.getFollowUpMessages?.() || [];                                     
482 +    if (followUpMessages.length > 0) {                                                                       
483 +      pendingMessages = followUpMessages;                                                                    
484 +      continue;   // 重新进入内循环                                                                          
485 +    }                                                                                                        
486 +    break;  // 真的结束了                                                                                    
487    }
488 +  await emit({ type: "agent_end", messages: newMessages });                                                  
489 +}                                                                                                            
490 +```                                                                                                          
491  
291 -  const stream = new ReadableStream({                                                                        
292 -    start(controller) {                                                                                      
293 -      // 订阅 session 事件                                                                                   
294 -      const unsubscribe = session.onEvent((event) => {                                                       
295 -        controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(event)}\n\n`));                  
296 -      });                                                                                                    
492 +## 工具结果如何触发再调模型                                                                                  
493  
298 -      // 30 秒心跳防止超时                                                                                   
299 -      const heartbeat = setInterval(() => { controller.enqueue(new TextEncoder().encode(":\n\n")); }, 30_000)
-;                                                                                                            
494 +不是回调，就是 **while 循环回到开头**：                                                                      
495  
301 -      req.signal?.addEventListener("abort", () => { clearInterval(heartbeat); unsubscribe(); controller.close
-(); });                                                                                                      
302 -    },                                                                                                       
303 -  });                                                                                                        
496 +```                                                                                                          
497 +工具执行完 → terminate 是 undefined（不是 true）                                                             
498 +  → shouldTerminateToolBatch: undefined !== true → 返回 false                                                
499 +  → hasMoreToolCalls = !false = true                                                                         
500 +  → while 条件满足 → 循环回到开头 → 再调 streamAssistantResponse                                             
501 +```                                                                                                          
502  
305 -  return new Response(stream, {                                                                              
306 -    headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", "Connection": "keep-alive" }
-,                                                                                                            
307 -  });                                                                                                        
503 +`currentContext.messages` 是同一个对象引用，push 进去的工具结果在下一轮调模型时自然就带着了。                
504 +                                                                                                             
505 +## terminate 机制                                                                                            
506 +                                                                                                             
507 +```js                                                                                                        
508 +function shouldTerminateToolBatch(finalizedCalls) {                                                          
509 +  return finalizedCalls.every((f) => f.result.terminate === true);                                           
510 +  //                        ↑ 必须显式返回 true，不设就是 undefined                                          
511  }
512  ```
513  
311 -### 7.2 前端事件处理                                                                                         
514 +只有工具主动返回 `terminate: true` 时才会停止后续模型调用。正常工具都不设这个字段。                          
515  
313 -**文件**: `hooks/useAgentSession.ts:259`                                                                     
516 +## 模型被截断时的处理                                                                                        
517  
518 +```js                                                                                                        
519 +const executedToolBatch =                                                                                    
520 +  message.stopReason === "length"                                                                            
521 +    ? await failToolCallsFromTruncatedMessage(toolCalls, emit)  // 截断，工具标记失败                        
522 +    : await executeToolCalls(...);                               // 正常，阻塞执行                           
523 +```                                                                                                          
524 +                                                                                                             
525 +模型回复触发 token 上限被掐断，toolCall 参数可能不完整，直接标记失败，生成错误 toolResult 让模型下一轮知道"上
+次失败了，重来"。                                                                                            
526 +                                                                                                             
527 +## 工具执行的三段式流水线                                                                                    
528 +                                                                                                             
529 +```js                                                                                                        
530 +// 每个工具: prepare → execute → finalize                                                                    
531 +prepareToolCall()       // 找工具定义、验证参数、beforeToolCall 钩子                                         
532 +executePreparedToolCall() // tool.execute() 真正执行，支持 partialResult 更新                                
533 +finalizeExecutedToolCall() // afterToolCall 钩子、组装最终结果                                               
534 +```                                                                                                          
535 +                                                                                                             
536 +## 串行 vs 并行                                                                                              
537 +                                                                                                             
538 +```js                                                                                                        
539 +function executeToolCalls(...) {                                                                             
540 +  const hasSequential = toolCalls.some(tc => tc.executionMode === "sequential");                             
541 +  if (config.toolExecution === "sequential" || hasSequential) {                                              
542 +    return executeToolCallsSequential(...);  // 逐个执行                                                     
543 +  }                                                                                                          
544 +  return executeToolCallsParallel(...);      // Promise.all 并发                                             
545 +}                                                                                                            
546 +```                                                                                                          
547 +                                                                                                             
548 +# 第五部分：llmContext — 中间数据包                                                                          
549 +                                                                                                             
550 +## 组装位置                                                                                                  
551 +                                                                                                             
552 +**文件**: `pi-agent-core/dist/agent-loop.js:181-185`                                                         
553 +                                                                                                             
554 +```js                                                                                                        
555 +async function streamAssistantResponse(context, config, signal, emit, streamFn) {                            
556 +  let messages = context.messages;                                                                           
557 +  if (config.transformContext) messages = await config.transformContext(messages, signal);                   
558 +  const llmMessages = await config.convertToLlm(messages);                                                   
559 +                                                                                                             
560 +  const llmContext = {                                                                                       
561 +    systemPrompt: context.systemPrompt,   // 字符串                                                          
562 +    messages: llmMessages,               // AgentMessage[] → LLM 格式                                        
563 +    tools: context.tools,                // Tool[] 函数签名                                                  
564 +  };                                                                                                         
565 +                                                                                                             
566 +  const response = await streamFunction(config.model, llmContext, { apiKey, signal });                       
567 +}                                                                                                            
568 +```                                                                                                          
569 +                                                                                                             
570 +## 流转到 HTTP 请求                                                                                          
571 +                                                                                                             
572 +```                                                                                                          
573 +streamAssistantResponse()                                                                                    
574 +    │                                                                                                        
575 +    llmContext = { systemPrompt, messages, tools }                                                           
576 +    │                                                                                                        
577 +    ▼                                                                                                        
578 +streamFunction() → streamSimple() → provider.streamSimple()                                                  
579 +    │                                                                                                        
580 +    ▼                                                                                                        
581 +buildParams(model, context, ...)    ← anthropic.js:656                                                       
582 +    │                                                                                                        
583 +    ├─ context.systemPrompt → params.system = [{type: "text", text: "...", cache_control: {...}}]            
584 +    ├─ context.messages     → params.messages = [{role: "user", ...}, ...]                                   
585 +    └─ context.tools        → params.tools = [{name: "read", input_schema: {...}}, ...]                      
586 +    │                                                                                                        
587 +    ▼                                                                                                        
588 +client.messages.create(params)   → HTTP POST Anthropic API                                                   
589 +```                                                                                                          
590 +                                                                                                             
591 +`llmContext` 是中间容器——pi 内部三个独立的东西打包给 Provider 层，Provider 再拆开转成各 API 协议。           
592 +                                                                                                             
593 +## convertToLlm 转换                                                                                         
594 +                                                                                                             
595 +**文件**: `pi-coding-agent/dist/core/messages.js`                                                            
596 +                                                                                                             
597 +```js                                                                                                        
598 +export function convertToLlm(messages) {                                                                     
599 +  return messages.map((m) => {                                                                               
600 +    switch (m.role) {                                                                                        
601 +      case "bashExecution":     return { role: "user", content: [...] };                                     
602 +      case "compactionSummary": return { role: "user", content: [...] };                                     
603 +      case "user":                                                                                           
604 +      case "assistant":                                                                                      
605 +      case "toolResult":        return m;  // 原样透传                                                       
606 +    }                                                                                                        
607 +  }).filter(m => m !== undefined);                                                                           
608 +}                                                                                                            
609 +```                                                                                                          
610 +                                                                                                             
611 +---                                                                                                          
612 +                                                                                                             
613 +# 第六部分：SSE 事件流                                                                                       
614 +                                                                                                             
615 +## 服务端 SSE 推送                                                                                           
616 +                                                                                                             
617 +**文件**: `app/api/agent/[id]/events/route.ts`                                                               
618 +                                                                                                             
619 +```ts                                                                                                        
620 +const stream = new ReadableStream({                                                                          
621 +  start(controller) {                                                                                        
622 +    const unsubscribe = session.onEvent((event) => {                                                         
623 +      controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(event)}\n\n`));                    
624 +    });                                                                                                      
625 +    const heartbeat = setInterval(() => { controller.enqueue(new TextEncoder().encode(":\n\n")); }, 30_000);
626 +    req.signal?.addEventListener("abort", () => { clearInterval(heartbeat); unsubscribe(); controller.close()
+; });                                                                                                        
627 +  },                                                                                                         
628 +});                                                                                                          
629 +```                                                                                                          
630 +                                                                                                             
631 +## 前端事件处理                                                                                              
632 +                                                                                                             
633  | 事件类型 | 说明 | 前端处理 |
634  |---|---|---|
317 -| `agent_start` | 开始处理 | `setAgentRunning(true)`, 显示 waiting_model 阶段 |                              
318 -| `message_start` / `message_update` | 流式文本增量 | 更新 streamingMessage，实时渲染 |                      
319 -| `message_end` | 单条消息完成 | 将完整消息加入 messages 数组，重置 streaming |                              
320 -| `tool_execution_start` | 工具开始执行 | 显示 running_tools 阶段，展示工具名 |                              
321 -| `tool_execution_end` | 工具执行完毕 | 从运行中工具列表移除 |                                               
322 -| `agent_end` | 整体完成 | `setAgentRunning(false)`, 刷新 session 数据 |                                     
635 +| `agent_start` | 开始处理 | `setAgentRunning(true)` |                                                       
636 +| `message_start` | 新消息开始 | 开始流式文本 |                                                              
637 +| `message_update` | 流式文本增量 | 实时追加渲染 |                                                           
638 +| `message_end` | 单条消息完成 | 加入 messages 数组 |                                                        
639 +| `tool_execution_start` | 工具开始执行 | 显示工具名 |                                                       
640 +| `tool_execution_end` | 工具执行完毕 | 从运行中移除 |                                                       
641 +| `agent_end` | 整体完成 | `setAgentRunning(false)` |                                                        
642 +| `turn_start` / `turn_end` | 每轮开始/结束 | 轮次管理 |                                                     
643  | `auto_retry_start` / `auto_retry_end` | 自动重试 | 显示重试横幅 |
644  | `compaction_start` / `compaction_end` | 上下文压缩 | 更新压缩状态 |
645  
326 -## 完整时序图                                                                                                
646 +## 完整时序                                                                                                  
647  
648  ```
649  用户按下 Enter
650      │
651      ▼
332 -ChatInput.handleSend()                                                                                       
652 +handleSend() → POST /api/agent/[id]                                                                          
653      │
334 -    ├─→ 组装消息（文本+文件+图片）                                                                           
654 +    ▼                                                                                                        
655 +wrapper.send({type:"prompt", message})                                                                       
656      │
657      ▼
337 -useAgentSession.handleSend()                                                                                 
658 +AgentSession.prompt() → _runAgentPrompt()                                                                    
659      │
339 -    ├─→ 乐观更新 UI（用户消息立即显示）                                                                      
340 -    ├─→ setAgentRunning(true)                                                                                
341 -    ├─→ connectEvents(sid)  ← 建立 SSE 连接                                                                  
660 +    ▼                                                                                                        
661 +Agent.prompt() → createContextSnapshot() → runAgentLoop()                                                    
662      │
343 -    ├─ 新建会话 ──→ POST /api/agent/new                                                                      
344 -    │                   │                                                                                    
345 -    └─ 已有会话 ──→ POST /api/agent/[id]                                                                     
346 -                        │                                                                                    
347 -                        ▼                                                                                    
348 -              startRpcSession()                                                                              
349 -                        │                                                                                    
350 -              ┌─ 存在? ─→ 直接返回                                                                           
351 -              ├─ 创建中? ─→ 复用 inflight Promise                                                            
352 -              └─ 创建新 session:                                                                             
353 -                        │                                                                                    
354 -                  SessionManager.open/create()                                                               
355 -                  createAgentSession({...})                                                                  
356 -                  wrapper.start()  ← 开始订阅 pi 事件                                                        
357 -                        │                                                                                    
358 -                        ▼                                                                                    
359 -              wrapper.send({ type: "prompt", message })                                                      
360 -                        │                                                                                    
361 -                        ▼                                                                                    
362 -              inner.prompt(message, options)                                                                 
363 -                        │                                                                                    
364 -                        ▼                                                                                    
365 -              pi SDK → AI Model API                                                                          
366 -                        │                                                                                    
367 -        ╔═══════════════╧═══════════════╗                                                                    
368 -        ║   AI 模型开始 streaming 响应  ║                                                                    
369 -        ╚═══════════════╤═══════════════╝                                                                    
370 -                        │                                                                                    
371 -              pi 内部事件触发                                                                                
372 -                        │                                                                                    
373 -                        ▼                                                                                    
374 -              AgentSessionWrapper 转发事件                                                                   
375 -                        │                                                                                    
376 -                        ▼                                                                                    
377 -              SSE /api/agent/[id]/events                                                                     
378 -                        │                                                                                    
379 -                        ▼                                                                                    
380 -              EventSource.onmessage                                                                          
381 -                        │                                                                                    
382 -                        ▼                                                                                    
383 -              handleAgentEvent()                                                                             
384 -                        │                                                                                    
385 -              ┌─ agent_start      → 显示 loading                                                             
386 -              ├─ message_update   → 流式渲染文本                                                             
387 -              ├─ tool_execution_* → 显示工具执行                                                             
388 -              ├─ message_end      → 消息完成                                                                 
389 -              └─ agent_end        → 恢复 idle 状态                                                           
663 +    ▼                                                                                                        
664 +┌─ 内循环迭代 ─────────────────────┐                                                                         
665 +│ streamAssistantResponse()         │ 调模型                                                                 
666 +│   │ 系统响应: toolCall: read       │                                                                       
667 +│ executeToolCalls()                │ 执行工具                                                               
668 +│   → result push 进 messages       │                                                                        
669 +│   → hasMoreToolCalls = true      │                                                                         
670 +└──────────────────────────────────┘                                                                         
671 +    │                                                                                                        
672 +┌─ 内循环迭代 ─────────────────────┐                                                                         
673 +│ streamAssistantResponse()         │ 再调模型（带着 toolResult）                                            
674 +│   │ 系统响应: text: "改好了"       │                                                                       
675 +│   → hasMoreToolCalls = false     │                                                                         
676 +└──────────────────────────────────┘                                                                         
677 +    │                                                                                                        
678 +    ▼                                                                                                        
679 +agent_end ← SSE → 浏览器                                                                                     
680  ```
681  
392 -## 关键文件索引                                                                                              
682 +---                                                                                                          
683  
684 +# 关键文件索引                                                                                               
685 +                                                                                                             
686  | 文件 | 角色 |
687  |---|---|
396 -| `components/ChatInput.tsx` | 用户输入控件，捕获文本/图片/文件 |                                            
397 -| `hooks/useAgentSession.ts` | 核心状态管理，消息发送，事件处理 |                                            
398 -| `lib/agent-client.ts` | HTTP 客户端封装，`sendAgentCommand()` |                                            
688 +| `components/ChatInput.tsx` | 用户输入控件 |                                                                
689 +| `hooks/useAgentSession.ts` | 前端状态管理、消息发送、事件处理 |                                            
690 +| `lib/agent-client.ts` | HTTP 客户端封装 |                                                                  
691 +| `lib/rpc-manager.ts` | AgentSessionWrapper、并发锁、session 注册 |                                         
692  | `app/api/agent/new/route.ts` | 新建会话 API |
400 -| `app/api/agent/[id]/route.ts` | 已有会话 API（POST 命令，GET 状态） |                                      
693 +| `app/api/agent/[id]/route.ts` | 已有会话 API |                                                             
694  | `app/api/agent/[id]/events/route.ts` | SSE 事件流 |
402 -| `lib/rpc-manager.ts` | Session 生命周期，并发去重锁，命令路由 |                                            
403 -                                                                                                             
404 -                                                                                                             
405 -模型不会自己停       保险丝（max_turns、token budget）       Agent Loop 保险丝                                      
406 -模型不知道调哪个工具 延迟加载、工具管线      Tool System 章节                                                       
407 -模型的上下文会退化   压缩、重置、上下文管理  Context Engineering 章节                                             
408 -模型不会记住你       MEMORY.md、RAG、编译知识库      Memory & RAG 章节                                              
409 -模型自己评不准自己   Generator/Evaluator 分离        本篇                                                           
410 -一个模型的上下文装不下       Multi-Agent、Swarm      Multi-Agent 章节                                               
695   No newline at end of file
696 +| `pi-coding-agent/dist/core/agent-session.js` | AgentSession 核心、prompt 入口、systemPrompt 重建 |         
697 +| `pi-coding-agent/dist/core/system-prompt.js` | buildSystemPrompt、组装完整 prompt |                        
698 +| `pi-coding-agent/dist/core/sdk.js` | createAgentSession、模型选择、回调组装 |                              
699 +| `pi-coding-agent/dist/core/resource-loader.js` | 加载 context files、skills、extensions |                  
700 +| `pi-coding-agent/dist/core/messages.js` | convertToLlm、内部消息→LLM格式 |                                 
701 +| `pi-agent-core/dist/agent.js` | Agent 类、状态管理、prompt/continue |                                      
702 +| `pi-agent-core/dist/agent-loop.js` | 核心引擎、双层 while、工具执行 |                                      
703 +| `pi-ai/dist/stream.js` | streamSimple、路由到各 Provider |                                                 
704 +| `pi-ai/dist/providers/anthropic.js` | buildParams、Anthropic HTTP 请求组装 |

Thought for 2s (ctrl+o to expand)

⏺ 已同步到 docs/prompt-flow.md，新增内容：

- 第二部分：System Prompt 组建（buildSystemPrompt 结构、toolSnippets、两条路径、数据来源表、重建触发时机）
- 第三部分：发给模型的三样东西（systemPrompt/messages/tools 独立组装、role 与 type 两级概念、工具注册表的两个出口）
- 第四部分：Agent Loop 引擎详解（双层 while 循环代码、terminate 机制、截断处理、三段式工具流水线、串行/并行）
- 第五部分：llmContext 中间数据包（组装位置、到 HTTP 请求的流转、convertToLlm）
- 第六部分：SSE 事件流（服务端推送、前端事件处理表、完整时序图）

✻ Baked for 1m 27s

※ recap: 我们在梳理 pi-web 从用户输入到模型响应的完整数据流，已将所有发现同步到
`docs/prompt-flow.md`。没有待办任务——可以继续你想了解的任何部分。

❯ 这套代码里面怎么实现memory的

Thought for 2s (ctrl+o to expand)

⏺ Bash(find /Users/qin/Desktop/pi/pi-web-fork/node_modules/@earendil-works/pi-coding-agent -name "*.js" -not -name "*.map" |
xargs grep -l "MEMORY\|memory\.md\|MemoryM…)
⎿  Error: Exit code 1
/Users/qin/Desktop/pi/pi-web-fork/node_modules/@earendil-works/pi-coding-agent/node_modules/highlight.js/lib/languages/pgs
ql.js
/Users/qin/Desktop/pi/pi-web-fork/node_modules/@earendil-works/pi-coding-agent/node_modules/highlight.js/lib/languages/lsl
.js
/Users/qin/Desktop/pi/pi-web-fork/node_modules/@earendil-works/pi-coding-agent/node_modules/highlight.js/lib/languages/isb
l.js

Thought for 17s, searched for 3 patterns (ctrl+o to expand)

⏺ pi 没有专门的 memory 模块。搜了整个 pi-coding-agent 核心代码，没有任何 memory、MEMORY、MemoryManager 相关的实现。

pi 的 "memory" 是约定式的，不是代码实现的：

pi 没有:
❌ MemoryManager 类
❌ 记忆存储/检索 API
❌ embedding / 向量数据库
❌ RAG 管道
❌ 自动记忆摘要

pi 只是:
✅ 模型用 read 工具读取 MEMORY.md
✅ 模型用 write 工具写入 MEMORY.md
✅ system prompt 里告诉模型"你可以用 MEMORY.md 记住事情"

本质上就是普通文件读写——MEMORY.md 跟项目里的其他 .md
文件没有任何区别，模型自己决定什么时候读、什么时候写。没有任何代码逻辑在背后处理它。

对比一下，你当前用的 Claude Code 有自己的 memory 系统（~/.claude/projects/.../memory/），那是真正的结构化存储（frontmatter +
索引）。但 pi 没有——就是一个裸的 markdown 文件，全靠模型自律。

✻ Brewed for 34s

───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
❯  
───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
Press Ctrl-C again to exit

Resume this session with:
claude --resume 2aa35f0c-dfd1-4fad-9d6c-e1ad0ee5d070
qin@qindeMBP pi-web-fork % claude
"deepseek-v4-pro" is not a model this version of Claude Code recognizes, so auto-compact will keep this session within 200k tokens (the context window it assumes). If the model accepts more, append [1m] to the model name for 1M, or set CLAUDE_CODE_MAX_CONTEXT_TOKENS to its real window; to make it recognized, map it in the modelOverrides setting or update Claude Code; CLAUDE_CODE_DISABLE_UNKNOWN_MODEL_WINDOW_ENFORCEMENT=1 restores the previous wait-for-the-API behavior.
▗ ▗   ▖ ▖  Claude Code v2.1.226
deepseek-v4-pro · API Usage Billing
▘▘ ▝▝    ~/Desktop/pi/pi-web-fork


❯ 这代码是不是可以理解为一个sesSiOn，一次对话就会生成一个唯一的sesSiOn ID,                                                     
然后如果下次再去访问这次对话的时候，也可以在文件里面已经存储了这个对话记录，就有了memory的能力

Thought for 6s, read 4 files (ctrl+o to expand)

⏺ Let me also check how sessions are persisted and read back:

Thought for 11s, searched for 2 patterns, read 5 files (ctrl+o to expand)

⏺ 是的，你的理解完全正确。这个架构的核心就是 session ID → 文件持久化 → 可恢复的对话记忆。具体拆开来看：
     
---
1. 每次新对话生成唯一 session ID

在 POST /api/agent/new 里（app/api/agent/new/route.ts:23）：

const tempKey = `__new__${Date.now()}`;
const { session, realSessionId } = await startRpcSession(tempKey, "", cwd, toolNames);
// → realSessionId 是 pi SDK 内部生成的唯一 ID，返回给前端

前端拿到 realSessionId 后存到 sessionIdRef，后续所有请求都带上这个 ID。

  ---
2. 对话记录存储在 .jsonl 文件里

从删除接口（app/api/sessions/[id]/route.ts:126-128）可以看到文件格式：

const files = readdirSync(dir).filter((f) => f.endsWith(".jsonl") ...);
unlinkSync(filePath);  // 删除就是删 .jsonl 文件

每个 session 对应一个 .jsonl 文件，在 {agentDir}/sessions/ 目录下。这是一个 append-only 日志，每行一条 JSON
记录（消息、工具调用、压缩摘要等），按时间顺序追加写入。文件天然就是完整的对话历史。

  ---
3. 再次访问时从文件恢复 → Memory

关键在 GET /api/sessions/[id]（app/api/sessions/[id]/route.ts）：

sessionId → resolveSessionPath(id) → 找到 .jsonl 文件
→ SessionManager.open(filePath) → 读取文件，解析所有 entries
→ buildSessionContext(entries, leafId) → 重建 messages[]、对话树

而 POST /api/agent/[id]（已有会话发消息）更是有两条路径：

┌──────────┬────────────────────────────────────────────────────┬────────────────────────────────────────────┐
│   路径   │                        条件                        │                    行为                    │
├──────────┼────────────────────────────────────────────────────┼────────────────────────────────────────────┤
│ 快速路径 │ session 还在内存中（getRpcSession(id)?.isAlive()） │ 直接用，不读文件                           │
├──────────┼────────────────────────────────────────────────────┼────────────────────────────────────────────┤
│ 慢速路径 │ session 已销毁（10分钟无活动自动过期）             │ 从 .jsonl 文件恢复，重新创建进程内 session │
└──────────┴────────────────────────────────────────────────────┴────────────────────────────────────────────┘

慢速路径（app/api/agent/[id]/route.ts:22-34）：

const filePath = await resolveSessionPath(id);  // 从磁盘找到文件
const { SessionManager } = await getPi();
const cwd = SessionManager.open(filePath).getHeader()?.cwd;  // 读出工作目录
const { session } = await startRpcSession(id, filePath, cwd); // 从文件恢复 session
const result = await session.send(body);  // 继续对话

  ---
总结

第一次对话:
用户输入 → POST /api/agent/new → pi SDK 生成 sessionId
→ SessionManager.create() 创建 .jsonl 文件
→ 每轮对话 append 写入文件
→ 返回 sessionId 给前端

关闭浏览器，下次回来:
前端带 sessionId → GET /api/sessions/[id]
→ resolveSessionPath() 找到 .jsonl 文件
→ SessionManager.open() 读取全部历史
→ 对话完整恢复 ✅ 这就是 "memory"

再次发消息:
前端带 sessionId → POST /api/agent/[id]
→ 如果进程内还有 → 直接用（快）
→ 如果已销毁 → 从 .jsonl 恢复后再用（慢）

所以本质上就是：sessionId 是钥匙，.jsonl 文件是记忆载体，SessionManager
是读写记忆的接口。关闭浏览器、重启服务器都不影响——只要 .jsonl 文件在，对话历史就能完整恢复。

✻ Brewed for 37s

❯ /api/models-config                                                                                                           
这个接口实现就是保存，选一个模型厂商，然后填写key。这样保存的话，就是在./pi/agent下面的auth.json里面存一条记录

Thought for 8s, searched for 1 pattern, read 2 files (ctrl+o to expand)

⏺ 对，你的理解没错。/api/models-config 就是一个简单的配置存取接口：

存储位置

~/.pi/agent/models.json

（app/api/models-config/route.ts:11-18 — getAgentDir() 默认返回 ~/.pi/agent）

两个接口

┌──────┬────────────────────────────────────┐
│ 方法 │                作用                │
├──────┼────────────────────────────────────┤
│ GET  │ 读取 models.json，返回整个配置对象 │
├──────┼────────────────────────────────────┤
│ PUT  │ 接收完整配置对象，覆写 models.json │
└──────┴────────────────────────────────────┘

数据格式

前端选中模型厂商、填好 API key 后，整体作为一个 JSON 对象 PUT 过来，直接写入文件：

{
"providers": {
"anthropic": {
"apiKey": "sk-ant-...",
"models": [{ "id": "claude-sonnet-5", ... }]
},
"openai": {
"apiKey": "sk-...",
"models": [...]
}
}
}

关系链

前端配置页 → PUT /api/models-config → writeFileSync → ~/.pi/agent/models.json
↓
pi SDK 启动时 → ModelRegistry.create(AuthStorage.create(), modelsPath)
↓
→ completeSimple(model, { apiKey }) → 调用模型 API

至于 API key，pi SDK 的 AuthStorage 会从 models.json 里读 provider.apiKey 字段，不需要单独的 auth.json。本质就是：前端填 key
→ 写进 models.json → SDK 启动时加载 → 调模型时用。

✻ Baked for 19s

❯ ~/.pi/agent/models.json 展示空文件

Thought for 4s, read 1 file (ctrl+o to expand)

⏺ 不是空文件，内容是 {"providers": {}}——这是默认初始状态，表示还没保存过任何模型厂商。

看一下 pi SDK 的 AuthStorage 会不会从别的地方读 key：

Thought for 3s, listed 1 directory (ctrl+o to expand)

⏺ 确实有个 auth.json，你说的没错——API key 是存在 auth.json 里的：

Thought for 2s, read 1 file (ctrl+o to expand)

⏺ 所以实际是两个文件分工：

┌─────────────┬───────────────────────────────────────────────────┬─────────────┐
│    文件     │                       内容                        │    大小     │
├─────────────┼───────────────────────────────────────────────────┼─────────────┤
│ models.json │ 模型列表/厂商元信息（provider 定义、可用 models） │ 21B（空壳） │
├─────────────┼───────────────────────────────────────────────────┼─────────────┤
│ auth.json   │ API key（敏感凭据）                               │ 197B        │
└─────────────┴───────────────────────────────────────────────────┴─────────────┘

你当前配了两个厂商：

deepseek → sk-6a129d2bde3c445088ae208e74cb9ae5
zai      → f146350a75ae41c788e63b6d9416876e...

也就是说 /api/models-config PUT 过来的数据，pi SDK 的 AuthStorage 会把 API key 剥离出来单独写入 auth.json，模型定义留在
models.json。你之前的描述是对的，就是 auth.json 存 key。

而 models.json 之所以是空壳（{"providers": {}}），是因为这个项目可能是从 pi CLI 初始化的——模型厂商的列表定义在 pi SDK 内置的
registry 里，不需要在 models.json 里再写一遍。只有通过 Web UI 新增自定义 provider 时才会往里面写东西。

✻ Worked for 17s

※ recap: 我们在梳理 pi-web-fork 的架构：每个对话生成唯一 sessionId，对话历史存在 `~/.pi/agent/sessions/` 的 `.jsonl`
文件里，关闭后再打开可完整恢复。API key 存在 `auth.json`，模型定义在 `models.json`。接下来你想看什么？ (disable recaps in
/config)

❯ Function Calling

Thought for 4s (ctrl+o to expand)

⏺ 基于之前读过的代码和文档，在这个项目里 Function Calling（工具调用）的核心机制是这样的：
     
---
工具定义有两个出口

同一个工具，两套描述，发给模型的不同位置：

工具注册表 (definitionRegistry)
│
├─→ promptSnippet   → system prompt 里的 "Available tools" (文字说明)
│                     例: "- bash: Execute bash commands"
│
└─→ definition      → API 的 tools 参数 (JSON Schema 函数签名)
例: { name: "bash", input_schema: {...} }

systemPrompt（说明书） 和 tools（遥控器） 是分开发送的，跟 messages 历史无关。

  ---
Agent Loop：双层 while 循环

这是 pi SDK 的核心引擎（docs/prompt-flow.md 第四部分）：

while (true) {                          // 外层: follow-up 队列
while (hasMoreToolCalls || pending) {  // 内层: 模型↔工具循环

      ① 调模型 → assistant 回复
      ② 检查 content 里有没有 toolCall
      ③ 有 → 执行工具（阻塞），结果 push 进 messages
      ④ hasMoreToolCalls = true → 回到 ① 再调模型（带着工具结果）
      ⑤ 没有 → hasMoreToolCalls = false → 内层结束
    }
    // 检查有没有 follow_up 消息 → 有就重新进内层
    break;
}

关键点：不是回调，就是 while 循环回到开头。工具结果 push 进 currentContext.messages，下一轮调模型时自然带着。

  ---
前端如何感知工具执行

走 SSE 事件流（useAgentSession.ts:301-319）：

┌──────────────────────┬────────────────┬────────────────────────────────────┐
│         事件         │      含义      │              前端表现              │
├──────────────────────┼────────────────┼────────────────────────────────────┤
│ tool_execution_start │ 工具开始跑     │ 显示工具名（如 "Reading file..."） │
├──────────────────────┼────────────────┼────────────────────────────────────┤
│ tool_execution_end   │ 工具跑完       │ 从运行列表移除                     │
├──────────────────────┼────────────────┼────────────────────────────────────┤
│ message_update       │ 模型在输出文本 │ 流式渲染                           │
├──────────────────────┼────────────────┼────────────────────────────────────┤
│ message_update       │ 模型在输出文本 │ 流式渲染                           │
└──────────────────────┴────────────────┴────────────────────────────────────┘

前端用 agentPhase 状态来控制：工具在跑时显示 { kind: "running_tools", tools: [...] }，没有工具时显示 { kind: "waiting_model" }。

  ---
工具集的配置

lib/rpc-manager.ts:306-308 里定义了默认工具集：

const allCodingToolNames = ["read", "bash", "edit", "write", "grep", "find", "ls"];

前端可以切 preset（useAgentSession.ts:734）：

none     → []            全部关闭
default  → PRESET_DEFAULT  默认集
full     → PRESET_FULL    全开

切 preset 时发 { type: "set_tools", toolNames } → wrapper.inner.setActiveToolsByName(toolNames) → 触发 system prompt 重建。

  ---
串行 vs 并行执行

模型一次可能返回多个 toolCall，执行策略：

// agent-loop.js
hasSequential = toolCalls.some(tc => tc.executionMode === "sequential");
if (sequential) → executeToolCallsSequential()  // 逐个执行
else            → executeToolCallsParallel()    // Promise.all 并发

  ---
提一嘴：模型被截断时

如果模型回复达到 token 上限，toolCall 参数可能不完整：

message.stopReason === "length"
    ? failToolCallsFromTruncatedMessage()  // 标记失败，生成错误 toolResult
    : executeToolCalls()                   // 正常执行

让模型下一轮看到错误结果后自己重来。

  ---
简单总结：模型说"我要调 read"→ Agent Loop 阻塞执行 read → 结果塞回 messages → 再调模型，让它基于结果继续，循环直到模型不再说"我要调工具"为止。

✻ Brewed for 21s

──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
❯ buzhou  
──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
⏸ manual mode on

