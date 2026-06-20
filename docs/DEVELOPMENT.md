# Pi Web - 开发文档

## 项目简介

`@agegr/pi-web` 是 pi coding agent 的 Web UI，提供浏览器端的 AI 编程助手交互界面。基于 Next.js 16 App Router 构建，通过进程内调用 `@earendil-works/pi-coding-agent` 实现 Agent 会话管理。

- **包名**: `@agegr/pi-web` v0.6.12
- **框架**: Next.js 16.2.1 + React 19.2.4
- **样式**: Tailwind CSS v4 + CSS 自定义属性
- **语言**: TypeScript 5 (strict)
- **端口**: 30141

---

## 快速开始

```bash
# 安装依赖
npm install

# 启动开发服务器（端口 30141）
npm run dev

# 类型检查
npx tsc --noEmit

# Lint
npx next lint
```

**注意**: 开发期间不要运行 `npm run build`（`next build --webpack`），会污染 `.next/` 目录导致 `npm run dev` 失败。

---

## 架构总览

```
浏览器 (React SPA)          Next.js API Routes         pi-coding-agent (进程内)
│                              │                              │
├─ GET /api/sessions ──────────▶ 读取 ~/.pi/agent/sessions/   │
├─ GET /api/sessions/[id] ─────▶ 直接解析 .jsonl 文件          │
│                              │                              │
├─ 发送消息 ───────────────────▶ POST /api/agent/[id]         │
│                              │   startRpcSession() ─────────▶ createAgentSession()
│                              │   session.send(cmd) ─────────▶ session.prompt()
│                              │                              │
├─ SSE 连接 ──────────────────▶ GET /api/agent/[id]/events    │
│                              │   session.onEvent() ◀──────── session.subscribe()
│◀── data: {...} ──────────────│                              │
```

### 两种数据流

| 模式 | 触发场景 | 实现方式 |
|---|---|---|
| **只读浏览** | 侧边栏查看历史会话 | 直接解析 `.jsonl` 文件，不创建 AgentSession |
| **实时交互** | 发送消息、执行命令 | `startRpcSession()` 创建进程内 AgentSession，通过 SSE 推送事件 |

---

## 目录结构

```
├── app/                        # Next.js App Router
│   ├── layout.tsx              # 根布局（字体加载、暗色模式脚本注入）
│   ├── page.tsx                # 唯一页面入口（渲染 <AppShell>）
│   ├── globals.css             # 全局样式、CSS 变量、动画关键帧、响应式布局
│   └── api/                    # API 路由（详见 API 路由章节）
│       ├── agent/              # Agent 会话创建、命令发送、SSE 事件流
│       ├── sessions/           # 会话文件 CRUD、分支上下文
│       ├── files/[...path]/    # 文件读取/列表 + SSE 文件监听
│       ├── models/             # 模型列表、默认模型
│       ├── models-config/      # 模型配置读写 + 连接测试
│       ├── skills/             # 技能搜索、安装、启用/禁用
│       ├── auth/               # OAuth 登录流程 + API Key 管理
│       ├── home/               # 获取用户主目录
│       └── default-cwd/        # 创建默认工作目录
│
├── components/                 # 15 个 React 客户端组件（"use client"）
│   ├── AppShell.tsx            # 主布局容器，管理三栏布局和跨组件状态
│   ├── SessionSidebar.tsx      # 左侧会话树 + 文件浏览器
│   ├── FileExplorer.tsx        # 文件树（懒加载、@mention 插入）
│   ├── ChatWindow.tsx          # 聊天核心：消息列表渲染、流式更新、分支操作
│   ├── ChatInput.tsx           # 输入栏：发送/Steer/FollowUp、模型/思考/工具选择
│   ├── MessageView.tsx         # 消息渲染：用户/助手/工具调用/思考块
│   ├── BranchNavigator.tsx     # 会话内分支切换器（顶栏）
│   ├── ChatMinimap.tsx         # 消息列表右侧滚动缩略图
│   ├── ModelsConfig.tsx        # 模型配置弹窗（提供商、API Key、OAuth）
│   ├── SkillsConfig.tsx        # 技能管理弹窗（搜索、安装、启用/禁用）
│   ├── FileViewer.tsx          # 文件查看器（语法高亮、Markdown、图片、音频、Diff）
│   ├── TabBar.tsx              # 文件标签页管理
│   ├── FileIcons.tsx           # 文件类型 SVG 图标（TS、JS、Python、Docker 等）
│   └── ToolPanel.tsx           # 工具预设选择器（Off/Default/Full）
│
├── hooks/                      # 4 个自定义 Hook
│   ├── useAgentSession.ts      # 核心 Hook：会话状态管理、SSE 事件处理、流式消息
│   ├── useTheme.ts             # 亮/暗主题切换（View Transitions API 动画）
│   ├── useAudio.ts             # 音效开关（Web Audio API 生成提示音）
│   └── useDragDrop.ts          # 拖拽上传图片（处理嵌套元素的 enter/leave）
│
├── lib/                        # 8 个共享模块（客户端 + 服务端）
│   ├── rpc-manager.ts          # AgentSession 生命周期、注册表、空闲超时
│   ├── session-reader.ts       # .jsonl 文件解析、会话树构建、上下文解析
│   ├── types.ts                # 共享类型：SessionInfo、AgentMessage、ContentBlock 等
│   ├── pi-types.ts             # pi-coding-agent 接口类型定义
│   ├── agent-client.ts         # 客户端命令发送辅助函数
│   ├── normalize.ts            # ToolCall 字段名规范化（id↔toolCallId）
│   ├── file-paths.ts           # 路径处理：斜杠规范化、编码、文件名提取
│   └── npx.ts                  # 跨平台 npx 包装器（防 shell 注入）
│
├── bin/pi-web.js               # CLI 入口：启动 Next.js、打开浏览器
├── public/                     # 静态资源（SVG 图标）
└── docs/                       # 文档
```

---

## 核心设计决策

### 1. 状态管理策略

项目 **不使用** Redux、Zustand 等外部状态库，全部使用 React 内置机制：

- **AppShell.tsx** 是所有跨组件状态的**唯一真相源**：
  - `selectedSession` / `newSessionCwd` — 当前会话
  - `fileTabs` / `activeFileTabId` / `rightPanelOpen` — 文件面板
  - `branchTree` / `branchActiveLeafId` — 分支导航
  - `modelsConfigOpen` / `skillsConfigOpen` — 弹窗控制
  - `sidebarOpen` — 侧边栏折叠

- **数据流**: 状态通过 props 向下传递，变更通过回调函数向上通知。

- **useAgentSession Hook** 使用 `useReducer` 管理流式消息状态：
  ```typescript
  // 4 种 Action
  type StreamingAction =
    | { type: "start"; message: AgentMessage }
    | { type: "update"; message: AgentMessage }
    | { type: "end"; message: AgentMessage }
    | { type: "reset" };
  ```

### 2. 服务端状态与热重载安全

Next.js 开发模式的热重载会重置模块级变量，因此服务端状态全部存储在 `globalThis`：

| 变量 | 类型 | 用途 |
|---|---|---|
| `globalThis.__piSessions` | `Map<string, AgentSessionWrapper>` | 活跃的 AgentSession 实例 |
| `globalThis.__piStartLocks` | `Map<string, Promise<AgentSessionWrapper>>` | 并发启动去重锁 |
| `globalThis.__piSessionPathCache` | `Map<string, string>` | Session ID → 文件路径映射 |
| `globalThis.__piLoginCallbacks` | `Map<string, function>` | OAuth 登录回调注册 |
| `globalThis.__piAllowedRootsCache` | `{roots, expires}` | 文件访问根目录缓存（5s TTL） |

### 3. AgentSession 生命周期

```
startRpcSession(id)
  │
  ├─ 检查 globalThis.__piSessions 是否已有活跃实例
  │   └─ 有 → 重置空闲计时器，直接返回
  │
  ├─ 检查 globalThis.__piStartLocks 是否已有进行中的启动
  │   └─ 有 → 等待同一个 Promise（避免并发创建）
  │
  └─ 创建新 AgentSessionWrapper
      ├─ 注册到 globalThis.__piSessions
      ├─ 设置 10 分钟空闲超时
      ├─ 监听所有 agent 事件并转发给 SSE 端点
      └─ 超时 → destroy() 清理资源
```

### 4. Fork 操作的特殊处理

`AgentSession.fork()` **会原地修改** wrapper 内部的 `sessionId`——fork 后的 sessionId 是新会话的 ID。

**陷阱**: 如果不销毁 wrapper，下一次请求原 session 会获取到已 fork 的状态，后续 fork 会产生损坏的 `parentSession` 链。

**解决**: `rpc-manager.ts` 的 `send("fork")` 在捕获 `newSessionId` 后**立即调用 `this.destroy()`**，确保下次请求原 session 时重新加载干净的 AgentSession。

### 5. 两种分支机制

| 特性 | Fork | In-session Branch |
|---|---|---|
| **触发** | 用户消息上的 Fork 按钮 | Continue 按钮 / BranchNavigator |
| **存储** | 创建独立的 `.jsonl` 文件 | 同一 `.jsonl` 文件内，多条记录共享 `parentId` |
| **展示** | 侧边栏树中显示为子节点（通过 `parentSession` 字段） | 顶栏 BranchNavigator 中切换 |
| **API** | `POST /api/agent/[id]` body: `{action:"fork", entryId:"..."}` | `POST /api/agent/[id]` body: `{action:"navigate_tree", leafId:"..."}` |
| **上下文** | 新会话从头开始 | 通过 `/api/sessions/[id]/context?leafId=` 获取分支上下文 |

### 6. ToolCall 字段规范化

pi 的存储格式与 App 内部类型存在字段名差异：

| 存储格式 (JSONL) | 内部类型 (ToolCallContent) |
|---|---|
| `id` | `toolCallId` |
| `name` | `toolName` |
| `arguments` | `input` |

`lib/normalize.ts` 的 `normalizeToolCalls()` 在两处调用：
- **文件加载时**: `session-reader.ts` 读取历史消息
- **流式传输时**: `ChatWindow.handleAgentEvent()` 处理实时事件

---

## 会话文件格式

### 存储位置

```
~/.pi/agent/sessions/<encoded-cwd>/<timestamp>_<uuid>.jsonl
```

- `<encoded-cwd>`: 工作目录路径的 URL 编码（`/` → `%2F`）
- `<timestamp>`: ISO 时间戳
- `<uuid>`: 会话唯一标识

### 文件结构（JSONL）

```jsonl
{"type":"session","version":3,"id":"<uuid>","timestamp":"...","cwd":"/path","parentSession":"/abs/path/to/parent.jsonl"}
{"type":"model_change","id":"<8hex>","parentId":null,"provider":"zenmux","modelId":"claude-sonnet-4-6","timestamp":"..."}
{"type":"thinking_level_change","id":"<8hex>","parentId":"<8hex>","level":"high","timestamp":"..."}
{"type":"message","id":"<8hex>","parentId":"<8hex>","message":{"role":"user","content":"..."}}
{"type":"message","id":"<8hex>","parentId":"<8hex>","message":{"role":"assistant","content":[{"type":"text","text":"..."},{"type":"toolCall","id":"...","name":"...","arguments":"..."}]}}
{"type":"message","id":"<8hex>","parentId":"<8hex>","message":{"role":"toolResult","toolCallId":"...","content":[...]}}
{"type":"compaction","id":"<8hex>","parentId":"<8hex>","summary":"...","firstKeptEntryId":"<8hex>","tokensBefore":12345}
{"type":"session_info","id":"<8hex>","parentId":"...","name":"user-defined session name"}
{"type":"label","id":"<8hex>","parentId":"<8hex>","text":"branch label"}
```

### 关键字段

- **`id`**: 每条记录的唯一标识（8 位 hex）
- **`parentId`**: 形成树形结构，`null` 表示根节点。多个条目可共享同一个 `parentId` 形成分支
- **`parentSession`** (header): 纯展示元数据，不影响聊天内容。Fork 时指向父会话文件路径
- **`entryIds[]`**: `SessionContext` 中的数组，与 `messages[]` 平行，映射每条消息到其 `.jsonl` 记录 id

---

## API 路由参考

### Agent 会话

| 路由 | 方法 | 请求/参数 | 响应 |
|---|---|---|---|
| `/api/agent/new` | POST | `{cwd, message, toolNames?, provider?, modelId?}` | `{sessionId, message}` |
| `/api/agent/[id]` | GET | — | `{state: {isStreaming, thinkingLevel, isCompacting, ...}}` |
| `/api/agent/[id]` | POST | `{action, ...params}` | 取决于 action 类型 |
| `/api/agent/[id]/events` | GET | SSE 长连接 | `data: {"type":"message","message":{...}}` |

**支持的 action 类型**: `prompt`, `abort`, `fork`, `set_model`, `compact`, `steer`, `follow_up`, `get_tools`, `set_tools`, `set_thinking_level`

### 会话管理

| 路由 | 方法 | 说明 |
|---|---|---|
| `/api/sessions` | GET | 列出所有会话，按 cwd 分组，构建树形结构（通过 `parentSession` 字段） |
| `/api/sessions/[id]` | GET | 获取会话详情：所有 entries、消息树、分支叶列表 |
| `/api/sessions/[id]` | PATCH | 重命名会话（修改 header 中的 `session_info` 记录） |
| `/api/sessions/[id]` | DELETE | 删除会话文件，级联重定父（子会话的 `parentSession` 指回被删会话的父） |
| `/api/sessions/[id]/context` | GET | `?leafId=` 获取指定分支叶的上下文（消息列表 + entryIds） |

### 文件操作

| 路由 | 方法 | 参数 | 说明 |
|---|---|---|---|
| `/api/files/[...path]` | GET | `?type=list` | 列出目录内容 |
| `/api/files/[...path]` | GET | `?type=raw` | 读取文件内容（文本/图片/音频） |
| `/api/files/[...path]` | GET | `?type=watch` | **SSE 流**：监听文件变更，推送 `change` 事件 |

### 模型配置

| 路由 | 方法 | 说明 |
|---|---|---|
| `/api/models` | GET | 返回可用模型列表、默认模型、思考等级映射 |
| `/api/models-config` | GET | 读取 `~/.pi/agent/models.json` |
| `/api/models-config` | PUT | 写入 `~/.pi/agent/models.json` |
| `/api/models-config/test` | POST | 测试模型连接（创建临时配置调用 `completeSimple`，返回延迟和响应） |

### 认证

| 路由 | 方法 | 说明 |
|---|---|---|
| `/api/auth/providers` | GET | 列出 OAuth 提供商及登录状态 |
| `/api/auth/all-providers` | GET | 列出所有提供商（OAuth + API Key 类） |
| `/api/auth/login/[provider]` | GET | 发起 OAuth 登录（**SSE 流**，返回授权 URL） |
| `/api/auth/login/[provider]` | POST | 提交授权码完成登录 |
| `/api/auth/logout/[provider]` | POST | 登出 OAuth 提供商 |
| `/api/auth/api-key/[provider]` | POST | 保存 API Key |
| `/api/auth/api-key/[provider]` | DELETE | 删除 API Key |

### 技能

| 路由 | 方法 | 说明 |
|---|---|---|
| `/api/skills` | GET | 列出已安装技能及启用状态 |
| `/api/skills` | PATCH | `{skillName, enabled}` 启用/禁用技能 |
| `/api/skills/search` | POST | `{query}` 搜索 skills.sh |
| `/api/skills/install` | POST | `{skillName}` 安装技能（调用 `npx skills add`） |

### 其他

| 路由 | 方法 | 说明 |
|---|---|---|
| `/api/home` | GET | 返回 `os.homedir()` |
| `/api/default-cwd` | POST | 在 `~/pi-cwd-<YYYYMMDD>` 创建工作目录 |

---

## 组件详解

### AppShell.tsx

主布局容器，管理三栏布局和所有跨组件状态。

```
┌──────────────┬──────────────────────────┬──────────────┐
│              │       顶栏               │              │
│   侧边栏     │  BranchNavigator  Stats  │  文件面板    │
│   (260px)   │─────────────────────────│  (42vw)     │
│              │                          │              │
│ SessionSidebar│     ChatWindow          │ FileViewer  │
│ +FileExplorer│     + ChatMinimap        │ + TabBar    │
│              │     + ChatInput          │              │
└──────────────┴──────────────────────────┴──────────────┘
```

**响应式行为**:
- 桌面端 (≥641px): 侧边栏宽度动画过渡（260px ↔ 0），右侧面板宽度动画（42vw ↔ 0）
- 移动端 (≤640px): 侧边栏变为固定定位的滑出式覆盖层，右侧面板占满全宽

### ChatWindow.tsx

聊天核心组件，管理消息列表和 SSE 流。

**关键职责**:
- 调用 `useAgentSession` hook 获取会话状态和操作方法
- 处理 SSE 事件：`message`、`compaction_start/end`、`auto_compaction_start/end`
- 管理滚动行为：新消息自动滚到底部，用户上滑时暂停自动滚动
- Fork 操作：调用 `POST /api/agent/[id]` action=fork，更新 URL 中的 session 参数
- In-session 分支：调用 navigate_tree，更新 branchActiveLeafId
- 首次加载时检测 `state.isStreaming` 并自动重连 SSE

### ChatInput.tsx

输入栏组件，提供丰富的消息发送控制。

**功能**:
- 多行文本输入（Enter 发送，Shift+Enter 换行）
- 图片粘贴/拖拽/附件上传
- 模型选择器（Dropdown，自动定位在按钮上方，自适应视口高度）
- 思考等级选择器（Off/Low/High，仅对支持 thinking 的模型显示）
- 工具预设选择器（Off/Default/Full）
- Compact 按钮（手动触发上下文压缩）
- 发送/中止按钮状态切换
- Steer/FollowUp 按钮（仅在流式生成期间可用）
- 声音开关
- 重试横幅（显示上次错误信息）

### MessageView.tsx

单条消息渲染组件。根据消息角色分发到不同子组件：

| 角色 | 渲染方式 |
|---|---|
| `user` | 用户气泡（蓝色背景），支持 Fork 按钮 |
| `assistant` | Markdown 渲染（react-markdown + remark-gfm），代码语法高亮（react-syntax-highlighter） |
| `toolCall` | 可折叠的工具调用块，显示工具名和参数 |
| `toolResult` | 工具返回结果，与对应 toolCall 配对显示 |
| `thinking` | 可折叠的思考过程块（AI 内部推理） |

**辅助功能**:
- 时间戳显示（hover 显示完整时间）
- 复制消息内容
- Fork 按钮（仅用户消息）
- Navigate 按钮（仅用户消息，跳转到该消息对应的分支叶）
- 重试按钮（会话的最后一条用户消息，且当前不在流式状态）

### ModelsConfig.tsx

模型配置弹窗，分为左右两栏：

**左侧**: 提供商/模型树
- 列出所有提供商（Anthropic、OpenAI、Google、DeepSeek、ZenMux 等 27+）
- 每个提供商下列出其模型
- 支持添加自定义提供商和自定义模型
- 提供商图标使用 `@lobehub/icons`

**右侧**: 详情编辑
- 提供商编辑：名称、API Base URL、OAuth 登录/登出、API Key 管理
- 模型编辑：模型 ID、显示名称、思考等级映射
- 模型连接测试：发送测试请求，显示延迟和响应内容
- 默认模型设置

### FileViewer.tsx

文件内容查看器，根据文件类型自动选择合适的渲染方式：

| 文件类型 | 渲染方式 |
|---|---|
| 代码/文本 (.ts, .js, .py, .json 等) | 语法高亮（react-syntax-highlighter），支持 Source/Diff 切换 |
| Markdown (.md) | Markdown 预览（react-markdown） |
| HTML (.html) | iframe 沙箱预览 |
| 图片 (.png, .jpg, .gif, .svg 等) | `<img>` 标签 |
| 音频 (.mp3, .wav, .ogg 等) | `<audio>` 控件 |

**特性**:
- 自动换行开关
- 实时文件监听（SSE `?type=watch`，文件变更时自动刷新）
- Diff 视图（对比文件变更前后的内容）

---

## Hook 详解

### useAgentSession.ts

最核心的 Hook（约 660 行），管理 Agent 会话的全部状态。

**返回值**（30+ 个字段）:
```typescript
{
  // 状态
  messages: AgentMessage[],        // 消息列表
  isStreaming: boolean,             // 是否正在流式生成
  isCompacting: boolean,            // 是否正在压缩上下文
  agentPhase: string,               // Agent 当前阶段
  error: string | null,             // 错误信息

  // 会话控制
  sendMessage: (text: string, images?: ImageContent[]) => Promise<void>,
  abortSession: () => Promise<void>,
  forkSession: (entryId: string) => Promise<void>,
  navigateTree: (leafId: string) => Promise<void>,
  compactSession: () => Promise<void>,
  steer: (text: string) => Promise<void>,
  followUp: (text: string) => Promise<void>,

  // 配置
  setModel: (provider: string, modelId: string) => Promise<void>,
  setThinkingLevel: (level: string) => Promise<void>,
  setToolPreset: (preset: number) => Promise<void>,

  // 模型信息
  currentModel: {provider, modelId},
  modelList: ModelInfo[],
  thinkingLevels: string[],
  toolPreset: number,

  // 其他
  retryInfo: {entryId, message} | null,
  sessionStats: {tokens, cost} | null,
  contextUsage: number | null,
}
```

**SSE 事件处理流程**:
```
EventSource 连接 → /api/agent/[id]/events
  │
  ├─ event: message
  │   ├─ 流式开始 → dispatch({type:"start", message})
  │   ├─ 流式更新 → dispatch({type:"update", message})
  │   └─ 流式结束 → dispatch({type:"end", message})
  │
  ├─ event: compaction_start / auto_compaction_start
  │   └─ 设置 isCompacting = true
  │
  ├─ event: compaction_end / auto_compaction_end
  │   └─ 设置 isCompacting = false，刷新消息列表
  │
  └─ event: error
      └─ 设置 error 状态
```

### useTheme.ts

主题切换 Hook，使用 View Transitions API 实现圆形擦除动画。

```typescript
// 切换流程
toggleTheme() {
  // 1. 获取点击位置作为动画圆心
  // 2. document.startViewTransition(() => {
  //      document.documentElement.classList.toggle("dark")
  //      localStorage.setItem("theme", newTheme)
  //    })
  // 3. transition.ready.then(() => {
  //      // 使用 Element.animate() 驱动 clip-path 圆形动画
  //      const r = Math.hypot(w, h)
  //      clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${r}px at ${x}px ${y}px)`]
  //    })
}
```

### useDragDrop.ts

拖拽上传 Hook，处理嵌套元素的 enter/leave 计数问题。

```typescript
// 关键设计
// dragEnter 增加计数器，dragLeave 减少计数器
// 仅当计数器归零时才隐藏拖放区域
// 防止在子元素间移动时触发闪烁
```

### useAudio.ts

音效 Hook，使用 Web Audio API 生成提示音。

- 完成提示音：短促的上升音阶
- 错误提示音：低频短促音
- 开关状态持久化到 `localStorage`

---

## Lib 模块详解

### rpc-manager.ts

`AgentSessionWrapper` 类封装了 pi 的 `AgentSessionLike`：

```typescript
class AgentSessionWrapper {
  private inner: AgentSessionLike;
  private idleTimer: NodeJS.Timeout;
  private listeners: Map<string, Set<Function>>;

  // 核心方法
  async send(action: string, params?: any): Promise<any>;
  onEvent(event: string, handler: Function): void;
  destroy(): void;

  // 支持的命令
  // prompt, abort, fork, setModel, compact,
  // steer, followUp, getTools, setTools,
  // setThinkingLevel, getState
}
```

**空闲超时机制**:
- 每次 API 调用重置 10 分钟计时器
- 超时后调用 `destroy()` 清理事件监听并从 `globalThis.__piSessions` 中移除
- 下次请求时自动重建

### session-reader.ts

服务端会话文件解析模块。

**核心函数**:
- `listAllSessions()`: 扫描 `~/.pi/agent/sessions/`，返回按 cwd 分组的会话树
- `resolveSessionPath(sessionId)`: 通过 `SessionManager` 查找会话文件路径
- `getSessionEntries(sessionId)`: 读取 `.jsonl` 文件，解析所有记录
- `buildTree(entries)`: 根据 `parentId` 构建消息树
- `buildSessionContext(entries, leafId)`: 构建指定分支叶的上下文

### normalize.ts

```typescript
// 将 pi 存储格式转换为内部格式
function normalizeToolCalls(content: any[]): any[] {
  return content.map(block => {
    if (block.type === "toolCall") {
      return {
        ...block,
        toolCallId: block.id,      // id → toolCallId
        toolName: block.name,       // name → toolName
        input: block.arguments,     // arguments → input
      };
    }
    return block;
  });
}
```

### file-paths.ts

跨平台路径处理工具：

- `normalizeFilePathSlashes(path)`: 统一为正斜杠
- `encodeFilePathForApi(path)`: URL 编码（处理 Windows 盘符）
- `getFileName(path)`: 提取文件名
- `getRelativeFilePath(path, cwd)`: 计算相对路径
- `joinFilePath(...parts)`: 拼接路径

---

## CSS 主题系统

### CSS 变量

所有颜色通过 CSS 自定义属性定义，实现亮/暗双主题：

```css
/* 亮色主题 */
:root {
  --bg: #ffffff;           --bg-panel: #f5f5f5;
  --bg-hover: #eeeeee;     --bg-selected: #e8e8e8;
  --border: #e0e0e0;       --text: #1a1a1a;
  --text-muted: #6b7280;   --text-dim: #9ca3af;
  --accent: #2563eb;       --accent-hover: #1d4ed8;
  --user-bg: #eff6ff;      --tool-bg: #f9fafb;
}

/* 暗色主题 */
html.dark {
  --bg: #1a1a1a;           --bg-panel: #242424;
  --bg-hover: #2e2e2e;     --bg-selected: #383838;
  --border: #3a3a3a;       --text: #e8e8e8;
  --accent: #60a5fa;       --user-bg: #1e293b;
  --tool-bg: #1f2937;
}
```

### Tailwind 集成

通过 `@theme` 将 CSS 变量映射为 Tailwind 类名：
```css
@theme {
  --color-bg: var(--bg);
  --color-accent: var(--accent);
  --color-text: var(--text);
  /* ... */
}
```

使用示例：`className="bg-bg text-text hover:bg-bg-hover"`

### 响应式断点

| 断点 | 目标 | 行为 |
|---|---|---|
| `≤640px` | 移动端 | 侧边栏变为固定定位覆盖层，右面板占满全宽 |
| `≥641px` | 桌面端 | 侧边栏和右面板宽度动画过渡 |

---

## 开发注意事项

### 容易踩的坑

1. **不要运行 `next build`**：会污染 `.next/` 导致 `npm run dev` 失败。

2. **Fork 操作必须销毁 wrapper**：`AgentSession.fork()` 原地修改 sessionId，不销毁会导致状态混乱。

3. **两种分支不要混淆**：Fork 创建新文件，in-session branch 在同一文件内分叉。

4. **ToolCall 字段名不一致**：存储格式用 `id/name/arguments`，内部类型用 `toolCallId/toolName/input`。

5. **SSE 重连**：页面刷新时调用 `GET /api/agent/[id]` 检查 `isStreaming`，如果为 true 自动重连 SSE。

6. **Compaction 事件名兼容**：新 pi 发 `compaction_start/end`，旧版发 `auto_compaction_start/end`，两者都要处理。

7. **`globalThis` 而非模块变量**：Next.js 热重载会重置模块变量，服务端状态必须存在 `globalThis`。

8. **`parentSession` 只是元数据**：修改它不影响聊天内容，可以安全地用 `writeFileSync` 重写整个文件。

### 调试技巧

```bash
# 查看活跃的 AgentSession 实例
node -e "console.log(globalThis.__piSessions?.size)"

# 查看会话文件
ls ~/.pi/agent/sessions/

# 直接读取会话 JSONL
cat ~/.pi/agent/sessions/<encoded-cwd>/<session-file>.jsonl | head -20

# 查看模型配置
cat ~/.pi/agent/models.json

# 查看设置
cat ~/.pi/agent/settings.json
```
