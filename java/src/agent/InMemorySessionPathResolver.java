package agent;

import java.nio.file.Path;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;

/**
 * 内存版 path 缓存，对应 session-reader.ts 的 globalThis.__piSessionPathCache。
 * 真实实现应在缓存未命中时扫描 SessionManager.listAll() 填充缓存（即 listAllSessions 的逻辑），
 * 这里简化为手动 put。
 */
public final class InMemorySessionPathResolver implements SessionPathResolver {

    private final ConcurrentMap<String, ResolvedSession> byId = new ConcurrentHashMap<>();

    public void put(String sessionId, String filePath, Path cwd) {
        byId.put(sessionId, new ResolvedSession(filePath, cwd));
    }

    @Override
    public ResolvedSession resolve(String sessionId) {
        return byId.get(sessionId);
    }
}
