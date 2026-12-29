import type { HighlightResponse } from '../models';

const DEEPLINK_RE =
	/weread:\/\/bestbookmark\?bookId=([^&]+)&chapterUid=(\d+)&rangeStart=(\d+)&rangeEnd=(\d+)/;

const POPULAR_COUNT_RE = /(?:📊|🔥)\s*(\d+)\s*人共读/;
const HIGHLIGHT_START_RE = /^>\s*(?:📌(?:🔥)?|🔥)?\s*\[/;
// 多行划线（#481）：正文逐段引用，末尾单独一行「查看原文」链接。
const VIEW_ORIGINAL_RE = /^>\s*\[查看原文\]\(<(weread:\/\/bestbookmark\?[^>]+)>\)/;
const QUOTE_LINE_RE = /^>/;
const MARKER_RE = /^(📌🔥|📌|🔥)\s*/;
const CALLOUT_LINE_RE = /^>\s*\[!/;
const THOUGHT_OR_TIME_LINE_RE = /^>\s*(?:⏱|💭)/;

type ChapterMap = Map<number, { title: string; chapterIdx: number }>;

type HighlightBlock = {
	/** 单行/旧格式：拼接后的整块；多行格式：链接行之前的引用正文行。 */
	line: string;
	nextLine: string;
	/** 多行格式下链接行之后的几行，用于找共读人数与时间。 */
	following: string[];
	chapterTitle: string;
	multiline: boolean;
	/** 多行格式的「查看原文」链接行。 */
	link: string;
};

function isMultilineBodyLine(line: string): boolean {
	return (
		QUOTE_LINE_RE.test(line) &&
		!HIGHLIGHT_START_RE.test(line) &&
		!VIEW_ORIGINAL_RE.test(line) &&
		!CALLOUT_LINE_RE.test(line) &&
		!THOUGHT_OR_TIME_LINE_RE.test(line) &&
		!POPULAR_COUNT_RE.test(line)
	);
}

function collectFollowingLines(lines: string[], from: number, max = 3): string[] {
	const following: string[] = [];
	for (let i = from; i < lines.length && following.length < max; i++) {
		const line = lines[i];
		if (!QUOTE_LINE_RE.test(line) || HIGHLIGHT_START_RE.test(line) || VIEW_ORIGINAL_RE.test(line))
			break;
		following.push(line);
	}
	return following;
}

function getHighlightBlocks(content: string): HighlightBlock[] {
	const lines = content.replace(/\r\n/g, '\n').split('\n');
	const blocks: HighlightBlock[] = [];
	let chapterTitle = '未知章节';

	for (let i = 0; i < lines.length; i++) {
		const chapterMatch = lines[i].match(/^#{2,4}\s+(.+)$/);
		if (chapterMatch) {
			chapterTitle = chapterMatch[1].trim();
			continue;
		}
		if (VIEW_ORIGINAL_RE.test(lines[i])) {
			const body: string[] = [];
			for (let j = i - 1; j >= 0 && isMultilineBodyLine(lines[j]); j--) body.unshift(lines[j]);
			if (!body.length) continue;
			blocks.push({
				line: body.join('\n'),
				nextLine: lines[i + 1] ?? '',
				following: collectFollowingLines(lines, i + 1),
				chapterTitle,
				multiline: true,
				link: lines[i]
			});
			continue;
		}
		if (!HIGHLIGHT_START_RE.test(lines[i])) continue;

		let line = lines[i];
		while (!line.includes('](<weread://bestbookmark?') && i + 1 < lines.length) {
			const nextLine = lines[i + 1];
			if (
				/^#{1,6}\s/.test(nextLine) ||
				HIGHLIGHT_START_RE.test(nextLine) ||
				VIEW_ORIGINAL_RE.test(nextLine)
			)
				break;
			line += '\n' + nextLine.replace(/^ {3}/, '');
			i++;
		}
		blocks.push({
			line,
			nextLine: lines[i + 1] ?? '',
			following: [],
			chapterTitle,
			multiline: false,
			link: ''
		});
	}
	return blocks;
}

function registerChapter(
	bookId: string,
	chapterUid: number,
	chapterTitle: string,
	chapters: HighlightResponse['chapters'],
	chapterMap: ChapterMap
): void {
	if (chapterMap.has(chapterUid)) return;
	const chapterIdx = chapters.length + 1;
	chapterMap.set(chapterUid, { title: chapterTitle, chapterIdx });
	chapters.push({ bookId, chapterUid, chapterIdx, title: chapterTitle });
}

function parseHighlightLine(
	line: string,
	nextLine: string,
	bookId: string,
	chapterTitle: string,
	chapters: HighlightResponse['chapters'],
	chapterMap: ChapterMap,
	includeUser: boolean,
	includePopular: boolean
): HighlightResponse['updated'][number] | null {
	const textMatch = line.match(/^>\s*(📌(?:🔥)?|🔥)?\s*\[([\s\S]+)\]\(<([^>]+)>\)/);
	if (!textMatch) return null;

	const marker = textMatch[1] ?? '';
	// The official theme omits markers; its count is on the following line.
	const isPopular = marker.includes('🔥') || POPULAR_COUNT_RE.test(nextLine);
	const isUser = marker.includes('📌') || (!marker && !isPopular);
	if (includeUser && !isUser) return null;
	if (includePopular && !isPopular) return null;
	if (!includeUser && !includePopular) return null;

	const markText = textMatch[2].trim();
	const deeplink = textMatch[3];
	const linkMatch = deeplink.match(DEEPLINK_RE);
	if (!linkMatch || linkMatch[1] !== bookId) return null;

	const chapterUid = parseInt(linkMatch[2], 10);
	const rangeStart = linkMatch[3];
	const rangeEnd = linkMatch[4];
	registerChapter(bookId, chapterUid, chapterTitle, chapters, chapterMap);

	return {
		bookId,
		bookVersion: 0,
		chapterName: chapterTitle,
		chapterUid,
		colorStyle: isPopular && !isUser ? 2 : 1,
		contextAbstract: '',
		markText,
		range: `${rangeStart}-${rangeEnd}`,
		style: 0,
		type: 1,
		createTime: 0,
		bookmarkId: `${bookId}_${chapterUid}_${rangeStart}-${rangeEnd}`
	};
}

function parseMultilineHighlight(
	block: HighlightBlock,
	bookId: string,
	chapters: HighlightResponse['chapters'],
	chapterMap: ChapterMap,
	includeUser: boolean,
	includePopular: boolean
): HighlightResponse['updated'][number] | null {
	const linkMatch = block.link.match(VIEW_ORIGINAL_RE);
	if (!linkMatch) return null;
	const urlMatch = linkMatch[1].match(DEEPLINK_RE);
	if (!urlMatch || urlMatch[1] !== bookId) return null;

	const textLines: string[] = [];
	let marker = '';
	block.line.split('\n').forEach((raw, index) => {
		let text = raw.replace(/^>\s?/, '').trim();
		if (index === 0) {
			const markerMatch = text.match(MARKER_RE);
			if (markerMatch) {
				marker = markerMatch[1];
				text = text.slice(markerMatch[0].length).trim();
			}
		}
		if (text) textLines.push(text);
	});
	const markText = textLines.join('\n');
	if (!markText) return null;

	const isPopular =
		marker.includes('🔥') || block.following.some((line) => POPULAR_COUNT_RE.test(line));
	const isUser = marker.includes('📌') || (!marker && !isPopular);
	if (includeUser && !isUser) return null;
	if (includePopular && !isPopular) return null;
	if (!includeUser && !includePopular) return null;

	const chapterUid = parseInt(urlMatch[2], 10);
	const rangeStart = urlMatch[3];
	const rangeEnd = urlMatch[4];
	registerChapter(bookId, chapterUid, block.chapterTitle, chapters, chapterMap);

	return {
		bookId,
		bookVersion: 0,
		chapterName: block.chapterTitle,
		chapterUid,
		colorStyle: isPopular && !isUser ? 2 : 1,
		contextAbstract: '',
		markText,
		range: `${rangeStart}-${rangeEnd}`,
		style: 0,
		type: 1,
		createTime: 0,
		bookmarkId: `${bookId}_${chapterUid}_${rangeStart}-${rangeEnd}`
	};
}

function parseTimestampLine(line: string): number {
	const match = line.match(/⏱\s*(\d{4}-\d{2}-\d{2})(?:\s+(\d{2}:\d{2}:\d{2}))?/);
	if (!match) return 0;
	const iso = match[2] ? `${match[1]}T${match[2]}` : `${match[1]}T00:00:00`;
	return Math.floor(new Date(iso).getTime() / 1000);
}

export function parseLocalUserHighlights(content: string, bookId: string): HighlightResponse {
	const chapters: HighlightResponse['chapters'] = [];
	const updated: HighlightResponse['updated'] = [];
	const chapterMap: ChapterMap = new Map();
	for (const block of getHighlightBlocks(content)) {
		const highlight = block.multiline
			? parseMultilineHighlight(block, bookId, chapters, chapterMap, true, false)
			: parseHighlightLine(
					block.line,
					block.nextLine,
					bookId,
					block.chapterTitle,
					chapters,
					chapterMap,
					true,
					false
				);
		if (!highlight) continue;

		highlight.createTime = block.multiline
			? parseTimestampLine(block.following.find((line) => line.includes('⏱')) ?? '')
			: parseTimestampLine(block.nextLine);
		updated.push(highlight);
	}

	return {
		synckey: 0,
		updated,
		removed: [],
		chapters,
		book: {
			bookId,
			version: 0,
			format: '',
			soldout: 0,
			bookStatus: 0,
			cover: '',
			title: '',
			author: '',
			coverBoxInfo: {
				blurhash: '',
				colors: [],
				dominate_color: { hex: '', hsv: [] },
				custom_cover: '',
				custom_rec_cover: ''
			}
		}
	};
}

export function parseLocalPopularHighlights(content: string, bookId: string): {
	items: any[];
	chapters: any[];
} {
	const chapters: HighlightResponse['chapters'] = [];
	const items: any[] = [];
	const chapterMap: ChapterMap = new Map();
	for (const block of getHighlightBlocks(content)) {
		const highlight = block.multiline
			? parseMultilineHighlight(block, bookId, chapters, chapterMap, false, true)
			: parseHighlightLine(
					block.line,
					block.nextLine,
					bookId,
					block.chapterTitle,
					chapters,
					chapterMap,
					false,
					true
				);
		if (!highlight) continue;

		const countMatch = (block.multiline ? block.following.join('\n') : block.nextLine).match(
			POPULAR_COUNT_RE
		);
		items.push({
			bookId,
			bookmarkId: highlight.bookmarkId,
			chapterUid: highlight.chapterUid,
			range: highlight.range,
			markText: highlight.markText,
			totalCount: countMatch ? parseInt(countMatch[1], 10) : 0
		});
	}
	return { items, chapters };
}
