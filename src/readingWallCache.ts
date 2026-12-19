/**
 * Persistent reading-wall cache, one JSON file per account under the plugin directory.
 *
 * - The shelf snapshot (ids, titles, authors, cover URLs, finish flags, last-read times)
 *   and unfinished books' progress are reused until they are older than the TTL.
 * - Finished books' progress never changes, so it is kept until a manual refresh.
 *
 * Only shelf metadata and timestamps are stored: no credentials, highlights or notes.
 */
import * as CryptoJS from 'crypto-js';
import type { DataAdapter } from 'obsidian';
import type { BookshelfProgress } from './models';
import type { ReadingWallSource } from './readingWall';

/** Shelf and unfinished-book data older than this is fetched again. */
export const READING_WALL_TTL_MS = 24 * 60 * 60 * 1000;
const VERSION = 2;
const MAX_ENTRIES = 5000;

export type CachedProgress = { finishedDate: number; readingTime: number; fetchedAt: number };
export type CachedShelfBook = Omit<ReadingWallSource, 'progress'>;
export interface ReadingWallSnapshot {
	shelf?: { fetchedAt: number; books: CachedShelfBook[] };
	progress: Map<string, CachedProgress>;
}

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
const text = (value: unknown): string => (typeof value === 'string' ? value : '');

/** Finished entries stay valid until a manual refresh; unfinished ones expire with the TTL. */
export function isProgressFresh(entry: CachedProgress, now = Date.now()): boolean {
	return entry.finishedDate > 0 || now - entry.fetchedAt < READING_WALL_TTL_MS;
}

export function isShelfFresh(
	shelf: ReadingWallSnapshot['shelf'],
	now = Date.now()
): shelf is NonNullable<ReadingWallSnapshot['shelf']> {
	return Boolean(shelf) && now - (shelf?.fetchedAt ?? 0) < READING_WALL_TTL_MS;
}

function parseShelfBook(raw: unknown): CachedShelfBook | undefined {
	if (!raw || typeof raw !== 'object') return undefined;
	const book = raw as Record<string, unknown>;
	const bookId = text(book.bookId);
	if (!bookId) return undefined;
	return {
		bookId,
		title: text(book.title) || '未命名书籍',
		author: text(book.author) || '未知作者',
		cover: text(book.cover) || undefined,
		category: text(book.category) || undefined,
		isArticle: book.isArticle === true,
		remoteExists: book.remoteExists !== false,
		finished: typeof book.finished === 'boolean' ? book.finished : undefined,
		lastReadTime: positive(book.lastReadTime) || undefined
	};
}

/** Keep only well-formed entries; anything else is dropped, never trusted. Reads v1 files too. */
export function parseReadingWallCache(raw: unknown): ReadingWallSnapshot {
	const snapshot: ReadingWallSnapshot = { progress: new Map() };
	if (!raw || typeof raw !== 'object') return snapshot;
	const file = raw as Record<string, unknown>;
	const version = file.version;
	const entries =
		version === 1 ? file.books : version === VERSION ? file.progress : undefined;
	if (entries && typeof entries === 'object') {
		const fallbackTime = positive(file.updatedAt);
		for (const [bookId, entry] of Object.entries(entries as Record<string, unknown>)) {
			if (!bookId || !entry || typeof entry !== 'object') continue;
			const value = entry as Record<string, unknown>;
			const finishedDate = positive(value.finishedDate);
			const fetchedAt = positive(value.fetchedAt) || fallbackTime;
			// v1 only stored finished books; an unfinished entry without a fetch time is useless.
			if (!finishedDate && !fetchedAt) continue;
			snapshot.progress.set(bookId, {
				finishedDate,
				readingTime: positive(value.readingTime),
				fetchedAt
			});
			if (snapshot.progress.size >= MAX_ENTRIES) break;
		}
	}
	const shelf = version === VERSION ? (file.shelf as Record<string, unknown> | undefined) : undefined;
	if (shelf && typeof shelf === 'object' && Array.isArray(shelf.books)) {
		const fetchedAt = positive(shelf.fetchedAt);
		const books = shelf.books
			.slice(0, MAX_ENTRIES)
			.map(parseShelfBook)
			.filter((book): book is CachedShelfBook => Boolean(book));
		if (fetchedAt) snapshot.shelf = { fetchedAt, books };
	}
	return snapshot;
}

export function cachedToProgress(entry: CachedProgress): BookshelfProgress {
	return { state: 'loaded', finishedDate: entry.finishedDate, readingTime: entry.readingTime };
}

export class ReadingWallProgressCache {
	private snapshot: ReadingWallSnapshot = { progress: new Map() };
	private loadedFor = '';
	private writing: Promise<void> = Promise.resolve();

	constructor(
		private adapter: DataAdapter,
		private pluginDir: string | undefined,
		private now: () => number = () => Date.now()
	) {}

	private path(account: string): string | undefined {
		const dir = this.pluginDir;
		if (!dir || dir.startsWith('/') || dir.split('/').includes('..')) return undefined;
		return `${dir}/reading-wall-cache/${account}.json`;
	}

	/** Load once per account; a missing or damaged file simply starts empty. */
	async load(account: string): Promise<ReadingWallSnapshot> {
		if (this.loadedFor === account) return this.snapshot;
		this.loadedFor = account;
		this.snapshot = { progress: new Map() };
		const path = this.path(account);
		if (!path) return this.snapshot;
		try {
			if (await this.adapter.exists(path))
				this.snapshot = parseReadingWallCache(JSON.parse(await this.adapter.read(path)));
		} catch {
			this.snapshot = { progress: new Map() };
		}
		return this.snapshot;
	}

	/** Freshness against this cache's clock. */
	isFresh(entry: CachedProgress): boolean {
		return isProgressFresh(entry, this.now());
	}

	/** The shelf snapshot if it is still within the TTL. */
	async freshShelf(account: string): Promise<CachedShelfBook[] | undefined> {
		const snapshot = await this.load(account);
		return isShelfFresh(snapshot.shelf, this.now()) ? snapshot.shelf.books : undefined;
	}

	/** When the shelf was last fetched, for the refresh tooltip. */
	async shelfFetchedAt(account: string): Promise<number | undefined> {
		return (await this.load(account)).shelf?.fetchedAt;
	}

	/** Progress entries still valid now (finished, or unfinished within the TTL). */
	async freshProgress(account: string): Promise<Map<string, CachedProgress>> {
		const snapshot = await this.load(account);
		const now = this.now();
		return new Map([...snapshot.progress].filter(([, entry]) => isProgressFresh(entry, now)));
	}

	async rememberShelf(account: string, books: ReadingWallSource[]): Promise<void> {
		await this.load(account);
		this.snapshot.shelf = {
			fetchedAt: this.now(),
			books: books.slice(0, MAX_ENTRIES).map(
				(book): CachedShelfBook => ({
					bookId: book.bookId,
					title: book.title,
					author: book.author,
					cover: book.cover,
					category: book.category,
					isArticle: book.isArticle,
					remoteExists: book.remoteExists,
					finished: book.finished,
					lastReadTime: book.lastReadTime
				})
			)
		};
		await this.save(account);
	}

	/** Record remotely loaded progress, finished or not, and persist when anything changed. */
	async remember(account: string, progress: Map<string, BookshelfProgress>): Promise<void> {
		await this.load(account);
		const now = this.now();
		let changed = false;
		for (const [bookId, value] of progress) {
			if (value.state !== 'loaded') continue;
			const finishedDate = positive(value.finishedDate);
			const readingTime = positive(value.readingTime);
			const previous = this.snapshot.progress.get(bookId);
			// Unchanged and still fresh: keep the original fetch time so the TTL is honest.
			if (
				previous &&
				previous.finishedDate === finishedDate &&
				previous.readingTime === readingTime &&
				isProgressFresh(previous, now)
			)
				continue;
			this.snapshot.progress.set(bookId, { finishedDate, readingTime, fetchedAt: now });
			changed = true;
		}
		if (changed) await this.save(account);
	}

	/** Manual refresh: drop the shelf and the given books so everything is fetched again. */
	async forget(account: string, bookIds: string[]): Promise<void> {
		await this.load(account);
		for (const id of bookIds) this.snapshot.progress.delete(id);
		this.snapshot.shelf = undefined;
		await this.save(account);
	}

	private save(account: string): Promise<void> {
		const path = this.path(account);
		if (!path) return Promise.resolve();
		const progress: Record<string, CachedProgress> = {};
		for (const [id, entry] of this.snapshot.progress) progress[id] = entry;
		const record = {
			version: VERSION,
			updatedAt: this.now(),
			shelf: this.snapshot.shelf,
			progress
		};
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
