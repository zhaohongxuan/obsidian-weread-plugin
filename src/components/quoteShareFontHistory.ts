export type RecentFont = { id: string; name: string };

const DATABASE = 'obsidian-weread-plugin-quote-share-font-history';
const METADATA = 'metadata';
const FILES = 'files';
const RECENT = 'recent';
const LIMIT = 8;

function openDatabase(): Promise<IDBDatabase> {
	return new Promise((resolve, reject) => {
		const request = indexedDB.open(DATABASE, 1);
		request.onupgradeneeded = () => {
			request.result.createObjectStore(METADATA);
			request.result.createObjectStore(FILES);
		};
		request.onsuccess = () => resolve(request.result);
		request.onerror = () => reject(request.error);
	});
}

async function readValue<T>(store: string, key: string): Promise<T | undefined> {
	const db = await openDatabase();
	try {
		const request = db.transaction(store).objectStore(store).get(key);
		return await new Promise<T | undefined>((resolve, reject) => {
			request.onsuccess = () => resolve(request.result);
			request.onerror = () => reject(request.error);
		});
	} finally {
		db.close();
	}
}

export async function listRecentFonts(): Promise<RecentFont[]> {
	return (await readValue<RecentFont[]>(METADATA, RECENT)) ?? [];
}

export async function loadRecentFontFile(id: string): Promise<Blob> {
	const blob = await readValue<Blob>(FILES, id);
	if (!blob) throw new Error('找不到最近使用的字体文件');
	return blob;
}

export async function saveRecentFont({ id, name }: RecentFont, file?: File): Promise<RecentFont[]> {
	const isFile = id.startsWith('file:');
	if (!/^(system|file|preset):[\s\S]+$/.test(id) || (file && !isFile)) {
		throw new Error('字体标识无效');
	}
	const db = await openDatabase();
	try {
		return await new Promise<RecentFont[]>((resolve, reject) => {
			const tx = db.transaction([METADATA, FILES], 'readwrite');
			const metadata = tx.objectStore(METADATA);
			const files = tx.objectStore(FILES);
			const request = metadata.get(RECENT);
			let recent: RecentFont[];
			tx.oncomplete = () => resolve(recent);
			tx.onabort = () => reject(tx.error ?? new Error('字体历史保存失败'));
			request.onsuccess = () => {
				const previous: RecentFont[] = request.result ?? [];
				if (isFile && !file && !previous.some((item) => item.id === id)) {
					tx.abort();
					reject(new Error('首次保存字体时需要提供文件'));
					return;
				}
				const ordered = [{ id, name }, ...previous.filter((item) => item.id !== id)];
				recent = ordered.slice(0, LIMIT);
				metadata.put(recent, RECENT);
				if (file) files.put(file, id);
				for (const evicted of ordered.slice(LIMIT)) {
					if (evicted.id.startsWith('file:')) files.delete(evicted.id);
				}
			};
		});
	} finally {
		db.close();
	}
}
