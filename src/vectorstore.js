import { FaissStore } from '@langchain/community/vectorstores/faiss';
import { embedBatch, embedText } from './embeddings.js';
import path from 'path';
import fs from 'fs';

// In-memory store keyed by document session id
const stores = new Map();

/**
 * LangChain-compatible embeddings wrapper around our local HuggingFace embedder
 */
class LocalEmbeddings {
  async embedDocuments(texts) {
    return embedBatch(texts);
  }
  async embedQuery(text) {
    return embedText(text);
  }
}

const localEmbeddings = new LocalEmbeddings();

/**
 * Build a FAISS index from LangChain Documents and store in memory
 * @param {string} sessionId - unique id for this document session
 * @param {Document[]} docs - LangChain Document objects
 */
export async function buildIndex(sessionId, docs) {
  console.log(`[FAISS] Building index for session: ${sessionId} with ${docs.length} docs`);

  const store = await FaissStore.fromDocuments(docs, localEmbeddings);
  stores.set(sessionId, store);

  console.log(`[FAISS] Index built for session: ${sessionId}`);
  return store;
}

/**
 * Retrieve top-k most relevant chunks for a query
 * @param {string} sessionId
 * @param {string} query
 * @param {number} topK
 * @returns {Array<{pageContent: string, metadata: object, score: number}>}
 */
export async function retrieve(sessionId, query, topK = 5) {
  const store = stores.get(sessionId);
  if (!store) throw new Error(`No index found for session: ${sessionId}. Please upload a document first.`);

  const results = await store.similaritySearchWithScore(query, topK);

  return results.map(([doc, score]) => ({
    pageContent: doc.pageContent,
    metadata: doc.metadata,
    score: parseFloat(score.toFixed(4)),
  }));
}

/**
 * Check if a session index exists
 */
export function hasIndex(sessionId) {
  return stores.has(sessionId);
}

/**
 * Remove a session's index from memory
 */
export function clearIndex(sessionId) {
  stores.delete(sessionId);
}
