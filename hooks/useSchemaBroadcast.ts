"use client";

import { useEffect, useRef, useCallback } from "react";

export function useSchemaBroadcast(agentRunning: boolean) {
  const prevRunningRef = useRef(agentRunning);
  const lastBroadcastRef = useRef<number>(0);

  const sendMessage = useCallback((data: { name: string; schema: unknown; timestamp?: number }) => {
    const message = {
      type: "pi-schema-broadcast",
      payload: {
        type: "schema-generated",
        name: data.name,
        schema: data.schema,
        timestamp: data.timestamp,
        source: "pi-agent",
      },
    };

    const inIframe = typeof window !== "undefined" && window.parent !== window;

    if (inIframe) {
      try {
        window.parent.postMessage(message, "*");
        console.log("[pi-schema] postMessage → parent:", data.name);
        return;
      } catch (e) {
        console.warn("[pi-schema] parent.postMessage 失败:", e);
      }
    }

    // 非 iframe: 尝试 window.opener
    if (typeof window !== "undefined" && window.opener && window.opener !== window) {
      try {
        window.opener.postMessage(message, "*");
        console.log("[pi-schema] postMessage → opener:", data.name);
        return;
      } catch (e) {
        console.warn("[pi-schema] opener.postMessage 失败:", e);
      }
    }

    // 兜底: 广播给自身窗口（同窗口内组件可监听）
    try {
      window.postMessage(message, "*");
      console.log("[pi-schema] postMessage → self (broadcast):", data.name, "| isIframe:", inIframe);
    } catch (e) {
      console.warn("[pi-schema] postMessage 全部失败:", e);
    }
  }, []);

  const checkAndBroadcast = useCallback(async () => {
    try {
      const res = await fetch("/api/broadcast/schema");
      const data = await res.json();

      if (!data) return;

      const now = Date.now();
      if (now - lastBroadcastRef.current < 600) return;
      lastBroadcastRef.current = now;

      sendMessage(data);
    } catch (e) {
      console.warn("[pi-schema] 拉取失败:", e);
    }
  }, [sendMessage]);

  useEffect(() => {
    if (prevRunningRef.current && !agentRunning) {
      setTimeout(() => checkAndBroadcast(), 400);
    }
    prevRunningRef.current = agentRunning;
  }, [agentRunning, checkAndBroadcast]);

  return { triggerBroadcast: checkAndBroadcast };
}
