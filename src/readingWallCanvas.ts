/** PNG renderers for the reading wall. Palettes are fixed per background so the preview and the saved file are one artifact. */
import {
	MONTH_LABELS,
	fallbackColors,
	formatBadgeHours,
	formatReadingHours,
	formatTotalHours,
	POSTER_COVER_RATIO,
	posterGrid,
	rankReadingWall,
	readingWallMonths,
	statusLabel,
	topTitle,
	type ReadingWallBook,
	type ReadingWallOrientation,
	type ReadingWallShareOptions,
	type ReadingWallSummary,
	type ReadingWallTemplate,
	DEFAULT_READING_WALL_SHARE
} from './readingWall';

export const READING_WALL_BRAND = 'OBSIDIAN WEREAD';
const WIDTH = 1080;
const MAX_HEIGHT = 16000;
const SERIF = '"Songti SC", "STSong", "Noto Serif CJK SC", serif';
const SANS = '-apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';

export interface ReadingWallCanvasInput {
	template: ReadingWallTemplate;
	orientation?: ReadingWallOrientation;
	year: number;
	books: ReadingWallBook[];
	summary: ReadingWallSummary;
	covers?: Map<string, CanvasImageSource>;
	/** Image contents; defaults show everything on the template's own background. */
	options?: ReadingWallShareOptions;
	/** Already resolved signature text; empty hides it. */
	signature?: string;
}

type Ctx = CanvasRenderingContext2D;

export interface WallPalette {
	bg: [string, string];
	card: string;
	cell: string;
	ink: string;
	muted: string;
	faint: string;
	accent: string;
	accentInk: string;
	rule: string;
	dark: boolean;
}

export type WallPaletteId = 'light' | 'ink' | 'forest' | 'wine';
export const WALL_PALETTES: Record<WallPaletteId, WallPalette> = {
	light: {
		bg: ['#f3f1ec', '#f3f1ec'],
		card: '#ffffff',
		cell: '#f6f5f2',
		ink: '#2b2a27',
		muted: '#8a867d',
		faint: '#bdb8ad',
		accent: '#2f6fd6',
		accentInk: '#ffffff',
		rule: 'rgba(0,0,0,0.08)',
		dark: false
	},
	ink: {
		bg: ['#151515', '#151515'],
		card: '#1f1f1f',
		cell: '#272727',
		ink: '#f4efe6',
		muted: '#9d968a',
		faint: '#5f5a52',
		accent: '#f2c879',
		accentInk: '#151515',
		rule: '#2c2c2c',
		dark: true
	},
	forest: {
		bg: ['#16221d', '#22332b'],
		card: '#22312a',
		cell: '#2a3b33',
		ink: '#e9eadc',
		muted: '#a6b49e',
		faint: '#617060',
		accent: '#d6c08c',
		accentInk: '#1b261f',
		rule: 'rgba(214,192,140,0.2)',
		dark: true
	},
	wine: {
		bg: ['#1a0b0e', '#3a141a'],
		card: '#2a1015',
		cell: 'rgba(255,255,255,0.05)',
		ink: '#f4e9e4',
		muted: '#c6b2ad',
		faint: '#7d5f5f',
		accent: '#e3b866',
		accentInk: '#3a141a',
		rule: 'rgba(232,194,122,0.18)',
		dark: true
	}
};
const TEMPLATE_BACKGROUND: Record<ReadingWallTemplate, WallPaletteId> = {
	calendar: 'light',
	poster: 'ink',
	top10: 'wine'
};

const channels = (hex: string): [number, number, number] => [
	parseInt(hex.slice(1, 3), 16),
	parseInt(hex.slice(3, 5), 16),
	parseInt(hex.slice(5, 7), 16)
];
const toHex = (rgb: number[]): string =>
	'#' + rgb.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
/** Linear mix: `amount` 0 keeps `a`, 1 gives `b`. */
const mix = (a: string, b: string, amount: number): string => {
	const x = channels(a);
	const y = channels(b);
	return toHex(x.map((v, i) => v + (y[i] - v) * amount));
};
const luminance = (hex: string): number => {
	const [r, g, b] = channels(hex).map((v) => {
		const c = v / 255;
		return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
	});
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

/** Derive a full palette from two user colors; text doubles as the accent. */
export function customPalette(background: string, textColor: string): WallPalette {
	const dark = luminance(background) < 0.35;
	return {
		bg: [background, background],
		card: mix(background, '#ffffff', dark ? 0.06 : 0.6),
		cell: dark ? mix(background, '#ffffff', 0.1) : mix(background, textColor, 0.04),
		ink: textColor,
		muted: mix(textColor, background, 0.4),
		faint: mix(textColor, background, 0.65),
		accent: textColor,
		accentInk: background,
		rule: mix(textColor, background, 0.85),
		dark
	};
}

/** The palette an export uses for its template and share options. */
export function resolveWallPalette(
	template: ReadingWallTemplate,
	options: ReadingWallShareOptions
): WallPalette {
	if (options.background === 'custom')
		return customPalette(options.customBackground, options.customText);
	return WALL_PALETTES[
		options.background === 'default' ? TEMPLATE_BACKGROUND[template] : options.background
	];
}

function paintBackground(ctx: Ctx, palette: WallPalette, w: number, h: number): void {
	const gradient = ctx.createLinearGradient(0, 0, 0, h);
	gradient.addColorStop(0, palette.bg[0]);
	gradient.addColorStop(Math.min(1, 600 / h), palette.bg[1]);
	gradient.addColorStop(1, palette.bg[1]);
	ctx.fillStyle = gradient;
	ctx.fillRect(0, 0, w, h);
}

/** Footer: signature (emphasized), optional stats, optional brand on the right. */
function drawFooter(
	ctx: Ctx,
	input: ReadingWallCanvasInput,
	palette: WallPalette,
	parts: { left: number; right: number; y: number; size: number; stats: string[] }
): void {
	const options = input.options ?? DEFAULT_READING_WALL_SHARE;
	const brandWidth = options.showBrand ? 260 : 0;
	let x = parts.left;
	const max = parts.right - parts.left - brandWidth;
	const signature = options.showSignature ? (input.signature ?? '').trim() : '';
	if (signature) {
		x += text(ctx, signature, x, parts.y, parts.size, palette.ink, {
			weight: 700,
			max: max * 0.5
		});
		if (parts.stats.length) x += text(ctx, '　·　', x, parts.y, parts.size, palette.muted);
	}
	if (parts.stats.length)
		text(ctx, parts.stats.join(' · '), x, parts.y, parts.size, palette.muted, {
			max: Math.max(40, parts.left + max - x)
		});
	if (options.showBrand) {
		spacing(ctx, '3px');
		text(ctx, READING_WALL_BRAND, parts.right, parts.y + 2, parts.size - 2, palette.muted, {
			align: 'right'
		});
		spacing(ctx, '0px');
	}
}

const optionsOf = (input: ReadingWallCanvasInput): ReadingWallShareOptions =>
	input.options ?? DEFAULT_READING_WALL_SHARE;
const paletteOf = (input: ReadingWallCanvasInput): WallPalette =>
	resolveWallPalette(input.template, optionsOf(input));
const calendarStats = (input: ReadingWallCanvasInput): string[] => [
	`读完 ${input.summary.count} 本`,
	...(optionsOf(input).showReadingTime
		? [`阅读 ${formatTotalHours(input.summary.readingTime)} 小时`]
		: [])
];

function roundRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number): void {
	const radius = Math.min(r, w / 2, h / 2);
	ctx.beginPath();
	ctx.moveTo(x + radius, y);
	ctx.arcTo(x + w, y, x + w, y + h, radius);
	ctx.arcTo(x + w, y + h, x, y + h, radius);
	ctx.arcTo(x, y + h, x, y, radius);
	ctx.arcTo(x, y, x + w, y, radius);
	ctx.closePath();
}

function font(ctx: Ctx, size: number, weight = 400, serif = false): void {
	ctx.font = `${weight} ${size}px ${serif ? SERIF : SANS}`;
}

function spacing(ctx: Ctx, value: string): void {
	const target = ctx as Ctx & { letterSpacing?: string };
	if ('letterSpacing' in target) target.letterSpacing = value;
}

function ellipsize(ctx: Ctx, text: string, max: number): string {
	if (ctx.measureText(text).width <= max) return text;
	const chars = Array.from(text);
	while (chars.length && ctx.measureText(chars.join('') + '…').width > max) chars.pop();
	return chars.join('') + '…';
}

/** Character wrapping capped at `lines`; the last kept line is ellipsized. */
function wrapLines(ctx: Ctx, text: string, max: number, lines: number): string[] {
	const result: string[] = [];
	let current = '';
	const chars = Array.from(text);
	for (let i = 0; i < chars.length; i++) {
		if (ctx.measureText(current + chars[i]).width > max && current) {
			if (result.length === lines - 1) {
				result.push(ellipsize(ctx, current + chars.slice(i).join(''), max));
				return result;
			}
			result.push(current);
			current = '';
		}
		current += chars[i];
	}
	if (current) result.push(current);
	return result;
}

function imageSize(image: CanvasImageSource): [number, number] {
	const source = image as unknown as Record<string, unknown>;
	const read = (keys: string[]): number => {
		for (const key of keys) {
			const value = source[key];
			if (typeof value === 'number' && value > 0) return value;
		}
		return 0;
	};
	return [
		read(['naturalWidth', 'videoWidth', 'width']),
		read(['naturalHeight', 'videoHeight', 'height'])
	];
}

function drawCover(
	ctx: Ctx,
	book: ReadingWallBook,
	covers: Map<string, CanvasImageSource> | undefined,
	x: number,
	y: number,
	w: number,
	h: number,
	r = 6,
	titleTop = 0.12
): void {
	ctx.save();
	roundRect(ctx, x, y, w, h, r);
	ctx.clip();
	const image = covers?.get(book.bookId);
	let drawn = false;
	if (image) {
		const [iw, ih] = imageSize(image);
		if (iw && ih) {
			const scale = Math.max(w / iw, h / ih);
			try {
				ctx.drawImage(
					image,
					x + (w - iw * scale) / 2,
					y + (h - ih * scale) / 2,
					iw * scale,
					ih * scale
				);
				drawn = true;
			} catch {
				/* A broken image falls back to a typographic cover. */
			}
		}
	}
	if (!drawn) {
		const [dark, light] = fallbackColors(book.bookId);
		const gradient = ctx.createLinearGradient(x, y, x + w, y + h);
		gradient.addColorStop(0, light);
		gradient.addColorStop(1, dark);
		ctx.fillStyle = gradient;
		ctx.fillRect(x, y, w, h);
		if (titleTop < 0) {
			ctx.restore();
			return;
		}
		ctx.fillStyle = '#ffffff';
		const size = Math.max(12, Math.round(w / 6));
		font(ctx, size, 700, true);
		ctx.textBaseline = 'top';
		wrapLines(ctx, book.title, w * 0.8, 3).forEach((line, i) =>
			ctx.fillText(line, x + w * 0.1, y + h * titleTop + i * size * 1.3)
		);
	}
	ctx.restore();
}

function canvasFor(height: number, width = WIDTH): [HTMLCanvasElement, Ctx] {
	if (height > MAX_HEIGHT)
		throw new Error('这一年的书太多，超出图片的安全尺寸，请改用其他模板。');
	const canvas = createEl('canvas');
	canvas.width = width;
	canvas.height = Math.ceil(height);
	const ctx = canvas.getContext('2d');
	if (!ctx) throw new Error('无法创建图片，请稍后重试。');
	ctx.textBaseline = 'top';
	return [canvas, ctx];
}

function text(
	ctx: Ctx,
	value: string,
	x: number,
	y: number,
	size: number,
	color: string,
	options: { weight?: number; serif?: boolean; align?: CanvasTextAlign; max?: number } = {}
): number {
	font(ctx, size, options.weight ?? 400, options.serif);
	ctx.fillStyle = color;
	ctx.textAlign = options.align ?? 'left';
	const shown = options.max ? ellipsize(ctx, value, options.max) : value;
	ctx.fillText(shown, x, y);
	const width = ctx.measureText(shown).width;
	ctx.textAlign = 'left';
	return width;
}

// ---------- 月历墙 ----------
function renderCalendar(input: ReadingWallCanvasInput): HTMLCanvasElement {
	const outer = 48;
	const pad = 44;
	const cardW = WIDTH - outer * 2;
	const labelW = 76;
	const coverW = 96;
	const coverH = 128;
	const gap = 12;
	const rowGap = 26;
	const stripW = cardW - pad * 2 - labelW;
	const perRow = Math.max(1, Math.floor((stripW + gap) / (coverW + gap)));
	const months = readingWallMonths(input.books);
	const rowH = months.map((list) =>
		list.length ? Math.ceil(list.length / perRow) * (coverH + gap) - gap : 30
	);
	const headH = 110;
	const cardH = pad + headH + rowH.reduce((x, y) => x + y, 0) + rowGap * 11 + pad;
	const [canvas, ctx] = canvasFor(outer + cardH + 90);
	const palette = paletteOf(input);
	const { ink, muted, accent } = palette;
	paintBackground(ctx, palette, WIDTH, canvas.height);
	ctx.save();
	ctx.shadowColor = palette.dark ? 'rgba(0,0,0,0.35)' : 'rgba(0,0,0,0.08)';
	ctx.shadowBlur = 30;
	ctx.shadowOffsetY = 8;
	roundRect(ctx, outer, outer, cardW, cardH, 24);
	ctx.fillStyle = palette.card;
	ctx.fill();
	ctx.restore();
	const left = outer + pad;
	const right = outer + cardW - pad;
	const top = outer + pad;
	const yearW = text(ctx, String(input.year), left, top, 56, ink, { weight: 700 });
	text(ctx, '年度书墙', left + yearW + 14, top + 24, 28, muted);
	font(ctx, 22, 400);
	const unitW = ctx.measureText('本').width;
	text(ctx, '本', right, top + 22, 22, muted, { align: 'right' });
	text(ctx, String(input.summary.count), right - unitW - 6, top + 6, 46, accent, {
		weight: 700,
		align: 'right'
	});
	let y = top + headH;
	months.forEach((list, month) => {
		text(ctx, MONTH_LABELS[month], left, y + 2, 24, ink, { weight: 700 });
		if (list.length) text(ctx, String(list.length), left, y + 36, 19, muted);
		else text(ctx, `${MONTH_LABELS[month]} · 无`, left + labelW, y + 4, 20, palette.faint);
		list.forEach((book, i) => {
			const cx = left + labelW + (i % perRow) * (coverW + gap);
			const cy = y + Math.floor(i / perRow) * (coverH + gap);
			drawCover(ctx, book, input.covers, cx, cy, coverW, coverH, 6);
		});
		y += rowH[month] + rowGap;
	});
	drawFooter(ctx, input, palette, {
		left: outer + 4,
		right: WIDTH - outer,
		y: canvas.height - 62,
		size: 18,
		stats: calendarStats(input)
	});
	return canvas;
}

/** One column per month; columns grow downward and the card ends at the tallest month. */
function renderCalendarVertical(input: ReadingWallCanvasInput): HTMLCanvasElement {
	const W = TOP10_WIDTH;
	const outer = 48;
	const pad = 44;
	const cardW = W - outer * 2;
	const gap = 14;
	const coverGap = 12;
	const colW = (cardW - pad * 2 - gap * 11) / 12;
	const coverH = Math.round(colW * (4 / 3));
	const months = readingWallMonths(input.books);
	const tallest = Math.max(1, ...months.map((list) => list.length));
	const headH = 110;
	const labelH = 70;
	const columnH = labelH + tallest * (coverH + coverGap) - coverGap;
	const cardH = pad + headH + columnH + pad;
	const [canvas, ctx] = canvasFor(outer + cardH + 90, W);
	const palette = paletteOf(input);
	const { ink, muted, accent } = palette;
	paintBackground(ctx, palette, W, canvas.height);
	ctx.save();
	ctx.shadowColor = palette.dark ? 'rgba(0,0,0,0.35)' : 'rgba(0,0,0,0.08)';
	ctx.shadowBlur = 30;
	ctx.shadowOffsetY = 8;
	roundRect(ctx, outer, outer, cardW, cardH, 24);
	ctx.fillStyle = palette.card;
	ctx.fill();
	ctx.restore();
	const left = outer + pad;
	const right = outer + cardW - pad;
	const top = outer + pad;
	const yearW = text(ctx, String(input.year), left, top, 56, ink, { weight: 700 });
	text(ctx, '年度书墙', left + yearW + 14, top + 24, 28, muted);
	font(ctx, 22, 400);
	const unitW = ctx.measureText('本').width;
	text(ctx, '本', right, top + 22, 22, muted, { align: 'right' });
	text(ctx, String(input.summary.count), right - unitW - 6, top + 6, 46, accent, {
		weight: 700,
		align: 'right'
	});
	const y0 = top + headH;
	months.forEach((list, month) => {
		const x = left + month * (colW + gap);
		roundRect(ctx, x - 4, y0 - 6, colW + 8, columnH + 14, 12);
		ctx.fillStyle = palette.cell;
		ctx.fill();
		const cx = x + colW / 2;
		text(ctx, MONTH_LABELS[month], cx, y0 + 6, 24, list.length ? ink : muted, {
			weight: 700,
			align: 'center'
		});
		text(
			ctx,
			list.length ? `${list.length} 本` : '无',
			cx,
			y0 + 38,
			17,
			list.length ? muted : palette.faint,
			{ align: 'center' }
		);
		list.forEach((book, i) => {
			drawCover(
				ctx,
				book,
				input.covers,
				x,
				y0 + labelH + i * (coverH + coverGap),
				colW,
				coverH,
				6
			);
		});
	});
	drawFooter(ctx, input, palette, {
		left: outer + 4,
		right: W - outer,
		y: canvas.height - 62,
		size: 18,
		stats: calendarStats(input)
	});
	return canvas;
}

// ---------- 海报 ----------
function renderPoster(input: ReadingWallCanvasInput): HTMLCanvasElement {
	const pad = 60;
	const gap = 14;
	const layout = posterGrid(input.books);
	const mapW = WIDTH - pad * 2;
	// Every cover has the same size; the last row is centered.
	const coverW = (mapW - gap * (layout.columns - 1)) / layout.columns;
	const coverH = coverW * POSTER_COVER_RATIO;
	const mapH = layout.rows.length * (coverH + gap) - (layout.rows.length ? gap : 0);
	const headerH = 230;
	const footerH = 120;
	const [canvas, ctx] = canvasFor(pad + headerH + mapH + footerH);
	const palette = paletteOf(input);
	paintBackground(ctx, palette, WIDTH, canvas.height);
	const cream = palette.ink;
	const gold = palette.accent;
	const muted = palette.muted;
	text(ctx, String(input.year), pad - 4, pad - 10, 136, cream, { weight: 900 });
	spacing(ctx, '6px');
	text(ctx, 'MY READING YEAR', pad, pad + 150, 20, muted);
	spacing(ctx, '0px');
	const kpis: [string, string][] = [[String(input.summary.count), '本读完']];
	if (optionsOf(input).showReadingTime)
		kpis.push([formatTotalHours(input.summary.readingTime), '小时']);
	if (input.summary.topCategory) kpis.push([input.summary.topCategory, '最常读']);
	let right = WIDTH - pad;
	for (const [value, label] of [...kpis].reverse()) {
		font(ctx, 46, 800);
		const width = Math.max(ctx.measureText(value).width, 60);
		text(ctx, value, right, pad + 70, 46, gold, { weight: 800, align: 'right' });
		text(ctx, label, right, pad + 128, 18, muted, { align: 'right' });
		right -= width + 44;
	}
	let y = pad + headerH;
	let rank = 0;
	layout.rows.forEach((row) => {
		const w = coverW;
		const h = coverH;
		const offset = ((layout.columns - row.length) * (coverW + gap)) / 2;
		row.forEach((book, i) => {
			rank += 1;
			const x = pad + offset + i * (w + gap);
			// Fallback titles start below the TOP badge so the two never overlap.
			drawCover(ctx, book, input.covers, x, y, w, h, 8, 0.2);
			if (rank <= 3 && book.readingTime > 0) {
				const label = `TOP ${rank}`;
				const size = Math.max(16, Math.round(w / 14));
				font(ctx, size, 800);
				const lw = ctx.measureText(label).width + size * 1.2;
				roundRect(ctx, x + 12, y + 12, lw, size * 1.7, size * 0.85);
				ctx.fillStyle = gold;
				ctx.fill();
				text(
					ctx,
					label,
					x + 12 + size * 0.6,
					y + 12 + size * 0.35,
					size,
					palette.accentInk,
					{ weight: 800 }
				);
			}
		});
		y += h + gap;
	});
	const footY = canvas.height - footerH + 36;
	ctx.fillStyle = palette.rule;
	ctx.fillRect(pad, footY, WIDTH - pad * 2, 1);
	drawFooter(ctx, input, palette, {
		left: pad,
		right: WIDTH - pad,
		y: footY + 28,
		size: 18,
		stats: layout.hidden ? [`另有 ${layout.hidden} 本未展示`] : []
	});
	return canvas;
}

// ---------- 年度十本 ----------
/** Leaf positions in a 60x120 box; shared by the panel SVG and the PNG. */
export const LAUREL_LEAVES = Array.from({ length: 8 }, (_, i) => {
	const angle = -80 + i * 20;
	const radians = (angle * Math.PI) / 180;
	const x = Math.round((44 - Math.cos(radians) * 30) * 10) / 10;
	const y = Math.round((62 + Math.sin(radians) * 48) * 10) / 10;
	return { x, y, angle: angle + 70 };
});
export const TOP10_WIDTH = 1600;
const GOLD = '#e3b866';

function drawLaurel(
	ctx: Ctx,
	x: number,
	y: number,
	scale: number,
	mirror: boolean,
	color = GOLD
): void {
	ctx.save();
	ctx.translate(x, y);
	ctx.scale(mirror ? -scale : scale, scale);
	ctx.strokeStyle = color;
	ctx.fillStyle = color;
	ctx.lineWidth = 1.6;
	ctx.beginPath();
	ctx.moveTo(44, 10);
	ctx.quadraticCurveTo(8, 62, 44, 114);
	ctx.stroke();
	for (const leaf of LAUREL_LEAVES) {
		ctx.save();
		ctx.translate(leaf.x, leaf.y);
		ctx.rotate((leaf.angle * Math.PI) / 180);
		ctx.beginPath();
		ctx.ellipse(0, 0, 3.4, 8.5, 0, 0, Math.PI * 2);
		ctx.fill();
		ctx.restore();
	}
	ctx.restore();
}

/** Dark triangle with the rank in the top-left corner, score chip in the top-right. */
function drawRankChips(
	ctx: Ctx,
	book: ReadingWallBook,
	rank: number,
	x: number,
	y: number,
	w: number,
	big: boolean,
	palette: WallPalette,
	showTime: boolean
): void {
	const size = big ? 86 : 58;
	ctx.save();
	roundRect(ctx, x, y, w, size, big ? 8 : 6);
	ctx.clip();
	ctx.beginPath();
	ctx.moveTo(x, y);
	ctx.lineTo(x + size, y);
	ctx.lineTo(x, y + size);
	ctx.closePath();
	ctx.fillStyle = big ? palette.accent : 'rgba(20,10,12,0.82)';
	ctx.fill();
	ctx.restore();
	text(
		ctx,
		String(rank),
		x + (big ? 10 : 6),
		y + 2,
		big ? 40 : 28,
		big ? palette.accentInk : '#ffffff',
		{
			weight: 600
		}
	);
	if (!showTime) return;
	const chip = formatBadgeHours(book.readingTime);
	const fs = big ? 26 : 19;
	font(ctx, fs, 800);
	const cw = ctx.measureText(chip).width + (big ? 18 : 12);
	const ch = fs + (big ? 12 : 8);
	roundRect(ctx, x + w - cw - (big ? 12 : 6), y + (big ? 12 : 6), cw, ch, 5);
	ctx.fillStyle = '#f2a531';
	ctx.fill();
	text(
		ctx,
		chip,
		x + w - cw - (big ? 12 : 6) + (big ? 9 : 6),
		y + (big ? 12 : 6) + (big ? 6 : 4),
		fs,
		'#2b1a05',
		{ weight: 800 }
	);
}

function renderTop10(input: ReadingWallCanvasInput): HTMLCanvasElement {
	const W = TOP10_WIDTH;
	const ranked = rankReadingWall(input.books, 10);
	const pad = 110;
	const heroW = 330;
	const heroH = Math.round(heroW * 1.38);
	const gridX = pad + heroW + 90;
	const cols = 3;
	const colGap = 44;
	const colW = (W - pad - gridX - colGap * (cols - 1)) / cols;
	const coverW = 118;
	const coverH = Math.round(coverW * 1.38);
	const rowGap = 46;
	const bodyY = 400;
	const gridRows = Math.ceil(Math.max(0, ranked.length - 1) / cols);
	const gridH = gridRows ? gridRows * (coverH + rowGap) - rowGap : 0;
	const bodyH = Math.max(heroH + 150, gridH);
	const [canvas, ctx] = canvasFor(bodyY + bodyH + 150, W);
	const palette = paletteOf(input);
	const isWine = palette === WALL_PALETTES.wine;
	const showTime = optionsOf(input).showReadingTime;
	paintBackground(ctx, palette, W, canvas.height);
	if (palette.dark) {
		const glow = ctx.createRadialGradient(W * 0.82, 260, 40, W * 0.82, 260, 760);
		const tint = isWine
			? '120,40,52'
			: palette === WALL_PALETTES.forest
				? '60,100,80'
				: channels(mix(palette.bg[1], '#ffffff', 0.25)).join(',');
		glow.addColorStop(0, `rgba(${tint},0.5)`);
		glow.addColorStop(1, `rgba(${tint},0)`);
		ctx.fillStyle = glow;
		ctx.fillRect(0, 0, W, canvas.height);
		ctx.strokeStyle = 'rgba(255,255,255,0.03)';
		ctx.lineWidth = 110;
		for (const [cx, cy, rx, ry] of [
			[W * 0.95, 620, 620, 300],
			[W * 0.05, canvas.height + 60, 520, 260]
		]) {
			ctx.beginPath();
			ctx.ellipse(cx, cy, rx, ry, -0.2, 0, Math.PI * 2);
			ctx.stroke();
		}
	}
	spacing(ctx, '18px');
	text(ctx, `微信读书 ${input.year}`, W / 2 + 9, 116, 34, palette.accent, {
		serif: true,
		align: 'center'
	});
	spacing(ctx, '4px');
	const titleText = `我的${topTitle(ranked.length)}`;
	font(ctx, 76, 900, true);
	const tw = ctx.measureText(titleText).width;
	const titleGrad = ctx.createLinearGradient(0, 170, 0, 260);
	titleGrad.addColorStop(0, '#fbe7b5');
	titleGrad.addColorStop(0.6, '#d7a656');
	titleGrad.addColorStop(1, '#b88437');
	ctx.fillStyle = isWine ? titleGrad : palette.accent;
	ctx.textAlign = 'center';
	ctx.fillText(titleText, W / 2 + 2, 172);
	ctx.textAlign = 'left';
	spacing(ctx, '0px');
	drawLaurel(ctx, W / 2 - tw / 2 - 150, 88, 1.6, false, palette.accent);
	drawLaurel(ctx, W / 2 + tw / 2 + 150, 88, 1.6, true, palette.accent);
	const cream = palette.ink;
	const muted = palette.muted;
	const meta = (book: ReadingWallBook): string =>
		[book.author, book.category, statusLabel(book)].filter(Boolean).join(' / ');
	const first = ranked[0];
	if (first) {
		drawCover(ctx, first, input.covers, pad, bodyY, heroW, heroH, 8, 0.3);
		roundRect(ctx, pad, bodyY, heroW, heroH, 8);
		ctx.strokeStyle = palette.accent;
		ctx.lineWidth = 3;
		ctx.stroke();
		drawRankChips(ctx, first, 1, pad, bodyY, heroW, true, palette, showTime);
		font(ctx, 36, 700);
		ctx.fillStyle = cream;
		const lines = wrapLines(ctx, first.title, heroW, 2);
		lines.forEach((line, i) => ctx.fillText(line, pad, bodyY + heroH + 34 + i * 46));
		font(ctx, 24, 400);
		ctx.fillStyle = muted;
		wrapLines(ctx, meta(first), heroW, 2).forEach((line, i) =>
			ctx.fillText(line, pad, bodyY + heroH + 46 + lines.length * 46 + i * 34)
		);
	}
	const textW = colW - coverW - 22;
	ranked.slice(1).forEach((book, index) => {
		const x = gridX + (index % cols) * (colW + colGap);
		const y = bodyY + Math.floor(index / cols) * (coverH + rowGap);
		drawCover(ctx, book, input.covers, x, y, coverW, coverH, 6, 0.36);
		drawRankChips(ctx, book, index + 2, x, y, coverW, false, palette, showTime);
		const tx = x + coverW + 22;
		font(ctx, 28, 700);
		ctx.fillStyle = cream;
		const titleLines = wrapLines(ctx, book.title, textW, 2);
		titleLines.forEach((line, i) => ctx.fillText(line, tx, y + 2 + i * 38));
		font(ctx, 21, 400);
		ctx.fillStyle = muted;
		wrapLines(ctx, meta(book), textW, 3).forEach((line, i) =>
			ctx.fillText(line, tx, y + 14 + titleLines.length * 38 + i * 31)
		);
	});
	const footY = canvas.height - 92;
	ctx.fillStyle = palette.rule;
	ctx.fillRect(pad, footY, W - pad * 2, 1);
	drawFooter(ctx, input, palette, {
		left: pad,
		right: W - pad,
		y: footY + 28,
		size: 20,
		stats: [
			`共读完 ${input.summary.count} 本`,
			...(showTime ? ['角标为阅读时长'] : []),
			'按阅读时长排序'
		]
	});
	return canvas;
}

export function renderReadingWallCanvas(input: ReadingWallCanvasInput): HTMLCanvasElement {
	if (!input.books.length) throw new Error('这一年还没有可展示的书');
	if (input.template === 'poster') return renderPoster(input);
	if (input.template === 'top10') return renderTop10(input);
	return input.orientation === 'vertical' ? renderCalendarVertical(input) : renderCalendar(input);
}
