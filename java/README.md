# pi-web-fork `app/api/agent/[id]/route.ts` 的 Java 21 复刻

用纯 JDK（`com.sun.net.httpserver` + Java 21 虚拟线程）复刻该路由的 **POST / GET + 会话注册表** 逻辑，
以及 `[id]/events` 的 **SSE 流式端点（含 30s 心跳）**。
agent 本体（`@earendil-works/pi-coding-agent`）留成接口占位（`StubAgentSession`）。

## 文件对应关系

| Java | TypeScript |
|---|---|
| `AgentRouteHandler.java` | `app/api/agent/[id]/route.ts`（POST + GET） |
| `AgentEventsHandler.java` | `app/api/agent/[id]/events/route.ts`（SSE + 心跳） |
| `SessionRegistry.java` | `lib/rpc-manager.ts`（getRegistry / getLocks / startRpcSession） |
| `SessionPathResolver.java` | `lib/session-reader.ts`（resolveSessionPath + 取 cwd） |
| `InMemorySessionPathResolver.java` | `__piSessionPathCache`（内存缓存版） |
| `AgentSession.java` | `lib/pi-types.ts`（AgentSessionLike） |
| `StubAgentSession.java` | 占位实现（真实是 pi-coding-agent） |
| `Json.java` | 替代 NextResponse.json / req.json（极简 JSON） |

## 编译 & 运行

```bash
# 编译（HttpServer 在 jdk.httpserver 模块，需显式加入）
javac --add-modules jdk.httpserver -d out src/agent/*.java

# 运行
java --add-modules jdk.httpserver -cp out agent.Main 8080
```

## 验证

```bash
# GET：会话不在运行 -> {"running":false}
curl http://localhost:8080/api/agent/demo

# POST：get_state（会启动占位会话）-> {"success":true,"data":{...}}
curl -X POST http://localhost:8080/api/agent/demo \
  -H 'Content-Type: application/json' -d '{"type":"get_state"}'

# POST：不存在的会话 -> 404 {"error":"Session not found"}
curl -X POST http://localhost:8080/api/agent/nope \
  -H 'Content-Type: application/json' -d '{"type":"get_state"}'

# SSE：先收到 connected 事件，之后每 30s 一条 ": heartbeat" 注释
curl -N http://localhost:8080/api/agent/demo/events
```

## 与 TS 版的差异（刻意保留/简化）

- 纯 JDK：JSON 用极简手写 `Json`，生产环境请换 Jackson/Gson。
- `startRpcSession` 的 `realSessionId`（新建会话被 pi 重写 id）在 route.ts 里没被用到，故省略。
- 心跳在 Java 里用 `ScheduledExecutorService.scheduleAtFixedRate` 替代 `setInterval`；
  客户端断开检测用「写失败置 closed」替代 Node 的 `req.signal` abort 事件。
- 未实现 `/api/agent/new`。
