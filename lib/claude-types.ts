// Claude Agent SDK session types

export interface ContextUsage {
  percent: number | null;
  contextWindow: number;
  tokens: number | null;
}
