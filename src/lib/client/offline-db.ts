import type { BootstrapSnapshot, QueuedMutationEntry } from '$lib/shared/types';

const DB_NAME = 'church-attendance-offline';
const DB_VERSION = 1;
const SNAPSHOT_STORE = 'snapshots';
const OUTBOX_STORE = 'outbox';
const SNAPSHOT_KEY = 'bootstrap';

function openOfflineDb(): Promise<IDBDatabase> {
	return new Promise((resolve, reject) => {
		if (typeof indexedDB === 'undefined') {
			reject(new Error('IndexedDB unavailable'));
			return;
		}
		const request = indexedDB.open(DB_NAME, DB_VERSION);
		request.onupgradeneeded = () => {
			const db = request.result;
			if (!db.objectStoreNames.contains(SNAPSHOT_STORE)) {
				db.createObjectStore(SNAPSHOT_STORE);
			}
			if (!db.objectStoreNames.contains(OUTBOX_STORE)) {
				db.createObjectStore(OUTBOX_STORE, { keyPath: 'id' });
			}
		};
		request.onsuccess = () => resolve(request.result);
		request.onerror = () => reject(request.error ?? new Error('IndexedDB open failed'));
	});
}

export async function saveBootstrapSnapshot(snapshot: BootstrapSnapshot): Promise<void> {
	if (typeof indexedDB === 'undefined') {return;}
	const db = await openOfflineDb();
	await new Promise<void>((resolve, reject) => {
		const tx = db.transaction(SNAPSHOT_STORE, 'readwrite');
		tx.objectStore(SNAPSHOT_STORE).put(snapshot, SNAPSHOT_KEY);
		tx.oncomplete = () => resolve();
		tx.onerror = () => reject(tx.error);
	});
}

function isBootstrapSnapshot(value: unknown): value is BootstrapSnapshot {
	return (
		typeof value === 'object' &&
		value !== null &&
		'syncedAt' in value &&
		'members' in value &&
		Array.isArray(value.members)
	);
}

export async function loadBootstrapSnapshot(): Promise<BootstrapSnapshot | null> {
	if (typeof indexedDB === 'undefined') {return null;}
	const db = await openOfflineDb();
	return new Promise<BootstrapSnapshot | null>((resolve, reject) => {
		const tx = db.transaction(SNAPSHOT_STORE, 'readonly');
		const req = tx.objectStore(SNAPSHOT_STORE).get(SNAPSHOT_KEY);
		req.onsuccess = () => {
			const result: unknown = req.result;
			resolve(isBootstrapSnapshot(result) ? result : null);
		};
		req.onerror = () => reject(req.error);
	});
}

export async function enqueueMutations(entries: Array<QueuedMutationEntry>): Promise<void> {
	if (typeof indexedDB === 'undefined' || entries.length === 0) {return;}
	const db = await openOfflineDb();
	await new Promise<void>((resolve, reject) => {
		const tx = db.transaction(OUTBOX_STORE, 'readwrite');
		const store = tx.objectStore(OUTBOX_STORE);
		for (const entry of entries) {
			store.put(entry);
		}
		tx.oncomplete = () => resolve();
		tx.onerror = () => reject(tx.error);
	});
}

export async function getAllQueuedMutations(): Promise<Array<QueuedMutationEntry>> {
	if (typeof indexedDB === 'undefined') {return [];}
	const db = await openOfflineDb();
	return new Promise<Array<QueuedMutationEntry>>((resolve, reject) => {
		const tx = db.transaction(OUTBOX_STORE, 'readonly');
		const req = tx.objectStore(OUTBOX_STORE).getAll();
		req.onsuccess = () => {
			const items = (req.result as Array<QueuedMutationEntry> | undefined) ?? [];
			items.sort((a, b) => a.queuedAt.localeCompare(b.queuedAt));
			resolve(items);
		};
		req.onerror = () => reject(req.error);
	});
}

export async function removeQueuedMutations(ids: Array<string>): Promise<void> {
	if (typeof indexedDB === 'undefined' || ids.length === 0) {return;}
	const db = await openOfflineDb();
	await new Promise<void>((resolve, reject) => {
		const tx = db.transaction(OUTBOX_STORE, 'readwrite');
		const store = tx.objectStore(OUTBOX_STORE);
		for (const id of ids) {
			store.delete(id);
		}
		tx.oncomplete = () => resolve();
		tx.onerror = () => reject(tx.error);
	});
}

export async function clearOfflineStorage(): Promise<void> {
	if (typeof indexedDB === 'undefined') {return;}
	const db = await openOfflineDb();
	await new Promise<void>((resolve, reject) => {
		const tx = db.transaction([SNAPSHOT_STORE, OUTBOX_STORE], 'readwrite');
		tx.objectStore(SNAPSHOT_STORE).clear();
		tx.objectStore(OUTBOX_STORE).clear();
		tx.oncomplete = () => resolve();
		tx.onerror = () => reject(tx.error);
	});
}
