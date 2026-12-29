import { canonicalizeSkill } from './aliasMap.js';
import { canAttestRequirement } from './evidenceModel.js';
export { canAttestRequirement };

// Same format used by aiMatchMerge.computeRequirementId. Kept in sync on purpose.
export function getRequirementId(req) {
  const category = String(req?.category || '').toLowerCase();
  const importance = String(req?.importance || '').toLowerCase();
  const text = String(req?.requirement || '').trim().toLowerCase();
  return `${category}|${importance}|${text}`;
}

const REVIEWABLE_STATUSES = new Set(['missing', 'partial', 'unverified']);
const REVIEWABLE_RELATIONSHIPS = new Set([
  'RELATED_BUT_DIFFERENT',
  'TRANSFERABLE',
  'PARTIAL_MATCH',
]);

export function getReviewableRequirements(matchAnalysis) {
  const reqs = matchAnalysis?.requirements;
  if (!Array.isArray(reqs)) return [];
  return reqs.filter(
    (req) => req.applicable!==false && (
      REVIEWABLE_STATUSES.has(req.status) ||
      REVIEWABLE_RELATIONSHIPS.has(req.relationship)),
  );
}

export function getStaleReviewIds(matchAnalysis, reviews) {
  const currentIds = new Set(
    (matchAnalysis?.requirements || []).map(getRequirementId),
  );
  return Object.keys(reviews || {}).filter((id) => !currentIds.has(id));
}

export function pruneStaleReviews(matchAnalysis, reviews) {
  const staleIds = getStaleReviewIds(matchAnalysis, reviews);
  if (staleIds.length === 0) return { ...reviews };
  const pruned = { ...reviews };
  for (const id of staleIds) delete pruned[id];
  return pruned;
}

export function getAttestedSkills(matchAnalysis, reviews, matchProfileRevision) {
  if (!matchAnalysis || !reviews) return [];
  const reqsById = new Map(
    (matchAnalysis.requirements || []).map((r) => [getRequirementId(r), r]),
  );
  const skills = [];
  for (const [reqId, review] of Object.entries(reviews)) {
    if (review?.decision !== 'confirmed') continue;
    const req = reqsById.get(reqId);
    if (!req || !canAttestRequirement(req) || req.status === 'matched') continue;
    if (matchProfileRevision !== undefined && (review.matchProfileRevision !== matchProfileRevision || review.matchVersion !== matchAnalysis.schemaVersion)) continue;
    skills.push({
      skill: String(req.requirement || '').trim(),
      requirementId: reqId,
      context: String(review.context || '').trim(),
      category: req.category || '',
      importance: req.importance || 'required',
    });
  }
  return skills;
}

const SKILL_CATEGORY_LABELS = {
  'skills.tools': 'Tools',
  'skills.frameworks': 'Frameworks',
  'skills.languages': 'Programming Languages',
  'skills.databases': 'Databases',
  'skills.cloud': 'Cloud Platforms',
  'skills.cloudTechnologies': 'Cloud Platforms',
  'skills.queryLanguages': 'Query Languages',
  'skills.humanLanguages': 'Human Languages',
  'skills.technical': 'Technical Skills',
  'skills.soft': 'Soft Skills',
};

function labelForCategory(category) {
  return SKILL_CATEGORY_LABELS[category] || 'Additional Skills';
}

/**
 * Merge user-attested skills into the resume's skillGroups. Does NOT modify
 * any other section of the resume. Does NOT create experience entries.
 */
export function mergeAttestedSkillsIntoResume(resume, attestedSkills) {
  if (!resume || !Array.isArray(attestedSkills) || attestedSkills.length === 0) {
    return resume;
  }

  const groups = (resume.skillGroups || []).map((g) => ({
    label: g.label,
    items: [...(g.items || [])],
  }));

  const byLabel = {};
  for (const entry of attestedSkills) {
    if (!canAttestRequirement({category:entry.category,requirement:entry.skill})) continue;
    const clean = String(entry.skill || '').trim();
    if (!clean) continue;
    const label = labelForCategory(entry.category);
    if (!byLabel[label]) byLabel[label] = [];
    const canonical = canonicalizeSkill(clean);
    const already = byLabel[label].some(
      (s) => canonicalizeSkill(s) === canonical,
    );
    if (!already) byLabel[label].push(clean);
  }

  for (const [label, items] of Object.entries(byLabel)) {
    const existing = groups.find((g) => g.label === label);
    if (existing) {
      const existingCanon = new Set(existing.items.map(canonicalizeSkill));
      for (const item of items) {
        if (!existingCanon.has(canonicalizeSkill(item))) {
          existing.items.push(item);
        }
      }
    } else {
      groups.push({ label, items });
    }
  }

  return { ...resume, skillGroups: groups };
}