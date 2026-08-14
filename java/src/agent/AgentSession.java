package agent;

import java.util.Map;
import java.util.function.Consumer;

/**
 * 会话抽象：对应 lib/pi-types.ts 的 AgentSessionLike + rpc-manager.ts 的 AgentSessionWrapper。
 * 真实实现是 @earendil-works/pi-coding-agent（Node.js）；这里只保留路由/注册表/SSE 所需的接口，
 * agent 本体留作占位，见 StubAgentSession。
 */
public interface AgentSession {

    String sessionId();

    String sessionFile();

    /** 对应 AgentSessionWrapper.isAlive() */
    boolean isAlive();

    /**
     * 派发一条命令，返回结果。
     * 对应 AgentSessionWrapper.send(command)：prompt / abort / get_state / set_model / fork /
     * navigate_tree / set_thinking_level / compact / steer / follow_up / get_tools / ... 的 switch 入口。
     */
    Object send(Map<String, Object> command) throws Exception;

    /** 对应 AgentSessionWrapper.destroy() */
    void destroy();

    /**
     * 订阅会话事件，返回取消订阅句柄。
     * 对应 AgentSessionWrapper.onEvent(listener)（内部是 inner.subscribe(...)）。
     * 事件格式为 { type: string, ... }。
     */
    Subscription onEvent(Consumer<Map<String, Object>> listener);

    @FunctionalInterface
    interface Subscription {
        void unsubscribe();
    }
}
