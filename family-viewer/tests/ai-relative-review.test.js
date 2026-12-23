import test from 'node:test';
import assert from 'node:assert/strict';
import { confirmedRelativeUpdates, createRelativeReview, reviewedChildFamily } from '../src/ai-relative-review.js';
import { parseGedcom, getRelations } from '../src/gedcom.js';
import { applyPersonUpdatesWithReport, validatePersonUpdates } from '../src/gedcom-ai-editor.js';

const focalId = '@I1@';
const relativeId = '@I2@';
const raw = `0 HEAD
1 CHAR UTF-8
0 @I1@ INDI
1 NAME Alex /Example/
0 @I2@ INDI
1 NAME Sam /Example/
1 EMAIL original@example.test
1 OCCU Teacher
0 TRLR`;
const data = parseGedcom(raw);
const context = { data, personId: focalId };

function saveReview(reviews) {
  const relatives = confirmedRelativeUpdates(reviews, []);
  const validated = validatePersonUpdates({ relatives }, {}, context);
  assert.equal(validated.valid, true, validated.errors.join('\n'));
  return applyPersonUpdatesWithReport(raw, focalId, validated.sanitized);
}

test('AI link preserves the existing person’s details and saves reviewed union facts', () => {
  const modelResult = validatePersonUpdates({ relatives: [{
    relation: 'spouse',
    existingPersonId: relativeId,
    email: 'suggested@example.test',
    occupation: 'Artist',
    notes: ['Suggested note'],
    marriageDate: '1995',
  }] }, {}, context);
  assert.equal(modelResult.valid, true, modelResult.errors.join('\n'));

  const draft = createRelativeReview(modelResult.sanitized.relatives[0], 'link', data.people[relativeId]);
  const report = saveReview([draft]);
  const updated = parseGedcom(report.raw);
  assert.equal(updated.stats.people, 2);
  assert.equal(getRelations(updated, focalId).partners[0].id, relativeId);
  assert.equal(getRelations(updated, focalId).partners[0].family.marriage.date, '1995');
  assert.match(report.raw, /0 @I2@ INDI\n1 NAME Sam \/Example\/\n1 EMAIL original@example\.test\n1 OCCU Teacher\n1 FAMS/);
  assert.doesNotMatch(report.raw, /suggested@example\.test|Artist|Suggested note/);
});

test('AI creation saves reviewed personal fields and skips unchecked rows', () => {
  const draft = createRelativeReview({
    relation: 'daughter',
    givenName: 'Casey',
    occupation: 'Artist',
    notes: ['A reviewed note'],
    email: 'unreviewed@example.test',
    pedigree: 'adopted',
  }, 'create');
  const unchecked = { ...draft, checked: false, givenName: 'Skipped' };
  const report = saveReview([draft, unchecked]);
  const updated = parseGedcom(report.raw);
  const [child] = getRelations(updated, focalId).children;
  assert.equal(updated.stats.people, 3);
  assert.equal(child.given, 'Casey');
  assert.equal(child.occupation, 'Artist');
  assert.deepEqual(child.notes, ['A reviewed note']);
  assert.equal(child.parentFamilies[0].type, 'adopted');
  assert.doesNotMatch(report.raw, /unreviewed@example\.test|Skipped/);
});

test('AI confirmation includes a family target only when the review offers that choice', () => {
  const families = [{ id: '@F1@' }, { id: '@F2@' }];
  const child = createRelativeReview({
    relation: 'child',
    existingPersonId: relativeId,
    targetFamilyId: '@F3@',
    otherParentName: 'Morgan',
  }, 'child');
  assert.equal(reviewedChildFamily(child, families), '');
  assert.deepEqual(confirmedRelativeUpdates([child], families), [
    { relation: 'child', existingPersonId: relativeId, otherParentName: 'Morgan' },
  ]);
  child.targetFamilyId = '@F2@';
  assert.deepEqual(confirmedRelativeUpdates([child], families), [
    { relation: 'child', existingPersonId: relativeId, targetFamilyId: '@F2@' },
  ]);
  child.relation = 'spouse';
  assert.deepEqual(confirmedRelativeUpdates([child], families), [
    { relation: 'spouse', existingPersonId: relativeId },
  ]);
});
