package agent;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpHandler;

import java.io.IOException;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * 对应 app/api/agent/[id]/route.ts 的 POST + GET 两个处理器。
 * 返回结构保持与 route.ts 一致：
 *   POST -> { success: true, data: <result> } 或 { error: string }
 *   GET  -> { running: false } 或 { running: true, state: <state> }
 */
public final class AgentRouteHandler implements HttpHandler {

    private static final String PREFIX = "/api/agent/";

    private final SessionRegistry registry;
    private final SessionPathResolver pathResolver;
    private final SessionRegistry.SessionFactory factory;

    public AgentRouteHandler(SessionRegistry registry,
                             SessionPathResolver pathResolver,
                             SessionRegistry.SessionFactory factory) {
        this.registry = registry;
        this.pathResolver = pathResolver;
        this.factory = factory;
    }

    @Override
    public void handle(HttpExchange exchange) throws IOException {
        try {
            dispatch(exchange);
        } catch (Exception e) {
            try {
                sendJson(exchange, 500, map("error", String.valueOf(e)));
            } catch (IOException ignored) {
                exchange.close();
            }
        }
    }

    private void dispatch(HttpExchange exchange) throws IOException, Exception {
        String path = exchange.getRequestURI().getPath();
        if (!path.startsWith(PREFIX)) {
            sendJson(exchange, 404, map("error", "Not found"));
            return;
        }
        // Next.js 的 [id] 动态段：取前缀之后的一段，客户端用 encodeURIComponent 编码，这里 URL 解码
        String id = URLDecoder.decode(path.substring(PREFIX.length()), StandardCharsets.UTF_8);
        if (id.isEmpty() || id.contains("/")) {
            sendJson(exchange, 404, map("error", "Not found"));
            return;
        }
        switch (exchange.getRequestMethod()) {
            case "POST" -> sendJson(exchange, postResult(id, exchange));
            case "GET" -> sendJson(exchange, getResult(id));
            default -> sendJson(exchange, 405, map("error", "Method not allowed"));
        }
    }

    /** 对应 route.ts 的 POST /api/agent/[id] */
    private Response postResult(String id, HttpExchange exchange) {
        try {
            Object parsed = Json.parse(new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
            if (!(parsed instanceof Map<?, ?> m)) {
                return new Response(400, map("error", "Body must be a JSON object"));
            }
            Map<String, Object> body = new LinkedHashMap<>();
            m.forEach((k, v) -> body.put(String.valueOf(k), v));

            // Fast path: 已在运行的会话，直接派发
            AgentSession session = registry.get(id);
            if (session == null) {
                ResolvedSession resolved = pathResolver.resolve(id);
                if (resolved == null) {
                    return new Response(404, map("error", "Session not found"));
                }
                session = registry.start(id, resolved.filePath(), resolved.cwd(), factory);
            }
            Object result = session.send(body);
            return new Response(200, map("success", true, "data", result));
        } catch (Exception e) {
            return new Response(500, map("error", String.valueOf(e)));
        }
    }

    /** 对应 route.ts 的 GET /api/agent/[id] */
    private Response getResult(String id) {
        try {
            AgentSession session = registry.get(id);
            if (session == null) {
                return new Response(200, map("running", false));
            }
            Object state = session.send(map("type", "get_state"));
            return new Response(200, map("running", true, "state", state));
        } catch (Exception e) {
            return new Response(500, map("error", String.valueOf(e)));
        }
    }

    private static void sendJson(HttpExchange exchange, Response response) throws IOException {
        sendJson(exchange, response.status(), response.body());
    }

    private static void sendJson(HttpExchange exchange, int status, Object body) throws IOException {
        byte[] bytes = Json.stringify(body).getBytes(StandardCharsets.UTF_8);
        exchange.getResponseHeaders().set("Content-Type", "application/json; charset=utf-8");
        exchange.sendResponseHeaders(status, bytes.length);
        exchange.getResponseBody().write(bytes);
        exchange.close();
    }

    /** 构造一个保序的 JSON object（LinkedHashMap），等价于 NextResponse.json 的序列化对象 */
    private static Map<String, Object> map(Object... kv) {
        Map<String, Object> m = new LinkedHashMap<>();
        for (int i = 0; i < kv.length; i += 2) {
            m.put(String.valueOf(kv[i]), kv[i + 1]);
        }
        return m;
    }

    private record Response(int status, Object body) {}
}
