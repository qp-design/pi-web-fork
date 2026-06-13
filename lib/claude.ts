/**
 * DeepSeek API client.
 *
 * Uses the OpenAI-compatible chat completions API.
 * Set DEEPSEEK_API_KEY environment variable.
 */

const DEEPSEEK_BASE = "https://api.deepseek.com/v1";

export function getDeepSeekApiKey(): string {
  const key = process.env.DEEPSEEK_API_KEY;
  if (!key) throw new Error("DEEPSEEK_API_KEY environment variable is required");
  return key;
}

export async function deepseekChatCompletions(
  body: Record<string, unknown>,
  signal?: AbortSignal
): Promise<Response> {
  const apiKey = getDeepSeekApiKey();
  return fetch(`${DEEPSEEK_BASE}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(body),
    signal,
  });
}
