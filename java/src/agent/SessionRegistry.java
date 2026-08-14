package agent;

import java.nio.file.Path;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;

/**
 * 会话注册表：对应 lib/rpc-manager.ts 的 getRegistry() / getLocks() / startRpcSession()。
 * 进程内单例，维护 "sessionId -> AgentSession" 映射，并为每个 sessionId 配一把启动锁，
 * 防止并发请求重复创建同一个会话。
 */
public final class SessionRegistry {

    @FunctionalInterface
    public interface SessionFactory {
        AgentSession create(String sessionId, String filePath, Path cwd) throws Exception;
    }

    private final ConcurrentMap<String, AgentSession> sessions = new ConcurrentHashMap<>();
    private final ConcurrentMap<String, CompletableFuture<AgentSession>> startLocks = new ConcurrentHashMap<>();

    /** 对应 getRpcSession(id)：只返回存活会话，否则返回 null */
    public AgentSession get(String sessionId) {
        AgentSession s = sessions.get(sessionId);
        return (s != null && s.isAlive()) ? s : null;
    }

    /**
     * 对应 startRpcSession(id, filePath, cwd)：get-or-create。
     * 用 per-id 锁避免同一会话被并发创建两次。
     *
     * 注意：原 TS 版对新建会话用 pi 生成的 realSessionId 注册（sessionFile 为空时 id 会被重写），
     * 而 route.ts 只用返回的 session 派发命令、不用 realSessionId，故这里直接按传入 id 注册。
     */
    public AgentSession start(String sessionId, String filePath, Path cwd, SessionFactory factory) throws Exception {
        AgentSession existing = get(sessionId);
        if (existing != null) {
            return existing;
        }

        CompletableFuture<AgentSession> inflight = startLocks.get(sessionId);
        if (inflight != null) {
            return inflight.get();
        }

        CompletableFuture<AgentSession> future = new CompletableFuture<>();
        if (startLocks.putIfAbsent(sessionId, future) != null) {
            // 另一个线程正在创建，等它的结果
            return startLocks.get(sessionId).get();
        }
        try {
            AgentSession session = factory.create(sessionId, filePath, cwd);
            sessions.put(sessionId, session);
            future.complete(session);
            return session;
        } catch (Exception e) {
            future.completeExceptionally(e);
            throw e;
        } finally {
            startLocks.remove(sessionId, future);
        }
    }
}
