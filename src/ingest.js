import fs from 'fs';
import path from 'path';
import pdfParse from 'pdf-parse/lib/pdf-parse.js';
import { RecursiveCharacterTextSplitter } from 'langchain/text_splitter';

/**
 * Extract raw text from a file (PDF or TXT/MD)
 */
export async function extractText(filePath) {
  const ext = path.extname(filePath).toLowerCase();

  if (ext === '.pdf') {
    const buffer = fs.readFileSync(filePath);
    const data = await pdfParse(buffer);
    return data.text;
  }

  if (['.txt', '.md'].includes(ext)) {
    return fs.readFileSync(filePath, 'utf-8');
  }

  throw new Error(`Unsupported file type: ${ext}`);
}

/**
 * Split text into overlapping chunks using LangChain's splitter
 */
export async function splitIntoChunks(text, filename) {
  const chunkSize = parseInt(process.env.CHUNK_SIZE) || 500;
  const chunkOverlap = parseInt(process.env.CHUNK_OVERLAP) || 100;

  const splitter = new RecursiveCharacterTextSplitter({
    chunkSize,
    chunkOverlap,
    separators: ['\n\n', '\n', '. ', ' ', ''],
  });

  const docs = await splitter.createDocuments(
    [text],
    [{ source: filename }]
  );

  console.log(`[Ingest] ${filename} → ${docs.length} chunks (size=${chunkSize}, overlap=${chunkOverlap})`);
  return docs;
}
