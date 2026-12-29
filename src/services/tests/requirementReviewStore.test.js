import { describe, it, expect } from 'vitest';
import {
  getRequirementId,
  getReviewableRequirements,
  getStaleReviewIds,
  pruneStaleReviews,
  getAttestedSkills,
  mergeAttestedSkillsIntoResume,
} from '../requirementReviewStore.js';

function matchAnalysis() {
  return {
    requirements: [
      {
        requirement: 'Kubernetes',
        category: 'skills.tools',
        importance: 'required',
        status: 'missing',
        relationship: 'MISSING',
        score: 0,
        evidence: [],
      },
      {
        requirement: 'Azure',
        category: 'skills.cloud',
        importance: 'preferred',
        status: 'partial',
        relationship: 'RELATED_BUT_DIFFERENT',
        score: 30,
        evidence: [],
      },
      {
        requirement: 'JavaScript',
        category: 'skills.languages',
        importance: 'required',
        status: 'matched',
        relationship: 'EXACT_MATCH',
        score: 100,
        evidence: [],
      },
      {
        requirement: 'Terraform',
        category: 'skills.tools',
        importance: 'required',
        status: 'unverified',
        relationship: 'UNVERIFIED',
        score: 0,
        evidence: [],
      },
    ],
  };
}

describe('Phase F — getRequirementId', () => {
  it('is stable and deterministic', () => {
    const a = getRequirementId({ category: 'skills.tools', importance: 'required', requirement: 'Kubernetes' });
    const b = getRequirementId({ category: 'skills.tools', importance: 'required', requirement: 'Kubernetes' });
    expect(a).toBe(b);
  });

  it('lowercases for stability', () => {
    const a = getRequirementId({ category: 'SKILLS.TOOLS', importance: 'REQUIRED', requirement: 'KUBERNETES' });
    const b = getRequirementId({ category: 'skills.tools', importance: 'required', requirement: 'kubernetes' });
    expect(a).toBe(b);
  });
});

describe('Phase F — getReviewableRequirements', () => {
  it('includes missing, partial, unverified, and related/transferable', () => {
    const reviewable = getReviewableRequirements(matchAnalysis());
    const texts = reviewable.map((r) => r.requirement);
    expect(texts).toContain('Kubernetes');
    expect(texts).toContain('Azure');
    expect(texts).toContain('Terraform');
  });

  it('excludes matched requirements', () => {
    const reviewable = getReviewableRequirements(matchAnalysis());
    const texts = reviewable.map((r) => r.requirement);
    expect(texts).not.toContain('JavaScript');
  });
});

describe('Phase F — stale detection', () => {
  it('flags reviews whose requirement no longer exists', () => {
    const reviews = {
      'skills.tools|required|kubernetes': { decision: 'confirmed' },
      'skills.old|required|removed': { decision: 'confirmed' },
    };
    const stale = getStaleReviewIds(matchAnalysis(), reviews);
    expect(stale).toEqual(['skills.old|required|removed']);
  });

  it('prunes stale reviews and keeps valid ones', () => {
    const reviews = {
      'skills.tools|required|kubernetes': { decision: 'confirmed' },
      'skills.old|required|removed': { decision: 'confirmed' },
    };
    const pruned = pruneStaleReviews(matchAnalysis(), reviews);
    expect(pruned['skills.tools|required|kubernetes']).toBeTruthy();
    expect(pruned['skills.old|required|removed']).toBeUndefined();
  });
});

describe('Phase F — getAttestedSkills', () => {
  it('extracts only confirmed decisions', () => {
    const reviews = {
      'skills.tools|required|kubernetes': { decision: 'confirmed', context: 'Used at home' },
      'skills.cloud|preferred|azure': { decision: 'related', context: '' },
      'skills.languages|required|javascript': { decision: 'skipped' },
    };
    const attested = getAttestedSkills(matchAnalysis(), reviews);
    expect(attested).toHaveLength(1);
    expect(attested[0].skill).toBe('Kubernetes');
    expect(attested[0].context).toBe('Used at home');
    expect(attested[0].category).toBe('skills.tools');
  });

  it('ignores stale reviews (requirement no longer present)', () => {
    const reviews = {
      'skills.old|required|legacy': { decision: 'confirmed', context: '' },
    };
    const attested = getAttestedSkills(matchAnalysis(), reviews);
    expect(attested).toHaveLength(0);
  });

  it('returns empty for empty input', () => {
    expect(getAttestedSkills(null, null)).toEqual([]);
    expect(getAttestedSkills(matchAnalysis(), {})).toEqual([]);
  });
});

describe('Phase F — mergeAttestedSkillsIntoResume', () => {
  function resume() {
    return {
      skillGroups: [{ label: 'Tools', items: ['Git'] }],
    };
  }

  it('adds attested skills to the correct group', () => {
    const merged = mergeAttestedSkillsIntoResume(resume(), [
      { skill: 'Kubernetes', category: 'skills.tools', importance: 'required' },
    ]);
    const tools = merged.skillGroups.find((g) => g.label === 'Tools');
    expect(tools.items).toContain('Kubernetes');
  });

  it('rejects unknown categories instead of treating arbitrary requirements as skills', () => {
    const merged = mergeAttestedSkillsIntoResume(resume(), [
      { skill: 'Terraform', category: 'skills.infrastructure', importance: 'required' },
    ]);
    const group = merged.skillGroups.find((g) => g.label === 'Additional Skills');
    expect(group).toBeUndefined();
    expect(merged.skillGroups[0].items).toEqual(['Git']);
  });

  it('does not duplicate existing skills', () => {
    const merged = mergeAttestedSkillsIntoResume(resume(), [
      { skill: 'git', category: 'skills.tools', importance: 'required' },
    ]);
    const tools = merged.skillGroups.find((g) => g.label === 'Tools');
    const gitCount = tools.items.filter((i) => i.toLowerCase() === 'git').length;
    expect(gitCount).toBe(1);
  });

  it('returns the original resume when no attested skills', () => {
    const original = resume();
    expect(mergeAttestedSkillsIntoResume(original, [])).toBe(original);
  });
});