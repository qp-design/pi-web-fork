package agent;

import java.nio.file.Path;

/**
 * 对应 lib/session-reader.ts 的 resolveSessionPath(id) 加上
 * SessionManager.open(filePath).getHeader()?.cwd ?? process.cwd()。
 * 把 sessionId 解析成 (会话文件路径, 工作目录)。
 */
public interface SessionPathResolver {

    record ResolvedSession(String filePath, Path cwd) {}

    /** 返回 null 表示会话不存在（对应 route.ts 的 404 分支） */
    ResolvedSession resolve(String sessionId) throws Exception;
}
