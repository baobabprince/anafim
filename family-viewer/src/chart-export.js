// Client-side export helpers for printable family charts: PNG and PDF
// rasterization and safe raster thumbnail conversion for embedded chart avatars.

const SAFE_RASTER_DATA_URL = /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/;
const MAX_THUMBNAIL_SIDE = 192;
// Leave room for a base64 PNG if the browser falls back from JPEG.
const MAX_CHART_PHOTO_BYTES = 256 * 1024;
export const CHART_PHOTO_BUDGET_BYTES = 4 * 1024 * 1024;

export function isChartPhotoDataUrl(value) {
  // The allowlist is ASCII, so a validated URL uses one byte per character in SVG.
  return typeof value === 'string' && value.length <= MAX_CHART_PHOTO_BYTES
    && SAFE_RASTER_DATA_URL.test(value);
}

/**
 * Render an SVG string onto an offscreen canvas.
 * Waits for document fonts before rasterizing so embedded typography matches preview.
 */
async function rasterizeChartSvg(svg, { scale = 2, maxDim = 4096 } = {}) {
  if (typeof document === 'undefined') throw new Error('Chart rasterization requires a browser environment');
  if (document.fonts?.ready) await document.fonts.ready;

  const viewBox = svg.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/);
  const vbW = viewBox ? Number(viewBox[1]) : 1200;
  const vbH = viewBox ? Number(viewBox[2]) : 800;
  if (!vbW || !vbH) throw new Error('Invalid chart viewBox');

  const factor = Math.min(scale, maxDim / Math.max(vbW, vbH));
  const width = Math.max(1, Math.round(vbW * factor));
  const height = Math.max(1, Math.round(vbH * factor));

  // Replace physical mm sizing with explicit pixel dimensions so Image draws crisply.
  const sizedSvg = svg.replace(/<svg\b([^>]*)>/, (_, attrs) => {
    const cleaned = attrs
      .replace(/\swidth="[^"]*"/, '')
      .replace(/\sheight="[^"]*"/, '');
    return `<svg${cleaned} width="${width}" height="${height}">`;
  });

  const svgUrl = URL.createObjectURL(new Blob([sizedSvg], { type: 'image/svg+xml;charset=utf-8' }));
  try {
    const img = await new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('Failed to load chart SVG into image'));
      image.src = svgUrl;
    });

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable');
    ctx.fillStyle = '#fffef9';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);
    return { canvas, width, height };
  } finally {
    URL.revokeObjectURL(svgUrl);
  }
}

/**
 * Render an SVG string onto an offscreen canvas and trigger a PNG download.
 */
export async function exportSvgToPng(svg, { filename = 'anafim-pedigree.png', scale = 2, maxDim = 4096 } = {}) {
  const { canvas, width, height } = await rasterizeChartSvg(svg, { scale, maxDim });

  const pngBlob = await new Promise((resolve, reject) => {
    canvas.toBlob(blob => (blob ? resolve(blob) : reject(new Error('Failed to encode PNG'))), 'image/png');
  });
  const pngUrl = URL.createObjectURL(pngBlob);
  const a = document.createElement('a');
  a.href = pngUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(pngUrl), 60000);
}

/**
 * Build a minimal single- or multi-page PDF from rasterized chart images.
 * Each image is drawn centered on its page, preserving aspect ratio, and the
 * suggested download filename is applied by the caller's anchor click.
 *
 * @param {Array<{width:number,height:number,data:Uint8Array}>} images JPEG-encoded pages
 * @param {{pageWidthMm?:number,pageHeightMm?:number,title?:string}} options
 */
export function buildChartPdf(images, { pageWidthMm = 297, pageHeightMm = 210, title = '' } = {}) {
  if (!Array.isArray(images) || !images.length) throw new Error('No chart images to export');
  // 1 mm = 72 / 25.4 pt.
  const pageW = pageWidthMm * 72 / 25.4;
  const pageH = pageHeightMm * 72 / 25.4;

  const encoder = new TextEncoder();
  const parts = [];
  const offsets = [];
  let length = 0;
  const push = data => {
    const bytes = data instanceof Uint8Array ? data : encoder.encode(String(data));
    parts.push(bytes);
    length += bytes.length;
  };
  const beginObject = (number, body) => {
    offsets[number] = length;
    push(body);
  };

  push('%PDF-1.4\n');
  beginObject(1, '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
  const kids = images.map((_, i) => `${3 + i * 3} 0 R`).join(' ');
  beginObject(2, `2 0 obj\n<< /Type /Pages /Kids [${kids}] /Count ${images.length} >>\nendobj\n`);

  images.forEach((image, i) => {
    const { width, height, data } = image;
    const pageNum = 3 + i * 3;
    const imageNum = pageNum + 1;
    const contentNum = pageNum + 2;

    beginObject(pageNum, `${pageNum} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW.toFixed(2)} ${pageH.toFixed(2)}] /Resources << /XObject << /Im${i + 1} ${imageNum} 0 R >> >> /Contents ${contentNum} 0 R >>\nendobj\n`);

    // Image stream is binary JPEG (DCTDecode); the object offset is recorded before it.
    offsets[imageNum] = length;
    push(`${imageNum} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${data.length} >>\nstream\n`);
    push(data);
    push('\nendstream\nendobj\n');

    const fit = Math.min(pageW / width, pageH / height);
    const drawW = width * fit, drawH = height * fit;
    const x = (pageW - drawW) / 2, y = (pageH - drawH) / 2;
    const stream = `q ${drawW.toFixed(2)} 0 0 ${drawH.toFixed(2)} ${x.toFixed(2)} ${y.toFixed(2)} cm /Im${i + 1} Do Q`;
    beginObject(contentNum, `${contentNum} 0 obj\n<< /Length ${stream.length} >>\nstream\n${stream}\nendstream\nendobj\n`);
  });

  const infoNum = images.length * 3 + 3;
  const titleHex = [...String(title || '')]
    .map(char => char.codePointAt(0).toString(16).padStart(4, '0'))
    .join('');
  beginObject(infoNum, `${infoNum} 0 obj\n<< /Title <FEFF${titleHex}> >>\nendobj\n`);

  const xrefStart = length;
  push(`xref\n0 ${infoNum + 1}\n0000000000 65535 f \n`);
  for (let number = 1; number <= infoNum; number++) {
    push(`${String(offsets[number]).padStart(10, '0')} 00000 n \n`);
  }
  push(`trailer\n<< /Size ${infoNum + 1} /Root 1 0 R /Info ${infoNum} 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`);
  return new Blob(parts, { type: 'application/pdf' });
}

/**
 * Render one or more chart SVGs (poster tiles) into a PDF and trigger a
 * download with the requested filename. The PDF page size matches the
 * chosen paper, so the suggested filename is always the requested one.
 */
export async function exportChartToPdf(charts, { filename = 'anafim-pedigree.pdf', scale = 2, maxDim = 4096, pageWidthMm, pageHeightMm } = {}) {
  if (typeof document === 'undefined') throw new Error('PDF export requires a browser environment');
  const svgs = Array.isArray(charts) ? charts : [charts];
  const rasters = await Promise.all(svgs.map(svg => rasterizeChartSvg(svg, { scale, maxDim })));
  const images = await Promise.all(rasters.map(async ({ canvas, width, height }) => {
    const blob = await new Promise((resolve, reject) => {
      canvas.toBlob(blob => (blob ? resolve(blob) : reject(new Error('Failed to encode chart page'))), 'image/jpeg', 0.92);
    });
    return { width, height, data: new Uint8Array(await blob.arrayBuffer()) };
  }));

  const pdfUrl = URL.createObjectURL(buildChartPdf(images, {
    pageWidthMm,
    pageHeightMm,
    title: filename.replace(/\.pdf$/i, ''),
  }));
  const a = document.createElement('a');
  a.href = pdfUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(pdfUrl), 60000);
}

/**
 * Downscale a stored Blob, or accept a bounded pre-encoded raster data URL.
 * Unreadable photos are omitted from standalone SVGs.
 */
export async function photoToSafeDataUrl(photo, maxSize = 128) {
  if (!photo) return '';
  if (typeof photo === 'string') return isChartPhotoDataUrl(photo) ? photo : '';
  if (typeof Blob !== 'undefined' && !(photo instanceof Blob)) return '';
  if (typeof document === 'undefined') return '';

  const objectUrl = URL.createObjectURL(photo);
  try {
    const img = await new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('Failed to decode photo'));
      image.src = objectUrl;
    });
    const sw = img.naturalWidth || img.width;
    const sh = img.naturalHeight || img.height;
    if (sw > 0 && sh > 0) {
      const side = Math.min(MAX_THUMBNAIL_SIDE, maxSize, Math.max(sw, sh));
      const crop = Math.min(sw, sh);
      const sx = (sw - crop) / 2;
      const sy = (sh - crop) / 2;
      const canvas = document.createElement('canvas');
      canvas.width = side;
      canvas.height = side;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(img, sx, sy, crop, crop, 0, 0, side, side);
        const jpeg = canvas.toDataURL('image/jpeg', 0.85);
        if (isChartPhotoDataUrl(jpeg)) return jpeg;
      }
    }
  } catch {
    // A decode or encode failure must never embed the original Blob.
  } finally {
    URL.revokeObjectURL(objectUrl);
  }

  return '';
}
