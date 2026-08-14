package agent;

import com.sun.net.httpserver.HttpHandler;
import com.sun.net.httpserver.HttpServer;

import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.file.Path;
import java.util.concurrent.Executors;

/**
 * 入口：用 JDK 内置 HttpServer + Java 21 虚拟线程，复刻
 * app/api/agent/[id]/route.ts（POST/GET）与 app/api/agent/[id]/events/route.ts（SSE + 心跳）。
 *
 * 编译（需把 jdk.httpserver 模块加入）：
 *   javac --add-modules jdk.httpserver -d out src/agent/*.java
 * 运行：
 *   java --add-modules jdk.httpserver -cp out agent.Main [port]
 */
public final class Main {

    private static final String PREFIX = "/api/agent/";

    public static void main(String[] args) throws IOException {
        int port = args.length > 0 ? Integer.parseInt(args[0]) : 8080;

        SessionRegistry registry = new SessionRegistry();
        InMemorySessionPathResolver pathResolver = new InMemorySessionPathResolver();

        // 注册一个示例会话，方便直接验证（真实实现应扫描 SessionManager.listAll()）
        pathResolver.put("demo", "/tmp/pi/sessions/demo.jsonl", Path.of(".").toAbsolutePath());

        // 工厂：真实项目这里接 @earendil-works/pi-coding-agent（Node 子进程 / RPC 桥）
        SessionRegistry.SessionFactory factory = StubAgentSession::new;

        AgentRouteHandler routeHandler = new AgentRouteHandler(registry, pathResolver, factory);
        AgentEventsHandler eventsHandler = new AgentEventsHandler(registry, pathResolver, factory);

        // 单一 /api/agent/ 上下文，按路径后缀分流：{id}/events -> SSE，其余 -> 命令
        HttpHandler api = exchange -> {
            String path = exchange.getRequestURI().getPath();
            String rest = path.startsWith(PREFIX) ? path.substring(PREFIX.length()) : "";
            if (rest.endsWith("/events")) {
                eventsHandler.handle(exchange);
            } else {
                routeHandler.handle(exchange);
            }
        };

        HttpServer server = HttpServer.create(new InetSocketAddress(port), 0);
        server.createContext(PREFIX, api);
        server.setExecutor(Executors.newVirtualThreadPerTaskExecutor()); // Java 21 虚拟线程：每请求一个虚拟线程
        server.start();

        System.out.println("pi-agent (Java 21) listening on http://localhost:" + port + "/api/agent/{id}");
    }
}
