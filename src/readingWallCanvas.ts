/** PNG renderers for the reading wall. Palettes are fixed per background so the preview and the saved file are one artifact. */
import {
	fallbackColors,
	formatBadgeHours,
	formatReadingHours,
	formatTotalHours,
	POSTER_COVER_RATIO,
	posterGrid,
	rankReadingWall,
	readingWallSections,
	readingWallYearLabel,
	ALL_YEARS,
	type ReadingWallYear,
	statusLabel,
	topTitle,
	type ReadingWallBook,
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
	year: ReadingWallYear;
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
	'#' +
	rgb
		.map((v) =>
			Math.round(Math.max(0, Math.min(255, v)))
				.toString(16)
				.padStart(2, '0')
		)
		.join('');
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
	// Digit and Latin runs ("2026年", "10日", "e3") wrap as one unit so dates never split.
	const tokens = text.match(/[A-Za-z0-9.]+[年月日]?|[\s\S]/gu) ?? [];
	const result: string[] = [];
	let current = '';
	for (let i = 0; i < tokens.length; i++) {
		const token = tokens[i];
		if (ctx.measureText(current + token).width > max && current.trim()) {
			if (result.length === lines - 1) {
				result.push(ellipsize(ctx, current + tokens.slice(i).join(''), max));
				return result;
			}
			result.push(current.trimEnd());
			current = '';
			if (!token.trim()) continue;
		}
		current += token;
	}
	if (current.trim()) result.push(current.trimEnd());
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

// ---------- 月历墙：拟物书柜 ----------
const WOOD = {
	frame: ['#8a5c3a', '#6e4529', '#5d3a22'],
	back: ['#e9dac3', '#f3e8d6', '#efe2cc'],
	plank: ['#c89463', '#a8744a', '#7f5232'],
	title: '#fbf1e2',
	titleMuted: 'rgba(251,241,226,0.72)',
	gold: '#f2cf86',
	brass: ['#f1d999', '#c9a24f'],
	brassInk: '#4a3214',
	inkMuted: '#8a6f52'
};

function drawWoodFrame(ctx: Ctx, x: number, y: number, w: number, h: number): void {
	ctx.save();
	ctx.shadowColor = 'rgba(60,35,15,0.3)';
	ctx.shadowBlur = 36;
	ctx.shadowOffsetY = 12;
	roundRect(ctx, x, y, w, h, 22);
	const wood = ctx.createLinearGradient(x, y, x + w * 0.4, y + h);
	wood.addColorStop(0, WOOD.frame[0]);
	wood.addColorStop(0.55, WOOD.frame[1]);
	wood.addColorStop(1, WOOD.frame[2]);
	ctx.fillStyle = wood;
	ctx.fill();
	ctx.restore();
	// Grain: faint near-vertical streaks, deterministic so exports are stable.
	ctx.save();
	roundRect(ctx, x, y, w, h, 22);
	ctx.clip();
	for (let i = 0, gx = x; gx < x + w; i++) {
		const step = 6 + ((i * 7) % 11);
		ctx.fillStyle = i % 3 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.05)';
		ctx.fillRect(gx, y, 1 + (i % 2), h);
		gx += step;
	}
	ctx.restore();
}

function drawCompartment(ctx: Ctx, x: number, y: number, w: number, h: number): void {
	ctx.save();
	roundRect(ctx, x, y, w, h, 8);
	ctx.clip();
	const back = ctx.createLinearGradient(0, y, 0, y + h);
	back.addColorStop(0, WOOD.back[0]);
	back.addColorStop(0.4, WOOD.back[1]);
	back.addColorStop(1, WOOD.back[2]);
	ctx.fillStyle = back;
	ctx.fillRect(x, y, w, h);
	// Inner shadows on the top and sides make the compartment read as recessed.
	const top = ctx.createLinearGradient(0, y, 0, y + 22);
	top.addColorStop(0, 'rgba(60,35,15,0.4)');
	top.addColorStop(1, 'rgba(60,35,15,0)');
	ctx.fillStyle = top;
	ctx.fillRect(x, y, w, 22);
	for (const [sx, dir] of [
		[x, 1],
		[x + w, -1]
	]) {
		const side = ctx.createLinearGradient(sx, 0, sx + dir * 14, 0);
		side.addColorStop(0, 'rgba(60,35,15,0.28)');
		side.addColorStop(1, 'rgba(60,35,15,0)');
		ctx.fillStyle = side;
		ctx.fillRect(Math.min(sx, sx + dir * 14), y, 14, h);
	}
	ctx.restore();
}

function drawPlank(ctx: Ctx, x: number, y: number, w: number, h: number): void {
	const shade = ctx.createLinearGradient(0, y - 10, 0, y);
	shade.addColorStop(0, 'rgba(60,35,15,0)');
	shade.addColorStop(1, 'rgba(60,35,15,0.22)');
	ctx.fillStyle = shade;
	ctx.fillRect(x, y - 10, w, 10);
	const plank = ctx.createLinearGradient(0, y, 0, y + h);
	plank.addColorStop(0, WOOD.plank[0]);
	plank.addColorStop(0.35, WOOD.plank[1]);
	plank.addColorStop(1, WOOD.plank[2]);
	ctx.fillStyle = plank;
	ctx.fillRect(x, y, w, h);
	ctx.fillStyle = 'rgba(255,235,205,0.35)';
	ctx.fillRect(x, y, w, 1.5);
}

/** A standing book: cover, left spine shading and a contact shadow on the plank. */
function drawShelfBook(
	ctx: Ctx,
	book: ReadingWallBook,
	covers: Map<string, CanvasImageSource> | undefined,
	x: number,
	y: number,
	w: number,
	h: number
): void {
	ctx.save();
	ctx.shadowColor = 'rgba(40,20,5,0.38)';
	ctx.shadowBlur = 8;
	ctx.shadowOffsetX = 4;
	ctx.shadowOffsetY = 2;
	ctx.fillStyle = '#d9c7ad';
	roundRect(ctx, x, y, w, h, 3);
	ctx.fill();
	ctx.restore();
	drawCover(ctx, book, covers, x, y, w, h, 3);
	ctx.save();
	roundRect(ctx, x, y, w, h, 3);
	ctx.clip();
	const spine = ctx.createLinearGradient(x, 0, x + w * 0.1, 0);
	spine.addColorStop(0, 'rgba(0,0,0,0.3)');
	spine.addColorStop(0.5, 'rgba(255,255,255,0.12)');
	spine.addColorStop(1, 'rgba(255,255,255,0)');
	ctx.fillStyle = spine;
	ctx.fillRect(x, y, w * 0.1, h);
	const gloss = ctx.createLinearGradient(0, y, 0, y + h * 0.25);
	gloss.addColorStop(0, 'rgba(255,255,255,0.12)');
	gloss.addColorStop(1, 'rgba(255,255,255,0)');
	ctx.fillStyle = gloss;
	ctx.fillRect(x, y, w, h * 0.25);
	ctx.restore();
}

/** Twelve shelf compartments, three per row; every row of books stands on a plank. */
function renderCalendar(input: ReadingWallCanvasInput): HTMLCanvasElement {
	const outer = 40;
	const pad = 36;
	const gap = 18;
	const cabinetW = WIDTH - outer * 2;
	const all = input.year === ALL_YEARS;
	// A year gets twelve month compartments, three per row; all years get one
	// full-width compartment per year so each year reads as one long shelf.
	const columns = all ? 1 : 3;
	const colW = (cabinetW - pad * 2 - gap * (columns - 1)) / columns;
	const side = 18;
	const coverW = 84;
	const coverH = 112;
	const coverGap = 12;
	const plank = 16;
	const labelH = 50;
	const perRow = Math.max(1, Math.floor((colW - side * 2 + coverGap) / (coverW + coverGap)));
	const sections = readingWallSections(input.books, input.year);
	const rowCount = Math.ceil(sections.length / columns);
	const shelves = Array.from({ length: rowCount }, (_, r) =>
		Math.max(
			1,
			...sections
				.slice(r * columns, (r + 1) * columns)
				.map((section) => Math.ceil(section.books.length / perRow))
		)
	);
	const cellH = (rows: number): number => labelH + rows * (coverH + plank);
	const headerH = 118;
	const cabinetH =
		pad +
		headerH +
		shelves.reduce((sum, rows) => sum + cellH(rows), 0) +
		gap * Math.max(0, rowCount - 1) +
		pad;
	const [canvas, ctx] = canvasFor(outer + cabinetH + 90);
	const palette = paletteOf(input);
	paintBackground(ctx, palette, WIDTH, canvas.height);
	drawWoodFrame(ctx, outer, outer, cabinetW, cabinetH);
	const left = outer + pad;
	const right = outer + cabinetW - pad;
	const top = outer + pad;
	ctx.save();
	ctx.shadowColor = 'rgba(0,0,0,0.35)';
	ctx.shadowOffsetY = 2;
	const yearW = text(
		ctx,
		readingWallYearLabel(input.year, input.books),
		left,
		top,
		64,
		WOOD.title,
		{
			weight: 800
		}
	);
	ctx.restore();
	text(ctx, all ? '历年书墙' : '年度书墙', left + yearW + 16, top + 30, 28, WOOD.titleMuted);
	const unit = optionsOf(input).showReadingTime
		? `本读完 · ${formatTotalHours(input.summary.readingTime)} 小时`
		: '本读完';
	const unitW = text(ctx, unit, right, top + 30, 22, WOOD.titleMuted, { align: 'right' });
	text(ctx, String(input.summary.count), right - unitW - 8, top + 8, 48, WOOD.gold, {
		weight: 800,
		align: 'right'
	});
	let y = top + headerH;
	for (let r = 0; r < rowCount; r++) {
		const h = cellH(shelves[r]);
		for (let c = 0; c < columns; c++) {
			const section = sections[r * columns + c];
			if (!section) continue;
			const list = section.books;
			const x = left + c * (colW + gap);
			drawCompartment(ctx, x, y, colW, h);
			// Brass month plate.
			font(ctx, 20, 700);
			const label = section.label;
			const plateW = ctx.measureText(label).width + 26;
			roundRect(ctx, x + side, y + 14, plateW, 30, 4);
			const brass = ctx.createLinearGradient(0, y + 14, 0, y + 44);
			brass.addColorStop(0, WOOD.brass[0]);
			brass.addColorStop(1, WOOD.brass[1]);
			ctx.fillStyle = brass;
			ctx.globalAlpha = list.length ? 1 : 0.6;
			ctx.fill();
			text(ctx, label, x + side + 13, y + 18, 20, WOOD.brassInk, { weight: 700 });
			ctx.globalAlpha = 1;
			text(
				ctx,
				list.length ? `${list.length} 本` : '无',
				x + colW - side,
				y + 20,
				18,
				WOOD.inkMuted,
				{
					align: 'right'
				}
			);
			for (let shelf = 0; shelf < shelves[r]; shelf++) {
				const rowTop = y + labelH + shelf * (coverH + plank);
				list.slice(shelf * perRow, (shelf + 1) * perRow).forEach((book, i) => {
					drawShelfBook(
						ctx,
						book,
						input.covers,
						x + side + i * (coverW + coverGap),
						rowTop,
						coverW,
						coverH
					);
				});
				drawPlank(ctx, x, rowTop + coverH, colW, plank);
			}
		}
		y += h + gap;
	}
	drawFooter(ctx, input, palette, {
		left: outer + 4,
		right: WIDTH - outer,
		y: canvas.height - 62,
		size: 18,
		stats: ['按读完时间排列']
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
	const all = input.year === ALL_YEARS;
	// A year range ("2019–2026") is wider than one year; shrink it so it never meets the stats.
	const yearText = readingWallYearLabel(input.year, input.books);
	const yearSize = all ? 88 : 136;
	text(ctx, yearText, pad - 4, pad - 10 + (136 - yearSize) * 0.8, yearSize, cream, {
		weight: 900
	});
	spacing(ctx, '6px');
	text(ctx, all ? 'MY READING YEARS' : 'MY READING YEAR', pad, pad + 150, 20, muted);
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
	const all = input.year === ALL_YEARS;
	spacing(ctx, all ? '6px' : '18px');
	text(
		ctx,
		`微信读书 ${readingWallYearLabel(input.year, input.books)}`,
		// Trailing letter spacing shifts centered text left by half the spacing.
		W / 2 + (all ? 3 : 9),
		116,
		34,
		palette.accent,
		{
			serif: true,
			align: 'center'
		}
	);
	spacing(ctx, '4px');
	const titleText = `我的${topTitle(ranked.length, all)}`;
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
	// The signature sits under the title like an award byline, flanked by short rules.
	const signature = optionsOf(input).showSignature ? (input.signature ?? '').trim() : '';
	if (signature) {
		const bylineY = 290;
		font(ctx, 26, 500, true);
		const shown = ellipsize(ctx, signature, 520);
		const sw = ctx.measureText(shown).width;
		ctx.fillStyle = palette.accent;
		ctx.globalAlpha = 0.6;
		ctx.fillRect(W / 2 - sw / 2 - 72, bylineY + 15, 48, 1.5);
		ctx.fillRect(W / 2 + sw / 2 + 24, bylineY + 15, 48, 1.5);
		ctx.globalAlpha = 1;
		text(ctx, shown, W / 2, bylineY, 26, palette.ink, {
			serif: true,
			weight: 500,
			align: 'center'
		});
	}
	const cream = palette.ink;
	const muted = palette.muted;
	const meta = (book: ReadingWallBook): string =>
		[book.author, book.category, statusLabel(book, all)].filter(Boolean).join(' / ');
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
	// The byline already shows the signature; keep the footer to stats and brand.
	drawFooter(ctx, { ...input, signature: '' }, palette, {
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
	return renderCalendar(input);
}
