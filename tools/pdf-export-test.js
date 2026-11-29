const assert = require('node:assert/strict');

(async () => {
  const { buildImagePdf } = await import('../shared/pdf-writer.mjs');
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
  const bytes = buildImagePdf([
    { jpeg, pageWidth: 915, pageHeight: 792, pixelWidth: 1, pixelHeight: 1 },
    { jpeg, pageWidth: 932, pageHeight: 792, pixelWidth: 1, pixelHeight: 1 },
  ]);
  assert.equal(new TextDecoder('latin1').decode(bytes.subarray(0, 8)), '%PDF-1.4');
  assert.equal(new TextDecoder('latin1').decode(bytes.subarray(-6)), '%%EOF\n');
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({ data: bytes.slice(), disableWorker: true }).promise;
  assert.equal(doc.numPages, 2);
  const first = await doc.getPage(1);
  const second = await doc.getPage(2);
  assert.deepEqual(first.view, [0, 0, 915, 792]);
  assert.deepEqual(second.view, [0, 0, 932, 792]);
  await doc.destroy();
  console.log('PASS 图像页面写入标准 PDF，可由 pdf.js 重新打开并保留页面尺寸');

  assert.throws(() => buildImagePdf([]), /至少需要一个页面/);
  assert.throws(() => buildImagePdf([{ jpeg: new Uint8Array([1, 2, 3, 4]), pageWidth: 100, pageHeight: 100, pixelWidth: 1, pixelHeight: 1 }]), /JPEG/);
  assert.throws(() => buildImagePdf([{ jpeg, pageWidth: 0, pageHeight: 100, pixelWidth: 1, pixelHeight: 1 }]), /尺寸无效/);
  console.log('PASS PDF 写入器拒绝空文档、无效图像与无效页面尺寸');
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
