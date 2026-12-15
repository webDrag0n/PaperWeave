export const EVIDENCE_DRAG_TYPE = 'application/x-paperweave-evidence';

const LINK_RE = /\[\[([np]_[A-Za-z0-9_-]+)(?:#(?:page=(\d+)|ann=(a_[A-Za-z0-9_-]+)))?(?:\|([^\]\n]*))?\]\]/g;

export function normalizeSearch(value) {
  return String(value ?? '').normalize('NFKC').toLocaleLowerCase().trim();
}

export function plainNoteText(value) {
  return String(value ?? '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`\n]*`/g, ' ')
    .replace(/\[\[([np]_[A-Za-z0-9_-]+)(?:#(?:page=\d+|ann=a_[A-Za-z0-9_-]+))?(?:\|([^\]\n]*))?\]\]/g, (_, id, alias) => alias || id)
    .replace(/\[([^\]]+)\]\((?:https?:[^)\s]+)\)/g, '$1')
    .replace(/[*_~>#-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function codePosition(text, caret) {
  const before = text.slice(0, caret);
  const fences = before.match(/^```/gm);
  if (fences && fences.length % 2) return true;
  const line = before.slice(before.lastIndexOf('\n') + 1);
  return (line.match(/`/g) || []).length % 2 === 1;
}

export function completionContext(text, caret) {
  const source = String(text ?? '');
  const at = Math.max(0, Math.min(source.length, Number(caret) || 0));
  if (codePosition(source, at)) return null;
  const before = source.slice(0, at);
  const lineStart = before.lastIndexOf('\n') + 1;
  const line = before.slice(lineStart);
  const note = line.match(/\[\[([^\[\]\n]{0,80})$/);
  if (note) {
    const start = lineStart + line.length - note[0].length;
    return { kind: 'note', query: note[1], start, end: at };
  }
  const paper = line.match(/(^|[\s([{>])@([^\s@]{0,80})$/);
  if (paper) {
    const start = lineStart + line.length - paper[2].length - 1;
    return { kind: 'paper', query: paper[2], start, end: at };
  }
  const command = line.match(/\/([^\s/]{0,40})$/);
  if (command) {
    const start = lineStart + line.length - command[1].length - 1;
    if (codePosition(source, start)) return null;
    return { kind: 'command', query: command[1], start, end: at };
  }
  return null;
}

export function extractInternalLinks(source) {
  const out = [];
  let fenced = false;
  for (const rawLine of String(source ?? '').split('\n')) {
    if (/^\s*```/.test(rawLine)) { fenced = !fenced; continue; }
    if (fenced) continue;
    const line = rawLine.replace(/`[^`\n]*`/g, match => ' '.repeat(match.length));
    LINK_RE.lastIndex = 0;
    let match;
    while ((match = LINK_RE.exec(line)) !== null) {
      out.push({
        id: match[1],
        kind: match[1].startsWith('n_') ? 'note' : 'paper',
        alias: match[4] || '',
        page: match[2] ? Number(match[2]) : null,
        annotationId: match[1].startsWith('p_') ? match[3] || null : null,
      });
    }
  }
  return out;
}

export function noteBacklinks(notes, targetId) {
  return (Array.isArray(notes) ? notes : [])
    .filter(note => note && !note.deletedAt && note.id !== targetId && extractInternalLinks(note.content).some(link => link.id === targetId))
    .map(note => note.id);
}

export function annotationBacklinks(notes, paperId, annotationId) {
  return (Array.isArray(notes) ? notes : [])
    .filter(note => note && !note.deletedAt && extractInternalLinks(note.content)
      .some(link => link.id === paperId && link.annotationId === annotationId))
    .map(note => note.id);
}

function fieldScore(query, value, weight) {
  const text = normalizeSearch(value);
  if (!text) return 0;
  if (text === query) return 100 * weight;
  if (text.startsWith(query)) return 72 * weight;
  if (text.includes(query)) return 48 * weight;
  let at = 0;
  for (const char of query) {
    at = text.indexOf(char, at);
    if (at < 0) return 0;
    at++;
  }
  return query.length >= 2 ? 12 * weight : 0;
}

function scoreFields(query, fields) {
  if (!query) return 1;
  return Math.max(...fields.map(([value, weight]) => fieldScore(query, value, weight)), 0);
}

export function searchNotes(notes, query) {
  const q = normalizeSearch(query);
  return (Array.isArray(notes) ? notes : [])
    .filter(note => note && !note.deletedAt)
    .map(note => ({ note, score: scoreFields(q, [[note.title, 3], [(note.tags || []).join(' '), 2], [plainNoteText(note.content).slice(0, 200000), 1]]) }))
    .filter(item => item.score > 0)
    .sort((a, b) => b.score - a.score || (b.note.updatedAt || 0) - (a.note.updatedAt || 0) || String(a.note.title).localeCompare(String(b.note.title)))
    .map(item => item.note);
}

export function searchPapers(papers, query) {
  const q = normalizeSearch(query);
  return (Array.isArray(papers) ? papers : [])
    .map(paper => ({ paper, score: scoreFields(q, [[paper.title, 3], [(paper.authors || []).join(' '), 2], [(paper.tags || []).join(' '), 1.5], [paper.doi, 1.5], [paper.year, 1]]) }))
    .filter(item => item.score > 0)
    .sort((a, b) => b.score - a.score || (b.paper.addedAt || 0) - (a.paper.addedAt || 0))
    .map(item => item.paper);
}

function tokens(value) {
  const normalized = normalizeSearch(value);
  const out = new Set();
  for (const match of normalized.matchAll(/[a-z0-9]+|[\u3400-\u9fff]+/gi)) {
    const word = match[0];
    if (/^[\u3400-\u9fff]+$/.test(word)) {
      if (word.length === 1) out.add(word);
      for (let i = 0; i < word.length - 1; i++) out.add(word.slice(i, i + 2));
    } else if (word.length > 1) out.add(word);
  }
  return out;
}

function similarity(a, b) {
  if (!a.size || !b.size) return 0;
  let intersection = 0;
  for (const token of a) if (b.has(token)) intersection++;
  return intersection / (a.size + b.size - intersection);
}

function linkedPapers(a, b, links) {
  for (const left of a) {
    for (const right of b) {
      if ((links || []).some(link => (link.from === left && link.to === right) || (link.from === right && link.to === left))) return true;
    }
  }
  return false;
}

export function relatedNotes(current, notes, papers = [], links = []) {
  if (!current) return [];
  const currentTokens = tokens(current.title + ' ' + plainNoteText(current.content).slice(0, 200000));
  const currentLinks = new Set(extractInternalLinks(current.content).filter(link => link.kind === 'note').map(link => link.id));
  return (Array.isArray(notes) ? notes : [])
    .filter(note => note && note.id !== current.id && !note.deletedAt)
    .map(note => {
      const reasons = [];
      let score = similarity(currentTokens, tokens(note.title + ' ' + plainNoteText(note.content).slice(0, 200000))) * 4;
      if (score >= 0.35) reasons.push({ type: 'text' });
      const sharedPapers = (current.paperIds || []).filter(id => (note.paperIds || []).includes(id));
      if (sharedPapers.length) { score += 4; reasons.push({ type: 'paper', id: sharedPapers[0] }); }
      const sharedTags = (current.tags || []).filter(tag => (note.tags || []).includes(tag));
      if (sharedTags.length) { score += Math.min(3, sharedTags.length * 1.5); reasons.push({ type: 'tag', value: sharedTags[0] }); }
      const targetLinks = extractInternalLinks(note.content).some(link => link.id === current.id);
      if (currentLinks.has(note.id) || targetLinks) { score += 3; reasons.push({ type: 'link' }); }
      if (linkedPapers(current.paperIds || [], note.paperIds || [], links)) { score += 1.5; reasons.push({ type: 'citation' }); }
      return { note, score, reasons };
    })
    .filter(item => item.score >= 1.2 && item.reasons.length)
    .sort((a, b) => b.score - a.score || (b.note.updatedAt || 0) - (a.note.updatedAt || 0))
    .slice(0, 8);
}

export function relatedPapers(current, papers, links = []) {
  if (!current) return [];
  const currentTokens = tokens(current.title + ' ' + plainNoteText(current.content).slice(0, 200000));
  return (Array.isArray(papers) ? papers : [])
    .filter(paper => !(current.paperIds || []).includes(paper.id))
    .map(paper => {
      const reasons = [];
      let score = similarity(currentTokens, tokens([paper.title, (paper.authors || []).join(' '), paper.abstract, (paper.tags || []).join(' ')].join(' '))) * 4;
      if (score >= 0.25) reasons.push({ type: 'text' });
      if (linkedPapers(current.paperIds || [], [paper.id], links)) { score += 2; reasons.push({ type: 'citation' }); }
      const sharedTags = (current.tags || []).filter(tag => (paper.tags || []).includes(tag));
      if (sharedTags.length) { score += 1.5; reasons.push({ type: 'tag', value: sharedTags[0] }); }
      return { paper, score, reasons };
    })
    .filter(item => item.score >= 1 && item.reasons.length)
    .sort((a, b) => b.score - a.score || (b.paper.rating || 0) - (a.paper.rating || 0))
    .slice(0, 8);
}

export function noteTitleForPaper(paper) {
  return String(paper && paper.title || '未命名论文') + ' · 阅读笔记';
}
