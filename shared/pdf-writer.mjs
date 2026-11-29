function binaryText(text) {
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i) & 0xff;
  return bytes;
}

function number(value) {
  return String(Math.round(value * 1000) / 1000);
}

export function buildImagePdf(images) {
  if (!Array.isArray(images) || !images.length) throw new Error('PDF 至少需要一个页面');
  const objects = new Array(images.length * 3 + 3);
  const kids = [];
  for (let i = 0; i < images.length; i++) kids.push(`${3 + i * 3} 0 R`);
  objects[1] = [binaryText('<< /Type /Catalog /Pages 2 0 R >>')];
  objects[2] = [binaryText(`<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${images.length} >>`)];

  for (let i = 0; i < images.length; i++) {
    const image = images[i];
    const jpeg = image.jpeg instanceof Uint8Array ? image.jpeg : new Uint8Array(image.jpeg);
    const values = [image.pageWidth, image.pageHeight, image.pixelWidth, image.pixelHeight];
    if (values.some(value => !Number.isFinite(value) || value <= 0)) throw new Error('PDF 页面尺寸无效');
    if (jpeg.length < 4 || jpeg[0] !== 0xff || jpeg[1] !== 0xd8) throw new Error('页面图像不是有效的 JPEG');
    const pageId = 3 + i * 3;
    const imageId = pageId + 1;
    const contentId = pageId + 2;
    const width = number(image.pageWidth);
    const height = number(image.pageHeight);
    objects[pageId] = [binaryText(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Resources << /XObject << /Im0 ${imageId} 0 R >> >> /Contents ${contentId} 0 R >>`)];
    objects[imageId] = [
      binaryText(`<< /Type /XObject /Subtype /Image /Width ${Math.round(image.pixelWidth)} /Height ${Math.round(image.pixelHeight)} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`),
      jpeg,
      binaryText('\nendstream'),
    ];
    const content = `q\n${width} 0 0 ${height} 0 0 cm\n/Im0 Do\nQ\n`;
    objects[contentId] = [binaryText(`<< /Length ${content.length} >>\nstream\n${content}endstream`)];
  }

  const chunks = [];
  const offsets = new Array(objects.length).fill(0);
  let length = 0;
  const push = chunk => {
    const bytes = typeof chunk === 'string' ? binaryText(chunk) : chunk;
    chunks.push(bytes);
    length += bytes.length;
  };
  push('%PDF-1.4\n%âãÏÓ\n');
  for (let id = 1; id < objects.length; id++) {
    offsets[id] = length;
    push(`${id} 0 obj\n`);
    for (const chunk of objects[id]) push(chunk);
    push('\nendobj\n');
  }
  const xrefOffset = length;
  push(`xref\n0 ${objects.length}\n`);
  push('0000000000 65535 f \n');
  for (let id = 1; id < objects.length; id++) push(`${String(offsets[id]).padStart(10, '0')} 00000 n \n`);
  push(`trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`);

  const result = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.length;
  }
  return result;
}
