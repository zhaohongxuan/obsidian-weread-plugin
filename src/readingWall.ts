/** Pure reading-wall data rules shared by the panel and the PNG renderer (no DOM access). */
import type { BookshelfProgress } from './models';

export const READING_WALL_TEMPLATES = [
	{ id: 'calendar', name: '月历墙', description: '按月份排列这一年的书' },
	{ id: 'poster', name: '海报', description: '深色拼贴，阅读最久的三本放大' },
	{ id: 'top10', name: '年度十本', description: '阅读时长最长的十本书' }
] as const;
export type ReadingWallTemplate = (typeof READING_WALL_TEMPLATES)[number]['id'];
export const READING_WALL_BACKGROUNDS = [
	{ id: 'default', name: '模板默认' },
	{ id: 'light', name: '云白' },
	{ id: 'forest', name: '墨绿' },
	{ id: 'wine', name: '酒红' },
	{ id: 'custom', name: '自定义' }
] as const;
export type ReadingWallBackground = (typeof READING_WALL_BACKGROUNDS)[number]['id'];
const HEX_COLOR = /^#[0-9a-f]{6}$/i;

/** What the exported image shows. Stored in settings; the panel itself is unaffected. */
export interface ReadingWallShareOptions {
	showReadingTime: boolean;
	showSignature: boolean;
	showBrand: boolean;
	background: ReadingWallBackground;
	/** `#rrggbb`, used when `background` is `custom`. */
	customBackground: string;
	customText: string;
}
export const DEFAULT_READING_WALL_SHARE: ReadingWallShareOptions = {
	showReadingTime: true,
	showSignature: true,
	showBrand: true,
	background: 'default',
	customBackground: '#f3f1ec',
	customText: '#2b2a27'
};
export function normalizeReadingWallShare(value: unknown): ReadingWallShareOptions {
	const raw = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
	const flag = (key: 'showReadingTime' | 'showSignature' | 'showBrand'): boolean =>
		typeof raw[key] === 'boolean' ? raw[key] : DEFAULT_READING_WALL_SHARE[key];
	const color = (key: 'customBackground' | 'customText'): string =>
		typeof raw[key] === 'string' && HEX_COLOR.test(raw[key])
			? raw[key].toLowerCase()
			: DEFAULT_READING_WALL_SHARE[key];
	return {
		showReadingTime: flag('showReadingTime'),
		showSignature: flag('showSignature'),
		showBrand: flag('showBrand'),
		// Retired choices (米白、雾蓝、墨黑) fall back to the template default.
		background: READING_WALL_BACKGROUNDS.some((entry) => entry.id === raw.background)
			? (raw.background as ReadingWallBackground)
			: 'default',
		customBackground: color('customBackground'),
		customText: color('customText')
	};
}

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

/** A single year, or every year at once. */
export type ReadingWallYear = number | 'all';
export const ALL_YEARS = 'all';

/**
 * Books whose progress must load to decide membership in `year`: possibly finished
 * (shelf flag not false) and last read in that year or later, since a book cannot be
 * finished after it was last read.
 */
export function readingWallCandidates(books: ReadingWallSource[], year: ReadingWallYear): string[] {
	return books
		.filter((book) => {
			if (!eligible(book) || book.finished === false) return false;
			const last = positive(book.lastReadTime);
			return last > 0 && (year === ALL_YEARS || yearOf(last) >= year);
		})
		.map((book) => book.bookId);
}

/** Only books with a loaded finish timestamp in `year` (any year for 'all'), by finish time. */
export function readingWallBooks(books: ReadingWallSource[], year: ReadingWallYear): ReadingWallBook[] {
	const result: ReadingWallBook[] = [];
	for (const book of books) {
		if (!eligible(book)) continue;
		const finish = finishOf(book);
		if (!finish || (year !== ALL_YEARS && yearOf(finish) !== year)) continue;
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

/** One shelf compartment of the calendar: a month of one year, or a whole year. */
export interface ReadingWallSection {
	label: string;
	books: ReadingWallBook[];
}

/**
 * Calendar sections: twelve months for a single year; for all years, every year
 * from the first to the last finish (gap years stay visible as empty shelves).
 */
export function readingWallSections(
	books: ReadingWallBook[],
	year: ReadingWallYear
): ReadingWallSection[] {
	if (year !== ALL_YEARS)
		return readingWallMonths(books).map((list, month) => ({
			label: MONTH_LABELS[month],
			books: list
		}));
	if (!books.length) return [];
	const years = books.map((book) => yearOf(book.time));
	const first = Math.min(...years);
	const last = Math.max(...years);
	const sections: ReadingWallSection[] = [];
	for (let y = first; y <= last; y++) sections.push({ label: `${y}年`, books: [] });
	books.forEach((book, i) => sections[years[i] - first].books.push(book));
	return sections;
}

/** “2026”, or the finish-year span such as “2019–2026” for all years. */
export function readingWallYearLabel(year: ReadingWallYear, books: ReadingWallBook[]): string {
	if (year !== ALL_YEARS) return String(year);
	if (!books.length) return '全部';
	const years = books.map((book) => yearOf(book.time));
	const first = Math.min(...years);
	const last = Math.max(...years);
	return first === last ? String(first) : `${first}–${last}`;
}

/** Longest reading time first; ties keep the earlier book. Unknown durations rank last. */
export function rankReadingWall(books: ReadingWallBook[], limit = 10): ReadingWallBook[] {
	return [...books]
		.sort((a, b) => b.readingTime - a.readingTime || a.time - b.time)
		.slice(0, limit);
}

/** Enough for several years of reading while staying far below the canvas size limit. */
export const POSTER_MAX_BOOKS = 240;
/** Cover height / width; WeRead covers are close to this, so `object-fit` barely crops. */
export const POSTER_COVER_RATIO = 1.45;

/**
 * Column count for an equal-size cover grid: as few empty slots in the last row as
 * possible, then the column count closest to a size-appropriate target.
 */
export function posterColumns(count: number): number {
	if (count <= 3) return Math.max(1, count);
	const target = count <= 8 ? 4 : count <= 24 ? 5 : 6;
	let best = target;
	let bestScore = Infinity;
	for (let columns = 3; columns <= 6; columns++) {
		const empty = Math.ceil(count / columns) * columns - count;
		const score = empty * 10 + Math.abs(columns - target);
		if (score < bestScore) {
			best = columns;
			bestScore = score;
		}
	}
	return best;
}

/** Longest-read books first in an equal-size grid; the last row is centered by renderers. */
export function posterGrid(
	books: ReadingWallBook[],
	max = POSTER_MAX_BOOKS
): { columns: number; rows: ReadingWallBook[][]; hidden: number } {
	const shown = rankReadingWall(books, max);
	const columns = posterColumns(shown.length);
	const rows: ReadingWallBook[][] = [];
	for (let start = 0; start < shown.length; start += columns)
		rows.push(shown.slice(start, start + columns));
	return { columns, rows, hidden: books.length - shown.length };
}

export const MONTH_LABELS = Array.from({ length: 12 }, (_, i) => `${i + 1}月`);
const NUMERALS = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十'];
/** “年度十本” (“历年十本” for all years); “年度三本” when fewer books qualify. */
export function topTitle(count: number, all = false): string {
	return `${all ? '历年' : '年度'}${NUMERALS[Math.max(0, Math.min(10, count))]}本`;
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

export function statusLabel(book: ReadingWallBook, withYear = false): string {
	const date = new Date(book.time * 1000);
	const day = `${date.getMonth() + 1}月${date.getDate()}日读完`;
	return withYear ? `${date.getFullYear()}年${day}` : day;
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
