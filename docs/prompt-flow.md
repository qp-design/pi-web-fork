# 从用户输入到模型接收：完整数据流

本文档梳理从用户在浏览器输入提示词到 AI 模型最终接收消息的完整链路，以及系统内部各模块的详细机制。

## 架构总览

```
浏览器 (React)                     Next.js 服务端                     pi-coding-agent
═══════════════                    ══════════════                     ═══════════════
                                                          
ChatInput ──→ useAgentSession ──→ POST /api/agent/[id] ──→ AgentSessionWrapper ──→ AgentSession.prompt()
                  │                      │                          │                    │
                  │               ① HTTP Request              ② RPC Layer           ③ pi SDK
                  │                      │                          │                    │
                  │                      │                    startRpcSession()         │
                  │                      │                    (创建/复用 session)        │
                  │                      │                          │                    │
                  │                      │                          ▼                    ▼
                  │                      │                   @earendil-works/    AI Model API
                  │                      │                   pi-coding-agent     (Anthropic/OpenAI/...)
                  │                      │                          
                  │              SSE ◄── GET /api/agent/[id]/events
                  │                      │                          
                  └── handleAgentEvent ◄─┘  (agent_start, message_update, message_end, ...)
```

---

# 第一部分：完整调用链

## 第一步：用户在 ChatInput 输入

**文件**: `components/ChatInput.tsx`

用户输入流程：
1. 用户在 `<textarea>` 中输入文本
2. 按 Enter（非 Shift+Enter 且不处于输入法组合状态）
3. 触发 `handleSend()`（第 248 行）

```ts
const handleSend = useCallback(() => {
  const msg = value.trim();
  if (!msg && !attachedImages.length && !attachedFiles.length) return;
  if (isStreaming) return;
  onSend(msg, attachedImages.length ? attachedImages : undefined, attachedFiles.length ? attachedFiles : undefined);
  setValue("");
  clearImages();
  clearFiles();
}, [value, attachedImages, attachedFiles, isStreaming, onSend, clearImages, clearFiles]);
```

## 第二步：useAgentSession.handleSend 组装请求

**文件**: `hooks/useAgentSession.ts`

### 2.1 区分新建 vs 已有会话

**新建会话**（`isNew && newSessionCwd`）：
```ts
const res = await fetch("/api/agent/new", {
  method: "POST",
  body: JSON.stringify({
    cwd: newSessionCwd,
    type: "prompt",
    message: fullMessage,
    toolNames,
    provider?, modelId?,
    thinkingLevel?,
  }),
});
```

**已有会话**：
```ts
await sendAgentCommand(session.id, {
  type: "prompt",
  message: fullMessage,
});
```

### 2.3 SSE 事件订阅

```ts
const es = new EventSource(`/api/agent/${encodeURIComponent(sid)}/events`);
es.onmessage = (e) => {
  const event = JSON.parse(e.data);
  handleAgentEventRef.current?.(event);
};
```

## 第三步：API 路由接收请求

### 3.1 新建会话 — `POST /api/agent/new`

**文件**: `app/api/agent/new/route.ts`

```ts
export async function POST(req: Request) {
  const { cwd, provider, modelId, toolNames, thinkingLevel, ...promptCommand } = body;

  const tempKey = `__new__${Date.now()}`;
  const { session, realSessionId } = await startRpcSession(tempKey, "", cwd, toolNames);

  if (provider && modelId) await session.send({ type: "set_model", provider, modelId });
  if (thinkingLevel) await session.send({ type: "set_thinking_level", level: thinkingLevel });
  const result = await session.send(promptCommand);

  return NextResponse.json({ success: true, sessionId: realSessionId, data: result });
}
```

### 3.2 已有会话 — `POST /api/agent/[id]`

**文件**: `app/api/agent/[id]/route.ts`

```ts
const existing = getRpcSession(id);
if (existing?.isAlive()) {
  return NextResponse.json({ success: true, data: await existing.send(body) });
}
// 慢路径：从文件恢复 session
const { session } = await startRpcSession(id, filePath, cwd);
const result = await session.send(body);
```

## 第四步：RPC Manager — Session 生命周期

**文件**: `lib/rpc-manager.ts`

### 4.1 AgentSessionWrapper 类

`AgentSessionWrapper` 是 pi-web 的薄包装层，架在 Next.js API routes 和 pi SDK 的 `AgentSession` 之间。做三件事：**生命周期管理、命令路由、事件转发**。

```ts
export class AgentSessionWrapper {
  private listeners: EventListener[] = [];    // SSE 订阅者列表
  private unsubscribe: (() => void) | null;   // 取消 pi 事件订阅
  private idleTimer: null;                    // 10 分钟无活动自动销毁
  private onDestroyCallback: null;
  private _alive = true;

  constructor(public readonly inner: AgentSessionLike) {}
```

**`start()`** — 启动事件转发，在创建 session 时调用一次：

```ts
start(): void {
  // 订阅 pi 内部事件，收到后转发给所有 listeners（SSE 连接）
  this.unsubscribe = this.inner.subscribe((event) => {
    this.resetIdleTimer();
    for (const l of this.listeners) l(event);   // → SSE → 浏览器
  });
  this.resetIdleTimer();
}
```

**`send()`** — 命令路由，根据 `type` 分发到 pi SDK 的不同方法：

| type | 调用 | 阻塞？ | 说明 |
|---|---|---|---|
| `prompt` | `inner.prompt()` | fire-and-forget | 不等结果，响应走 SSE 事件流 |
| `abort` | `inner.abort()` | await | |
| `set_model` | `inner.setModel()` | await | 动态切换模型 |
| `set_thinking_level` | `inner.setThinkingLevel()` | 同步 | |
| `compact` | `inner.compact()` | await | 上下文压缩 |
| `fork` | session 文件操作 | await | 创建分支会话 |
| `steer` | `inner.steer()` | await | 流式中插入指令 |
| `follow_up` | `inner.followUp()` | await | 响应完成后追加消息 |
| `set_tools` | `inner.setActiveToolsByName()` | 同步 | |
| `get_tools` | `inner.getAllTools()` | 同步 | |
| `get_state` | 读 inner 属性 | 同步 | |

**prompt 是唯一 fire-and-forget 的命令**，`return null` 不等结果——因为 AI 的响应通过 `subscribe` 事件流异步回传，走 SSE 推到前端。

**listeners 机制**：同一个 session 可以有多个 SSE 连接（多个 tab 打开同一会话），所有 tab 实时同步事件。

```
wrapper.listeners:
  ├─ listener[0] → SSE → tab1
  ├─ listener[1] → SSE → tab2
  └─ listener[2] → SSE → tab3
```

### 4.2 startRpcSession — 并发安全的 session 创建

```ts
export async function startRpcSession(sessionId, sessionFile, cwd, toolNames?) {
  const registry = getRegistry();  // 全局 Map<sessionId, AgentSessionWrapper>
  const locks = getLocks();        // 全局 Map<sessionId, Promise>  并发去重锁

  const existing = registry.get(sessionId);
  if (existing?.isAlive()) return { session: existing, realSessionId: sessionId };

  const inflight = locks.get(sessionId);
  if (inflight) return inflight;   // 复用正在创建的 Promise

  const starting = (async () => {
    const { SessionManager, getAgentDir } = await import("@earendil-works/pi-coding-agent");
    const sessionManager = sessionFile
      ? SessionManager.open(sessionFile, undefined)
      : SessionManager.create(cwd, undefined);

    const { session: inner } = await createAgentSession({ cwd, agentDir, sessionManager, ... });
    const wrapper = new AgentSessionWrapper(inner);
    wrapper.start();  // 开始订阅事件
    registry.set(realSessionId, wrapper);
    return { session: wrapper, realSessionId };
  })().finally(() => locks.delete(sessionId));

  locks.set(sessionId, starting);
  return starting;
}
```

## 第五步：AgentSession.prompt — pi SDK 入口

**文件**: `pi-coding-agent/dist/core/agent-session.js:682`

```ts
async prompt(text, options) {
  // ① 处理 extension 命令（/开头）
  // ② 处理 skill 模板展开
  // ③ 正在 streaming 中 → steer/followUp
  // ④ 校验模型和 API key
  // ⑤ 构建 user message: { role: "user", content: [{ type: "text", text: "..." }] }
  // ⑥ emitBeforeAgentStart（扩展拦截，可能修改 systemPrompt）
  // ⑦ → _runAgentPrompt(messages)
}
```

`_runAgentPrompt` 处理压缩和重试：

```ts
async _runAgentPrompt(messages) {
  await this.agent.prompt(messages);              // 核心调用
  while (await this._handlePostAgentRun()) {      // 压缩/重试循环
    await this.agent.continue();
  }
}
```

## 第六步：Agent.prompt — 状态到引擎的桥梁

**文件**: `pi-agent-core/dist/agent.js:217`

```ts
async prompt(input, images) {
  const messages = this.normalizePromptInput(input, images);  // 文本+图片→AgentMessage
  await this.runPromptMessages(messages);
}

async runPromptMessages(messages) {
  await this.runWithLifecycle(async (signal) => {
    // createContextSnapshot 从 state 取 systemPrompt/messages/tools
    const context = this.createContextSnapshot();
    // createLoopConfig 打包所有回调（convertToLlm、streamFn等）
    const config = this.createLoopConfig();
    await runAgentLoop(messages, context, config, (event) => this.processEvents(event), signal, this.streamFn);
  });
}

createContextSnapshot() {
  return {
    systemPrompt: this._state.systemPrompt,  // ← buildSystemPrompt 的产出
    messages: this._state.messages.slice(),
    tools: this._state.tools.slice(),
  };
}
```

---

# 第二部分：System Prompt 组建

## buildSystemPrompt — 核心组装函数

**文件**: `pi-coding-agent/dist/core/system-prompt.js:7`

整个 system prompt 在会话初始化、切换工具、切换模型时**一次性构建**，之后不变（利用 prompt caching）。

### 构建产出的结构

```
┌─────────────────────────────────────────────┐
│ You are an expert coding assistant...       │
│                                             │
│ Available tools:        ← toolSnippets      │
│ - read: Read file contents                  │
│ - bash: Execute bash commands               │
│ - edit: Make precise file edits...          │
│                                             │
│ Guidelines:             ← promptGuidelines  │
│ - Prefer grep/find/ls over bash             │
│ - Be concise in your responses             │
│                                             │
│ Pi documentation:                           │
│ ...                                         │
├─────────────────────────────────────────────┤
│ <project_context>                           │
│   ← CLAUDE.md, AGENTS.md 的内容             │
│   （从项目目录逐级向上收集到根目录）           │
│ </project_context>                          │
├─────────────────────────────────────────────┤
│ Skills 描述              ← resourceLoader   │
├─────────────────────────────────────────────┤
│ Current date: 2026-08-09                    │
│ Current working directory: /path/to/project │
└─────────────────────────────────────────────┘
```

### 两条路径

**路径 A：有自定义 prompt（customPrompt）**
```
自定义 prompt + appendSystemPrompt + contextFiles + Skills + date/cwd
```

**路径 B：使用默认提示词模板**
```
默认模板 + tools列表 + guidelines + pi文档路径 + contextFiles + Skills + date/cwd
```

### 数据来源

| 内容 | 来源 | 说明 |
|---|---|---|
| Tools 列表 | `toolSnippets` Map | 工具注册表的 `promptSnippet` 字段，**一句话描述** |
| Guidelines | `promptGuidelines` | 工具内置指导 + 工具自定义指导 |
| Context Files | `loadProjectContextFiles()` | AGENTS.md、CLAUDE.md（从 cwd 逐级向上收集 + agentDir） |
| Skills | `loadSkills()` | 项目 `.pi/skills/` 目录 |
| Custom Prompt | `resourceLoader.getSystemPrompt()` | 用户配置的自定义系统提示词 |
| Append Prompt | `resourceLoader.getAppendSystemPrompt()` | 追加的 prompt 片段 |

### toolSnippets 的工作方式

每个工具在注册时定义了一个 `promptSnippet` 字段：

| 工具 | promptSnippet |
|---|---|
| `bash` | `"Execute bash commands (ls, grep, find, etc.)"` |
| `read` | `"Read file contents"` |
| `write` | `"Create or overwrite files"` |
| `edit` | `"Make precise file edits with exact text replacement..."` |
| `grep` | `"Search file contents for patterns (respects .gitignore)"` |
| `find` | `"Find files by glob pattern (respects .gitignore)"` |
| `ls` | `"List directory contents"` |

`_rebuildSystemPrompt` 从工具注册表收集所有 snippet：

```ts
_rebuildSystemPrompt(toolNames) {
  for (const name of validToolNames) {
    toolSnippets[name] = this._toolPromptSnippets.get(name);
    promptGuidelines.push(...this._toolPromptGuidelines.get(name));
  }
  return buildSystemPrompt({ cwd, skills, contextFiles, customPrompt, ... });
}
```

### 重建触发时机

- `_reconnectToAgent()` — 重连/恢复 session 时
- `setActiveToolsByName()` — 切换工具集时
- `setModel()` — 切换模型时（如果工具定义变了）

### Redis 中的 prompt caching

System prompt 设计成静态的，就是为了利用 Anthropic prompt caching：

- 第 1 轮：systemPrompt（全价）+ messages（全价）→ 写入缓存，贵
- 第 2 轮起：systemPrompt（缓存命中，1/10 价）+ messages → 便宜

缓存断点的 `cache_control` 标记在 `buildParams` 中添加到 system prompt 文本块上。

---

# 第三部分：发给模型的三样东西

发模型之前，三样东西是**独立组装**的：

```
发给模型的数据包:
┌─────────────────────────────────────────────┐
│ systemPrompt (字符串)                        │
│ ┌─────────────────────────────────────────┐ │
│ │ Available tools:     ← toolSnippets     │ │
│ │ - read: Read file contents              │ │
│ │ ...                                     │ │
│ │ Guidelines / Context Files / Skills     │ │
│ └─────────────────────────────────────────┘ │
├─────────────────────────────────────────────┤
│ messages (数组)                              │
│ ┌─────────────────────────────────────────┐ │
│ │ [{role: "user", content: "帮我读文件"}]  │ │
│ └─────────────────────────────────────────┘ │
├─────────────────────────────────────────────┤
│ tools (JSON Schema 数组)                     │
│ ┌─────────────────────────────────────────┐ │
│ │ [{name: "bash", parameters: {...}}, ...] │ │
│ └─────────────────────────────────────────┘ │
└─────────────────────────────────────────────┘
```

三样东西各是各的：
- **systemPrompt** — "你是谁、有哪些工具、什么规矩"
- **messages** — 对话历史，动态追加
- **tools** — 函数签名，让模型实际调用

### 两级概念

| 层级 | 字段 | 可选值 |
|---|---|---|
| 消息级 | `message.role` | `user`、`assistant`、`toolResult`、`bashExecution`、`compactionSummary` |
| 内容级 | `content[].type` | `text`、`toolCall`、`thinking`、`image` |

```
messages:
  { role: "user",    content: [{ type: "text", text: "帮我读文件" }] }
  { role: "assistant", content: [{ type: "text", text: "我来读" }, { type: "toolCall", name: "read" }] }
  { role: "toolResult", content: [{ type: "text", text: "文件内容..." }] }
```

### 工具注册表的两个出口

```
工具注册表 (definitionRegistry)
    │
    ├─→ promptSnippet  ──→ system prompt 里的 "Available tools"  (文本描述，说明书)
    │
    └─→ definition     ──→ 发给 API 的 tools 参数              (函数签名，遥控器)
```

同一个工具，两个出口——说明书进 systemPrompt，函数签名进 tools 参数。都跟 messages 历史无关。

### 项目上下文不包含用户输入

用户输入走 messages 数组追加，不在 system prompt 里。MEMORY.md 也不在 system prompt 里——模型在对话中按需用 read 工具读取，是**拉取模式**而非**推送模式**。

---

# 第四部分：Agent Loop 引擎

**文件**: `pi-agent-core/dist/agent-loop.js`

Agent Loop 是整个架构的核心——**纯函数式引擎，不存状态**。

## 双层 while 循环

```js
// agent-loop.js:77
async function runLoop(initialContext, newMessages, initialConfig, signal, emit, streamFn) {
  let pendingMessages = (await config.getSteeringMessages?.()) || [];
  
  while (true) {                          // 外层: follow-up 队列
    let hasMoreToolCalls = true;
    while (hasMoreToolCalls || pendingMessages.length > 0) {  // 内层: 模型→工具→模型循环
      debugger
      // ① 调模型
      const message = await streamAssistantResponse(currentContext, config, signal, emit, streamFn);
      
      // ② 提取 toolCall
      const toolCalls = message.content.filter((c) => c.type === "toolCall");
      hasMoreToolCalls = false;  // 先假设没了
      
      if (toolCalls.length > 0) {
        // ③ 执行工具（阻塞）
        const executedToolBatch = await executeToolCalls(...);
        hasMoreToolCalls = !executedToolBatch.terminate;  // ← 决定是否再调模型
        // ④ 工具结果塞进 messages
        for (const result of toolResults) {
          currentContext.messages.push(result);
        }
      }
      
      // ← 回到内层 while 开头，hasMoreToolCalls=true → 再调模型
    }
    // 内循环结束
    
    // ⑤ 检查 follow-up
    const followUpMessages = await config.getFollowUpMessages?.() || [];
    if (followUpMessages.length > 0) {
      pendingMessages = followUpMessages;
      continue;   // 重新进入内循环
    }
    break;  // 真的结束了
  }
  await emit({ type: "agent_end", messages: newMessages });
}
```

## 工具结果如何触发再调模型

不是回调，就是 **while 循环回到开头**：

```
工具执行完 → terminate 是 undefined（不是 true）
  → shouldTerminateToolBatch: undefined !== true → 返回 false
  → hasMoreToolCalls = !false = true
  → while 条件满足 → 循环回到开头 → 再调 streamAssistantResponse
```

`currentContext.messages` 是同一个对象引用，push 进去的工具结果在下一轮调模型时自然就带着了。

## terminate 机制

```js
function shouldTerminateToolBatch(finalizedCalls) {
  return finalizedCalls.every((f) => f.result.terminate === true);
  //                        ↑ 必须显式返回 true，不设就是 undefined
}
```

只有工具主动返回 `terminate: true` 时才会停止后续模型调用。正常工具都不设这个字段。

## 模型被截断时的处理

```js
const executedToolBatch =
  message.stopReason === "length"
    ? await failToolCallsFromTruncatedMessage(toolCalls, emit)  // 截断，工具标记失败
    : await executeToolCalls(...);                               // 正常，阻塞执行
```

模型回复触发 token 上限被掐断，toolCall 参数可能不完整，直接标记失败，生成错误 toolResult 让模型下一轮知道"上次失败了，重来"。

## 工具执行的三段式流水线

```js
// 每个工具: prepare → execute → finalize
prepareToolCall()       // 找工具定义、验证参数、beforeToolCall 钩子
executePreparedToolCall() // tool.execute() 真正执行，支持 partialResult 更新
finalizeExecutedToolCall() // afterToolCall 钩子、组装最终结果
```

## 串行 vs 并行

```js
function executeToolCalls(...) {
  const hasSequential = toolCalls.some(tc => tc.executionMode === "sequential");
  if (config.toolExecution === "sequential" || hasSequential) {
    return executeToolCallsSequential(...);  // 逐个执行
  }
  return executeToolCallsParallel(...);      // Promise.all 并发
}
```

# 第五部分：llmContext — 中间数据包

## 组装位置

**文件**: `pi-agent-core/dist/agent-loop.js:181-185`

```js
async function streamAssistantResponse(context, config, signal, emit, streamFn) {
  let messages = context.messages;
  if (config.transformContext) messages = await config.transformContext(messages, signal);
  const llmMessages = await config.convertToLlm(messages);

  const llmContext = {
    systemPrompt: context.systemPrompt,   // 字符串
    messages: llmMessages,               // AgentMessage[] → LLM 格式
    tools: context.tools,                // Tool[] 函数签名
  };

  const response = await streamFunction(config.model, llmContext, { apiKey, signal });
}
```

## 流转到 HTTP 请求

```
streamAssistantResponse()
    │
    llmContext = { systemPrompt, messages, tools }
    │
    ▼
streamFunction() → streamSimple() → provider.streamSimple()
    │
    ▼
buildParams(model, context, ...)    ← anthropic.js:656
    │
    ├─ context.systemPrompt → params.system = [{type: "text", text: "...", cache_control: {...}}]
    ├─ context.messages     → params.messages = [{role: "user", ...}, ...]
    └─ context.tools        → params.tools = [{name: "read", input_schema: {...}}, ...]
    │
    ▼
client.messages.create(params)   → HTTP POST Anthropic API
```

`llmContext` 是中间容器——pi 内部三个独立的东西打包给 Provider 层，Provider 再拆开转成各 API 协议。

## convertToLlm 转换

**文件**: `pi-coding-agent/dist/core/messages.js`

```js
export function convertToLlm(messages) {
  return messages.map((m) => {
    switch (m.role) {
      case "bashExecution":     return { role: "user", content: [...] };
      case "compactionSummary": return { role: "user", content: [...] };
      case "user":
      case "assistant":
      case "toolResult":        return m;  // 原样透传
    }
  }).filter(m => m !== undefined);
}
```

---

# 第六部分：SSE 事件流

## 服务端 SSE 推送

**文件**: `app/api/agent/[id]/events/route.ts`

```ts
const stream = new ReadableStream({
  start(controller) {
    const unsubscribe = session.onEvent((event) => {
      controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(event)}\n\n`));
    });
    const heartbeat = setInterval(() => { controller.enqueue(new TextEncoder().encode(":\n\n")); }, 30_000);
    req.signal?.addEventListener("abort", () => { clearInterval(heartbeat); unsubscribe(); controller.close(); });
  },
});
```

## 前端事件处理

| 事件类型 | 说明 | 前端处理 |
|---|---|---|
| `agent_start` | 开始处理 | `setAgentRunning(true)` |
| `message_start` | 新消息开始 | 开始流式文本 |
| `message_update` | 流式文本增量 | 实时追加渲染 |
| `message_end` | 单条消息完成 | 加入 messages 数组 |
| `tool_execution_start` | 工具开始执行 | 显示工具名 |
| `tool_execution_end` | 工具执行完毕 | 从运行中移除 |
| `agent_end` | 整体完成 | `setAgentRunning(false)` |
| `turn_start` / `turn_end` | 每轮开始/结束 | 轮次管理 |
| `auto_retry_start` / `auto_retry_end` | 自动重试 | 显示重试横幅 |
| `compaction_start` / `compaction_end` | 上下文压缩 | 更新压缩状态 |

## 完整时序

```
用户按下 Enter
    │
    ▼
handleSend() → POST /api/agent/[id]
    │
    ▼
wrapper.send({type:"prompt", message})
    │
    ▼
AgentSession.prompt() → _runAgentPrompt()
    │
    ▼
Agent.prompt() → createContextSnapshot() → runAgentLoop()
    │
    ▼
┌─ 内循环迭代 ─────────────────────┐
│ streamAssistantResponse()         │ 调模型
│   │ 系统响应: toolCall: read       │
│ executeToolCalls()                │ 执行工具
│   → result push 进 messages       │
│   → hasMoreToolCalls = true      │
└──────────────────────────────────┘
    │
┌─ 内循环迭代 ─────────────────────┐
│ streamAssistantResponse()         │ 再调模型（带着 toolResult）
│   │ 系统响应: text: "改好了"       │
│   → hasMoreToolCalls = false     │
└──────────────────────────────────┘
    │
    ▼
agent_end ← SSE → 浏览器
```

---

# 关键文件索引

| 文件 | 角色 |
|---|---|
| `components/ChatInput.tsx` | 用户输入控件 |
| `hooks/useAgentSession.ts` | 前端状态管理、消息发送、事件处理 |
| `lib/agent-client.ts` | HTTP 客户端封装 |
| `lib/rpc-manager.ts` | AgentSessionWrapper、并发锁、session 注册 |
| `app/api/agent/new/route.ts` | 新建会话 API |
| `app/api/agent/[id]/route.ts` | 已有会话 API |
| `app/api/agent/[id]/events/route.ts` | SSE 事件流 |
| `pi-coding-agent/dist/core/agent-session.js` | AgentSession 核心、prompt 入口、systemPrompt 重建 |
| `pi-coding-agent/dist/core/system-prompt.js` | buildSystemPrompt、组装完整 prompt |
| `pi-coding-agent/dist/core/sdk.js` | createAgentSession、模型选择、回调组装 |
| `pi-coding-agent/dist/core/resource-loader.js` | 加载 context files、skills、extensions |
| `pi-coding-agent/dist/core/messages.js` | convertToLlm、内部消息→LLM格式 |
| `pi-agent-core/dist/agent.js` | Agent 类、状态管理、prompt/continue |
| `pi-agent-core/dist/agent-loop.js` | 核心引擎、双层 while、工具执行 |
| `pi-ai/dist/stream.js` | streamSimple、路由到各 Provider |
| `pi-ai/dist/providers/anthropic.js` | buildParams、Anthropic HTTP 请求组装 |
