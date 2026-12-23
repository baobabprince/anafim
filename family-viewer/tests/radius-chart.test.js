import test from 'node:test';
import assert from 'node:assert/strict';
import { parseGedcom } from '../src/gedcom.js';
import { DEMO_TEXT } from '../src/demo.js';
import { buildPedigreeGraph, buildRadiusGraph, chartExportFilename, computeRadiusDistances, createPedigreeSvg } from '../src/pedigree-svg.js';
import { Resvg } from '@resvg/resvg-js';

const wrap = body => `0 HEAD\n1 GEDC\n2 VERS 5.5.1\n1 CHAR UTF-8\n${body}\n0 TRLR`;
const opts = { lang: 'en' };

test('radius distances count parents, children, spouses and siblings as 1', () => {
  const data = parseGedcom(DEMO_TEXT);
  const dist = computeRadiusDistances(data, '@I1@');
  assert.equal(dist.get('@I1@'), 0);
  // Parents, siblings, spouse and children are all distance 1.
  for (const id of ['@I2@', '@I3@', '@I4@', '@I5@', '@I6@', '@I7@', '@I8@', '@I9@']) {
    assert.equal(dist.get(id), 1, `${id} should be distance 1`);
  }
  // Siblings are 1, not 2 via a parent.
  assert.equal(dist.get('@I4@'), 1);
  // Grandparents, sibling spouses/children and spouse parents are distance 2.
  for (const id of ['@I10@', '@I11@', '@I12@', '@I13@', '@I14@', '@I15@', '@I16@', '@I19@']) {
    assert.equal(dist.get(id), 2, `${id} should be distance 2`);
  }
  // Great-grandparents are distance 3.
  assert.equal(dist.get('@I21@'), 3);
});

test('radius graph includes ancestors and descendants together within the radius', () => {
  const data = parseGedcom(DEMO_TEXT);
  const r1 = buildRadiusGraph(data, '@I1@', { radius: 1 });
  assert.ok(r1.people.has('@I2@')); // parent
  assert.ok(r1.people.has('@I4@')); // sibling
  assert.ok(r1.people.has('@I6@')); // spouse
  assert.ok(r1.people.has('@I7@')); // child
  assert.ok(!r1.people.has('@I10@')); // grandparent beyond radius 1
  assert.ok(!r1.people.has('@I14@')); // sibling spouse beyond radius 1
  const r2 = buildRadiusGraph(data, '@I1@', { radius: 2 });
  assert.ok(r2.people.has('@I10@')); // grandparent
  assert.ok(r2.people.has('@I14@')); // sibling spouse
  assert.ok(r2.people.has('@I16@')); // sibling child (niece/nephew)
  assert.ok(!r2.people.has('@I21@')); // great-grandparent beyond radius 2
  assert.equal(r2.mode, 'radius');
  assert.equal(r2.radius, 2);
  assert.equal(r2.distances.get('@I4@'), 1);
  assert.ok(!r2.distances.has('@I21@')); // Traversal stops at the chart radius.
  // Families link at least two visible people.
  assert.ok(r2.families.has('@F1@'));
  assert.ok(r2.families.has('@F4@'));
  assert.ok(r2.families.has('@F5@'));
});

test('half-siblings are distance 1, aunts/uncles 2 and cousins 3', () => {
  const data = parseGedcom(wrap(`0 @C@ INDI\n1 NAME Focus\n0 @S@ INDI\n1 NAME Sibling\n0 @H@ INDI\n1 NAME HalfSibling\n0 @P@ INDI\n1 NAME Parent\n0 @Q@ INDI\n1 NAME OtherParent\n0 @R@ INDI\n1 NAME StepParent\n0 @G@ INDI\n1 NAME Grandparent\n0 @U@ INDI\n1 NAME Aunt\n0 @K@ INDI\n1 NAME Cousin\n0 @SP@ INDI\n1 NAME SiblingSpouse\n0 @N@ INDI\n1 NAME Niece\n0 @PF@ FAM\n1 HUSB @P@\n1 WIFE @Q@\n1 CHIL @C@\n1 CHIL @S@\n0 @OF@ FAM\n1 HUSB @P@\n1 WIFE @R@\n1 CHIL @H@\n0 @GF@ FAM\n1 HUSB @G@\n1 CHIL @P@\n1 CHIL @U@\n0 @UF@ FAM\n1 WIFE @U@\n1 CHIL @K@\n0 @SF@ FAM\n1 HUSB @S@\n1 WIFE @SP@\n1 CHIL @N@`));
  const dist = computeRadiusDistances(data, '@C@');
  assert.equal(dist.get('@S@'), 1);
  assert.equal(dist.get('@H@'), 1);
  assert.equal(dist.get('@P@'), 1);
  assert.equal(dist.get('@R@'), 2);
  assert.equal(dist.get('@G@'), 2);
  assert.equal(dist.get('@U@'), 2);
  assert.equal(dist.get('@N@'), 2);
  assert.equal(dist.get('@SP@'), 2);
  assert.equal(dist.get('@K@'), 3);
  const r1 = buildRadiusGraph(data, '@C@', { radius: 1 });
  assert.ok(r1.people.has('@H@'));
  assert.ok(!r1.people.has('@R@'));
  assert.ok(!r1.people.has('@U@'));
  const r2 = buildRadiusGraph(data, '@C@', { radius: 2 });
  assert.ok(r2.people.has('@U@'));
  assert.ok(!r2.people.has('@K@'));
});

test('radius mode distinguishes disconnected families and children without a shared parent', () => {
  const data = parseGedcom(wrap(`0 @A@ INDI\n1 NAME Focus\n0 @B@ INDI\n1 NAME Other\n0 @P@ INDI\n1 NAME Parent\n0 @C@ INDI\n1 NAME Child\n0 @D@ INDI\n1 NAME Sibling\n0 @UNKNOWN@ FAM\n1 CHIL @A@\n1 CHIL @B@\n0 @OTHER@ FAM\n1 HUSB @P@\n1 CHIL @C@\n1 CHIL @D@`));
  const model = buildRadiusGraph(data, '@A@', { radius: 6 });
  assert.deepEqual([...model.distances], [['@A@', 0]]);
  assert.equal(model.families.size, 0);
  assert.equal(buildRadiusGraph(data, '@C@', { radius: 1 }).distances.get('@D@'), 1);
});

test('radius SVG shows title, subtitle and distance attributes without badges, and renders', () => {
  const data = parseGedcom(DEMO_TEXT);
  const svg1 = createPedigreeSvg(data, '@I1@', { ...opts, mode: 'radius', radius: 1, lang: 'he' });
  assert.match(svg1, /תרשים רדיוס/);
  assert.match(svg1, /רדיוס 1/);
  assert.doesNotMatch(svg1, /distance-badge/);
  assert.match(svg1, /data-distance="0"/);
  assert.match(svg1, /data-distance="1"/);
  assert.doesNotMatch(svg1, /data-distance="2"/);
  assert.ok(svg1.includes('יוסף') === false);
  assert.ok(new Resvg(svg1).render().width > 0);
  const svg2 = createPedigreeSvg(data, '@I1@', { ...opts, mode: 'radius', radius: 2 });
  assert.match(svg2, /Radius 2/);
  assert.match(svg2, /data-distance="2"/);
  assert.ok(svg2.includes('יוסף'));
  assert.ok(!svg2.includes('שלמה'));
  assert.ok(new Resvg(svg2).render().width > 0);
  // buildPedigreeGraph delegates to radius mode.
  const model = buildPedigreeGraph(data, '@I1@', { mode: 'radius', radius: 2 });
  assert.equal(model.mode, 'radius');
  assert.equal(model.radius, 2);
});

test('radius mode handles single person, cycles and invalid radius safely', () => {
  const single = parseGedcom(wrap('0 @A@ INDI\n1 NAME Only'));
  const svg = createPedigreeSvg(single, '@A@', { ...opts, mode: 'radius', radius: 2 });
  assert.match(svg, /Only/);
  assert.ok(new Resvg(svg).render().width > 0);
  const cyclic = parseGedcom(wrap(`0 @A@ INDI\n1 NAME A\n0 @B@ INDI\n1 NAME B\n0 @F1@ FAM\n1 HUSB @A@\n1 CHIL @B@\n0 @F2@ FAM\n1 HUSB @B@\n1 CHIL @A@`));
  const dist = computeRadiusDistances(cyclic, '@A@');
  assert.equal(dist.get('@B@'), 1);
  assert.ok(new Resvg(createPedigreeSvg(cyclic, '@A@', { ...opts, mode: 'radius', radius: 3 })).render().width > 0);
  assert.equal(buildRadiusGraph(single, '@A@', { radius: 99 }).radius, 2);
  assert.equal(buildRadiusGraph(single, '@A@', { radius: 0 }).radius, 2);
  assert.throws(() => computeRadiusDistances(single, 'missing'), /Focus person not found/);
});

test('export filenames describe chart type and person, sanitized and localized', () => {
  assert.equal(chartExportFilename({ personName: 'שלמה כהן', mode: 'descendants', lang: 'he', extension: 'svg' }), 'תרשים צאצאים שלמה כהן.svg');
  assert.equal(chartExportFilename({ personName: 'שלמה כהן', mode: 'ancestors', lang: 'he', extension: 'svg' }), 'תרשים אבות ואימהות שלמה כהן.svg');
  assert.equal(chartExportFilename({ personName: 'שלמה כהן', mode: 'radius', radius: 3, lang: 'he', extension: 'png' }), 'תרשים רדיוס 3 שלמה כהן.png');
  assert.equal(chartExportFilename({ personName: 'Shlomo Cohen', mode: 'descendants', lang: 'en', extension: 'svg' }), 'Descendants chart Shlomo Cohen.svg');
  assert.equal(chartExportFilename({ personName: 'Shlomo Cohen', mode: 'ancestors', lang: 'en', extension: 'svg' }), 'Ancestors chart Shlomo Cohen.svg');
  assert.equal(chartExportFilename({ personName: 'Shlomo Cohen', mode: 'radius', radius: 2, lang: 'en', extension: 'svg' }), 'Radius 2 chart Shlomo Cohen.svg');
  // Illegal filename characters are removed and invalid radius falls back to 2.
  assert.equal(chartExportFilename({ personName: 'a/b:c*d?e"f<g>h|i', mode: 'descendants', lang: 'en', extension: 'svg' }), 'Descendants chart a b c d e f g h i.svg');
  assert.equal(chartExportFilename({ personName: 'X', mode: 'radius', radius: 99, lang: 'en', extension: 'svg' }), 'Radius 2 chart X.svg');
  assert.match(chartExportFilename({ personName: '', mode: 'descendants', lang: 'he', extension: 'svg' }), /^תרשים צאצאים .+\.svg$/);
});

test('large sibling groups are compacted in radius mode without dropping people', () => {
  const people = Array.from({ length: 8 }, (_, i) => `0 @K${i}@ INDI\n1 NAME Kid${i}`).join('\n');
  const chil = Array.from({ length: 8 }, (_, i) => `1 CHIL @K${i}@`).join('\n');
  const data = parseGedcom(wrap(`0 @R@ INDI\n1 NAME Root\n0 @P@ INDI\n1 NAME Partner\n${people}\n0 @F@ FAM\n1 HUSB @R@\n1 WIFE @P@\n${chil}`));
  const svg = createPedigreeSvg(data, '@R@', { ...opts, mode: 'radius', radius: 1 });
  assert.match(svg, /branch-ring/);
  for (let i = 0; i < 8; i++) {
    assert.equal((svg.match(new RegExp(`class="person" data-person-id="@K${i}@"`, 'g')) || []).length, 1);
  }
  assert.ok(new Resvg(svg).render().width > 0);
});
