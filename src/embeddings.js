import { pipeline } from '@xenova/transformers';

let embedder = null;

async function getEmbedder() {
  if (!embedder) {
    const modelName = process.env.EMBEDDING_MODEL || 'Xenova/all-MiniLM-L6-v2';
    console.log(`[Embeddings] Loading model: ${modelName}`);
    embedder = await pipeline('feature-extraction', modelName, {
      quantized: true,
    });
    console.log(`[Embeddings] Model loaded.`);
  }
  return embedder;
}

/**
 * Embed a single string → Float32Array
 */
export async function embedText(text) {
  const fn = await getEmbedder();
  const output = await fn(text, { pooling: 'mean', normalize: true });
  return Array.from(output.data);
}

/**
 * Embed an array of strings → Array of Float32Array
 */
export async function embedBatch(texts) {
  const fn = await getEmbedder();
  const results = [];
  for (const text of texts) {
    const output = await fn(text, { pooling: 'mean', normalize: true });
    results.push(Array.from(output.data));
  }
  return results;
}
