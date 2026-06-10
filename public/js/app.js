// ─────────────────────────────────────────────
// STATE
// ─────────────────────────────────────────────
let sessionId = null;
let docName = '';
let docChunks = 0;
let isQuerying = false;

// ─────────────────────────────────────────────
// DOM REFS
// ─────────────────────────────────────────────
const uploadZone    = document.getElementById('upload-zone');
const fileInput     = document.getElementById('file-input');
const fileStatus    = document.getElementById('file-status');
const uploadProgress = document.getElementById('upload-progress');
const progressFill  = document.getElementById('progress-fill');
const progressLabel = document.getElementById('progress-label');
const searchInput   = document.getElementById('search-input');
const searchBtn     = document.getElementById('search-btn');
const resultsSection = document.getElementById('results-section');
const hero          = document.getElementById('hero');
const searchHint    = document.getElementById('search-hint');
const healthBadge   = document.getElementById('health-badge');

// ─────────────────────────────────────────────
// HEALTH CHECK
// ─────────────────────────────────────────────
async function checkHealth() {
  try {
    const res = await fetch('/api/health');
    const data = await res.json();
    healthBadge.textContent = `${data.llm} · embeddings ready`;
    healthBadge.classList.add('ok');
  } catch {
    healthBadge.textContent = 'server offline';
  }
}
checkHealth();

// ─────────────────────────────────────────────
// DRAG & DROP
// ─────────────────────────────────────────────
uploadZone.addEventListener('dragover', e => { e.preventDefault(); uploadZone.classList.add('drag-over'); });
uploadZone.addEventListener('dragleave', () => uploadZone.classList.remove('drag-over'));
uploadZone.addEventListener('drop', e => {
  e.preventDefault();
  uploadZone.classList.remove('drag-over');
  const file = e.dataTransfer.files[0];
  if (file) handleFile(file);
});
fileInput.addEventListener('change', e => { if (e.target.files[0]) handleFile(e.target.files[0]); });

// ─────────────────────────────────────────────
// FILE UPLOAD
// ─────────────────────────────────────────────
async function handleFile(file) {
  const ext = file.name.split('.').pop().toLowerCase();
  if (!['pdf', 'txt', 'md'].includes(ext)) {
    setStatus('⚠ Only PDF, TXT, or MD files are supported.', 'var(--warning)');
    return;
  }

  // Reset state
  sessionId = null;
  searchInput.disabled = true;
  searchBtn.disabled = true;
  uploadZone.classList.remove('has-file');
  uploadZone.classList.add('loading');

  // Show progress
  uploadProgress.style.display = 'block';
  progressFill.style.width = '0%';
  setStatus('');

  // Animate progress (indeterminate feel during upload)
  let prog = 0;
  const progressInterval = setInterval(() => {
    prog = Math.min(prog + Math.random() * 8, 85);
    progressFill.style.width = `${prog}%`;
    if (prog < 30) progressLabel.textContent = 'Uploading…';
    else if (prog < 60) progressLabel.textContent = 'Extracting text…';
    else progressLabel.textContent = 'Building FAISS index…';
  }, 300);

  try {
    const formData = new FormData();
    formData.append('document', file);

    const res = await fetch('/api/upload', { method: 'POST', body: formData });
    const data = await res.json();

    clearInterval(progressInterval);

    if (!res.ok) throw new Error(data.error || 'Upload failed');

    progressFill.style.width = '100%';
    progressLabel.textContent = 'Done!';

    setTimeout(() => { uploadProgress.style.display = 'none'; }, 600);

    sessionId = data.sessionId;
    docName = data.filename;
    docChunks = data.chunks;

    uploadZone.classList.remove('loading');
    uploadZone.classList.add('has-file');
    setStatus(`✓ ${data.filename} · ${data.chunks} chunks indexed`, 'var(--success)');

    searchInput.disabled = false;
    searchBtn.disabled = false;
    searchInput.placeholder = `Ask anything about ${data.filename}…`;
    searchInput.focus();
    searchHint.style.display = 'block';

  } catch (err) {
    clearInterval(progressInterval);
    uploadProgress.style.display = 'none';
    uploadZone.classList.remove('loading');
    setStatus(`✗ ${err.message}`, 'var(--error)');
    console.error('[Upload Error]', err);
  }
}

function setStatus(msg, color = 'var(--text-muted)') {
  fileStatus.textContent = msg;
  fileStatus.style.color = color;
}

// ─────────────────────────────────────────────
// SEARCH
// ─────────────────────────────────────────────
searchBtn.addEventListener('click', doSearch);
searchInput.addEventListener('keydown', e => { if (e.key === 'Enter' && !isQuerying) doSearch(); });

async function doSearch() {
  const query = searchInput.value.trim();
  if (!query || !sessionId || isQuerying) return;

  isQuerying = true;
  searchBtn.disabled = true;
  searchHint.style.display = 'none';

  // Compact hero on first search
  hero.classList.add('compact');

  resultsSection.style.display = 'block';
  resultsSection.innerHTML = `
    <div class="results-meta">
      SEARCHING &nbsp;·&nbsp; <span class="doc-name">${esc(docName)}</span>
      &nbsp;·&nbsp; ${docChunks} CHUNKS
    </div>
    <div class="scanning-bar"><div class="scanning-bar-fill"></div></div>
    <div class="query-echo">${esc(query)}</div>
    <div class="answer-card">
      <div class="answer-label" id="answer-label">
        <span class="dot loading"></span>
        RETRIEVING CONTEXT…
      </div>
      <div class="answer-body" id="answer-body">
        <span class="cursor"></span>
      </div>
    </div>
  `;

  const answerBody  = document.getElementById('answer-body');
  const answerLabel = document.getElementById('answer-label');
  let accumulated   = '';
  let retrievedInfo = null;

  try {
    // SSE streaming
    const res = await fetch('/api/query', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId, query }),
    });

    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || 'Query failed');
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop();

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i].trim();
        if (!line) continue;

        if (line.startsWith('event: ')) {
          const event = line.slice(7).trim();
          const dataLine = lines[++i]?.trim();
          if (!dataLine?.startsWith('data: ')) continue;
          const payload = JSON.parse(dataLine.slice(5));

          if (event === 'retrieved') {
            retrievedInfo = payload;
            answerLabel.innerHTML = '<span class="dot loading"></span> GENERATING ANSWER…';
            document.querySelector('.scanning-bar')?.remove();
          }

          if (event === 'token') {
            accumulated += payload.text;
            answerBody.innerHTML = formatText(accumulated) + '<span class="cursor"></span>';
          }

          if (event === 'done') {
            answerBody.innerHTML = formatText(accumulated);
            answerLabel.innerHTML = '<span class="dot"></span> ANSWER FROM DOCUMENT';
            document.querySelector('.scanning-bar')?.remove();
          }

          if (event === 'error') {
            throw new Error(payload.message);
          }
        }
      }
    }

    // RAG metadata badges
    if (retrievedInfo) {
      resultsSection.innerHTML += `
        <div class="rag-info">
          <div class="rag-badge">CHUNKS RETRIEVED <span>${retrievedInfo.count}</span></div>
          <div class="rag-badge">TOP SCORE <span>${retrievedInfo.scores[0]?.toFixed(3) ?? '—'}</span></div>
          <div class="rag-badge">EMBEDDING <span>all-MiniLM-L6-v2</span></div>
          <div class="rag-badge">VECTOR STORE <span>FAISS</span></div>
          <div class="rag-badge">LLM <span>${healthBadge.textContent.split(' ')[0]}</span></div>
        </div>`;
    }

  } catch (err) {
    answerBody.innerHTML = '';
    resultsSection.innerHTML += `<div class="error-card">✗ ${esc(err.message)}</div>`;
    document.querySelector('.scanning-bar')?.remove();
    console.error('[Query Error]', err);
  }

  isQuerying = false;
  searchBtn.disabled = false;
  searchInput.focus();
}

// ─────────────────────────────────────────────
// HELPERS
// ─────────────────────────────────────────────
function formatText(text) {
  return text
    .split('\n\n')
    .map(p => p.trim())
    .filter(p => p.length)
    .map(p => `<p>${esc(p)}</p>`)
    .join('');
}

function esc(str) {
  return String(str)
    .replace(/&/g,'&amp;')
    .replace(/</g,'&lt;')
    .replace(/>/g,'&gt;');
}
