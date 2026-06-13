"use client";

import { useEffect, useRef, useCallback } from "react";

/**
 * 监听 agent 结束后自动拉取最新 schema，通过 postMessage 发送给父窗口。
 *
 * 适用场景：编辑器 (localhost:5173) 通过 iframe 内嵌 pi-web-fork (localhost:30141)
 *
 * 完整工作流程：
 * 1. schema-to-view 技能生成 JSON → curl POST /api/broadcast/schema
 * 2. agent_end 事件触发 → 前端 GET /api/broadcast/schema
 * 3. 拿到数据 → window.parent.postMessage() 发送到父窗口
 */
export function useSchemaBroadcast(agentRunning: boolean) {
  const prevRunningRef = useRef(agentRunning);
  const lastBroadcastRef = useRef<number>(0);
  const isIframe = useRef(typeof window !== "undefined" && window.parent !== window);

  const checkAndBroadcast = useCallback(async () => {
    try {
      const res = await fetch("/api/broadcast/schema");
      const data = await res.json();

      if (!data) return;

      // 防止重复发送同一数据（600ms 去重）
      const now = Date.now();
      if (now - lastBroadcastRef.current < 600) return;
      lastBroadcastRef.current = now;

      // 通过 postMessage 发送到父窗口 (localhost:5173)
      if (isIframe.current) {
        try {
          window.parent.postMessage(
            {
              type: "pi-schema-broadcast",
              payload: {
                type: "schema-generated",
                name: data.name,
                schema: data.schema,
                timestamp: data.timestamp,
                source: "pi-agent",
              },
            },
            "*"
          );
          console.log("[pi-schema] postMessage → parent:", data.name);
        } catch (e) {
          console.warn("[pi-schema] postMessage 失败:", e);
        }
      }
    } catch (e) {
      console.warn("[pi-schema] 拉取失败:", e);
    }
  }, []);

  // 监听 agent 从 running → stopped 的转变
  useEffect(() => {
    if (prevRunningRef.current && !agentRunning) {
      setTimeout(() => {
        checkAndBroadcast();
      }, 400);
    }
    prevRunningRef.current = agentRunning;
  }, [agentRunning, checkAndBroadcast]);

  return { triggerBroadcast: checkAndBroadcast };
}
