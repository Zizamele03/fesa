export const DB_NAME = 'FesaDB';
export const DB_VERSION = 2;

export const STORES = {
  CAREER_PROFILE: 'careerProfile',
  APPLICATIONS: 'applications',
  SETTINGS: 'settings',
};

let dbPromise = null;

export function isIndexedDbAvailable() {
  return typeof indexedDB !== 'undefined';
}

export function openDatabase() {
  if (!isIndexedDbAvailable()) {
    return Promise.reject(
      new Error('IndexedDB is not supported in this browser.'),
    );
  }

  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      let blocked = false;
      request.onblocked = () => {
        blocked = true;
        dbPromise = null;
        reject(new Error('Local storage upgrade is blocked. Close other Fesa tabs and retry.'));
      };

      request.onupgradeneeded = (event) => {
        const db = event.target.result;

        if (!db.objectStoreNames.contains(STORES.CAREER_PROFILE)) {
          db.createObjectStore(STORES.CAREER_PROFILE, { keyPath: 'id' });
        }

        if (!db.objectStoreNames.contains(STORES.APPLICATIONS)) {
          const applicationsStore = db.createObjectStore(STORES.APPLICATIONS, {
            keyPath: 'id',
          });
          applicationsStore.createIndex('updatedAt', 'updatedAt', {
            unique: false,
          });
        }

        if (!db.objectStoreNames.contains(STORES.SETTINGS)) {
          db.createObjectStore(STORES.SETTINGS, { keyPath: 'id' });
        }
      };

      request.onsuccess = () => {
        const db = request.result;
        if (blocked) { db.close(); return; }
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        db.onclose = () => { dbPromise = null; };
        resolve(db);
      };
      request.onerror = () => {
        if (!blocked) dbPromise = null;
        reject(request.error || new Error('Failed to open FesaDB.'));
      };
    });
  }

  return dbPromise;
}

export function runTransaction(storeName, mode, operation) {
  return openDatabase().then(
    (db) =>
      new Promise((resolve, reject) => {
        const transaction = db.transaction(storeName, mode);
        const store = transaction.objectStore(storeName);
        let result;

        try {
          const request = operation(store);

          if (request) {
            request.onsuccess = () => {
              result = request.result;
            };
          }

          transaction.oncomplete = () => resolve(result);
          transaction.onerror = () =>
            reject(transaction.error || new Error('IndexedDB transaction failed.'));
          transaction.onabort = () =>
            reject(transaction.error || new Error('IndexedDB transaction aborted.'));
        } catch (error) {
          transaction.abort();
          reject(error);
        }
      }),
  );
}

// Keep a read/modify/write in the same IndexedDB transaction so concurrent
// writers cannot accidentally replace another writer's unrelated changes.
export async function mutateRecord(storeName, id, mutate) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    let updated;
    let failure;
    tx.oncomplete = () => resolve(updated);
    tx.onabort = () => reject(failure || tx.error || new Error('Could not save data.'));
    tx.onerror = () => { /* The transaction abort handler reports the error. */ };
    const request = store.get(id);
    request.onsuccess = () => {
      try {
        updated = mutate(request.result);
        store.put(updated);
      } catch (error) {
        failure = error;
        tx.abort();
      }
    };
  });
}

export async function clearLocalData() {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(Object.values(STORES), 'readwrite');
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error || new Error('Could not delete local data.'));
    for (const name of Object.values(STORES)) tx.objectStore(name).clear();
  });
}
