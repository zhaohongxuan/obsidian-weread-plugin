/** Pure reading-wall data rules shared by the panel and the PNG renderer (no DOM access). */
import type { BookshelfProgress } from './models';

export const READING_WALL_TEMPLATES = [
	{ id: 'calendar', name: '月历墙', description: '按月份排列这一年的书' },
	{ id: 'poster', name: '海报', description: '深色拼贴，阅读最久的三本放大' },
	{ id: 'top10', name: '年度十本', description: '阅读时长最长的十本书' }
] as const;
export type ReadingWallTemplate = (typeof READING_WALL_TEMPLATES)[number]['id'];
export const DEFAULT_READING_WALL_TEMPLATE: ReadingWallTemplate = 'calendar';
export function resolveReadingWallTemplate(value: unknown): ReadingWallTemplate {
	return READING_WALL_TEMPLATES.some((template) => template.id === value)
		? (value as ReadingWallTemplate)
		: DEFAULT_READING_WALL_TEMPLATE;
}

/** `finished`: only books finished in the year; `read`: also books last read in the year. */
export type ReadingWallScope = 'finished' | 'read';
export type ReadingWallStatus = 'finished' | 'reading' | 'revisited';

export interface ReadingWallSource {
	bookId: string;
	title: string;
	author: string;
	cover?: string;
	category?: string;
	isArticle: boolean;
	remoteExists: boolean;
	finished?: boolean;
	/** Seconds. */
	lastReadTime?: number;
	progress: BookshelfProgress;
}

export interface ReadingWallBook {
	bookId: string;
	title: string;
	author: string;
	cover?: string;
	category?: string;
	status: ReadingWallStatus;
	/** 0-11, local time. */
	month: number;
	/** Seconds of the event that places the book in the year (finish or last read). */
	time: number;
	/** Total seconds spent on the book; 0 when unknown. */
	readingTime: number;
}

export interface ReadingWallSummary {
	count: number;
	finished: number;
	readingTime: number;
	topCategory?: string;
}

const yearOf = (seconds: number): number => new Date(seconds * 1000).getFullYear();
const monthOf = (seconds: number): number => new Date(seconds * 1000).getMonth();
const positive = (value: unknown): number =>
	typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;

function eligible(book: ReadingWallSource): boolean {
	return book.remoteExists && !book.isArticle;
}

/** Years that can contain wall entries, newest first; always includes the current year. */
export function readingWallYears(books: ReadingWallSource[], now = new Date()): number[] {
	const years = new Set<number>([now.getFullYear()]);
	for (const book of books) {
		if (!eligible(book)) continue;
		const last = positive(book.lastReadTime);
		if (last) years.add(yearOf(last));
		const finish = positive(book.progress.finishedDate);
		if (finish) years.add(yearOf(finish));
	}
	return [...years].sort((a, b) => b - a);
}

/**
 * Books whose progress can decide membership in `year`. A book finished in the year
 * was last read in that year or later; unfinished books count only by last read time.
 */
export function readingWallCandidates(books: ReadingWallSource[], year: number): string[] {
	return books
		.filter((book) => {
			if (!eligible(book)) return false;
			const last = positive(book.lastReadTime);
			if (!last) return false;
			const lastYear = yearOf(last);
			return lastYear === year || (book.finished !== false && lastYear > year);
		})
		.map((book) => book.bookId);
}

export function readingWallBooks(
	books: ReadingWallSource[],
	year: number,
	scope: ReadingWallScope
): ReadingWallBook[] {
	const result: ReadingWallBook[] = [];
	for (const book of books) {
		if (!eligible(book)) continue;
		const loaded = book.progress.state === 'loaded';
		const finish = loaded ? positive(book.progress.finishedDate) : 0;
		const last = positive(book.lastReadTime);
		let status: ReadingWallStatus;
		let time: number;
		if (finish && yearOf(finish) === year) {
			status = 'finished';
			time = finish;
		} else if (last && yearOf(last) === year) {
			time = last;
			// Without a finish timestamp, the shelf flag is the best available evidence.
			if (!finish && book.finished === true) status = 'finished';
			else status = finish ? 'revisited' : 'reading';
		} else continue;
		if (scope === 'finished' && status !== 'finished') continue;
		result.push({
			bookId: book.bookId,
			title: book.title,
			author: book.author,
			cover: book.cover,
			category: book.category,
			status,
			month: monthOf(time),
			time,
			readingTime: loaded ? positive(book.progress.readingTime) : 0
		});
	}
	return result.sort((a, b) => a.time - b.time || a.title.localeCompare(b.title, 'zh'));
}

export function readingWallSummary(books: ReadingWallBook[]): ReadingWallSummary {
	const categories = new Map<string, number>();
	let readingTime = 0;
	let finished = 0;
	for (const book of books) {
		readingTime += book.readingTime;
		if (book.status === 'finished') finished += 1;
		if (book.category) categories.set(book.category, (categories.get(book.category) ?? 0) + 1);
	}
	let topCategory: string | undefined;
	let best = 0;
	for (const [category, count] of categories) {
		if (count > best) {
			best = count;
			topCategory = category;
		}
	}
	return { count: books.length, finished, readingTime, topCategory };
}

export function readingWallMonths(books: ReadingWallBook[]): ReadingWallBook[][] {
	const months = Array.from({ length: 12 }, (): ReadingWallBook[] => []);
	for (const book of books) months[book.month].push(book);
	return months;
}

/** Longest reading time first; ties keep the earlier book. Unknown durations rank last. */
export function rankReadingWall(books: ReadingWallBook[], limit = 10): ReadingWallBook[] {
	return [...books]
		.sort((a, b) => b.readingTime - a.readingTime || a.time - b.time)
		.slice(0, limit);
}

export const POSTER_COLUMNS = 6;
export const POSTER_MAX_BOOKS = 72;
export type PosterCell = { book: ReadingWallBook; big: boolean; col: number; row: number };

/**
 * Poster order interleaves the three longest-read books among the rest, then packs
 * 2x2 and 1x1 cells densely (first free slot), mirroring CSS `grid-auto-flow: dense`.
 */
export function posterLayout(
	books: ReadingWallBook[],
	columns = POSTER_COLUMNS,
	max = POSTER_MAX_BOOKS
): { cells: PosterCell[]; rows: number; hidden: number } {
	const shown = books.slice(0, max);
	const top = new Set(rankReadingWall(shown, 3).filter((book) => book.readingTime > 0));
	const rest = shown.filter((book) => !top.has(book));
	const big = [...top];
	const order: { book: ReadingWallBook; big: boolean }[] = [];
	const slots = [0, 5, 13];
	let restIndex = 0;
	while (restIndex < rest.length || big.length) {
		if (big.length && order.length >= slots[top.size - big.length]) {
			order.push({ book: big.shift(), big: true });
		} else if (restIndex < rest.length) {
			order.push({ book: rest[restIndex++], big: false });
		} else {
			order.push({ book: big.shift(), big: true });
		}
	}
	const filled: boolean[][] = [];
	const free = (row: number, col: number): boolean => !filled[row]?.[col];
	const mark = (row: number, col: number): void => {
		(filled[row] ??= [])[col] = true;
	};
	const cells: PosterCell[] = [];
	const span = Math.min(2, columns);
	for (const item of order) {
		const size = item.big ? span : 1;
		for (let row = 0; ; row++) {
			let placed = false;
			for (let col = 0; col + size <= columns; col++) {
				let fits = true;
				for (let r = row; r < row + size && fits; r++)
					for (let c = col; c < col + size && fits; c++) fits = free(r, c);
				if (!fits) continue;
				for (let r = row; r < row + size; r++)
					for (let c = col; c < col + size; c++) mark(r, c);
				cells.push({ ...item, big: size > 1, col, row });
				placed = true;
				break;
			}
			if (placed) break;
		}
	}
	return { cells, rows: filled.length, hidden: books.length - shown.length };
}

export const MONTH_LABELS = Array.from({ length: 12 }, (_, i) => `${i + 1}月`);
const NUMERALS = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十'];
/** “年度十本” for a full list, “年度三本” when fewer books qualify. */
export function topTitle(count: number): string {
	return `年度${NUMERALS[Math.max(0, Math.min(10, count))]}本`;
}

export function formatReadingHours(seconds: number): string {
	if (seconds <= 0) return '—';
	if (seconds < 3600) return `${Math.max(1, Math.round(seconds / 60))} 分钟`;
	const hours = seconds / 3600;
	return `${hours >= 100 ? Math.round(hours) : Math.round(hours * 10) / 10} 小时`;
}

export function formatTotalHours(seconds: number): string {
	return String(Math.round(seconds / 3600));
}

export function statusLabel(book: ReadingWallBook): string {
	if (book.status === 'finished') return `${book.month + 1}月读完`;
	return book.status === 'revisited' ? `${book.month + 1}月重温` : '在读';
}

/** Stable pastel-ish fallback colors for covers that fail to load. */
const FALLBACK_COLORS: [string, string][] = [
	['#2f4858', '#33658a'],
	['#7a3e48', '#b1555f'],
	['#38524a', '#5f8b6a'],
	['#8a5a2b', '#c98b47'],
	['#3d3b6e', '#6764a8'],
	['#1f5f73', '#3c93a3'],
	['#5b4636', '#937259'],
	['#6b2d5c', '#a04f8a']
];
export function fallbackColors(bookId: string): [string, string] {
	let hash = 0;
	for (const char of bookId) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
	return FALLBACK_COLORS[hash % FALLBACK_COLORS.length];
}
