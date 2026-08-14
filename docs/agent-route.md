# `app/api/agent/[id]/route.ts` 代码逻辑

> 文件位置：`app/api/agent/[id]/route.ts`
>
> 作用：为**已存在**的 agent 会话提供 HTTP 接口 —— `POST` 向会话发送命令，`GET` 查询会话运行状态。
> 它是 web 前端驱动 pi-coding-agent 的**命令通道**（事件流走 `[id]/events`，见文末「相关端点」）。

---

## 1. 端点总览

| 方法 | 路径 | 请求体 | 返回 |
|---|---|---|---|
| `POST` | `/api/agent/:id` | `{ type: string, ... }` | `{ success: true, data }` 或 `{ error }` |
| `GET` | `/api/agent/:id` | — | `{ running: false }` 或 `{ running: true, state }` |

统一响应约定（`lib/agent-client.ts` 也依赖此约定）：成功 `{ success: true, data }`，失败非 2xx 返回 `{ error: string }`。

---

## 2. 依赖模块

```ts
import { NextResponse } from "next/server";
import { resolveSessionPath, getPi } from "@/lib/session-reader";
import { startRpcSession, getRpcSession } from "@/lib/rpc-manager";
```

| 符号 | 来源 | 职责 |
|---|---|---|
| `getRpcSession(id)` | `lib/rpc-manager.ts` | 从进程内注册表取存活会话，无则 `undefined` |
| `startRpcSession(id, filePath, cwd)` | `lib/rpc-manager.ts` | get-or-create 会话（带 per-id 启动锁），返回 `{ session, realSessionId }` |
| `resolveSessionPath(id)` | `lib/session-reader.ts` | sessionId → 会话文件绝对路径，无则 `null` |
| `getPi()` | `lib/session-reader.ts` / `lib/pi.ts` | 懒加载 `@earendil-works/pi-coding-agent` |

---

## 3. POST 逻辑（发送命令）

```ts
export async function POST(req, { params }) {
  const { id } = await params;
  try {
    const body = await req.json();          // ① 解析命令体

    // ② Fast path：已有存活会话，直接派发
    const existing = getRpcSession(id);
    if (existing?.isAlive()) {
      const result = await existing.send(body);
      return NextResponse.json({ success: true, data: result });
    }

    // ③ 会话不存在 / 已死：解析会话文件路径
    const filePath = await resolveSessionPath(id);
    if (!filePath) {
      return NextResponse.json({ error: "Session not found" }, { status: 404 });
    }

    // ④ 从会话文件头取工作目录
    const { SessionManager } = await getPi();
    const cwd = SessionManager.open(filePath).getHeader()?.cwd ?? process.cwd();

    // ⑤ 启动（或复用）会话
    const { session } = await startRpcSession(id, filePath, cwd);

    // ⑥ 派发命令并返回结果
    const result = await session.send(body);
    return NextResponse.json({ success: true, data: result });
  } catch (error) {
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}
```

### 分步说明

1. **解析命令体**：`req.json()` 读 `{ type: string, ... }`。`type` 决定后续 `session.send()` 走哪个分支（见 §5）。
2. **Fast path**：`getRpcSession(id)` 命中且 `isAlive()`，直接 `send()`。这是最常见的路径（会话已在跑），避免重复解析文件、重复创建。
3. **解析会话路径**：`resolveSessionPath(id)` 返回 `null` → 404「Session not found」。正常会话文件在 `~/.pi/sessions/` 下。
4. **取 cwd**：`SessionManager.open(filePath).getHeader()?.cwd`，缺失时回退 `process.cwd()`。cwd 决定 agent 在哪个目录执行 bash/read/edit 等工具。
5. **启动会话**：`startRpcSession(id, filePath, cwd)` 内部带锁防止并发重复创建（见 §6）。
6. **派发命令**：`session.send(body)` 是 `AgentSessionWrapper.send()`，内含一个约 15 种命令的 `switch`（见 §5）。

> 注意：`startRpcSession` 返回的 `realSessionId` 在这里**未使用**——只有 `/api/agent/new`（新建会话）才会用到它（新建时 pi 会重写 id）。

---

## 4. GET 逻辑（查询状态）

```ts
export async function GET(_req, { params }) {
  const { id } = await params;
  try {
    const session = getRpcSession(id);
    if (!session || !session.isAlive()) {
      return NextResponse.json({ running: false });   // 未运行
    }

    const state = await session.send({ type: "get_state" });
    return NextResponse.json({ running: true, state });
  } catch (error) {
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}
```

GET 不创建会话、不解析文件，只做**只读查询**：

- 会话不存在或已死 → `{ running: false }`
- 存活 → `send({ type: "get_state" })` 返回会话快照（sessionId / sessionFile / isStreaming / model / contextUsage / systemPrompt / thinkingLevel 等），包成 `{ running: true, state }`

---

## 5. `session.send(command)` 命令派发总览

定义在 `lib/rpc-manager.ts` 的 `AgentSessionWrapper.send()`，按 `command.type` 分发：

| type | 动作 |
|---|---|
| `prompt` | 触发一次用户消息（fire-and-forget，事件经 subscribe 回流） |
| `abort` | 中断当前运行 |
| `get_state` | 返回会话状态快照 |
| `set_model` | 切换模型（`modelRegistry.find(provider, modelId)`） |
| `fork` | 从某个 entry 分叉出子会话 |
| `navigate_tree` | 导航到指定 entry |
| `set_thinking_level` | 设置思考等级 |
| `compact` | 压缩上下文（先 `findCutPoint` 预检，避免空摘要） |
| `set_auto_compaction` / `set_auto_retry` | 开关自动压缩 / 自动重试 |
| `steer` / `follow_up` | 运行中转向 / 结束后追加消息 |
| `get_tools` / `set_tools` | 查询 / 设置激活的工具列表 |
| `abort_compaction` | 中止压缩 |

未识别的 type 抛 `Unsupported command: <type>`。

---

## 6. 会话注册表（`getRpcSession` / `startRpcSession`）

同样在 `lib/rpc-manager.ts`，进程内用 `globalThis.__piSessions`（`Map<string, AgentSessionWrapper>`）保存会话，并配 `__piStartLocks` 锁。

```ts
export function getRpcSession(id) {
  return getRegistry().get(id);           // 直接查 Map
}

export async function startRpcSession(id, filePath, cwd, toolNames?) {
  const existing = registry.get(id);
  if (existing?.isAlive()) return { session: existing, realSessionId: id };  // 复用

  const inflight = locks.get(id);
  if (inflight) return inflight;          // 别的请求正在创建，等它的结果

  // 创建：SessionManager.open/create → createAgentSession({ cwd, tools }) → wrap → 入注册表
}
```

要点：

- 会话 10 分钟无事件自动销毁（`AgentSessionWrapper` 的 idle timer）。
- 工具名 `["read","bash","edit","write","grep","find","ls"]` 作为内置编码工具集传入 `createAgentSession`。
- 进程退出 / SIGINT / SIGTERM 时统一 `destroy()` 清理所有会话。

---

## 7. `resolveSessionPath` 逻辑

定义在 `lib/session-reader.ts`：

```ts
export async function resolveSessionPath(id) {
  const cached = getPathCache().get(id);   // 先查 __piSessionPathCache
  if (cached) return cached;
  await listAllSessions();                 // 缓存未命中 → 全量扫描填充缓存
  return getPathCache().get(id) ?? null;
}
```

- 用 `globalThis.__piSessionPathCache`（`Map<string,string>`）缓存 sessionId → 文件路径。
- 首次未命中时调 `SessionManager.listAll()` 全量扫描，顺带填充缓存。

---

## 8. 错误处理与边界

- 所有异常统一 `catch` → 500 `{ error: String(error) }`，不向客户端泄露堆栈细节之外的敏感信息。
- `id` 为动态段，客户端用 `encodeURIComponent` 编码，Next.js 自动解码。
- 该文件**不负责**：SSE 事件流（`[id]/events`）、新建会话（`/api/agent/new`）。

---

## 9. 相关端点

| 文件 | 端点 | 职责 |
|---|---|---|
| `app/api/agent/new/route.ts` | `POST /api/agent/new` | 新建会话 + 发首条命令，返回 `realSessionId` |
| `app/api/agent/[id]/events/route.ts` | `GET /api/agent/:id/events` | SSE 事件流（含 30s 心跳注释，详见 §10） |
| `app/api/agent/[id]/route.ts` | 本文件 | 命令通道 + 状态查询 |

---

## 10. SSE 事件流详解（含 30s 心跳注释）

> 文件：`app/api/agent/[id]/events/route.ts`
>
> 职责：用 **SSE（Server-Sent Events）** 把 agent 的实时事件**单向推送**给浏览器，并每 30 秒发一条**心跳注释**保持连接不被中间层掐断。

### 10.1 SSE 协议基础

SSE 是基于纯文本的流式协议，靠**换行**区分结构：

| 写法 | 含义 |
|---|---|
| `data: {...}\n` | 一条数据（`data:` 前缀，紧跟一个可选空格） |
| `:\n` | **注释行**（`:` 开头），客户端必须忽略，不触发任何事件 |
| `\n\n` | **空行** = 一个事件的结束分隔符 |

所以 `data: {"type":"connected"}\n\n` 表示「一条完整事件」；`:\n\n` 表示「一条注释 + 分隔符」——客户端（原生 `EventSource`）对后者完全无感。

### 10.2 响应头与 dynamic 声明

```ts
export const dynamic = "force-dynamic";   // 禁止 Next.js 缓存/静态化

return new Response(stream, {
  headers: {
    "Content-Type": "text/event-stream",  // 标识 SSE
    "Cache-Control": "no-cache",          // 禁止缓存
    Connection: "keep-alive",             // 长连接
  },
});
```

### 10.3 会话获取（与 route.ts 相同的三段式）

```ts
let session = getRpcSession(id);                       // ① fast path：存活会话直接复用
if (!session || !session.isAlive()) {
  const filePath = await resolveSessionPath(id);
  if (!filePath) return new Response("Session not found", { status: 404 });
  const { SessionManager } = await getPi();
  const cwd = SessionManager.open(filePath).getHeader()?.cwd ?? process.cwd();
  try {
    ({ session } = await startRpcSession(id, filePath, cwd));
  } catch (error) {
    return new Response(`Failed to start agent: ${error}`, { status: 500 });
  }
}
```

和 `[id]/route.ts` 的 POST 完全同构：`getRpcSession` → `resolveSessionPath` → `startRpcSession`。区别是 SSE 用 `new Response(body)` 而非 `NextResponse.json`，且错误是纯文本（非 JSON）。

### 10.4 流的核心：`ReadableStream` + `controller`

```ts
const stream = new ReadableStream({
  start(controller) {
    // ... 一切都在这个回调里
  },
});
```

- `start(controller)` 在**流创建时执行一次**（即客户端开始接收响应时）。
- `controller.enqueue(bytes)` 把字节推入流的内部队列 → 经 HTTP 写入 TCP 发给客户端。
- `controller.close()` 关闭流，触发客户端 `EventSource` 的 `onerror` → 重连。

### 10.5 事件编码与订阅

```ts
const encode = (data: unknown) => {
  const text = `data: ${JSON.stringify(data)}\n\n`;
  controller.enqueue(new TextEncoder().encode(text));
};

// 初始 connected 事件，让客户端确认连接成功
encode({ type: "connected", sessionId: id });

// 订阅 agent 事件：每个事件都即时编码推送
const unsubscribe = session.onEvent((event) => {
  encode(event);
});
```

- `session.onEvent` 是 `AgentSessionWrapper.onEvent()`（内部是 pi 的 `inner.subscribe`），返回取消订阅函数。
- agent 产生事件（`agent_start` / 工具执行 / `agent_end` …）→ 回调 → `encode` → 推给浏览器。

### 10.6 心跳机制（重点）

```ts
// Heartbeat every 30s to prevent server/proxy timeout (Next.js default ~120-150s)
const heartbeat = setInterval(() => {
  try {
    controller.enqueue(new TextEncoder().encode(":\n\n"));
  } catch {
    // controller already closed
  }
}, 30_000);
```

**为什么要有心跳**：SSE 是长连接，而 agent 在模型推理、工具执行、数据库写入时可能**十几秒甚至几十秒**不出任何事件。中间层（Next.js 默认约 120–150s 空闲超时、nginx `proxy_read_timeout`、负载均衡器）会把「长时间无字节」的连接判定为死连接而主动切断。心跳每 30s 写入一次，让中间层持续看到活跃字节。

**为什么用 `:` 注释行而不是 `data:`**：注释行不触发客户端事件回调，纯做「保活」用，不污染业务事件流、不增加前端处理负担。

**为什么包 try/catch**：`controller.close()`（在 `cleanup` 里）之后流已关闭，此时 `enqueue` 会抛 `TypeError`。正常情况下 `cleanup` 会先 `clearInterval` 停掉定时器，但存在竞态窗口——定时器回调已在执行、`cleanup` 尚未跑完。catch 吞掉该错误，避免进程出现未捕获异常。

**一个易错点**：心跳要覆盖**整个请求生命周期**，不能只在「等待模型加载」等早期阶段发。推理/工具执行阶段同样有静默期。

### 10.7 清理与客户端断开检测

```ts
const cleanup = () => {
  clearInterval(heartbeat);  // 停心跳
  unsubscribe();             // 取消事件订阅
  controller.close();        // 关闭流
};

// 客户端断开 → 请求 AbortSignal 触发 abort → cleanup
req.signal?.addEventListener("abort", cleanup);
```

浏览器关闭页面 / 断开 `EventSource` 时，底层 HTTP 请求中止，`req.signal` 触发 `abort` → `cleanup` 释放定时器、订阅、流。

### 10.8 客户端消费（`hooks/useAgentSession.ts`）

客户端用原生 `EventSource`（非 `fetch` + `reader`）：

```ts
const es = new EventSource(`/api/agent/${encodeURIComponent(sid)}/events`);
eventSourceRef.current = es;

es.onmessage = (e) => {
  try {
    const event = JSON.parse(e.data) as AgentEvent;
    handleAgentEventRef.current?.(event);   // 分发给 agent_start/agent_end 等处理
  } catch { /* ignore */ }
};

es.onerror = () => {
  if (eventSourceRef.current === es && agentRunningRef.current) {
    es.close();
    eventSourceRef.current = null;
    setTimeout(() => { if (agentRunningRef.current) connectEvents(sid); }, 1000);
  }
};
```

- `onmessage` 只在收到 `data:` 事件时触发；`:` 心跳注释被 `EventSource` **静默吞掉**。
- `onerror` → 关闭 → 1s 后重连（agent 仍在运行时）。

### 10.9 心跳 vs 客户端看门狗（当前状态）

| 项 | 服务端心跳 | 客户端看门狗 |
|---|---|---|
| 现状 | ✅ 已实现（30s 一次 `:\n\n`） | ❌ 未实现 |
| 作用 | 防止代理/服务器空闲超时切断 | 检测连接是否真正失效并主动重连 |
| 参数建议 | 15s（须显著小于客户端阈值） | 30s 无数据判定失效 |

**关键坑**：心跳发的是 `:` 注释行，而原生 `EventSource` 收不到注释行 → 无法据此重置「最后收到数据时间」。要实现客户端看门狗，必须把客户端换成 `fetch` + `reader.read()`（`read()` 能拿到注释字节），或让心跳改发 `data:` 事件。

---

## 11. 与 Java 复刻的对应

纯 JDK Java 21 复刻见 `java/`（`AgentRouteHandler.java` + `AgentEventsHandler.java`）：

| Java | 本文件 / 依赖 |
|---|---|
| `AgentRouteHandler` | `route.ts` 的 POST / GET |
| `SessionRegistry` | `rpc-manager.ts` 的注册表 + 启动锁 |
| `SessionPathResolver` | `resolveSessionPath` |
| `AgentSession.send` | `AgentSessionWrapper.send` 的 switch |
| `AgentEventsHandler` | `events/route.ts` 的 SSE + 心跳 |
