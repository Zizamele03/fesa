import { mutateRecord, runTransaction, STORES } from './indexedDb.js';

const CAREER_PROFILE_ID = 'current';

export async function loadProfileRecord() {
  const record = await runTransaction(
    STORES.CAREER_PROFILE,
    'readonly',
    (store) => store.get(CAREER_PROFILE_ID),
  );
  return record || null;
}

export async function loadProfile() {
  return (await loadProfileRecord())?.profile || null;
}

export function profileRevision(record) {
  return record ? (record.revision || record.updatedAt || 'legacy') : null;
}

export async function saveProfile(profile, { expectedRevision } = {}) {
  return mutateRecord(STORES.CAREER_PROFILE, CAREER_PROFILE_ID, (current) => {
    if (expectedRevision !== undefined && profileRevision(current) !== expectedRevision) {
      throw new Error('Your Career Profile changed in another tab. Export your current draft before reopening the profile.');
    }
    return {
      id: CAREER_PROFILE_ID,
      schemaVersion: profile.schemaVersion || 1,
      updatedAt: new Date().toISOString(),
      revision: globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random()}`,
      profile,
    };
  });
}

export async function deleteProfile() {
  await runTransaction(STORES.CAREER_PROFILE, 'readwrite', (store) =>
    store.delete(CAREER_PROFILE_ID),
  );
}