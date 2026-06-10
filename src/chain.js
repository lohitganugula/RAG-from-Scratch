import { ChatOpenAI } from '@langchain/openai';
import { ChatGroq } from '@langchain/groq';
import { ChatAnthropic } from '@langchain/anthropic';
import { ChatPromptTemplate } from '@langchain/core/prompts';
import { StringOutputParser } from '@langchain/core/output_parsers';
import { RunnableSequence, RunnablePassthrough } from '@langchain/core/runnables';

/**
 * Initialize LLM based on env config
 */
function getLLM(streaming = false) {
  const provider = (process.env.LLM_PROVIDER || 'groq').toLowerCase();

  if (provider === 'openai') {
    return new ChatOpenAI({
      model: 'gpt-4o-mini',
      temperature: 0.2,
      streaming,
      openAIApiKey: process.env.OPENAI_API_KEY,
    });
  }

  if (provider === 'groq') {
    return new ChatGroq({
      model: 'llama3-8b-8192',
      temperature: 0.2,
      streaming,
      apiKey: process.env.GROQ_API_KEY,
    });
  }

  if (provider === 'anthropic') {
    return new ChatAnthropic({
      model: 'claude-3-haiku-20240307',
      temperature: 0.2,
      streaming,
      anthropicApiKey: process.env.ANTHROPIC_API_KEY,
    });
  }

  throw new Error(`Unknown LLM_PROVIDER: ${provider}. Use "openai", "groq", or "anthropic".`);
}

const RAG_PROMPT = ChatPromptTemplate.fromMessages([
  [
    'system',
    `You are a precise document assistant. Answer questions using ONLY the provided context.
Rules:
- Answer directly and thoroughly if the context contains the answer.
- If the context is insufficient, say: "The document does not contain enough information to answer this."
- Never fabricate information outside the provided context.
- Be concise and clear. Use plain prose unless a list genuinely helps.`,
  ],
  [
    'human',
    `Context from document:
{context}

---

Question: {question}`,
  ],
]);

/**
 * Format retrieved chunks into a single context string
 */
function formatContext(chunks) {
  return chunks
    .map((c, i) => `[Passage ${i + 1}]:\n${c.pageContent}`)
    .join('\n\n---\n\n');
}

/**
 * Run the RAG chain and return the full answer (non-streaming)
 */
export async function runRAGChain(query, retrievedChunks) {
  const llm = getLLM(false);
  const chain = RunnableSequence.from([
    {
      context: () => formatContext(retrievedChunks),
      question: new RunnablePassthrough(),
    },
    RAG_PROMPT,
    llm,
    new StringOutputParser(),
  ]);

  return chain.invoke(query);
}

/**
 * Stream the RAG chain answer token by token
 * @param {string} query
 * @param {Array} retrievedChunks
 * @param {Function} onToken - called with each streamed token string
 */
export async function streamRAGChain(query, retrievedChunks, onToken) {
  const llm = getLLM(true);

  const chain = RunnableSequence.from([
    {
      context: () => formatContext(retrievedChunks),
      question: new RunnablePassthrough(),
    },
    RAG_PROMPT,
    llm,
    new StringOutputParser(),
  ]);

  const stream = await chain.stream(query);
  for await (const chunk of stream) {
    onToken(chunk);
  }
}
