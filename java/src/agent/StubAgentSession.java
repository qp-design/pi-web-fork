package agent;

import java.nio.file.Path;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.function.Consumer;

/**
 * 占位会话实现：让程序能直接编译、运行、curl 验证。
 * 真实项目里这里要接 @earendil-works/pi-coding-agent（Node 子进程 / RPC 桥），
 * send() 内部就是 AgentSessionWrapper 那个约 15 种命令的 switch 派发，
 * onEvent() 内部是 inner.subscribe(...) 的包装。
 */
public final class StubAgentSession implements AgentSession {

    private final String sessionId;
    private final String sessionFile;
    private final Path cwd;
    private final List<Consumer<Map<String, Object>>> listeners = new CopyOnWriteArrayList<>();
    private volatile boolean alive = true;

    public StubAgentSession(String sessionId, String sessionFile, Path cwd) {
        this.sessionId = sessionId;
        this.sessionFile = sessionFile;
        this.cwd = cwd;
    }

    @Override public String sessionId() { return sessionId; }

    @Override public String sessionFile() { return sessionFile; }

    @Override public boolean isAlive() { return alive; }

    @Override
    public Object send(Map<String, Object> command) {
        String type = String.valueOf(command.getOrDefault("type", ""));
        return switch (type) {
            case "get_state" -> getState();
            // 其它命令（prompt / abort / set_model / fork / ...）留空，占位返回 null
            default -> null;
        };
    }

    @Override public void destroy() { alive = false; }

    @Override
    public Subscription onEvent(Consumer<Map<String, Object>> listener) {
        listeners.add(listener);
        return () -> listeners.remove(listener);
    }

    /** 供演示/测试：向所有订阅者广播一条事件（真实实现由底层 agent 触发） */
    public void emit(String type, Map<String, Object> payload) {
        Map<String, Object> event = new LinkedHashMap<>(payload);
        event.put("type", type);
        for (Consumer<Map<String, Object>> l : listeners) {
            l.accept(event);
        }
    }

    private Map<String, Object> getState() {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("sessionId", sessionId);
        m.put("sessionFile", sessionFile);
        m.put("cwd", cwd.toString());
        m.put("isStreaming", false);
        m.put("model", Map.of("id", "demo", "provider", "demo"));
        return m;
    }
}
