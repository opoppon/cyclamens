// Stockage des relevés (IndexedDB), conservés 5 ans glissants.
// Un enregistrement par jour : { timestamp, date, temperature, period }.
// temperature vaut null si non relevée ; period indique un jour de règles.
// Les anciens enregistrements n'ont pas de champ period : une température
// null y marquait un jour de règles.
const DB = (() => {
  const DB_NAME = "cyclamens-db";
  const STORE = "readings";
  const RETENTION_MS = 5 * 365 * 24 * 60 * 60 * 1000;

  let dbPromise = null;

  function open() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        const store = db.createObjectStore(STORE, { keyPath: "id", autoIncrement: true });
        store.createIndex("timestamp", "timestamp");
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return dbPromise;
  }

  function isoDate(ts) {
    const d = new Date(ts);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function todayKey() {
    return isoDate(Date.now());
  }

  function noonTimestamp(date) {
    return new Date(`${date}T12:00:00`).getTime();
  }

  function isEmpty(day) {
    return day.temperature === null && !day.period;
  }

  function txDone(tx) {
    return new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  }

  async function pruneOld(db) {
    const tx = db.transaction(STORE, "readwrite");
    const store = tx.objectStore(STORE);
    const range = IDBKeyRange.upperBound(Date.now() - RETENTION_MS);
    store.index("timestamp").openCursor(range).onsuccess = (e) => {
      const cursor = e.target.result;
      if (!cursor) return;
      store.delete(cursor.primaryKey);
      cursor.continue();
    };
    await txDone(tx);
  }

  // Tous les jours connus, triés par date. Plusieurs enregistrements pour un
  // même jour (anciennes versions) sont fusionnés : moyenne des températures.
  async function getDays() {
    const db = await open();
    const records = await new Promise((resolve, reject) => {
      const req = db.transaction(STORE, "readonly").objectStore(STORE).getAll();
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });

    const map = new Map();
    for (const r of records) {
      const bucket = map.get(r.date) || { sum: 0, count: 0, period: false };
      if (r.temperature !== null && r.temperature !== undefined) {
        bucket.sum += r.temperature;
        bucket.count += 1;
      }
      bucket.period = bucket.period || (r.period ?? r.temperature === null);
      map.set(r.date, bucket);
    }
    return [...map.entries()]
      .map(([date, { sum, count, period }]) => ({
        date,
        temperature: count > 0 ? Math.round((sum / count) * 100) / 100 : null,
        period,
      }))
      .sort((a, b) => a.date.localeCompare(b.date));
  }

  async function getDay(date) {
    const days = await getDays();
    return days.find((d) => d.date === date) || { date, temperature: null, period: false };
  }

  // Remplace l'état d'un jour. Un jour sans température ni règles est supprimé.
  async function setDay(date, { temperature, period }) {
    const db = await open();
    const tx = db.transaction(STORE, "readwrite");
    const store = tx.objectStore(STORE);
    let timestamp = null;

    store.openCursor().onsuccess = (e) => {
      const cursor = e.target.result;
      if (cursor) {
        if (cursor.value.date === date) {
          if (timestamp === null || cursor.value.timestamp < timestamp) timestamp = cursor.value.timestamp;
          store.delete(cursor.primaryKey);
        }
        cursor.continue();
        return;
      }
      const day = { temperature: temperature ?? null, period: !!period };
      if (!isEmpty(day)) {
        store.add({ timestamp: timestamp ?? noonTimestamp(date), date, ...day });
      }
    };
    await txDone(tx);
    await pruneOld(db);
  }

  // Fusionne des jours importés avec les données existantes : un jour importé
  // remplace le jour existant de même date.
  async function importDays(imported) {
    const current = await getDays();
    const merged = new Map(current.map((d) => [d.date, d]));
    for (const d of imported) merged.set(d.date, d);

    const db = await open();
    const tx = db.transaction(STORE, "readwrite");
    const store = tx.objectStore(STORE);
    store.clear();
    for (const d of merged.values()) {
      if (isEmpty(d)) continue;
      store.add({ timestamp: noonTimestamp(d.date), date: d.date, temperature: d.temperature, period: d.period });
    }
    await txDone(tx);
    await pruneOld(db);
  }

  return { todayKey, getDays, getDay, setDay, importDays };
})();
