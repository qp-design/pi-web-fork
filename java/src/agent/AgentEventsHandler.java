package agent;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpHandler;

import java.io.IOException;
import java.io.OutputStream;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.function.Consumer;

/**
 * 对应 app/api/agent/[id]/events/route.ts 的 GET（SSE 流式端点，含 30s 心跳注释）。
 *
 * 与 TS 版的关键差异：JDK 的 HttpServer 没有像 Node req.signal 那样的「客户端断开」事件，
 * 所以用「写失败 → 判定断开」来清理：心跳/事件写入 OutputStream 抛 IOException 时置 closed=true，
 * 主循环退出并释放资源。
 */
public final class AgentEventsHandler implements HttpHandler {

    private static final String PREFIX = "/api/agent/";
    private static final String EVENTS_SUFFIX = "/events";

    private final SessionRegistry registry;
    private final SessionPathResolver pathResolver;
    private final SessionRegistry.SessionFactory factory;

    // 心跳调度器（进程级共享；daemon 线程，避免阻止 JVM 退出）
    private final ScheduledExecutorService heartbeatScheduler =
        Executors.newSingleThreadScheduledExecutor(r -> {
            Thread t = new Thread(r, "sse-heartbeat");
            t.setDaemon(true);
            return t;
        });

    public AgentEventsHandler(SessionRegistry registry,
                              SessionPathResolver pathResolver,
                              SessionRegistry.SessionFactory factory) {
        this.registry = registry;
        this.pathResolver = pathResolver;
        this.factory = factory;
    }

    @Override
    public void handle(HttpExchange exchange) throws IOException {
        if (!"GET".equals(exchange.getRequestMethod())) {
            sendPlain(exchange, 405, "Method not allowed");
            return;
        }
        String id = extractId(exchange);
        if (id == null) {
            sendPlain(exchange, 404, "Not found");
            return;
        }

        // Fast path: 已在运行的会话（registry.get 内部已过滤掉 dead 会话）
        AgentSession session = registry.get(id);
        if (session == null) {
            ResolvedSession resolved;
            try {
                resolved = pathResolver.resolve(id);
            } catch (Exception e) {
                sendPlain(exchange, 500, "Failed to resolve session: " + e);
                return;
            }
            if (resolved == null) {
                sendPlain(exchange, 404, "Session not found");
                return;
            }
            try {
                session = registry.start(id, resolved.filePath(), resolved.cwd(), factory);
            } catch (Exception e) {
                sendPlain(exchange, 500, "Failed to start agent: " + e);
                return;
            }
        }

        streamEvents(exchange, session, id);
    }

    private void streamEvents(HttpExchange exchange, AgentSession session, String id) {
        exchange.getResponseHeaders().set("Content-Type", "text/event-stream");
        exchange.getResponseHeaders().set("Cache-Control", "no-cache");
        exchange.getResponseHeaders().set("Connection", "keep-alive");
        try {
            // 0 = chunked transfer encoding，SSE 需要持续写入
            exchange.sendResponseHeaders(200, 0);
        } catch (IOException e) {
            return; // 客户端已断开
        }

        OutputStream out = exchange.getResponseBody();
        AtomicBoolean closed = new AtomicBoolean(false);

        Consumer<String> write = line -> {
            if (closed.get()) {
                return;
            }
            try {
                out.write(line.getBytes(StandardCharsets.UTF_8));
                out.flush();
            } catch (IOException e) {
                closed.set(true); // 写失败 = 客户端断开
            }
        };

        // 初始 connected 事件（对应 encode({ type: "connected", sessionId: id })）
        write.accept("data: " + Json.stringify(Map.of("type", "connected", "sessionId", id)) + "\n\n");

        // 订阅会话事件（对应 session.onEvent(...)）
        AgentSession.Subscription sub = session.onEvent(event ->
            write.accept("data: " + Json.stringify(event) + "\n\n"));

        // 心跳：每 30s 发一条注释行（对应 TS 的 setInterval + controller.enqueue(":\n\n")）
        var heartbeat = heartbeatScheduler.scheduleAtFixedRate(
            () -> write.accept(": heartbeat\n\n"),
            30, 30, TimeUnit.SECONDS);

        // 阻塞直到客户端断开（写失败置 closed=true）
        try {
            while (!closed.get()) {
                Thread.sleep(1_000);
            }
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }

        // 清理（对应 cleanup()：clearInterval + unsubscribe + close）
        heartbeat.cancel(false);
        sub.unsubscribe();
        try {
            exchange.close();
        } catch (IOException ignored) {
        }
    }

    /** 从 /api/agent/{id}/events 提取 {id}；不匹配返回 null */
    private String extractId(HttpExchange exchange) {
        String path = exchange.getRequestURI().getPath();
        if (!path.startsWith(PREFIX)) {
            return null;
        }
        String rest = path.substring(PREFIX.length());
        if (!rest.endsWith(EVENTS_SUFFIX)) {
            return null;
        }
        String id = rest.substring(0, rest.length() - EVENTS_SUFFIX.length());
        if (id.isEmpty() || id.contains("/")) {
            return null;
        }
        return URLDecoder.decode(id, StandardCharsets.UTF_8);
    }

    private void sendPlain(HttpExchange exchange, int status, String message) throws IOException {
        byte[] bytes = message.getBytes(StandardCharsets.UTF_8);
        exchange.getResponseHeaders().set("Content-Type", "text/plain; charset=utf-8");
        exchange.sendResponseHeaders(status, bytes.length);
        exchange.getResponseBody().write(bytes);
        exchange.close();
    }
}
