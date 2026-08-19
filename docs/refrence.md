### Function Calling

一句话说清楚：Function Calling 本质上是「给模型塞了一张菜单，它照菜单点菜」，模型的能力是看懂菜单并点对菜，Agent 的能力是设计好菜单并真正去上菜。

拆开来看。

模型的能力是：理解菜单 + 点菜

模型并没有"天生知道" get_weather 这个工具的存在。是你（Agent 开发者）在 API 请求里塞了一份工具定义，比如：

json

复制
{
"name": "get_weather",
"description": "获取指定城市的天气",
"parameters": {
"city": { "type": "string", "description": "城市名" }
}
}
模型看到这份描述，又看到用户说"北京天气怎么样"，它理解了：用户想知道天气，菜单上有个 get_weather 正好能做这件事，参数需要城市名，那"北京"就是 city。

然后它输出一段 JSON 说"我要点这个菜"。

所以模型的能力是：在给定的菜单里，判断该不该点菜、点哪个菜、点菜的时候参数填什么。这靠的是训练阶段看了大量类似场景的样本，加上约束解码保证 JSON 格式不出错。

Agent 的能力是：设计菜单 + 上菜

Agent 要做的更多：

决定给模型哪些工具（菜单上放什么菜，不放什么菜）
定义工具的参数格式和描述（菜名和描述写清楚，模型才不会点错）
接收模型输出的 JSON，真正去执行那个函数（模型只是说"我要点菜"，Agent 才是跑去厨房做菜的人）
把执行结果塞回给模型，让它继续回复用户（上完菜，模型吃到嘴里才知道味道）
文章里反复强调"模型不会调用任何函数"，就是这个意思。模型永远只输出一段 JSON，真正执行函数的是你的 Agent 代码。

那这个能力是谁的？

准确说是两者的结合。模型提供了"理解意图 + 生成结构化 JSON"的能力，Agent 提供了"工具设计 + 实际执行 + 错误处理"的能力。缺一个都跑不起来：没有 Agent 塞菜单，模型根本不知道有什么工具可用；没有模型的理解能力，Agent 得自己写规则去解析"北京天气怎么样"这句话该调哪个函数。

Function Calling是模型侧的“表达意图”能力，工具系统则是应用侧把意图安全落地的整条管线。

#### 实际流程是：

模型输出 JSON 例子
Agent 解析 JSON，拿到工具名 read_file 和参数
走管线：格式校验 → 业务校验 → 补全 → Hook → 权限 → 执行
真正调用工具函数，比如 readFile("/src/utils.ts", { offset: 10 })
连接的核心就是 JSON 里的 name 字段对应工具注册时的名字。
Agent 内部维护了一个工具注册表（Map<name, Tool>），
拿到模型输出的 name 之后直接从表里取出对应的工具对象，然后执行。

### tool 非核心的

以下工具可用，但需要先通过 ToolSearch 获取完整定义：
- WebSearch：搜索网页内容
- NotebookEdit：编辑 Jupyter notebook 文件
- LSP：代码智能功能（定义跳转、引用查找、符号搜索）
- CronCreate：创建定时任务
  ...
  每个延迟工具都有一个 3-10 个词的提示语，比如 LSP 工具的 hint 是 "code intelligence (definitions, references, symbols, hover)"，NotebookEdit 是 "edit Jupyter notebook cells (.ipynb)"。

![img.png](img.png)
### rag知识库

把知识库片段写到 system prompt、

是"先给索引/片段 → 模型判断是否需要 → 触发深度检索 → 信息返回"

模型匹配到后触发 RAG 深度搜索——这确实是 RAG（检索增强生成）的常见做法。
它的目标是让模型在回答问题时能引用外部知识，比如公司文档、产品手册、代码库。

rag和tools(非核心的工具)加载方式一些区别


核心区别在这：

工具延迟加载：模型知道自己不知道什么。它看到名字列表，主动去"查"ToolSearch 要 Schema。这是一个主动发现的过程。

RAG 知识库：模型根本不知道知识库里有什么。它连"目录"都没有。所以需要一个外部的检索系统在模型收到用户消息之前，先把相关文档捞出来，塞进 prompt。这是被动注入的过程。

你担心的"知识库会不会也像工具定义一样占满上下文"，恰好是 RAG 系统要解决的核心问题。做法通常是：

分块+向量检索：不是把整个知识库扔进去，而是检索出最相关的几个片段（top-k），只把这几个片段放进 system prompt
上下文窗口预算：事先规定好"知识库内容最多占 X token"，检索结果超出就截断
重排序：检索回来的片段再精排一遍，保证塞进去的都是真正有用的
举个生活例子：工具延迟加载像是你手机里的应用商店——需要哪个 app 自己搜。RAG 更像是一个图书管理员，你走进图书馆说要找某个话题的资料，管理员跑去书库里翻出最相关的几本书放到你桌上，你甚至不知道书库有多大、有哪些书。


为什么需要

pi 为了记录完整执行历史，存了一些 LLM 不认识的内部消息类型：

Agent 内部状态                            LLM API 期望
═════════════                            ══════════════

{ role: "bashExecution", ... }    →     { role: "user", content: "Ran `ls`\n..." }
{ role: "compactionSummary", ... } →     { role: "user", content: "The conversation history..." }
{ role: "branchSummary", ... }    →     { role: "user", content: "The following is a summary..." }
{ role: "custom", ... }           →     { role: "user", content: ... }
{ role: "user" }                  →     { role: "user" }      ← 原样保留
{ role: "assistant" }             →     { role: "assistant" }  ← 原样保留
{ role: "toolResult" }            →     { role: "toolResult" } ← 原样保留

  ---
在 Loop 中的位置

// agent-loop.js:179
const llmMessages = await config.convertToLlm(messages);
//                        ↑
//              messages = Agent 的内部消息数组
//              比如: [userMsg, compactionSummary, bashExecution, assistantMsg, toolResult]

const llmContext = {
systemPrompt: context.systemPrompt,
messages: llmMessages,   // ← 已经全是 user/assistant/toolResult 了
tools: context.tools,
};

// 发给模型 API
const response = await streamFunction(config.model, llmContext, { apiKey });

  ---
具体转换逻辑

// messages.js:75-121
export function convertToLlm(messages) {
return messages.map((m) => {
switch (m.role) {
case "bashExecution":
// 把 bash 执行记录转成 user 消息：
// "Ran `ls -la`\n```\ntotal 48\ndrwxr-xr-x ...\n```"
return { role: "user", content: [{ type: "text", text: bashExecutionToText(m) }] };

              case "compactionSummary":
                  // 把压缩摘要转成 user 消息：
                  // "The conversation history before this point was compacted into..."
                  return { role: "user", content: [{ type: "text", text: PREFIX + m.summary + SUFFIX }] };

              case "branchSummary":
                  // 分支摘要同样转 user
                  return { role: "user", content: [{ type: "text", text: PREFIX + m.summary + SUFFIX }] };

              case "custom":
                  return { role: "user", content: ... };

              case "user":
              case "assistant":
              case "toolResult":
                  return m;   // 原样，LLM 本来就认识

              default:
                  return undefined;  // 不认识的角色 → 过滤掉
          }
      }).filter(m => m !== undefined);
}

统一策略：凡是 LLM 不认识的角色，全部转成 role: "user"。 模型看到的就是一个干净的对话流，不需要知道 pi 内部的特殊消息类型。



### 简单说：Skill 和 Function Calling 是两回事，但它们可以搭配使用。

Function Calling 解决的是「模型怎么调用工具」——模型看到工具菜单，输出一段 JSON，你来执行。MCP 是一个工具分发协议，让模型能动态发现和加载工具。

Skill 不在这条链路上。

Skill 本质上是一套预先写好的指令和知识，塞进系统提示词里，告诉模型「遇到这种情况，你应该这样做」。它不是模型去调用的东西，而是直接改变模型行为方式的「说明书」。

举个例子：

Function Calling：模型说「我要调用 search_files 工具，参数是 xxx」
Skill：系统提示词里写了「当用户问代码问题时，先搜索相关文件，再分析代码逻辑，最后给出修改建议。搜索时优先用 ripgrep，不要用 find。」
Skill 在系统提示词层面工作，指导模型什么时候用工具、用什么工具、怎么组合工具。Function Calling 在工具层面工作，让模型具体怎么调用某个工具。

两者可以搭配：Skill 做策略层（这个任务应该调用哪些工具、按什么顺序），Function Calling 做执行层（每个工具具体怎么传参）。但它们是不同维度的东西，Skill 本身不涉及函数调用机制。


### 审批
审批这个事，说白了就是模型自己说"我话讲完了，该你干活了"，然后停下来等你。它不是被你强行打断的，是它自己的生成逻辑里就设计了这个停顿点。

具体到你说的这个过程，模型发出工具调用的 JSON 碎片，最后会带上一个 stop_reason: "tool_use" 的信号。这就像小学作文最后那个句号——模型的意思是"我这轮生成结束了，后面该执行工具了"。此时 SSE 流自然关闭，不是什么突发暂停，而是正常的流结束。

这时候界面就弹出审批框了。用户点了"允许"之后，客户端（比如浏览器或命令行）会发一个普通的 HTTP POST 请求到服务端，把确认结果和工具执行的结果一起送回去。服务端把这轮新的信息（包括工具结果）塞进下一轮给模型的请求里。

模型拿到这些信息后，服务端就新开一条 SSE 流，模型继续往外蹦 token，你在客户端又能看到打字机效果了。

整个过程就是两条 SSE 流中间夹了一次 HTTP POST。第一轮流是模型说话，POST 是你回应，第二轮流是模型基于你的回应继续说话。审批不是发生在流中间，而是发生在两轮对话的空隙里，这个设计巧妙地避开了 SSE 单向通信的限制。

### prompt cached
你这个问题其实触及了 Prompt Cache 的一个关键机制：缓存是跟着对话实例走的，不是跟着"工作目录"走的。