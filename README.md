# RAG From Scratch

A production-ready Retrieval-Augmented Generation (RAG) system built with Node.js, LangChain, FAISS, and local HuggingFace embeddings. Upload any PDF and ask questions — the system retrieves the most relevant passages and generates grounded answers via a streaming LLM.

![Node.js](https://img.shields.io/badge/Node.js-18+-339933?logo=node.js&logoColor=white)
![LangChain](https://img.shields.io/badge/LangChain-JS-1C3C3C?logo=langchain)
![License](https://img.shields.io/badge/license-MIT-blue)

---

## Architecture

```
┌─────────────┐     ┌──────────────────────────────────────────────┐
│  PDF Upload  │────▶│  INGESTION PIPELINE                          │
└─────────────┘     │  1. pdf-parse   → raw text extraction         │
                    │  2. LangChain RecursiveCharacterTextSplitter   │
                    │     → 500-char chunks, 100-char overlap        │
                    └────────────────────┬─────────────────────────┘
                                         │
                    ┌────────────────────▼─────────────────────────┐
                    │  EMBEDDING + INDEXING                         │
                    │  Xenova/all-MiniLM-L6-v2 (runs locally)      │
                    │  → 384-dim float vectors per chunk            │
                    │  → FaissStore (in-memory, per session)        │
                    └────────────────────┬─────────────────────────┘
                                         │
┌─────────────┐     ┌────────────────────▼─────────────────────────┐
│  User Query  │────▶│  RETRIEVAL                                   │
└─────────────┘     │  embed query → cosine similarity search       │
                    │  → top-5 chunks returned with scores          │
                    └────────────────────┬─────────────────────────┘
                                         │
                    ┌────────────────────▼─────────────────────────┐
                    │  GENERATION (streaming)                       │
                    │  LangChain RAG prompt chain                   │
                    │  → Groq / OpenAI / Anthropic (configurable)   │
                    │  → SSE stream to browser                      │
                    └──────────────────────────────────────────────┘
```

## Tech Stack

| Layer | Technology |
|---|---|
| Backend | Node.js 18+ · Express |
| RAG Framework | LangChain JS |
| Vector Store | FAISS (faiss-node) |
| Embeddings | HuggingFace — `Xenova/all-MiniLM-L6-v2` (local, free) |
| LLM | Groq (default) · OpenAI · Anthropic (configurable) |
| PDF Parsing | pdf-parse |
| Chunking | `RecursiveCharacterTextSplitter` |
| Streaming | Server-Sent Events (SSE) |
| Frontend | Vanilla JS · CSS custom properties |

## Key Design Decisions

**Why FAISS over ChromaDB?**
FAISS runs entirely in-process with zero infrastructure setup. For a single-user or demo deployment, it has lower latency than ChromaDB's HTTP client and no persistence overhead.

**Why local embeddings?**
`Xenova/all-MiniLM-L6-v2` via `@xenova/transformers` runs in Node.js with no API key or network call. Embedding 500 chunks takes ~2–4 seconds on CPU. This eliminates a recurring cost and a network dependency for retrieval.

**Why SSE instead of WebSockets?**
SSE is unidirectional (server → client) which matches the streaming use case exactly. It works over standard HTTP with no additional handshake and auto-reconnects on the browser side.

**Chunk size: 500 chars, 100 overlap**
Tested against a range of document types. 500 characters fits ~80–100 words — enough semantic context per chunk without diluting retrieval precision. The 100-char overlap prevents answer boundaries from splitting across chunks.

## Getting Started

### Prerequisites
- Node.js 18+
- A free [Groq API key](https://console.groq.com) (or OpenAI / Anthropic)

### Installation

```bash
git clone https://github.com/YOUR_USERNAME/rag-from-scratch.git
cd rag-from-scratch
npm install
```

### Configuration

```bash
cp .env.example .env
```

Edit `.env`:

```env
LLM_PROVIDER=groq          # groq | openai | anthropic
GROQ_API_KEY=your_key_here
```

### Run

```bash
# Development (auto-restart on file change)
npm run dev

# Production
npm start
```

Open [http://localhost:3000](http://localhost:3000)

**First run:** The HuggingFace embedding model (~23 MB) downloads automatically on first startup. Subsequent starts load from cache.

## API Reference

### `POST /api/upload`
Upload a document and build the FAISS index.

**Body:** `multipart/form-data` with field `document` (PDF, TXT, or MD)

**Response:**
```json
{
  "sessionId": "uuid-v4",
  "filename": "my-doc.pdf",
  "chunks": 142,
  "characters": 71000
}
```

### `POST /api/query`
Query the indexed document. Streams tokens via SSE.

**Body:**
```json
{ "sessionId": "uuid-v4", "query": "What is the main argument?" }
```

**SSE Events:**
| Event | Payload | Description |
|---|---|---|
| `retrieved` | `{ count, scores[] }` | Retrieval complete, n chunks found |
| `token` | `{ text }` | Streamed LLM token |
| `done` | `{ message }` | Stream complete |
| `error` | `{ message }` | Error occurred |

### `GET /api/health`
```json
{ "status": "ok", "llm": "groq", "embedding": "Xenova/all-MiniLM-L6-v2" }
```

## Project Structure

```
rag-from-scratch/
├── src/
│   ├── server.js          # Express app + routes
│   ├── ingest.js          # PDF parsing + text splitting
│   ├── embeddings.js      # HuggingFace local embeddings
│   ├── vectorstore.js     # FAISS index build + retrieval
│   └── chain.js           # LangChain RAG prompt + streaming
├── public/
│   ├── index.html         # Search UI
│   ├── css/style.css
│   └── js/app.js          # SSE client + upload flow
├── .env.example
└── package.json
```

## Extending This Project

- **Persistent index:** Swap `FaissStore` in-memory for `.save()` / `.load()` to persist across restarts
- **Multi-document sessions:** Store multiple FAISS indexes per user session
- **Reranking:** Add a cross-encoder reranking step after FAISS retrieval for higher accuracy
- **Evaluation:** Add RAGAS metrics to score retrieval quality against ground-truth QA pairs

## License

MIT — built by [Lohit Ganugula](https://github.com/YOUR_USERNAME)
