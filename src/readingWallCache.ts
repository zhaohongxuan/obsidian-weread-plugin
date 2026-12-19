/**
 * Persists finished books' progress for the reading wall so a reload does not re-request
 * every book. Only finish time and reading time are stored, keyed by a hash of the account;
 * no credentials, titles or notes are written. Unfinished books are never cached because
 * their finish time can still appear.
 */
import * as CryptoJS from 'crypto-js';
import type { DataAdapter } from 'obsidian';
import type { BookshelfProgress } from './models';

export type CachedProgress = { finishedDate: number; readingTime: number };
type CacheFile = { version: 1; updatedAt: number; books: Record<string, CachedProgress> };

const VERSION = 1;
const MAX_ENTRIES = 5000;

/** Account key: the WeRead user id when known (stable across API key rotation), else the credentials. */
export function readingWallAccountId(settings: {
	userVid?: string;
	wereadApiKey?: string;
	cookies?: { name: string; value: string }[];
}): string {
	const cookies = (settings.cookies ?? [])
		.map((cookie) => `${cookie.name}=${cookie.value}`)
		.sort();
	const source = settings.userVid?.trim()
		? `vid:${settings.userVid.trim()}`
		: JSON.stringify([settings.wereadApiKey ?? '', cookies]);
	return CryptoJS.SHA256(source).toString();
}

const positive = (value: unknown): number =>
	typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;

/** Keep only well-formed finished entries; anything else is dropped, never trusted. */
export function parseReadingWallCache(raw: unknown): Map<string, CachedProgress> {
	const result = new Map<string, CachedProgress>();
	if (!raw || typeof raw !== 'object') return result;
	const file = raw as Partial<CacheFile>;
	if (file.version !== VERSION || !file.books || typeof file.books !== 'object') return result;
	for (const [bookId, entry] of Object.entries(file.books)) {
		if (!bookId || !entry || typeof entry !== 'object') continue;
		const finishedDate = positive((entry as CachedProgress).finishedDate);
		if (!finishedDate) continue;
		result.set(bookId, { finishedDate, readingTime: positive((entry as CachedProgress).readingTime) });
		if (result.size >= MAX_ENTRIES) break;
	}
	return result;
}

export function cachedToProgress(entry: CachedProgress): BookshelfProgress {
	return { state: 'loaded', finishedDate: entry.finishedDate, readingTime: entry.readingTime };
}

export class ReadingWallProgressCache {
	private entries = new Map<string, CachedProgress>();
	private loadedFor = '';
	private writing: Promise<void> = Promise.resolve();

	constructor(
		private adapter: DataAdapter,
		private pluginDir: string | undefined
	) {}

	private path(account: string): string | undefined {
		const dir = this.pluginDir;
		if (!dir || dir.startsWith('/') || dir.split('/').includes('..')) return undefined;
		return `${dir}/reading-wall-cache/${account}.json`;
	}

	/** Load once per account; a missing or damaged file simply starts empty. */
	async load(account: string): Promise<Map<string, CachedProgress>> {
		if (this.loadedFor === account) return this.entries;
		this.loadedFor = account;
		this.entries = new Map();
		const path = this.path(account);
		if (!path) return this.entries;
		try {
			if (await this.adapter.exists(path))
				this.entries = parseReadingWallCache(JSON.parse(await this.adapter.read(path)));
		} catch {
			this.entries = new Map();
		}
		return this.entries;
	}

	/** Record finished books from loaded progress and persist when anything changed. */
	async remember(account: string, progress: Map<string, BookshelfProgress>): Promise<void> {
		if (this.loadedFor !== account) await this.load(account);
		let changed = false;
		for (const [bookId, value] of progress) {
			if (value.state !== 'loaded') continue;
			const finishedDate = positive(value.finishedDate);
			if (!finishedDate) continue;
			const readingTime = positive(value.readingTime);
			const previous = this.entries.get(bookId);
			if (previous?.finishedDate === finishedDate && previous.readingTime === readingTime) continue;
			this.entries.set(bookId, { finishedDate, readingTime });
			changed = true;
		}
		if (!changed) return;
		await this.save(account);
	}

	/** Drop entries so the next load requests them again (used by 刷新). */
	async forget(account: string, bookIds: string[]): Promise<void> {
		if (this.loadedFor !== account) await this.load(account);
		let changed = false;
		for (const id of bookIds) changed = this.entries.delete(id) || changed;
		if (changed) await this.save(account);
	}

	private save(account: string): Promise<void> {
		const path = this.path(account);
		if (!path) return Promise.resolve();
		const books: Record<string, CachedProgress> = {};
		for (const [id, entry] of this.entries) books[id] = entry;
		const record: CacheFile = { version: VERSION, updatedAt: Date.now(), books };
		// Serialize writes so an older snapshot never lands after a newer one.
		this.writing = this.writing.then(async () => {
			try {
				const dir = path.slice(0, path.lastIndexOf('/'));
				if (!(await this.adapter.exists(dir))) await this.adapter.mkdir(dir);
				await this.adapter.write(path, JSON.stringify(record));
			} catch {
				// The cache is an optimization; failures must not affect the wall.
			}
		});
		return this.writing;
	}
}
