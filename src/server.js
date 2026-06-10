import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { v4 as uuidv4 } from 'uuid';

import { extractText, splitIntoChunks } from './ingest.js';
import { buildIndex, retrieve, hasIndex } from './vectorstore.js';
import { streamRAGChain } from './chain.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = process.env.PORT || 3000;

// ── Middleware
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, '../public')));

// ── Multer: file upload config
const uploadDir = path.join(__dirname, '../uploads');
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });

const storage = multer.diskStorage({
  destination: uploadDir,
  filename: (req, file, cb) => {
    const safe = file.originalname.replace(/[^a-z0-9.\-_]/gi, '_');
    cb(null, `${Date.now()}-${safe}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 20 * 1024 * 1024 }, // 20 MB
  fileFilter: (req, file, cb) => {
    const allowed = ['.pdf', '.txt', '.md'];
    const ext = path.extname(file.originalname).toLowerCase();
    if (allowed.includes(ext)) cb(null, true);
    else cb(new Error('Only PDF, TXT, and MD files are supported.'));
  },
});

// ─────────────────────────────────────────────
// ROUTES
// ─────────────────────────────────────────────

/**
 * POST /api/upload
 * Upload a document → extract text → chunk → build FAISS index
 * Returns: { sessionId, filename, chunks }
 */
app.post('/api/upload', upload.single('document'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file uploaded.' });

  const filePath = req.file.path;
  const filename = req.file.originalname;

  try {
    console.log(`[Upload] Processing: ${filename}`);

    const text = await extractText(filePath);
    if (!text || text.trim().length < 50) {
      return res.status(422).json({ error: 'Could not extract readable text from the document.' });
    }

    const chunks = await splitIntoChunks(text, filename);
    const sessionId = uuidv4();
    await buildIndex(sessionId, chunks);

    // Clean up uploaded file
    fs.unlinkSync(filePath);

    res.json({
      sessionId,
      filename,
      chunks: chunks.length,
      characters: text.length,
    });
  } catch (err) {
    console.error('[Upload Error]', err);
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    res.status(500).json({ error: err.message });
  }
});

/**
 * POST /api/query
 * Body: { sessionId, query }
 * Streams SSE tokens back to the client
 */
app.post('/api/query', async (req, res) => {
  const { sessionId, query } = req.body;

  if (!sessionId || !query) {
    return res.status(400).json({ error: 'sessionId and query are required.' });
  }

  if (!hasIndex(sessionId)) {
    return res.status(404).json({ error: 'Session not found. Please upload a document first.' });
  }

  const topK = parseInt(process.env.TOP_K) || 5;

  // Set up SSE
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  const send = (event, data) => {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  try {
    // Retrieve relevant chunks
    const chunks = await retrieve(sessionId, query, topK);
    console.log(`[Query] "${query}" → ${chunks.length} chunks retrieved`);

    // Send retrieved context metadata (not content) so UI knows retrieval is done
    send('retrieved', {
      count: chunks.length,
      scores: chunks.map(c => c.score),
    });

    // Stream LLM answer
    await streamRAGChain(query, chunks, (token) => {
      send('token', { text: token });
    });

    send('done', { message: 'Stream complete' });
    res.end();
  } catch (err) {
    console.error('[Query Error]', err);
    send('error', { message: err.message });
    res.end();
  }
});

/**
 * GET /api/health
 */
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    llm: process.env.LLM_PROVIDER || 'groq',
    embedding: process.env.EMBEDDING_MODEL || 'Xenova/all-MiniLM-L6-v2',
  });
});

// ── Start
app.listen(PORT, () => {
  console.log(`\n🚀 RAG server running at http://localhost:${PORT}`);
  console.log(`   LLM provider : ${process.env.LLM_PROVIDER || 'groq'}`);
  console.log(`   Embeddings   : ${process.env.EMBEDDING_MODEL || 'Xenova/all-MiniLM-L6-v2'}\n`);
});
