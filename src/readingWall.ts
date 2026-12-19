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
	/** 0-11, local time of the finish. */
	month: number;
	/** Finish time in seconds. */
	time: number;
	/** Total seconds spent on the book; 0 when unknown. */
	readingTime: number;
}

export interface ReadingWallSummary {
	count: number;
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

const finishOf = (book: ReadingWallSource): number =>
	book.progress.state === 'loaded' ? positive(book.progress.finishedDate) : 0;

/**
 * Years offered in the selector, newest first; always includes the current year.
 * Known finish years are exact. Before progress loads, a finished book's last read
 * year is an upper bound of its finish year, so that year is offered too.
 */
export function readingWallYears(books: ReadingWallSource[], now = new Date()): number[] {
	const years = new Set<number>([now.getFullYear()]);
	for (const book of books) {
		if (!eligible(book) || book.finished === false) continue;
		const finish = finishOf(book);
		if (finish) years.add(yearOf(finish));
		else if (book.progress.finishedDate === undefined) {
			const last = positive(book.lastReadTime);
			if (last) years.add(yearOf(last));
		}
	}
	return [...years].sort((a, b) => b - a);
}

/**
 * Books whose progress must load to decide membership in `year`: possibly finished
 * (shelf flag not false) and last read in that year or later, since a book cannot be
 * finished after it was last read.
 */
export function readingWallCandidates(books: ReadingWallSource[], year: number): string[] {
	return books
		.filter((book) => {
			if (!eligible(book) || book.finished === false) return false;
			const last = positive(book.lastReadTime);
			return last > 0 && yearOf(last) >= year;
		})
		.map((book) => book.bookId);
}

/** Only books with a loaded finish timestamp in `year`, ordered by that finish time. */
export function readingWallBooks(books: ReadingWallSource[], year: number): ReadingWallBook[] {
	const result: ReadingWallBook[] = [];
	for (const book of books) {
		if (!eligible(book)) continue;
		const finish = finishOf(book);
		if (!finish || yearOf(finish) !== year) continue;
		result.push({
			bookId: book.bookId,
			title: book.title,
			author: book.author,
			cover: book.cover,
			category: book.category,
			month: monthOf(finish),
			time: finish,
			readingTime: positive(book.progress.readingTime)
		});
	}
	return result.sort((a, b) => a.time - b.time || a.title.localeCompare(b.title, 'zh'));
}

export function readingWallSummary(books: ReadingWallBook[]): ReadingWallSummary {
	const categories = new Map<string, number>();
	let readingTime = 0;
	for (const book of books) {
		readingTime += book.readingTime;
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
	return { count: books.length, readingTime, topCategory };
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

export const POSTER_MAX_BOOKS = 72;
export type PosterTile = {
	book: ReadingWallBook;
	/** Fractions of the poster width (x, w) and height (y, h). */
	x: number;
	y: number;
	w: number;
	h: number;
	/** 1-3 for the three longest-read books, otherwise 0. */
	rank: number;
	/** 0 (least read) to 1 (most read), for the red/green heat scale. */
	heat: number;
};

/** Poster height / width: wider for a few books, taller for many. */
export function posterAspect(count: number): number {
	return count <= 6 ? 0.7 : count <= 20 ? 0.9 : count <= 40 ? 1.1 : 1.3;
}

type Weighted = { book: ReadingWallBook; area: number };

function worst(row: Weighted[], side: number): number {
	let sum = 0;
	let max = 0;
	let min = Infinity;
	for (const item of row) {
		sum += item.area;
		max = Math.max(max, item.area);
		min = Math.min(min, item.area);
	}
	return Math.max((side * side * max) / (sum * sum), (sum * sum) / (side * side * min));
}

/**
 * Squarified treemap (Bruls et al.): tile area is proportional to reading time, the
 * rectangle is filled completely with no holes, and tiles stay close to square.
 * Books with unknown time get a small floor so they remain visible.
 */
export function posterTreemap(
	books: ReadingWallBook[],
	max = POSTER_MAX_BOOKS
): { tiles: PosterTile[]; aspect: number; hidden: number } {
	const shown = rankReadingWall(books, max);
	const aspect = posterAspect(shown.length);
	if (!shown.length) return { tiles: [], aspect, hidden: 0 };
	const known = shown.reduce((sum, book) => sum + book.readingTime, 0);
	const floor = known > 0 ? known / (shown.length * 4) : 1;
	const weights = shown.map((book) => Math.max(book.readingTime, floor));
	const total = weights.reduce((a, b) => a + b, 0);
	let rest: Weighted[] = shown.map((book, i) => ({ book, area: (weights[i] / total) * aspect }));
	const longest = Math.max(...shown.map((book) => book.readingTime), 1);
	const tiles: PosterTile[] = [];
	let x = 0;
	let y = 0;
	let w = 1;
	let h = aspect;
	const push = (item: Weighted, tx: number, ty: number, tw: number, th: number): void => {
		const index = shown.indexOf(item.book);
		tiles.push({
			book: item.book,
			x: tx,
			y: ty / aspect,
			w: tw,
			h: th / aspect,
			rank: index < 3 && item.book.readingTime > 0 ? index + 1 : 0,
			heat: Math.sqrt(item.book.readingTime / longest)
		});
	};
	while (rest.length) {
		const side = Math.min(w, h);
		const row = [rest[0]];
		let next = 1;
		while (next < rest.length && worst([...row, rest[next]], side) <= worst(row, side)) {
			row.push(rest[next++]);
		}
		rest = rest.slice(next);
		const sum = row.reduce((total, item) => total + item.area, 0);
		const last = !rest.length;
		if (w >= h) {
			const columnW = last ? w : sum / h;
			let cy = y;
			row.forEach((item, i) => {
				const th = i === row.length - 1 ? y + h - cy : item.area / columnW;
				push(item, x, cy, columnW, th);
				cy += th;
			});
			x += columnW;
			w -= columnW;
		} else {
			const rowH = last ? h : sum / w;
			let cx = x;
			row.forEach((item, i) => {
				const tw = i === row.length - 1 ? x + w - cx : item.area / rowH;
				push(item, cx, y, tw, rowH);
				cx += tw;
			});
			y += rowH;
			h -= rowH;
		}
	}
	return { tiles, aspect, hidden: books.length - shown.length };
}

/** Stock-heatmap color: deep red for the longest-read book, through to green. */
export function heatColor(heat: number, alpha = 1): string {
	const t = Math.max(0, Math.min(1, heat));
	const hue = Math.round(140 - 140 * t);
	return `hsla(${hue}, ${Math.round(48 + 14 * t)}%, ${Math.round(34 - 4 * t)}%, ${alpha})`;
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

/** Compact corner badge: “32h”, “2.5h”, “45分”. */
export function formatBadgeHours(seconds: number): string {
	if (seconds <= 0) return '—';
	if (seconds < 3600) return `${Math.max(1, Math.round(seconds / 60))}分`;
	const hours = seconds / 3600;
	return `${hours >= 10 ? Math.round(hours) : Math.round(hours * 10) / 10}h`;
}

export function formatTotalHours(seconds: number): string {
	return String(Math.round(seconds / 3600));
}

export function statusLabel(book: ReadingWallBook): string {
	const date = new Date(book.time * 1000);
	return `${date.getMonth() + 1}月${date.getDate()}日读完`;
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
