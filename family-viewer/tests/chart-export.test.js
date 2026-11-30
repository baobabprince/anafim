import test from 'node:test';
import assert from 'node:assert/strict';
import { buildChartPdf } from '../src/chart-export.js';

const fakeJpeg = (width, height) => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, width & 0xff, 0x00, height & 0xff, 0xff, 0xd9]);

test('chart PDF builder assembles a valid multi-page PDF with correct xref offsets', async () => {
  const images = [
    { width: 120, height: 90, data: fakeJpeg(120, 90) },
    { width: 60, height: 160, data: fakeJpeg(60, 160) },
  ];
  const blob = buildChartPdf(images, { pageWidthMm: 297, pageHeightMm: 210, title: 'תרשים צאצאים X' });
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const text = Buffer.from(bytes).toString('latin1');

  assert.equal(text.slice(0, 8), '%PDF-1.4');
  assert.ok(text.endsWith('%%EOF\n'));
  assert.match(text, /\/Type \/Catalog/);
  assert.match(text, /\/Type \/Pages \/Kids \[3 0 R 6 0 R\] \/Count 2/);
  assert.match(text, /\/Subtype \/Image \/Width 120 \/Height 90[^>]*\/Filter \/DCTDecode/);
  assert.match(text, /\/Subtype \/Image \/Width 60 \/Height 160[^>]*\/Filter \/DCTDecode/);
  assert.match(text, /q [\d.]+ 0 0 [\d.]+ [\d.]+ [\d.]+ cm \/Im1 Do Q/);
  assert.match(text, /\/Title <FEFF[0-9a-f]+>/);

  // Every xref entry must point at the start of the corresponding object.
  const xrefStart = text.indexOf('\nxref\n');
  const xrefBody = text.slice(xrefStart);
  const entries = xrefBody.match(/\d{10} 00000 n \n/g) || [];
  assert.equal(entries.length, 9);
  for (const entry of entries) {
    const offset = Number(entry.trim().slice(0, 10));
    assert.match(text.slice(offset), /^\d+ 0 obj/);
  }
  // Object numbers 1..9 exist: catalog, pages, two (page, image, content) triples and info.
  for (let n = 1; n <= 9; n++) assert.match(text, new RegExp(`^${n} 0 obj`, 'm'));
});

test('chart PDF builder throws for empty input and defaults to A4 portrait points', async () => {
  assert.throws(() => buildChartPdf([], {}), /No chart images to export/);
  const blob = buildChartPdf([{ width: 10, height: 10, data: fakeJpeg(10, 10) }]);
  const text = Buffer.from(new Uint8Array(await blob.arrayBuffer())).toString('latin1');
  // Default page is A4 landscape in points: 297mm and 210mm.
  assert.match(text, /\/MediaBox \[0 0 841\.8[0-9]+ 595\.2[0-9]+\]/);
});
