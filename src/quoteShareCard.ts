export interface QuoteShareContent {
	text: string;
	bookTitle: string;
	author?: string;
	cover?: string;
	chapterTitle?: string;
	createTime?: number;
}

export const QUOTE_SHARE_HEADING = '分享此刻';
export const QUOTE_SHARE_BRAND = 'OBSIDIAN WEREAD';

export const QUOTE_SHARE_TEMPLATES = [
	{ id: 'paper', name: '纸间', description: '纸本留白，以文字为主角' },
	{ id: 'cover', name: '书封', description: '书封侧栏，编辑式编排' },
	{ id: 'night', name: '夜读', description: '深色夜读，不对称引文' },
	{ id: 'linen', name: '素纸', description: '米白纸纹，墨色短章' }
] as const;
export type QuoteShareTemplate = (typeof QUOTE_SHARE_TEMPLATES)[number]['id'];
export const DEFAULT_QUOTE_SHARE_TEMPLATE: QuoteShareTemplate = 'paper';
export function resolveQuoteShareTemplate(value: unknown): QuoteShareTemplate {
	return QUOTE_SHARE_TEMPLATES.some((template) => template.id === value)
		? (value as QuoteShareTemplate)
		: DEFAULT_QUOTE_SHARE_TEMPLATE;
}

const WIDTH = 1080;
const MAX_HEIGHT = 12000;
const SERIF = '"Songti SC", "STSong", "Noto Serif CJK SC", serif';
const SANS = '-apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
export const QUOTE_SHARE_FONTS = [
	{ id: 'song', name: '宋体' },
	{ id: 'hei', name: '黑体' },
	{ id: 'kai', name: '楷体' }
] as const;
export type QuoteShareFont = (typeof QUOTE_SHARE_FONTS)[number]['id'];
const BODY_FONTS: Record<QuoteShareFont, string> = {
	song: '"Songti SC", "STSong", "Noto Serif CJK SC", "SimSun", serif',
	hei: '"PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif',
	kai: '"Kaiti SC", "STKaiti", "KaiTi", "BiauKai", ' + SERIF
};
export type QuoteShareVisibility = {
	header: boolean;
	cover: boolean;
	signature: boolean;
	bookTitle: boolean;
	author: boolean;
	chapter: boolean;
	date: boolean;
};
export function defaultQuoteShareVisibility(template: QuoteShareTemplate): QuoteShareVisibility {
	const show = template !== 'linen';
	return {
		header: show,
		cover: show,
		signature: show,
		bookTitle: show,
		author: show,
		chapter: show,
		date: show
	};
}

// Generate a repeatable paper sample once. Fine grain and translucent pulp fibers share the same tile.
let paperSample: HTMLCanvasElement | undefined;
function fillLinenPaper(ctx: CanvasRenderingContext2D): void {
	if (!paperSample) {
		const tile = createEl('canvas');
		const size = 512;
		tile.width = tile.height = size;
		const paper = tile.getContext('2d');
		if (!paper) return;
		let seed = 9173;
		const random = (): number => {
			seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
			return seed / 4294967296;
		};
		// Vary pulp density over larger patches so the grain survives preview downsampling.
		const cells = 32;
		const density = Array.from({ length: cells * cells }, () => (random() - 0.5) * 12);
		const sample = (x: number, y: number): number => density[(y % cells) * cells + (x % cells)];
		const grain = paper.createImageData(size, size);
		for (let i = 0; i < grain.data.length; i += 4) {
			const pixel = i / 4;
			const u = ((pixel % size) * cells) / size;
			const v = (Math.floor(pixel / size) * cells) / size;
			const x = Math.floor(u);
			const y = Math.floor(v);
			const dx = u - x;
			const dy = v - y;
			const upper = sample(x, y) * (1 - dx) + sample(x + 1, y) * dx;
			const lower = sample(x, y + 1) * (1 - dx) + sample(x + 1, y + 1) * dx;
			const tone = upper * (1 - dy) + lower * dy + (random() + random() - 1) * 17;
			grain.data[i] = 241 + tone;
			grain.data[i + 1] = 236 + tone;
			grain.data[i + 2] = 222 + tone;
			grain.data[i + 3] = 255;
		}
		paper.putImageData(grain, 0, 0);
		for (let i = 0; i < 3500; i++) {
			const x = random() * size;
			const y = random() * size;
			const length = 2 + random() * 14;
			const angle = random() * Math.PI * 2;
			paper.lineWidth = 0.5 + random();
			paper.strokeStyle = random() < 0.5 ? 'rgba(112,90,61,.14)' : 'rgba(255,255,248,.48)';
			paper.beginPath();
			paper.moveTo(x, y);
			paper.quadraticCurveTo(
				x + (length * Math.cos(angle)) / 2,
				y + (length * Math.sin(angle)) / 2 + 2,
				x + length * Math.cos(angle),
				y + length * Math.sin(angle)
			);
			paper.stroke();
		}
		paperSample = tile;
	}
	const pattern = ctx.createPattern(paperSample, 'repeat');
	if (pattern) {
		ctx.fillStyle = pattern;
		ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
	}
}
const oversize = (): never => {
	throw new Error('这段划线或来源信息过长，超过分享图片的安全尺寸，请选择较短的划线。');
};

/** Grapheme boundaries keep emoji sequences and combining marks intact on Canvas. */
function graphemes(text: string): string[] {
	const Segmenter = (
		Intl as unknown as {
			Segmenter?: new (
				locale: string,
				options: { granularity: string }
			) => { segment: (value: string) => Iterable<{ segment: string }> };
		}
	).Segmenter;
	if (Segmenter) {
		return Array.from(
			new Segmenter('zh', { granularity: 'grapheme' }).segment(text),
			(s) => s.segment
		);
	}
	const result: string[] = [];
	for (const point of Array.from(text)) {
		if (
			result.length &&
			(/^[\u0300-\u036f\ufe00-\ufe0f\u200d]$/.test(point) ||
				result[result.length - 1].endsWith('\u200d'))
		) {
			result[result.length - 1] += point;
		} else result.push(point);
	}
	return result;
}

/** Never truncate: retreat to a legal punctuation/word boundary before committing a soft line. */
function wrap(context: CanvasRenderingContext2D, text: string, width: number): string[] {
	const lines: string[] = [];
	const closing = /^[，。！？、；：）》」』】〉〕］｝,.!?;:%‰…—)\]}”’]/;
	const opening = /^[（《「『【〈〔［｛([{“‘]/;
	const latin = /^[a-zA-Z0-9_'’-]+$/;
	for (const paragraph of text.replace(/\r\n?/g, '\n').split('\n')) {
		const parts = graphemes(paragraph);
		if (!parts.length) lines.push('');
		let start = 0;
		while (start < parts.length) {
			let end = start;
			let value = '';
			while (end < parts.length && context.measureText(value + parts[end]).width <= width) {
				value += parts[end++];
			}
			if (end === start) oversize();
			if (end < parts.length) {
				const legal = (boundary: number, keepWords: boolean): boolean =>
					!closing.test(parts[boundary]) &&
					!opening.test(parts[boundary - 1]) &&
					(!keepWords ||
						!latin.test(parts[boundary - 1]) ||
						!latin.test(parts[boundary]));
				let boundary = end;
				while (boundary > start && !legal(boundary, true)) boundary--;
				// Split an over-wide word before relaxing punctuation rules.
				if (boundary === start) {
					boundary = end;
					while (boundary > start && !legal(boundary, false)) boundary--;
				}
				// A full line of punctuation can have no legal break. Keep the measured graphemes.
				if (boundary > start) end = boundary;
			}
			lines.push(parts.slice(start, end).join(''));
			start = end;
			if (lines.length > 160) oversize();
		}
		if (lines.length > 160) oversize();
	}
	return lines;
}

/** Fixed export colors are intentional: previews and downloaded PNGs share one artifact. */
export function renderQuoteShareCard(
	note: QuoteShareContent,
	options: {
		template?: QuoteShareTemplate;
		username?: string;
		cover?: CanvasImageSource;
		visibility?: Partial<QuoteShareVisibility>;
		font?: QuoteShareFont;
		fontScale?: number;
		fontFamily?: string;
		ownerDocument?: Document;
	} = {}
): HTMLCanvasElement {
	// DOM access stays inside this function so settings can import the template catalog in Node.
	const canvas = options.ownerDocument?.createElement('canvas') ?? createEl('canvas');
	canvas.width = WIDTH;
	const ctx = canvas.getContext('2d');
	if (!ctx) throw new Error('无法创建分享图片，请稍后重试。');
	const template = resolveQuoteShareTemplate(options.template);
	const night = template === 'night';
	const visible = { ...defaultQuoteShareVisibility(template), ...options.visibility };
	const editorial = template === 'cover';
	const spineVisible = editorial && visible.bookTitle;
	const linen = template === 'linen';
	const background = night ? '#24312d' : editorial ? '#eeece1' : linen ? '#f1ecde' : '#f4efe3';
	const ink = night ? '#e9eadc' : linen ? '#211f1b' : '#414437';
	const muted = night ? '#a6b49e' : '#838b73';
	const rule = night ? '#52604e' : '#c7cbb6';
	const x = spineVisible ? 395 : night ? 178 : 98;
	const textWidth = WIDTH - x - 98;
	const requestedScale = options.fontScale ?? 1;
	const scale = Number.isFinite(requestedScale)
		? Math.min(1.5, Math.max(0.75, requestedScale))
		: 1;
	const fontSize = (linen ? 42 : editorial ? 44 : 50) * scale;
	const lineHeight = (linen ? 80 : editorial ? 84 : 94) * scale;
	const top = visible.header ? (editorial ? 280 : night ? 366 : linen ? 208 : 410) : 98;
	const family = options.fontFamily
		? `${JSON.stringify(options.fontFamily)}, ${SERIF}`
		: BODY_FONTS[options.font ?? 'song'];
	const bodyFont = `${fontSize}px ${family}`;
	ctx.font = bodyFont;
	const quote = wrap(ctx, note.text, linen ? 864 : textWidth);
	const bodyX = linen
		? (WIDTH - Math.max(...quote.map((row) => ctx.measureText(row).width))) / 2
		: x;
	const metadataWidth = visible.cover ? WIDTH - x - 340 : textWidth;
	ctx.textBaseline = 'top';
	// Measure each source row in its final font; reserve the same advances and gaps when painting.
	const sourceRows: { value: string; size: number; serif: boolean; top: number }[] = [];
	let sourceBottom = 0;
	const sourceField = (
		value: string,
		size: number,
		advance: number,
		gap: number,
		serif = false
	): void => {
		ctx.font = `${size}px ${serif ? SERIF : SANS}`;
		if (sourceRows.length) sourceBottom += gap;
		for (const row of wrap(ctx, value, metadataWidth)) {
			const metrics = ctx.measureText(row);
			sourceRows.push({ value: row, size, serif, top: sourceBottom });
			sourceBottom += Math.max(advance, Math.ceil(metrics.actualBoundingBoxDescent));
		}
	};
	if (visible.bookTitle) sourceField(`《${note.bookTitle || '未命名书籍'}》`, 34, 48, 0, true);
	if (visible.author && note.author?.trim()) sourceField(note.author, 23, 34, 10);
	if (visible.chapter && note.chapterTitle?.trim()) sourceField(note.chapterTitle, 21, 32, 18);
	ctx.font = `23px ${SANS}`;
	const username = visible.signature
		? wrap(ctx, options.username?.trim() || '阅读者', textWidth)
		: [];
	const date = new Date(note.createTime ?? NaN);
	const dateText =
		visible.date &&
		typeof note.createTime === 'number' &&
		note.createTime > 0 &&
		Number.isFinite(date.getTime())
			? `${date.getFullYear()}.${String(date.getMonth() + 1).padStart(2, '0')}.${String(date.getDate()).padStart(2, '0')}`
			: '';
	const dateHeight = 28;
	const dateSpace = dateText ? (sourceBottom ? 22 : 0) + dateHeight : 0;
	const sourceHeight = Math.max(visible.cover ? 250 : 0, sourceBottom + dateSpace);
	const signatureSpace = visible.signature ? (sourceHeight ? 90 : 34) + username.length * 35 : 0;
	const footerHeight = sourceHeight + signatureSpace + 76;
	const sourceGap = sourceHeight || visible.signature ? (linen ? 72 : 140) : 0;
	ctx.font = `54px ${SERIF}`;
	const spine = spineVisible ? wrap(ctx, note.bookTitle || '未命名书籍', 234) : [];
	const spineTop = visible.header ? 290 : 98;
	const bodyHeight = quote.length * lineHeight;
	const fullLayout = Object.values(visible).every(Boolean);
	const height = Math.max(
		linen ? WIDTH : fullLayout ? 1440 : 0,
		top + bodyHeight + sourceGap + footerHeight,
		spine.length ? spineTop + spine.length * 86 + 210 : 0
	);
	const bodyY = linen ? top + (height - top - bodyHeight - sourceGap - footerHeight) / 2 : top;
	if (height > MAX_HEIGHT) oversize();
	canvas.height = Math.ceil(height);
	ctx.textBaseline = 'top';
	ctx.fillStyle = background;
	ctx.fillRect(0, 0, WIDTH, canvas.height);
	if (linen) fillLinenPaper(ctx);
	const text = (
		value: string,
		left: number,
		top: number,
		size: number,
		color = ink,
		serif = false
	): void => {
		ctx.fillStyle = color;
		ctx.font = `${size}px ${serif ? SERIF : SANS}`;
		ctx.fillText(value, left, top);
	};
	const brand = (top: number, size: number): void => {
		ctx.font = `${size}px ${SANS}`;
		text(QUOTE_SHARE_BRAND, 982 - ctx.measureText(QUOTE_SHARE_BRAND).width, top, size, muted);
	};
	const line = (left: number, top: number, right: number, color = rule): void => {
		ctx.strokeStyle = color;
		ctx.lineWidth = 1.5;
		ctx.beginPath();
		ctx.moveTo(left, top);
		ctx.lineTo(right, top);
		ctx.stroke();
	};
	if (spineVisible) {
		ctx.fillStyle = '#b7c3aa';
		ctx.fillRect(0, 0, 330, height);
		spine.forEach((value, i) => text(value, 48, spineTop + i * 86, 54, '#34412e', true));
		line(48, height - 115, 282, '#7c8c6f');
	}
	if (visible.header && editorial) {
		if (spineVisible) {
			line(48, 110, 282, '#7c8c6f');
			text('READING', 48, 140, 17, '#526647');
			text('COLLECTION', 48, 169, 17, '#526647');
		}
		text(QUOTE_SHARE_HEADING, spineVisible ? 48 : x, 62, 23, '#526647');
		brand(92, 19);
		text('书页有尽，回响悠长。', x, 165, 25, muted, true);
	} else if (visible.header && night) {
		ctx.fillStyle = '#c4b28b';
		ctx.beginPath();
		ctx.arc(115, 112, 18, 0, Math.PI * 2);
		ctx.fill();
		ctx.fillStyle = background;
		ctx.beginPath();
		ctx.arc(106, 107, 18, 0, Math.PI * 2);
		ctx.fill();
		text(QUOTE_SHARE_HEADING, 158, 98, 21, '#c4c9b4');
		brand(102, 19);
		text('留一盏灯，给心里的句子。', 98, 267, 22, muted, true);
		ctx.strokeStyle = '#899271';
		ctx.beginPath();
		ctx.moveTo(129, bodyY - 12);
		ctx.lineTo(129, bodyY + quote.length * lineHeight);
		ctx.stroke();
	} else if (visible.header) {
		text(QUOTE_SHARE_HEADING, 98, 105, 24, muted, true);
		brand(110, 15);
		line(98, 174, 982);
		if (!linen) text('“', 98, 266, 116, '#a2a58b', true);
	}
	ctx.fillStyle = ink;
	ctx.font = bodyFont;
	quote.forEach((value, i) => ctx.fillText(value, bodyX, bodyY + i * lineHeight));
	const sourceY = height - footerHeight;
	sourceRows.forEach((row) =>
		text(row.value, x, sourceY + row.top, row.size, row.serif ? ink : muted, row.serif)
	);
	if (dateText) text(dateText, x, sourceY + sourceHeight - dateHeight, 20, muted);
	const box = { x: 802, y: sourceY + sourceHeight - 250, width: 180, height: 250 };
	let drawn = false;
	if (visible.cover && options.cover) {
		const source = options.cover as unknown as Record<string, unknown>;
		const dimension = (keys: string[]): number => {
			for (const key of keys) {
				const value = source[key];
				if (typeof value === 'number' && value > 0) return value;
				if (value && typeof value === 'object' && 'baseVal' in value) {
					const length = (value as { baseVal: { value: number } }).baseVal.value;
					if (length > 0) return length;
				}
			}
			return 0;
		};
		const width = dimension(['naturalWidth', 'videoWidth', 'displayWidth', 'width']);
		const coverHeight = dimension(['naturalHeight', 'videoHeight', 'displayHeight', 'height']);
		if (width && coverHeight) {
			const scale = Math.min(box.width / width, box.height / coverHeight);
			try {
				ctx.drawImage(
					options.cover,
					box.x + (box.width - width * scale) / 2,
					box.y + (box.height - coverHeight * scale),
					width * scale,
					coverHeight * scale
				);
				drawn = true;
			} catch {
				/* A failed image still yields a readable typographic source card. */
			}
		}
	}
	if (visible.cover && !drawn) {
		ctx.fillStyle = night ? '#37483c' : '#dce0cf';
		ctx.fillRect(box.x, box.y, box.width, box.height);
		line(box.x + 20, box.y + 32, box.x + box.width - 20, muted);
		text('书', box.x + 55, box.y + 77, 72, muted, true);
		text('阅读 · 留存', box.x + 28, box.y + 204, 18, muted);
	}
	const footerY = sourceY + sourceHeight + (sourceHeight ? 46 : 0);
	if (visible.signature) line(x, footerY, 982);
	username.forEach((value, i) =>
		text(value, x, footerY + 34 + i * 35, 23, night ? '#c4b28b' : muted)
	);
	return canvas;
}
