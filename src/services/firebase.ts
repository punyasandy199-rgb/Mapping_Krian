import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getFirestore,
  initializeFirestore,
  collection,
  doc,
  setDoc,
  updateDoc,
  deleteDoc,
  writeBatch,
  onSnapshot,
  getDoc,
  getDocFromServer,
  getDocs,
  query,
  orderBy
} from 'firebase/firestore';
import { getAuth } from 'firebase/auth';
import { PalletRecord, MasterItem } from '../types/warehouse';
import firebaseConfig from '../../firebase-applet-config.json';

// 1. Default Firebase App for Google Sign-In & Workspace Sheets OAuth (from firebase-applet-config.json)
const oauthApp = !getApps().length ? initializeApp(firebaseConfig) : getApp();
export const auth = getAuth(oauthApp);

// 2. Original Warehouse Firestore Database (preserves existing pallet & Surat Jalan records)
const WAREHOUSE_FIREBASE_CONFIG = {
  projectId: 'gen-lang-client-0913601146',
  appId: '1:384813567177:web:b8b5f68bd094b549f6d118',
  apiKey: 'AIzaSyBPGoGQHLz5STAWbNHkg0uVSeejS2L9mfs',
  authDomain: 'gen-lang-client-0913601146.firebaseapp.com',
  firestoreDatabaseId: 'ai-studio-warehousepalletb-09b7e014-c1a5-48ba-b298-09265a692963',
  storageBucket: 'gen-lang-client-0913601146.firebasestorage.app',
  messagingSenderId: '384813567177'
};

const WAREHOUSE_APP_NAME = 'warehouse-data-app';
const warehouseApp =
  getApps().find((a) => a.name === WAREHOUSE_APP_NAME) ||
  initializeApp(WAREHOUSE_FIREBASE_CONFIG, WAREHOUSE_APP_NAME);

export const db = (() => {
  try {
    return initializeFirestore(
      warehouseApp,
      { experimentalAutoDetectLongPolling: true },
      WAREHOUSE_FIREBASE_CONFIG.firestoreDatabaseId
    );
  } catch {
    return getFirestore(
      warehouseApp,
      WAREHOUSE_FIREBASE_CONFIG.firestoreDatabaseId
    );
  }
})();

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write'
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous
    },
    operationType,
    path
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

// -------------------------------------------------------------
// FIRESTORE DAILY WRITE QUOTA GUARD & PENDING LOCAL WRITE QUEUE
// -------------------------------------------------------------
const QUOTA_COOLDOWN_UNTIL_KEY = 'pallettrack_firestore_write_quota_until_v1';
const PENDING_PALLET_WRITES_KEY = 'pallettrack_pending_pallet_writes_v1';
let memoryQuotaCooldownUntil = 0;
let lastQuotaWarnAt = 0;

export function isFirestoreQuotaError(error: unknown): boolean {
  if (!error) return false;
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || '').toLowerCase()
      : '';
  const msg = (error instanceof Error ? error.message : String(error)).toLowerCase();
  return (
    code.includes('resource-exhausted') ||
    msg.includes('resource-exhausted') ||
    msg.includes('quota limit exceeded') ||
    msg.includes('quota exceeded')
  );
}

export function isFirestoreWriteQuotaCoolingDown(): boolean {
  const now = Date.now();
  if (memoryQuotaCooldownUntil > now) return true;
  try {
    const raw = localStorage.getItem(QUOTA_COOLDOWN_UNTIL_KEY);
    if (raw) {
      const until = Number(raw);
      if (Number.isFinite(until) && until > now) {
        memoryQuotaCooldownUntil = until;
        return true;
      }
      localStorage.removeItem(QUOTA_COOLDOWN_UNTIL_KEY);
    }
  } catch {}
  return false;
}

export function markFirestoreWriteQuotaExhausted(cooldownMs = 10 * 60 * 1000): void {
  const until = Date.now() + cooldownMs;
  memoryQuotaCooldownUntil = until;
  try {
    localStorage.setItem(QUOTA_COOLDOWN_UNTIL_KEY, String(until));
  } catch {}
  if (Date.now() - lastQuotaWarnAt > 60_000) {
    lastQuotaWarnAt = Date.now();
    console.warn(
      'Kuota tulis harian Firestore sementara penuh — perubahan disimpan lokal & akan disinkronkan ulang otomatis.'
    );
  }
}

export function getPendingPalletWritesMap(): Record<string, PalletRecord> {
  try {
    const raw = localStorage.getItem(PENDING_PALLET_WRITES_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, PalletRecord>;
    }
  } catch {}
  return {};
}

export function queuePendingPalletWrites(records: PalletRecord[]): void {
  if (!records || records.length === 0) return;
  try {
    const map = getPendingPalletWritesMap();
    records.forEach((rec) => {
      if (rec && rec.id) {
        map[rec.id] = rec;
      }
    });
    localStorage.setItem(PENDING_PALLET_WRITES_KEY, JSON.stringify(map));
  } catch {}
}

export function removePendingPalletWrites(ids: string[]): void {
  if (!ids || ids.length === 0) return;
  try {
    const map = getPendingPalletWritesMap();
    let changed = false;
    ids.forEach((id) => {
      if (id in map) {
        delete map[id];
        changed = true;
      }
    });
    if (changed) {
      if (Object.keys(map).length === 0) {
        localStorage.removeItem(PENDING_PALLET_WRITES_KEY);
      } else {
        localStorage.setItem(PENDING_PALLET_WRITES_KEY, JSON.stringify(map));
      }
    }
  } catch {}
}

export function mergePendingPalletWrites(cloudRecords: PalletRecord[]): PalletRecord[] {
  const pendingMap = getPendingPalletWritesMap();
  const pendingEntries = Object.values(pendingMap);
  if (pendingEntries.length === 0) return cloudRecords;

  const byId = new Map<string, PalletRecord>();
  cloudRecords.forEach((r) => {
    if (r && r.id) byId.set(r.id, r);
  });

  const toClear: string[] = [];
  pendingEntries.forEach((localRec) => {
    const cloudRec = byId.get(localRec.id);
    if (!cloudRec) {
      byId.set(localRec.id, localRec);
      return;
    }
    const localTs = new Date(localRec.updatedAt || localRec.submittedAt || 0).getTime();
    const cloudTs = new Date(cloudRec.updatedAt || cloudRec.submittedAt || 0).getTime();
    if (localTs > cloudTs) {
      byId.set(localRec.id, localRec);
    } else {
      toClear.push(localRec.id);
    }
  });

  if (toClear.length > 0) {
    removePendingPalletWrites(toClear);
  }

  return Array.from(byId.values()).sort(
    (a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime()
  );
}

async function runGuardedWrite(
  operationType: OperationType,
  path: string,
  fn: () => Promise<void>,
  onQuotaSkipped?: () => void
): Promise<boolean> {
  if (isFirestoreWriteQuotaCoolingDown()) {
    onQuotaSkipped?.();
    return false;
  }
  try {
    await fn();
    return true;
  } catch (error) {
    if (isFirestoreQuotaError(error)) {
      markFirestoreWriteQuotaExhausted();
      onQuotaSkipped?.();
      return false;
    }
    handleFirestoreError(error, operationType, path);
  }
}

export async function flushPendingPalletWrites(): Promise<number> {
  if (isFirestoreWriteQuotaCoolingDown()) return 0;
  const pendingList = Object.values(getPendingPalletWritesMap());
  if (pendingList.length === 0) return 0;
  let flushed = 0;
  const CHUNK_SIZE = 400;
  for (let i = 0; i < pendingList.length; i += CHUNK_SIZE) {
    const slice = pendingList.slice(i, i + CHUNK_SIZE);
    const ok = await runGuardedWrite(OperationType.WRITE, PALLET_COLLECTION, async () => {
      const batch = writeBatch(db);
      slice.forEach((record) => {
        const safeDocId = String(record.id || '').trim().replace(/\//g, '-').slice(0, 128);
        if (!safeDocId) return;
        const normalizedRecord: PalletRecord = {
          ...record,
          id: safeDocId,
          barcodeNumber: String(record.barcodeNumber || record.nomorPallet || safeDocId),
          namaBarang: String(record.namaBarang || '-'),
          qtyPallet: Number.isFinite(Number(record.qtyPallet)) ? Number(record.qtyPallet) : 0,
          lokasiBin: String(record.lokasiBin || 'BELUM PLOT')
        };
        batch.set(doc(db, PALLET_COLLECTION, safeDocId), sanitizeForFirestore(normalizedRecord));
      });
      await batch.commit();
    });
    if (!ok) break;
    removePendingPalletWrites(slice.map((r) => r.id));
    flushed += slice.length;
  }
  return flushed;
}

/**
 * Recursively remove properties with `undefined` values before sending to Firestore.
 * Firestore throws "Unsupported field value: undefined" if any field is undefined.
 */
function sanitizeForFirestore<T>(value: T): T {
  if (Array.isArray(value)) {
    return value
      .filter((item) => item !== undefined)
      .map((item) => sanitizeForFirestore(item)) as unknown as T;
  }
  if (value !== null && typeof value === 'object') {
    const result: Record<string, unknown> = {};
    Object.entries(value as Record<string, unknown>).forEach(([k, v]) => {
      if (v !== undefined) {
        result[k] = sanitizeForFirestore(v);
      }
    });
    return result as T;
  }
  return value;
}

/**
 * Validate Connection to Firestore on boot
 */
export async function testConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.warn('Firestore is running in offline mode or network is unreachable');
    }
    return false;
  }
}

// Test connection on module load
testConnection().catch(() => {});

const PALLET_COLLECTION = 'pallet_records';
const MASTER_COLLECTION = 'master_items';

/**
 * Real-time subscription to Pallet Records across all warehouse devices
 */
export function subscribeToPalletRecords(
  onUpdate: (records: PalletRecord[]) => void,
  onError?: (err: Error) => void
): () => void {
  const q = query(collection(db, PALLET_COLLECTION));
  
  const unsubscribe = onSnapshot(
    q,
    (snapshot) => {
      const records: PalletRecord[] = [];
      snapshot.forEach((docSnap) => {
        const data = docSnap.data() as PalletRecord;
        if (data && data.id) {
          records.push(data);
        }
      });
      // Sort newest first
      records.sort(
        (a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime()
      );
      onUpdate(records);
    },
    (error) => {
      console.error('Snapshot error for pallet_records:', error);
      if (onError) onError(error);
    }
  );

  return unsubscribe;
}

/**
 * Save a batch of pallet records to Firestore
 */
export async function savePalletRecordsBatch(records: PalletRecord[]): Promise<void> {
  if (records.length === 0) return;
  queuePendingPalletWrites(records);
  const ok = await runGuardedWrite(
    OperationType.WRITE,
    PALLET_COLLECTION,
    async () => {
      const CHUNK_SIZE = 400;
      for (let i = 0; i < records.length; i += CHUNK_SIZE) {
        const slice = records.slice(i, i + CHUNK_SIZE);
        const batch = writeBatch(db);
        slice.forEach((record) => {
          const ref = doc(db, PALLET_COLLECTION, record.id);
          batch.set(ref, sanitizeForFirestore(record));
        });
        await batch.commit();
      }
    }
  );
  if (ok) {
    removePendingPalletWrites(records.map((r) => r.id));
  }
}

/**
 * Update an existing pallet record in Firestore
 */
export async function updatePalletRecord(record: PalletRecord): Promise<void> {
  const safeDocId = String(record.id || '').trim().replace(/\//g, '-').slice(0, 128);
  if (!safeDocId) return;
  const normalizedRecord: PalletRecord = {
    ...record,
    id: safeDocId,
    barcodeNumber: String(record.barcodeNumber || record.nomorPallet || safeDocId),
    namaBarang: String(record.namaBarang || '-'),
    qtyPallet: Number.isFinite(Number(record.qtyPallet)) ? Number(record.qtyPallet) : 0,
    lokasiBin: String(record.lokasiBin || 'BELUM PLOT')
  };
  queuePendingPalletWrites([normalizedRecord]);
  const ok = await runGuardedWrite(
    OperationType.UPDATE,
    `${PALLET_COLLECTION}/${safeDocId}`,
    async () => {
      const ref = doc(db, PALLET_COLLECTION, safeDocId);
      await setDoc(ref, sanitizeForFirestore(normalizedRecord));
    }
  );
  if (ok) {
    removePendingPalletWrites([safeDocId]);
  }
}

/**
 * Batch-update physical binOrder values for reordered pallets inside a Bin
 */
export async function updatePalletsBinOrder(
  updates: { id: string; binOrder: number }[]
): Promise<void> {
  if (!updates || updates.length === 0) return;
  await runGuardedWrite(OperationType.WRITE, PALLET_COLLECTION, async () => {
    const batch = writeBatch(db);
    const nowIso = new Date().toISOString();
    updates.forEach(({ id, binOrder }) => {
      const ref = doc(db, PALLET_COLLECTION, id);
      batch.update(ref, {
        binOrder,
        updatedAt: nowIso,
        lastUpdateAction: 'Urutan Rak Bin'
      });
    });
    await batch.commit();
  });
}

/**
 * Delete a single pallet record from Firestore
 */
export async function deletePalletRecord(recordId: string): Promise<void> {
  removePendingPalletWrites([recordId]);
  await runGuardedWrite(
    OperationType.DELETE,
    `${PALLET_COLLECTION}/${recordId}`,
    async () => {
      await deleteDoc(doc(db, PALLET_COLLECTION, recordId));
    }
  );
}

/**
 * Process outbound pallets (Pengambilan Produk)
 * Sets status: 'OUT', tujuanPengambilan, tanggalPengambilan
 */
export async function updatePalletsOutbound(
  palletIds: string[],
  tujuan: string,
  petugas?: string
): Promise<void> {
  if (palletIds.length === 0) return;
  await runGuardedWrite(OperationType.WRITE, PALLET_COLLECTION, async () => {
    const batch = writeBatch(db);
    const nowIso = new Date().toISOString();
    palletIds.forEach((id) => {
      const ref = doc(db, PALLET_COLLECTION, id);
      batch.update(ref, {
        status: 'OUT',
        tujuanPengambilan: tujuan,
        tanggalPengambilan: nowIso,
        petugasPengambilan: petugas || 'Petugas Lapangan',
        updatedAt: nowIso,
        lastUpdateAction: `Outbound (${tujuan})`
      });
    });
    await batch.commit();
  });
}

/**
 * Restore taken pallets back into Bin (Batalkan Outbound)
 */
export async function restorePalletsToBin(palletIds: string[]): Promise<void> {
  if (palletIds.length === 0) return;
  await runGuardedWrite(OperationType.WRITE, PALLET_COLLECTION, async () => {
    const batch = writeBatch(db);
    const nowIso = new Date().toISOString();
    palletIds.forEach((id) => {
      const ref = doc(db, PALLET_COLLECTION, id);
      batch.update(ref, {
        status: 'IN',
        tujuanPengambilan: null,
        tanggalPengambilan: null,
        petugasPengambilan: null,
        updatedAt: nowIso,
        lastUpdateAction: 'Kembalikan ke Bin'
      });
    });
    await batch.commit();
  });
}

/**
 * Clear all pallet records from Firestore
 */
export async function clearAllPalletRecords(): Promise<void> {
  try {
    localStorage.removeItem(PENDING_PALLET_WRITES_KEY);
  } catch {}
  await runGuardedWrite(OperationType.WRITE, PALLET_COLLECTION, async () => {
    const snapshot = await getDocs(collection(db, PALLET_COLLECTION));
    const docs = snapshot.docs;
    const CHUNK_SIZE = 400;
    for (let i = 0; i < docs.length; i += CHUNK_SIZE) {
      const slice = docs.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      slice.forEach((docSnap) => {
        batch.delete(docSnap.ref);
      });
      await batch.commit();
    }
  });
}

/**
 * Real-time subscription to Master Items
 */
export function subscribeToMasterItems(
  onUpdate: (items: MasterItem[]) => void
): () => void {
  const q = query(collection(db, MASTER_COLLECTION));

  const unsubscribe = onSnapshot(
    q,
    (snapshot) => {
      const items: MasterItem[] = [];
      snapshot.forEach((docSnap) => {
        const raw = docSnap.data() as MasterItem;
        if (raw) {
          items.push({ ...raw, id: raw.id || docSnap.id });
        }
      });
      onUpdate(items);
    },
    (error) => {
      console.error('Snapshot error for master_items:', error);
    }
  );

  return unsubscribe;
}

/**
 * Save/update a master item in Firestore
 */
export async function saveMasterItem(item: MasterItem): Promise<void> {
  await runGuardedWrite(OperationType.WRITE, `${MASTER_COLLECTION}/${item.id}`, async () => {
    await setDoc(doc(db, MASTER_COLLECTION, item.id), sanitizeForFirestore(item));
  });
}

/**
 * Save multiple master items in Firestore (batch seed)
 */
export async function seedMasterItems(items: MasterItem[]): Promise<void> {
  if (items.length === 0) return;
  await runGuardedWrite(OperationType.WRITE, MASTER_COLLECTION, async () => {
    const batch = writeBatch(db);
    items.forEach((item) => {
      batch.set(doc(db, MASTER_COLLECTION, item.id), sanitizeForFirestore(item));
    });
    await batch.commit();
  });
}

/**
 * Delete a master item from Firestore
 */
export async function deleteMasterItem(itemId: string): Promise<void> {
  await runGuardedWrite(OperationType.DELETE, `${MASTER_COLLECTION}/${itemId}`, async () => {
    await deleteDoc(doc(db, MASTER_COLLECTION, itemId));
  });
}

const ROUTES_COLLECTION = 'master_routes';
const VENDORS_COLLECTION = 'master_vendors';
const SURAT_JALAN_COLLECTION = 'surat_jalan_records';

/**
 * Real-time subscription to Master Routes
 */
export function subscribeToMasterRoutes(
  onUpdate: (routes: import('../types/warehouse').MasterRoute[]) => void
): () => void {
  const q = query(collection(db, ROUTES_COLLECTION));

  const unsubscribe = onSnapshot(
    q,
    (snapshot) => {
      const routes: import('../types/warehouse').MasterRoute[] = [];
      snapshot.forEach((docSnap) => {
        const raw = docSnap.data() as import('../types/warehouse').MasterRoute;
        if (raw) {
          routes.push({ ...raw, id: raw.id || docSnap.id });
        }
      });
      onUpdate(routes);
    },
    (error) => {
      console.error('Snapshot error for master_routes:', error);
    }
  );

  return unsubscribe;
}

export async function saveMasterRoute(route: import('../types/warehouse').MasterRoute): Promise<void> {
  await runGuardedWrite(OperationType.WRITE, `${ROUTES_COLLECTION}/${route.id}`, async () => {
    await setDoc(doc(db, ROUTES_COLLECTION, route.id), sanitizeForFirestore(route));
  });
}

export async function seedMasterRoutes(routes: import('../types/warehouse').MasterRoute[]): Promise<void> {
  if (routes.length === 0) return;
  await runGuardedWrite(OperationType.WRITE, ROUTES_COLLECTION, async () => {
    const batch = writeBatch(db);
    routes.forEach((route) => {
      batch.set(doc(db, ROUTES_COLLECTION, route.id), sanitizeForFirestore(route));
    });
    await batch.commit();
  });
}

export async function deleteMasterRoute(routeId: string): Promise<void> {
  await runGuardedWrite(OperationType.DELETE, `${ROUTES_COLLECTION}/${routeId}`, async () => {
    await deleteDoc(doc(db, ROUTES_COLLECTION, routeId));
  });
}

/**
 * Real-time subscription to Master Vendors
 */
export function subscribeToMasterVendors(
  onUpdate: (vendors: import('../types/warehouse').MasterVendor[]) => void
): () => void {
  const q = query(collection(db, VENDORS_COLLECTION));

  const unsubscribe = onSnapshot(
    q,
    (snapshot) => {
      const vendors: import('../types/warehouse').MasterVendor[] = [];
      snapshot.forEach((docSnap) => {
        const raw = docSnap.data() as import('../types/warehouse').MasterVendor;
        if (raw) {
          vendors.push({ ...raw, id: raw.id || docSnap.id });
        }
      });
      onUpdate(vendors);
    },
    (error) => {
      console.error('Snapshot error for master_vendors:', error);
    }
  );

  return unsubscribe;
}

export async function saveMasterVendor(vendor: import('../types/warehouse').MasterVendor): Promise<void> {
  await runGuardedWrite(OperationType.WRITE, `${VENDORS_COLLECTION}/${vendor.id}`, async () => {
    await setDoc(doc(db, VENDORS_COLLECTION, vendor.id), sanitizeForFirestore(vendor));
  });
}

export async function seedMasterVendors(vendors: import('../types/warehouse').MasterVendor[]): Promise<void> {
  if (vendors.length === 0) return;
  await runGuardedWrite(OperationType.WRITE, VENDORS_COLLECTION, async () => {
    const batch = writeBatch(db);
    vendors.forEach((vendor) => {
      batch.set(doc(db, VENDORS_COLLECTION, vendor.id), sanitizeForFirestore(vendor));
    });
    await batch.commit();
  });
}

export async function deleteMasterVendor(vendorId: string): Promise<void> {
  await runGuardedWrite(OperationType.DELETE, `${VENDORS_COLLECTION}/${vendorId}`, async () => {
    await deleteDoc(doc(db, VENDORS_COLLECTION, vendorId));
  });
}

/**
 * Real-time subscription to Surat Jalan Records
 */
export function subscribeToSuratJalanRecords(
  onUpdate: (records: import('../types/warehouse').SuratJalanRecord[]) => void
): () => void {
  const q = query(collection(db, SURAT_JALAN_COLLECTION));

  const unsubscribe = onSnapshot(
    q,
    (snapshot) => {
      const records: import('../types/warehouse').SuratJalanRecord[] = [];
      snapshot.forEach((docSnap) => {
        const data = docSnap.data() as import('../types/warehouse').SuratJalanRecord;
        if (data && data.id) {
          records.push(data);
        }
      });
      records.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      onUpdate(records);
    },
    (error) => {
      console.error('Snapshot error for surat_jalan_records:', error);
    }
  );

  return unsubscribe;
}

export async function saveSuratJalanRecord(
  record: import('../types/warehouse').SuratJalanRecord
): Promise<void> {
  await runGuardedWrite(
    OperationType.WRITE,
    `${SURAT_JALAN_COLLECTION}/${record.id}`,
    async () => {
      const suratRef = doc(db, SURAT_JALAN_COLLECTION, record.id);
      await setDoc(suratRef, sanitizeForFirestore(record));

      if (record.palletIds && record.palletIds.length > 0) {
        await Promise.all(
          record.palletIds.map((pid) =>
            updateDoc(doc(db, PALLET_COLLECTION, pid), {
              suratJalanId: record.id,
              noSuratJalan: record.noSuratJalan
            }).catch(() => undefined)
          )
        );
      }
    }
  );
}

export async function updateSuratJalanRecord(
  record: import('../types/warehouse').SuratJalanRecord
): Promise<void> {
  await runGuardedWrite(
    OperationType.WRITE,
    `${SURAT_JALAN_COLLECTION}/${record.id}`,
    async () => {
      const suratRef = doc(db, SURAT_JALAN_COLLECTION, record.id);
      await setDoc(suratRef, sanitizeForFirestore(record));

      if (record.palletIds && record.palletIds.length > 0) {
        await Promise.all(
          record.palletIds.map((pid) =>
            updateDoc(doc(db, PALLET_COLLECTION, pid), {
              suratJalanId: record.id,
              noSuratJalan: record.noSuratJalan
            }).catch(() => undefined)
          )
        );
      }
    }
  );
}

export async function deleteSuratJalanRecord(suratId: string): Promise<void> {
  await runGuardedWrite(
    OperationType.DELETE,
    `${SURAT_JALAN_COLLECTION}/${suratId}`,
    async () => {
      await deleteDoc(doc(db, SURAT_JALAN_COLLECTION, suratId));
    }
  );
}

// -------------------------------------------------------------
// MASTER ROUTE TARIFFS (TUJUAN & TARIF)
// -------------------------------------------------------------
const TARIFFS_COLLECTION = 'master_route_tariffs';

export function subscribeToMasterTariffs(
  onUpdate: (tariffs: import('../types/warehouse').MasterRouteTariff[]) => void
): () => void {
  const q = query(collection(db, TARIFFS_COLLECTION));
  const unsubscribe = onSnapshot(
    q,
    (snapshot) => {
      const items: import('../types/warehouse').MasterRouteTariff[] = [];
      snapshot.forEach((docSnap) => {
        const raw = docSnap.data() as import('../types/warehouse').MasterRouteTariff;
        if (raw) {
          items.push({ ...raw, id: raw.id || docSnap.id });
        }
      });
      onUpdate(items);
    },
    (error) => {
      console.error('Snapshot error for master_route_tariffs:', error);
    }
  );
  return unsubscribe;
}

export async function saveMasterTariff(
  tariff: import('../types/warehouse').MasterRouteTariff
): Promise<void> {
  await runGuardedWrite(OperationType.WRITE, `${TARIFFS_COLLECTION}/${tariff.id}`, async () => {
    await setDoc(doc(db, TARIFFS_COLLECTION, tariff.id), sanitizeForFirestore(tariff));
  });
}

export async function seedMasterTariffs(
  tariffs: import('../types/warehouse').MasterRouteTariff[]
): Promise<void> {
  if (tariffs.length === 0) return;
  await runGuardedWrite(OperationType.WRITE, TARIFFS_COLLECTION, async () => {
    const batch = writeBatch(db);
    tariffs.forEach((t) => {
      batch.set(doc(db, TARIFFS_COLLECTION, t.id), sanitizeForFirestore(t));
    });
    await batch.commit();
  });
}

export async function deleteMasterTariff(tariffId: string): Promise<void> {
  await runGuardedWrite(OperationType.DELETE, `${TARIFFS_COLLECTION}/${tariffId}`, async () => {
    await deleteDoc(doc(db, TARIFFS_COLLECTION, tariffId));
  });
}

// -------------------------------------------------------------
// MASTER BLACKLIST
// -------------------------------------------------------------
const BLACKLIST_COLLECTION = 'master_blacklist';

export function subscribeToBlacklist(
  onUpdate: (records: import('../types/warehouse').BlacklistRecord[]) => void
): () => void {
  const q = query(collection(db, BLACKLIST_COLLECTION));
  const unsubscribe = onSnapshot(
    q,
    (snapshot) => {
      const items: import('../types/warehouse').BlacklistRecord[] = [];
      snapshot.forEach((docSnap) => {
        const data = docSnap.data() as import('../types/warehouse').BlacklistRecord;
        if (data) {
          items.push({ ...data, id: data.id || docSnap.id });
        }
      });
      onUpdate(items);
    },
    (error) => {
      console.error('Snapshot error for master_blacklist:', error);
    }
  );
  return unsubscribe;
}

export async function saveBlacklistRecord(
  record: import('../types/warehouse').BlacklistRecord
): Promise<void> {
  await runGuardedWrite(OperationType.WRITE, `${BLACKLIST_COLLECTION}/${record.id}`, async () => {
    await setDoc(doc(db, BLACKLIST_COLLECTION, record.id), sanitizeForFirestore(record));
  });
}

export async function seedBlacklistRecords(
  records: import('../types/warehouse').BlacklistRecord[]
): Promise<void> {
  if (records.length === 0) return;
  await runGuardedWrite(OperationType.WRITE, BLACKLIST_COLLECTION, async () => {
    const batch = writeBatch(db);
    records.forEach((r) => {
      batch.set(doc(db, BLACKLIST_COLLECTION, r.id), sanitizeForFirestore(r));
    });
    await batch.commit();
  });
}

export async function deleteBlacklistRecord(recordId: string): Promise<void> {
  await runGuardedWrite(OperationType.DELETE, `${BLACKLIST_COLLECTION}/${recordId}`, async () => {
    await deleteDoc(doc(db, BLACKLIST_COLLECTION, recordId));
  });
}

// -------------------------------------------------------------
// WAREHOUSE USERS (USER MANAGEMENT)
// -------------------------------------------------------------
const USERS_COLLECTION = 'warehouse_users';

export function subscribeToWarehouseUsers(
  onUpdate: (users: import('../types/warehouse').WarehouseUser[]) => void
): () => void {
  const q = query(collection(db, USERS_COLLECTION));
  const unsubscribe = onSnapshot(
    q,
    (snapshot) => {
      const items: import('../types/warehouse').WarehouseUser[] = [];
      snapshot.forEach((docSnap) => {
        const data = docSnap.data() as import('../types/warehouse').WarehouseUser;
        if (data) {
          items.push({ ...data, id: data.id || docSnap.id });
        }
      });
      onUpdate(items);
    },
    (error) => {
      console.error('Snapshot error for warehouse_users:', error);
    }
  );
  return unsubscribe;
}

export async function saveWarehouseUser(
  user: import('../types/warehouse').WarehouseUser
): Promise<void> {
  await runGuardedWrite(OperationType.WRITE, `${USERS_COLLECTION}/${user.id}`, async () => {
    await setDoc(doc(db, USERS_COLLECTION, user.id), sanitizeForFirestore(user));
  });
}

export async function seedWarehouseUsers(
  users: import('../types/warehouse').WarehouseUser[]
): Promise<void> {
  if (users.length === 0) return;
  await runGuardedWrite(OperationType.WRITE, USERS_COLLECTION, async () => {
    const batch = writeBatch(db);
    users.forEach((u) => {
      batch.set(doc(db, USERS_COLLECTION, u.id), sanitizeForFirestore(u));
    });
    await batch.commit();
  });
}

export async function deleteWarehouseUser(userId: string): Promise<void> {
  await runGuardedWrite(OperationType.DELETE, `${USERS_COLLECTION}/${userId}`, async () => {
    await deleteDoc(doc(db, USERS_COLLECTION, userId));
  });
}

// -------------------------------------------------------------
// MASTER WAREHOUSES (GUDANG & SUB-LOCATION)
// -------------------------------------------------------------
const WAREHOUSES_COLLECTION = 'master_warehouses';

export function subscribeToMasterWarehouses(
  onUpdate: (warehouses: import('../types/warehouse').MasterWarehouse[]) => void
): () => void {
  const q = query(collection(db, WAREHOUSES_COLLECTION));
  const unsubscribe = onSnapshot(
    q,
    (snapshot) => {
      const items: import('../types/warehouse').MasterWarehouse[] = [];
      snapshot.forEach((docSnap) => {
        const raw = docSnap.data() as import('../types/warehouse').MasterWarehouse;
        if (raw) {
          items.push({ ...raw, id: raw.id || docSnap.id });
        }
      });
      onUpdate(items);
    },
    (error) => {
      console.error('Snapshot error for master_warehouses:', error);
    }
  );
  return unsubscribe;
}

export async function saveMasterWarehouse(
  warehouse: import('../types/warehouse').MasterWarehouse
): Promise<void> {
  await runGuardedWrite(
    OperationType.WRITE,
    `${WAREHOUSES_COLLECTION}/${warehouse.id}`,
    async () => {
      await setDoc(doc(db, WAREHOUSES_COLLECTION, warehouse.id), sanitizeForFirestore(warehouse));
    }
  );
}

export async function deleteMasterWarehouse(warehouseId: string): Promise<void> {
  await runGuardedWrite(
    OperationType.DELETE,
    `${WAREHOUSES_COLLECTION}/${warehouseId}`,
    async () => {
      await deleteDoc(doc(db, WAREHOUSES_COLLECTION, warehouseId));
    }
  );
}

// -------------------------------------------------------------
// MASTER REGISTRY METADATA (SHARED DELETIONS & TOUCHED FLAGS ACROSS DEVICES)
// -------------------------------------------------------------
const APP_SETTINGS_COLLECTION = 'test';
const MASTER_META_DOC_ID = 'master_registry_meta_v1';

export type MasterCollectionKey =
  | 'items'
  | 'routes'
  | 'vendors'
  | 'tariffs'
  | 'warehouses'
  | 'blacklist'
  | 'users';

export interface MasterRegistryMeta {
  deletedIds: Partial<Record<MasterCollectionKey, string[]>>;
  touched: Partial<Record<MasterCollectionKey, boolean>>;
  updatedAt: string;
}

export function subscribeToMasterRegistryMeta(
  onUpdate: (meta: MasterRegistryMeta | null) => void
): () => void {
  const ref = doc(db, APP_SETTINGS_COLLECTION, MASTER_META_DOC_ID);
  const unsubscribe = onSnapshot(
    ref,
    (docSnap) => {
      if (docSnap.exists()) {
        onUpdate(docSnap.data() as MasterRegistryMeta);
      } else {
        onUpdate(null);
      }
    },
    (error) => {
      console.error('Snapshot error for master_registry_meta:', error);
    }
  );
  return unsubscribe;
}

export async function saveMasterRegistryMeta(meta: MasterRegistryMeta): Promise<void> {
  if (isFirestoreWriteQuotaCoolingDown()) return;
  try {
    const ref = doc(db, APP_SETTINGS_COLLECTION, MASTER_META_DOC_ID);
    await setDoc(ref, sanitizeForFirestore(meta));
  } catch (error) {
    if (isFirestoreQuotaError(error)) {
      markFirestoreWriteQuotaExhausted();
      return;
    }
    console.error('Failed to save master registry meta:', error);
  }
}

// -------------------------------------------------------------
// GOOGLE SHEETS BRIDGE SETTINGS (SHARED ACROSS ALL DEVICES)
// -------------------------------------------------------------
const SHEETS_BRIDGE_DOC_ID = 'google_sheets_bridge';

export type SheetsSyncMode = 'apps_script' | 'oauth';

export interface SheetsBridgeConfig {
  syncMode: SheetsSyncMode;
  appsScriptUrl: string;
  appsScriptSecret: string;
  spreadsheetUrl: string;
  palletTabTitle: string;
  includeSuratJalanTab: boolean;
  includeManualSjTab?: boolean;
  manualSjSpreadsheetUrl?: string;
  includeRekapTab: boolean;
  lockSheetReadOnly?: boolean;
  autoSync24x7Enabled: boolean;
  lastSyncedAt?: string;
  lastSyncedSummary?: string;
  updatedAt: string;
}

export function subscribeToSheetsBridgeConfig(
  onUpdate: (config: SheetsBridgeConfig | null) => void
): () => void {
  const ref = doc(db, APP_SETTINGS_COLLECTION, SHEETS_BRIDGE_DOC_ID);
  const unsubscribe = onSnapshot(
    ref,
    (docSnap) => {
      if (docSnap.exists()) {
        onUpdate(docSnap.data() as SheetsBridgeConfig);
      } else {
        onUpdate(null);
      }
    },
    (error) => {
      console.error('Snapshot error for google_sheets_bridge:', error);
    }
  );
  return unsubscribe;
}

export async function saveSheetsBridgeConfig(config: SheetsBridgeConfig): Promise<void> {
  await runGuardedWrite(
    OperationType.WRITE,
    `${APP_SETTINGS_COLLECTION}/${SHEETS_BRIDGE_DOC_ID}`,
    async () => {
      const ref = doc(db, APP_SETTINGS_COLLECTION, SHEETS_BRIDGE_DOC_ID);
      await setDoc(ref, sanitizeForFirestore(config));
    }
  );
}

// -------------------------------------------------------------
// MONITORING PERMINTAAN PO PRODUK INSTANT COFFEE SJA 3
// -------------------------------------------------------------
const PO_REQUESTS_DOC_ID = 'po_requests_sja3_v1';

export function subscribeToPoRequests(
  onUpdate: (requests: import('../types/warehouse').PoRequestRecord[]) => void
): () => void {
  const ref = doc(db, APP_SETTINGS_COLLECTION, PO_REQUESTS_DOC_ID);
  const unsubscribe = onSnapshot(
    ref,
    (docSnap) => {
      if (docSnap.exists()) {
        const data = docSnap.data() as {
          requests?: import('../types/warehouse').PoRequestRecord[];
        };
        onUpdate(Array.isArray(data?.requests) ? data.requests : []);
      } else {
        onUpdate([]);
      }
    },
    (error) => {
      console.error('Snapshot error for po_requests_sja3_v1:', error);
    }
  );
  return unsubscribe;
}

export async function savePoRequestsList(
  requests: import('../types/warehouse').PoRequestRecord[]
): Promise<void> {
  await runGuardedWrite(
    OperationType.WRITE,
    `${APP_SETTINGS_COLLECTION}/${PO_REQUESTS_DOC_ID}`,
    async () => {
      const ref = doc(db, APP_SETTINGS_COLLECTION, PO_REQUESTS_DOC_ID);
      await setDoc(
        ref,
        sanitizeForFirestore({
          requests,
          updatedAt: new Date().toISOString()
        })
      );
    }
  );
}

// -------------------------------------------------------------
// PORTAL ACCESS CREDENTIALS (HASHED PASSWORD SYNC ACROSS DEVICES)
// -------------------------------------------------------------
const PORTAL_ACCESS_DOC_ID = 'portal_access_config_v1';

export function subscribeToPortalAccessConfig(
  onUpdate: (config: import('../utils/portalAccess').PortalAccessConfig | null) => void
): () => void {
  const ref = doc(db, APP_SETTINGS_COLLECTION, PORTAL_ACCESS_DOC_ID);
  const unsubscribe = onSnapshot(
    ref,
    (docSnap) => {
      if (docSnap.exists()) {
        onUpdate(docSnap.data() as import('../utils/portalAccess').PortalAccessConfig);
      } else {
        onUpdate(null);
      }
    },
    (error) => {
      console.error('Snapshot error for portal_access_config_v1:', error);
    }
  );
  return unsubscribe;
}

export async function savePortalAccessConfig(
  config: import('../utils/portalAccess').PortalAccessConfig
): Promise<void> {
  await runGuardedWrite(
    OperationType.WRITE,
    `${APP_SETTINGS_COLLECTION}/${PORTAL_ACCESS_DOC_ID}`,
    async () => {
      const ref = doc(db, APP_SETTINGS_COLLECTION, PORTAL_ACCESS_DOC_ID);
      await setDoc(ref, sanitizeForFirestore(config));
    }
  );
}

// -------------------------------------------------------------
// HIDDEN PALLET RECOVERY SNAPSHOTS (ROLLING AUTO-SNAPSHOTS IN CLOUD)
// -------------------------------------------------------------
const PALLET_RECOVERY_INDEX_DOC_ID = 'pallet_recovery_index_v1';
const MAX_CLOUD_RECOVERY_SNAPSHOTS = 6;
const RECOVERY_CHUNK_RECORDS = 300;

export interface PalletRecoverySnapshotMeta {
  id: string;
  savedAt: string;
  reason: string;
  recordCount: number;
  chunkCount: number;
  source: 'cloud' | 'local';
  signature?: string;
}

export interface PalletRecoverySnapshot extends PalletRecoverySnapshotMeta {
  records?: PalletRecord[];
}

function getRecoveryChunkDocId(snapshotId: string, chunkIndex: number): string {
  return `pallet_recovery_snap_${snapshotId}_c${chunkIndex}`;
}

export async function savePalletRecoverySnapshotCloud(
  records: PalletRecord[],
  reason: string,
  signature?: string
): Promise<PalletRecoverySnapshotMeta | null> {
  if (!Array.isArray(records) || records.length === 0) return null;
  if (isFirestoreWriteQuotaCoolingDown()) return null;
  try {
    const cleanRecords = records.filter(
      (r) => r && r.id && !String(r.id).startsWith('demo-')
    );
    if (cleanRecords.length === 0) return null;

    const indexRef = doc(db, APP_SETTINGS_COLLECTION, PALLET_RECOVERY_INDEX_DOC_ID);
    let existingList: PalletRecoverySnapshotMeta[] = [];
    try {
      const indexSnap = await getDoc(indexRef);
      if (indexSnap.exists()) {
        const data = indexSnap.data() as { snapshots?: PalletRecoverySnapshotMeta[] };
        if (Array.isArray(data?.snapshots)) {
          existingList = data.snapshots;
        }
      }
    } catch {
      // Do not overwrite cloud recovery index blindly when read fails
      return null;
    }

    const latestExisting = existingList[0];
    if (
      latestExisting &&
      reason === 'Simpan Terakhir' &&
      ((signature && latestExisting.signature === signature) ||
        (!latestExisting.signature &&
          latestExisting.reason === reason &&
          latestExisting.recordCount === cleanRecords.length))
    ) {
      return latestExisting;
    }

    const snapshotId = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const savedAt = new Date().toISOString();
    const chunkCount = Math.ceil(cleanRecords.length / RECOVERY_CHUNK_RECORDS);

    for (let i = 0; i < chunkCount; i++) {
      const slice = cleanRecords.slice(
        i * RECOVERY_CHUNK_RECORDS,
        (i + 1) * RECOVERY_CHUNK_RECORDS
      );
      const chunkRef = doc(
        db,
        APP_SETTINGS_COLLECTION,
        getRecoveryChunkDocId(snapshotId, i)
      );
      await setDoc(
        chunkRef,
        sanitizeForFirestore({
          snapshotId,
          chunkIndex: i,
          savedAt,
          records: slice
        })
      );
    }

    const newMeta: PalletRecoverySnapshotMeta = {
      id: snapshotId,
      savedAt,
      reason,
      recordCount: cleanRecords.length,
      chunkCount,
      source: 'cloud',
      signature
    };

    const nextList = [newMeta, ...existingList.filter((s) => s.id !== snapshotId)];
    const kept = nextList.slice(0, MAX_CLOUD_RECOVERY_SNAPSHOTS);
    const evicted = nextList.slice(MAX_CLOUD_RECOVERY_SNAPSHOTS);

    await setDoc(
      indexRef,
      sanitizeForFirestore({
        snapshots: kept,
        updatedAt: savedAt
      })
    );

    // Clean up evicted chunk docs silently
    for (const old of evicted) {
      const count = Math.max(1, Number(old.chunkCount) || 1);
      for (let c = 0; c < count; c++) {
        deleteDoc(
          doc(db, APP_SETTINGS_COLLECTION, getRecoveryChunkDocId(old.id, c))
        ).catch(() => {});
      }
    }

    return newMeta;
  } catch (error) {
    if (isFirestoreQuotaError(error)) {
      markFirestoreWriteQuotaExhausted();
      return null;
    }
    console.warn('Failed to save cloud recovery snapshot:', error);
    return null;
  }
}

export async function listPalletRecoverySnapshotsCloud(): Promise<PalletRecoverySnapshotMeta[]> {
  try {
    const indexRef = doc(db, APP_SETTINGS_COLLECTION, PALLET_RECOVERY_INDEX_DOC_ID);
    const snap = await getDoc(indexRef);
    if (!snap.exists()) return [];
    const data = snap.data() as { snapshots?: PalletRecoverySnapshotMeta[] };
    if (!Array.isArray(data?.snapshots)) return [];
    return data.snapshots
      .filter((s) => s && s.id && (s.recordCount || 0) > 0)
      .map((s) => ({ ...s, source: 'cloud' as const }))
      .sort((a, b) => new Date(b.savedAt).getTime() - new Date(a.savedAt).getTime());
  } catch (error) {
    console.warn('Failed to list cloud recovery snapshots:', error);
    return [];
  }
}

export async function loadPalletRecoverySnapshotRecordsCloud(
  meta: PalletRecoverySnapshotMeta
): Promise<PalletRecord[]> {
  try {
    const chunkCount = Math.max(1, Number(meta.chunkCount) || 1);
    const allRecords: PalletRecord[] = [];
    for (let i = 0; i < chunkCount; i++) {
      const chunkRef = doc(
        db,
        APP_SETTINGS_COLLECTION,
        getRecoveryChunkDocId(meta.id, i)
      );
      const chunkSnap = await getDoc(chunkRef);
      if (chunkSnap.exists()) {
        const data = chunkSnap.data() as { records?: PalletRecord[] };
        if (Array.isArray(data?.records)) {
          allRecords.push(...data.records);
        }
      }
    }
    return allRecords.filter((r) => r && r.id);
  } catch (error) {
    console.warn('Failed to load cloud recovery snapshot records:', error);
    return [];
  }
}

