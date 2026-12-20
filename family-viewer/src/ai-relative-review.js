import { inferSexFromRelation, relationCategory } from './gedcom-tags.js';

const nameFields = [['givenName', 'שם פרטי'], ['surname', 'שם משפחה']];
const personalFieldGroups = [
  [['birthDate', 'תאריך לידה'], ['birthPlace', 'מקום לידה']],
  [['deathDate', 'תאריך פטירה'], ['deathPlace', 'מקום פטירה']],
  [['occupation', 'עיסוק']],
  [['notes', 'הערות']],
];
const unionFieldGroups = [
  [['marriageDate', 'תאריך נישואים'], ['marriagePlace', 'מקום נישואים']],
  [['divorceDate', 'תאריך גירושים (DIV)'], ['divorcePlace', 'מקום גירושים']],
  [['engagementDate', 'תאריך אירוסים (ENGA)'], ['engagementPlace', 'מקום אירוסים']],
];
const otherParentField = ['otherParentName', 'שם ההורה הנוסף (לבחירה אוטומטית)'];

export function createRelativeReview(relative, key, match) {
  return {
    key,
    checked: true,
    relation: relative.relation,
    existingPersonId: relative.existingPersonId || '',
    matchedPersonId: match?.id || '',
    matchedPersonName: match?.name || '',
    sex: relative.sex || inferSexFromRelation(relative.relation),
    pedigree: relative.pedigree || 'birth',
    targetFamilyId: relative.targetFamilyId || '',
    ...Object.fromEntries(
      [...nameFields, ...personalFieldGroups.flat(), ...unionFieldGroups.flat(), otherParentField]
        .map(([k]) => [k, k === 'notes' ? (relative.notes || []).join('\n') : relative[k] || '']),
    ),
  };
}

export function reviewShowsChildFamily(relative, familyOptions) {
  return relationCategory(relative.relation) === 'child' && familyOptions.length > 1;
}

export function reviewedChildFamily(relative, familyOptions) {
  return reviewShowsChildFamily(relative, familyOptions) &&
    familyOptions.some(f => f.id === relative.targetFamilyId) ? relative.targetFamilyId : '';
}

export function reviewShowsPedigree(relative) {
  return ['parent', 'child', 'sibling'].includes(relationCategory(relative.relation));
}

export function relativeReviewTextFields(relative, familyOptions) {
  const fields = [];
  const populated = groups => groups.filter(group => group.some(([k]) => relative[k])).flat();
  if (!relative.existingPersonId) fields.push(...nameFields, ...populated(personalFieldGroups));
  const category = relationCategory(relative.relation);
  if (category === 'spouse') fields.push(...populated(unionFieldGroups));
  if (category === 'child' && !reviewedChildFamily(relative, familyOptions) && relative.otherParentName) {
    fields.push(otherParentField);
  }
  return fields;
}

export function confirmedRelativeUpdates(relatives, familyOptions) {
  return relatives.filter(relative => relative.checked).map(relative => {
    const out = { relation: relative.relation };
    if (relative.existingPersonId) out.existingPersonId = relative.existingPersonId;
    else out.sex = relative.sex;

    // Use the same field list as the review. Linking never submits personal details.
    for (const [key] of relativeReviewTextFields(relative, familyOptions)) {
      const value = relative[key].trim();
      if (value) out[key] = key === 'notes' ? value.split(/\r?\n/).map(s => s.trim()).filter(Boolean) : value;
    }
    if (reviewShowsPedigree(relative) && relative.pedigree !== 'birth') out.pedigree = relative.pedigree;
    const targetFamilyId = reviewedChildFamily(relative, familyOptions);
    if (targetFamilyId) out.targetFamilyId = targetFamilyId;
    return out;
  });
}
