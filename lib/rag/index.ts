import { DefaultResourceLoader } from "@earendil-works/pi-coding-agent";
import { createRagExtensionFactory } from "./rag-extension";

/**
 * Build a ResourceLoader that loads pi's default resources (extensions, skills,
 * prompts, themes, context files) PLUS the RAG extension.
 *
 * `createAgentSession` only calls `reload()` when no loader is passed, so we
 * reload explicitly here before returning (see sdk.js:99-103).
 */
export async function createRagResourceLoader(cwd: string, agentDir: string): Promise<DefaultResourceLoader> {
  const loader = new DefaultResourceLoader({
    cwd,
    agentDir,
    extensionFactories: [createRagExtensionFactory(agentDir)],
  });
  await loader.reload();
  return loader;
}

export { createRagExtensionFactory, RAG_TOOL_NAMES } from "./rag-extension";
export { RagManager, ragManager } from "./manager";
export { loadRagConfig, resolveDocsDir } from "./config";
export type { RagConfig, RagEmbeddingConfig, RagStoreConfig, RagSourceConfig, RagSearchConfig } from "./config";
export { createDataSource, createFileDataSource, createRestDataSource, loadPathDocuments, loadPathSignature } from "./data-source";
export type { DataSource, SourceDocument } from "./data-source";
export { RagStore, createStore } from "./store";
export type { RagStoreLike, SourceStat, KeywordHit } from "./store";
export { hybridSearch, keywordSearchRemote, vectorSearchRemote } from "./search";
export type { SearchResult, RemoteHit } from "./search";
export { chunkDocument } from "./chunker";
export type { Chunk } from "./chunker";
