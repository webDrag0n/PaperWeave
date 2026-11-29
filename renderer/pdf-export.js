import { PdfViewer } from './pdfviewer.js';
import { buildImagePdf } from '../shared/pdf-writer.mjs';

const SIDEBAR_WIDTH = 320;
const FONT_FAMILY = '-apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei", sans-serif';

function colorOf(annotation) {
  return /^#[0-9a-f]{6}$/i.test(annotation.color || '') ? annotation.color : '#ffe74a';
}

function plainMarkdown(value) {
  return String(value || '')
    .replace(/\r/g, '')
    .replace(/```[\w-]*\n?/g, '')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*>\s?/gm, '')
    .replace(/^\s*[-+*]\s+/gm, '• ')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1 ($2)')
    .replace(/(\*\*|__)(.*?)\1/g, '$2')
    .replace(/`([^`]+)`/g, '$1');
}

function wrapLine(ctx, text, maxWidth) {
  if (!text) return [''];
  const tokens = text.match(/[A-Za-z0-9]+(?:[.'’_/-][A-Za-z0-9]+)*|\s+|./gu) || [];
  const lines = [];
  let line = '';
  const commit = () => {
    lines.push(line.trimEnd());
    line = '';
  };
  for (const token of tokens) {
    if (/^\s+$/.test(token) && !line) continue;
    if (ctx.measureText(line + token).width <= maxWidth) {
      line += token;
      continue;
    }
    if (line) commit();
    if (ctx.measureText(token).width <= maxWidth) {
      line = token.trimStart();
      continue;
    }
    for (const char of token) {
      if (line && ctx.measureText(line + char).width > maxWidth) commit();
      line += char;
    }
  }
  if (line || !lines.length) commit();
  return lines;
}

function wrapText(ctx, text, maxWidth) {
  return String(text || '').split('\n').flatMap(line => wrapLine(ctx, line, maxWidth));
}

function annotationAnchor(annotation) {
  if (annotation.type === 'sticky') {
    return { x: Number(annotation.x) || 0, y: Number(annotation.y) || 0 };
  }
  const quad = PdfViewer.normalizeQuads(annotation.quads || [])[0];
  return quad ? { x: quad.x + quad.w, y: quad.y + quad.h } : { x: 1, y: 0 };
}

function makeCardPieces(ctx, annotations, labels, width, height, scale) {
  const padding = 10 * scale;
  const headerHeight = 17 * scale;
  const bodyGap = 4 * scale;
  const lineHeight = 15 * scale;
  const margin = 16 * scale;
  const textWidth = width - padding * 2 - 5 * scale;
  const maxLines = Math.max(1, Math.floor((height - margin * 2 - padding * 2 - headerHeight - bodyGap) / lineHeight));
  const pieces = [];
  annotations.forEach((annotation, index) => {
    const source = annotation.comment || (annotation.type === 'highlight' ? annotation.text : '') || '';
    const lines = source ? wrapText(ctx, plainMarkdown(source), textWidth) : [];
    const title = `${annotation.type === 'sticky' ? labels.sticky : labels.highlight} ${index + 1}`;
    const chunks = [];
    for (let start = 0; start < Math.max(1, lines.length); start += maxLines) chunks.push(lines.slice(start, start + maxLines));
    chunks.forEach((bodyLines, pieceIndex) => {
      pieces.push({
        annotation,
        title: pieceIndex ? `${title} · ${labels.continued}` : title,
        lines: bodyLines,
        height: padding * 2 + headerHeight + (bodyLines.length ? bodyGap + bodyLines.length * lineHeight : 0),
        anchor: annotationAnchor(annotation),
        continued: pieceIndex > 0,
      });
    });
  });
  return pieces;
}

function paginateCards(cards, height, scale) {
  const margin = 16 * scale;
  const gap = 10 * scale;
  const bottom = height - margin;
  const pages = [];
  let current = [];
  let nextY = margin;
  for (const card of cards) {
    let y = current.length ? Math.max(nextY, card.anchor.y * height - card.height / 2) : card.anchor.y * height - card.height / 2;
    if (!current.length) y = Math.max(margin, Math.min(y, bottom - card.height));
    if (y + card.height > bottom && current.length) {
      pages.push(current);
      current = [];
      nextY = margin;
      y = margin;
    }
    card.y = Math.max(margin, y);
    current.push(card);
    nextY = card.y + card.height + gap;
  }
  if (current.length) pages.push(current);
  return pages.length ? pages : [[]];
}

function roundedRect(ctx, x, y, width, height, radius) {
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(x, y, width, height, radius);
  else ctx.rect(x, y, width, height);
}

function drawCards(ctx, cards, sourceWidth, canvasWidth, canvasHeight, scale) {
  const sideWidth = canvasWidth - sourceWidth;
  const padding = 10 * scale;
  const x = sourceWidth + 16 * scale;
  const width = sideWidth - 32 * scale;
  ctx.fillStyle = '#f7f8fa';
  ctx.fillRect(sourceWidth, 0, sideWidth, canvasHeight);
  ctx.fillStyle = '#d9dde3';
  ctx.fillRect(sourceWidth, 0, Math.max(1, scale), canvasHeight);
  for (const card of cards) {
    const color = colorOf(card.annotation);
    if (!card.continued) {
      const anchorX = card.annotation.type === 'sticky' ? card.anchor.x * sourceWidth : card.anchor.x * sourceWidth;
      const anchorY = card.anchor.y * canvasHeight;
      ctx.strokeStyle = color;
      ctx.globalAlpha = 0.65;
      ctx.lineWidth = Math.max(1, scale);
      ctx.beginPath();
      ctx.moveTo(anchorX, anchorY);
      ctx.lineTo(sourceWidth + 7 * scale, anchorY);
      ctx.lineTo(x, card.y + card.height / 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    roundedRect(ctx, x, card.y, width, card.height, 7 * scale);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.strokeStyle = '#dfe3e8';
    ctx.lineWidth = Math.max(1, 0.7 * scale);
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.fillRect(x, card.y, 4 * scale, card.height);
    ctx.fillStyle = '#4b5563';
    ctx.font = `600 ${11 * scale}px ${FONT_FAMILY}`;
    ctx.textBaseline = 'top';
    ctx.fillText(card.title, x + padding + 4 * scale, card.y + padding);
    ctx.fillStyle = '#1f2937';
    ctx.font = `${10 * scale}px ${FONT_FAMILY}`;
    card.lines.forEach((line, index) => {
      ctx.fillText(line, x + padding + 4 * scale, card.y + padding + 17 * scale + 4 * scale + index * 15 * scale);
    });
  }
}

function drawAnnotations(ctx, annotations, width, height, scale) {
  for (const annotation of annotations) {
    const color = colorOf(annotation);
    if (annotation.type === 'highlight') {
      const quads = PdfViewer.normalizeQuads(annotation.quads || []);
      ctx.fillStyle = color;
      ctx.globalCompositeOperation = 'multiply';
      ctx.globalAlpha = 0.62;
      for (const quad of quads) ctx.fillRect(quad.x * width, quad.y * height, quad.w * width, quad.h * height);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      if (annotation.comment) {
        for (const quad of quads) ctx.fillRect(quad.x * width, Math.min(height - 2 * scale, (quad.y + quad.h) * height), quad.w * width, Math.max(2, 1.5 * scale));
      }
    } else if (annotation.type === 'sticky') {
      const x = (Number(annotation.x) || 0) * width;
      const y = (Number(annotation.y) || 0) * height;
      const radius = 9 * scale;
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.5 * scale;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x, y, 2.5 * scale, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
    }
  }
}

async function jpegBytes(canvas, quality) {
  const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
  if (!blob) throw new Error('无法编码 PDF 页面图像');
  return new Uint8Array(await blob.arrayBuffer());
}

export async function renderAnnotatedPdf(doc, annotations, options = {}) {
  if (!doc || !doc.numPages) throw new Error('PDF 尚未打开');
  const labels = {
    highlight: options.labels?.highlight || '高亮',
    sticky: options.labels?.sticky || '便利贴',
    continued: options.labels?.continued || '续',
  };
  const allAnnotations = Array.isArray(annotations) ? annotations : [];
  const images = [];
  for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber++) {
    const page = await doc.getPage(pageNumber);
    const viewport1 = page.getViewport({ scale: 1 });
    const scale = Math.min(1.75, 4096 / viewport1.width, 4096 / viewport1.height);
    const viewport = page.getViewport({ scale });
    const source = document.createElement('canvas');
    source.width = Math.max(1, Math.floor(viewport.width));
    source.height = Math.max(1, Math.floor(viewport.height));
    const sourceContext = source.getContext('2d', { alpha: false });
    sourceContext.fillStyle = '#ffffff';
    sourceContext.fillRect(0, 0, source.width, source.height);
    await page.render({ canvasContext: sourceContext, viewport }).promise;

    const pageAnnotations = allAnnotations
      .filter(annotation => annotation && annotation.page === pageNumber && ['highlight', 'sticky'].includes(annotation.type))
      .sort((a, b) => annotationAnchor(a).y - annotationAnchor(b).y || String(a.id).localeCompare(String(b.id)));
    const sideWidth = Math.round(SIDEBAR_WIDTH * scale);
    const measureCanvas = document.createElement('canvas');
    const measureContext = measureCanvas.getContext('2d');
    measureContext.font = `${10 * scale}px ${FONT_FAMILY}`;
    const cards = makeCardPieces(measureContext, pageAnnotations, labels, sideWidth - 32 * scale, source.height, scale);
    const cardPages = paginateCards(cards, source.height, scale);
    for (const cardPage of cardPages) {
      const canvas = document.createElement('canvas');
      canvas.width = source.width + sideWidth;
      canvas.height = source.height;
      const ctx = canvas.getContext('2d', { alpha: false });
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(source, 0, 0);
      drawAnnotations(ctx, pageAnnotations, source.width, source.height, scale);
      drawCards(ctx, cardPage, source.width, canvas.width, canvas.height, scale);
      images.push({
        jpeg: await jpegBytes(canvas, 0.92),
        pageWidth: viewport1.width + SIDEBAR_WIDTH,
        pageHeight: viewport1.height,
        pixelWidth: canvas.width,
        pixelHeight: canvas.height,
      });
    }
    if (options.onProgress) options.onProgress({ current: pageNumber, total: doc.numPages });
  }
  return { bytes: buildImagePdf(images), pageCount: images.length };
}
