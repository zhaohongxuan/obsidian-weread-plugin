/** PNG renderers for the reading wall. Palettes are fixed per background so the preview and the saved file are one artifact. */
import {
	fallbackColors,
	formatBadgeHours,
	formatTotalHours,
	rankReadingWall,
	readingWallSections,
	ORDER_LABELS,
	type ReadingWallOrder,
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
const MAX_HEIGHT = 16000;
const SERIF = '"Songti SC", "STSong", "Noto Serif CJK SC", serif';
const SANS = '-apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';

export interface ReadingWallCanvasInput {
	template: ReadingWallTemplate;
	year: ReadingWallYear;
	/** Calendar time order; defaults to oldest first. */
	order?: ReadingWallOrder;
	books: ReadingWallBook[];
	summary: ReadingWallSummary;
	covers?: Map<string, CanvasImageSource>;
	/** Image contents; defaults show everything on the template's own background. */
	options?: ReadingWallShareOptions;
	/** Already resolved signature text; empty hides it. */
	signature?: string;
	/** Geometry measured from the panel so the PNG matches what is on screen. */
	layout?: ReadingWallLayout;
}

/**
 * The panel's rendered geometry in CSS pixels. Renderers lay out in these units and
 * scale the canvas, so the export keeps the panel's columns and proportions.
 */
export interface ReadingWallLayout {
	/** Card (calendar) or sheet (top10) width. */
	width: number;
	/** Grid columns: month/year compartments, or top10 list columns. */
	columns: number;
	coverW?: number;
	coverH?: number;
	/** Card padding and grid gap, read from computed styles. */
	padTop?: number;
	padX?: number;
	padBottom?: number;
	gap?: number;
	/** Top10 narrow layout: hero above a single-column list. */
	stacked?: boolean;
}

/** Device pixels per CSS pixel for the export; at least 2x and at least 1080px wide. */
export function exportScale(cssWidth: number, cssHeight: number): number {
	const scale = Math.max(2, 1080 / Math.max(1, cssWidth));
	return Math.max(1, Math.min(scale, MAX_HEIGHT / Math.max(1, cssHeight)));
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

export type WallPaletteId = 'light' | 'forest' | 'wine';
export const WALL_PALETTES: Record<WallPaletteId, WallPalette> = {
	light: {
		bg: ['#f3f1ec', '#f3f1ec'],
		card: '#ffffff',
		cell: '#f6f5f2',
		ink: '#2b2a27',
		muted: '#8a867d',
		faint: '#bdb8ad',
		// Deeper tone of the 墨绿 gold so it stays readable on the light background.
		accent: '#b08a42',
		accentInk: '#ffffff',
		rule: 'rgba(0,0,0,0.08)',
		dark: false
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

/** Floating-shelf colors for the calendar, derived from the share palette. */
/** Board geometry shared by the panel CSS and the PNG so both look the same. */
export const WALL_BOARD = {
	/** Top face depth, rising above the front edge toward the wall. */
	depth: 14,
	/** Books stand this far behind the front edge. */
	setback: 8,
	/** Front lip thickness. */
	lip: 12,
	/** Space below each row: setback + lip + cast shadow. */
	plank: 34
};

export interface ShelfColors {
	card: string;
	board: string;
	ink: string;
	muted: string;
	shadow: string;
	topBack: string;
	topFront: string;
	frontA: string;
	frontB: string;
	edge: string;
}
export function shelfColors(palette: WallPalette): ShelfColors {
	// Same board treatment as the bookshelf's skeuomorphic view.
	if (palette === WALL_PALETTES.light)
		return {
			card: '#f5f5f7',
			board: '#f1f1f5',
			ink: '#1d1d1f',
			muted: '#86868b',
			shadow: 'rgba(0,0,0,0.15)',
			topBack: '#d8d8de',
			topFront: '#e9e9ee',
			frontA: '#f1f1f5',
			frontB: '#dedee4',
			edge: 'rgba(0,0,0,0.14)'
		};
	const board = palette.dark ? mix(palette.card, '#ffffff', 0.14) : '#f1f1f5';
	return {
		card: palette.dark ? palette.card : mix(palette.bg[1], '#ffffff', 0.55),
		board,
		ink: palette.ink,
		muted: palette.muted,
		shadow: palette.dark ? 'rgba(0,0,0,0.4)' : 'rgba(0,0,0,0.15)',
		topBack: mix(board, '#000000', palette.dark ? 0.3 : 0.1),
		topFront: mix(board, palette.dark ? '#ffffff' : '#000000', palette.dark ? 0.06 : 0.03),
		frontA: board,
		frontB: mix(board, '#000000', palette.dark ? 0.16 : 0.08),
		edge: palette.dark ? 'rgba(0,0,0,0.55)' : 'rgba(0,0,0,0.14)'
	};
}

/** The palette an export uses for its template and share options. */
export function resolveWallPalette(
	template: ReadingWallTemplate,
	options: ReadingWallShareOptions
): WallPalette {
	if (options.background === 'custom')
		return customPalette(options.customBackground, options.customText);
	return WALL_PALETTES[options.background];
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
	font(ctx, parts.size - 1, 400);
	spacing(ctx, '2px');
	const brandWidth = options.showBrand
		? ctx.measureText(READING_WALL_BRAND).width + parts.size * 2
		: 0;
	spacing(ctx, '0px');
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
		spacing(ctx, '2px');
		text(ctx, READING_WALL_BRAND, parts.right, parts.y + 1, parts.size - 1, palette.muted, {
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

/** A canvas sized in CSS pixels; drawing uses CSS units and the context scales them. */
function canvasFor(cssHeight: number, cssWidth: number): [HTMLCanvasElement, Ctx] {
	const scale = exportScale(cssWidth, cssHeight);
	if (cssHeight * scale > MAX_HEIGHT + 1) throw new Error('这一年的书太多，超出图片的安全尺寸。');
	const canvas = createEl('canvas');
	canvas.width = Math.round(cssWidth * scale);
	canvas.height = Math.ceil(cssHeight * scale);
	const ctx = canvas.getContext('2d');
	if (!ctx) throw new Error('无法创建图片，请稍后重试。');
	ctx.scale(scale, scale);
	ctx.textBaseline = 'top';
	return [canvas, ctx];
}

/** Shadow blur and offsets ignore the transform, so scale them by hand. */
function shadow(ctx: Ctx, color: string, blur: number, dx: number, dy: number): void {
	const k = ctx.getTransform().a;
	ctx.shadowColor = color;
	ctx.shadowBlur = blur * k;
	ctx.shadowOffsetX = dx * k;
	ctx.shadowOffsetY = dy * k;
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

// ---------- 书架墙：悬浮书架 ----------
/** A white floating board: top face, thin front edge and a soft shadow underneath. */
/**
 * One floating board whose front edge is at `y`: a top face receding toward the wall
 * (trapezoid, so the ends show perspective), a lip with rounded lower corners, a hairline
 * underside and a soft two-layer shadow on the wall. Matches the bookshelf boards.
 */
function drawShelfBoard(ctx: Ctx, x: number, y: number, w: number, colors: ShelfColors): void {
	const { depth, lip } = WALL_BOARD;
	const inset = depth * 0.8;
	const top = ctx.createLinearGradient(0, y - depth, 0, y);
	top.addColorStop(0, colors.topBack);
	top.addColorStop(1, colors.topFront);
	ctx.beginPath();
	ctx.moveTo(x + inset, y - depth);
	ctx.lineTo(x + w - inset, y - depth);
	ctx.lineTo(x + w, y + 1);
	ctx.lineTo(x, y + 1);
	ctx.closePath();
	ctx.fillStyle = top;
	ctx.fill();
	ctx.save();
	shadow(ctx, colors.shadow, 14, 0, 6);
	ctx.beginPath();
	ctx.moveTo(x, y);
	ctx.lineTo(x + w, y);
	ctx.lineTo(x + w, y + lip - 6);
	ctx.quadraticCurveTo(x + w, y + lip, x + w - 6, y + lip);
	ctx.lineTo(x + 6, y + lip);
	ctx.quadraticCurveTo(x, y + lip, x, y + lip - 6);
	ctx.closePath();
	const front = ctx.createLinearGradient(0, y, 0, y + lip);
	front.addColorStop(0, colors.frontA);
	front.addColorStop(1, colors.frontB);
	ctx.fillStyle = front;
	ctx.fill();
	ctx.restore();
	ctx.fillStyle = 'rgba(255,255,255,0.85)';
	ctx.fillRect(x + 1, y, w - 2, 1);
	ctx.fillStyle = colors.edge;
	ctx.fillRect(x + 6, y + lip - 1, w - 12, 1);
}

/**
 * A book standing on the board: the cover keeps its own ratio inside the slot and is
 * bottom-aligned; typographic fallbacks fill the slot.
 */
function drawStandingBook(
	ctx: Ctx,
	book: ReadingWallBook,
	covers: Map<string, CanvasImageSource> | undefined,
	slotX: number,
	slotY: number,
	slotW: number,
	slotH: number
): void {
	let w = slotW;
	let h = slotH;
	const image = covers?.get(book.bookId);
	if (image) {
		const [iw, ih] = imageSize(image);
		if (iw && ih) {
			const scale = Math.min(slotW / iw, slotH / ih);
			w = iw * scale;
			h = ih * scale;
		}
	}
	const x = slotX + (slotW - w) / 2;
	const y = slotY + slotH - h;
	ctx.save();
	shadow(ctx, 'rgba(0,0,0,0.28)', 10, 0, 5);
	ctx.fillStyle = '#ffffff';
	roundRect(ctx, x, y, w, h, 2);
	ctx.fill();
	ctx.restore();
	drawCover(ctx, book, covers, x, y, w, h, 2);
}

/** Default calendar geometry (a wide pane) when no panel measurement is supplied. */
const CALENDAR_DEFAULT: Required<Omit<ReadingWallLayout, 'stacked'>> = {
	width: 900,
	columns: 3,
	coverW: 84,
	coverH: 118,
	padTop: 24,
	padX: 26,
	padBottom: 26,
	gap: 26
};

/**
 * The shelf card at the panel's measured width and columns, in CSS pixels; the page
 * margin and footer sit outside the card, as below the panel card.
 */
function renderCalendar(input: ReadingWallCanvasInput): HTMLCanvasElement {
	const all = input.year === ALL_YEARS;
	const L = {
		...CALENDAR_DEFAULT,
		...(all ? { columns: 1 } : {}),
		...Object.fromEntries(
			Object.entries(input.layout ?? {}).filter(([, v]) => typeof v === 'number' && v > 0)
		)
	} as typeof CALENDAR_DEFAULT;
	const margin = 24;
	const footerH = 44;
	const plank = WALL_BOARD.plank;
	const coverGap = 12;
	const inset = 12;
	const labelH = 18;
	const labelGap = 10;
	const rowGap = 22;
	const columns = Math.max(1, Math.round(L.columns));
	const innerW = L.width - L.padX * 2;
	const colW = (innerW - L.gap * (columns - 1)) / columns;
	const perRow = Math.max(1, Math.floor((colW - inset * 2 + coverGap) / (L.coverW + coverGap)));
	const order = input.order ?? 'asc';
	const sections = readingWallSections(input.books, input.year, order);
	const rowCount = Math.ceil(sections.length / columns);
	const shelves = Array.from({ length: rowCount }, (_, r) =>
		Math.max(
			1,
			...sections
				.slice(r * columns, (r + 1) * columns)
				.map((section) => Math.ceil(section.books.length / perRow))
		)
	);
	const cellH = (rows: number): number => labelH + labelGap + rows * (L.coverH + plank);
	const headH = 34 + 22;
	const cardH =
		L.padTop +
		headH +
		shelves.reduce((sum, rows) => sum + cellH(rows), 0) +
		rowGap * Math.max(0, rowCount - 1) +
		L.padBottom;
	const W = L.width + margin * 2;
	const H = margin + cardH + footerH;
	const [canvas, ctx] = canvasFor(H, W);
	const palette = paletteOf(input);
	const colors = shelfColors(palette);
	paintBackground(ctx, palette, W, H);
	ctx.save();
	shadow(ctx, 'rgba(0,0,0,0.06)', 2, 0, 1);
	roundRect(ctx, margin, margin, L.width, cardH, 18);
	ctx.fillStyle = colors.card;
	ctx.fill();
	ctx.restore();
	const left = margin + L.padX;
	const right = margin + L.width - L.padX;
	const top = margin + L.padTop;
	const yearW = text(
		ctx,
		readingWallYearLabel(input.year, input.books),
		left,
		top,
		28,
		colors.ink,
		{
			weight: 600
		}
	);
	text(ctx, all ? '历年书架墙' : '年度书架墙', left + yearW + 8, top + 11, 15, colors.muted);
	// Right-aligned run: [count] 本读完 · [hours] 小时, both figures large like the panel.
	const parts: [string, boolean][] = [
		[String(input.summary.count), true],
		['本读完', false]
	];
	if (optionsOf(input).showReadingTime)
		parts.push(['·', false], [formatTotalHours(input.summary.readingTime), true], ['小时', false]);
	let cursor = right;
	for (const [value, big] of [...parts].reverse()) {
		const w = text(ctx, value, cursor, big ? top + 3 : top + 13, big ? 24 : 12, big ? colors.ink : colors.muted, {
			weight: big ? 600 : 400,
			align: 'right'
		});
		cursor -= w + (big ? 4 : value === '·' ? 8 : 4);
	}
	let y = top + headH;
	for (let r = 0; r < rowCount; r++) {
		const h = cellH(shelves[r]);
		for (let c = 0; c < columns; c++) {
			const section = sections[r * columns + c];
			if (!section) continue;
			const list = section.books;
			const x = left + c * (colW + L.gap);
			text(ctx, section.label, x + 4, y, 13, list.length ? colors.ink : colors.muted, {
				weight: 600
			});
			text(
				ctx,
				list.length ? `${list.length} 本` : '无',
				x + colW - 4,
				y + 2,
				11,
				colors.muted,
				{
					align: 'right'
				}
			);
			for (let shelf = 0; shelf < shelves[r]; shelf++) {
				const rowTop = y + labelH + labelGap + shelf * (L.coverH + plank);
				drawShelfBoard(ctx, x, rowTop + L.coverH, colW, colors);
				list.slice(shelf * perRow, (shelf + 1) * perRow).forEach((book, i) => {
					drawStandingBook(
						ctx,
						book,
						input.covers,
						x + inset + i * (L.coverW + coverGap),
						rowTop - WALL_BOARD.setback,
						L.coverW,
						L.coverH
					);
				});
			}
		}
		y += h + rowGap;
	}
	drawFooter(ctx, input, palette, {
		left: margin + 4,
		right: W - margin - 4,
		y: H - footerH + 14,
		size: 12,
		stats: [`按读完时间${ORDER_LABELS[order]}`]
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

/** Rank triangle in the top-left corner and reading-time chip in the top-right, as in the panel. */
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
	const size = big ? 40 : 28;
	ctx.save();
	roundRect(ctx, x, y, w, size, big ? 6 : 5);
	ctx.clip();
	ctx.beginPath();
	ctx.moveTo(x, y);
	ctx.lineTo(x + size, y);
	ctx.lineTo(x, y + size);
	ctx.closePath();
	ctx.fillStyle = palette.accent;
	ctx.fill();
	ctx.restore();
	text(
		ctx,
		String(rank),
		x + (big ? 6 : 4),
		y + (big ? 3 : 2),
		big ? 16 : 12,
		palette.accentInk,
		{
			weight: 600
		}
	);
	if (!showTime) return;
	const chip = formatBadgeHours(book.readingTime);
	const fs = big ? 11 : 9;
	const padX = big ? 5 : 4;
	const inset = big ? 6 : 4;
	font(ctx, fs, 800);
	const cw = ctx.measureText(chip).width + padX * 2;
	const ch = fs * 1.5 + (big ? 2 : 0);
	roundRect(ctx, x + w - cw - inset, y + inset, cw, ch, 3);
	ctx.fillStyle = '#f2a531';
	ctx.fill();
	text(ctx, chip, x + w - cw - inset + padX, y + inset + (ch - fs) / 2, fs, '#2b1a05', {
		weight: 800
	});
}

const TOP10_DEFAULT = { width: 1100, columns: 3, stacked: false };

/** Measure a wrapped block: line count after wrapping, capped like the panel's line clamp. */
function block(
	ctx: Ctx,
	value: string,
	size: number,
	weight: number,
	max: number,
	lines: number
): string[] {
	font(ctx, size, weight);
	return wrapLines(ctx, value, max, lines);
}

/**
 * The award sheet at the panel's measured width, list columns and narrow mode, in
 * CSS pixels; sizes mirror wereadReadingWall.css so the PNG keeps the panel's proportions.
 */
function renderTop10(input: ReadingWallCanvasInput): HTMLCanvasElement {
	const L = { ...TOP10_DEFAULT, ...(input.layout ?? {}) };
	const W = Math.max(280, L.width);
	const stacked = Boolean(L.stacked);
	const columns = stacked ? 1 : Math.max(1, Math.round(L.columns));
	const ranked = rankReadingWall(input.books, 10);
	const all = input.year === ALL_YEARS;
	const palette = paletteOf(input);
	const isWine = palette === WALL_PALETTES.wine;
	const showTime = optionsOf(input).showReadingTime;
	const signature = optionsOf(input).showSignature ? (input.signature ?? '').trim() : '';
	const padTop = stacked ? 22 : 28;
	const padX = stacked ? 18 : 48;
	const padBottom = stacked ? 18 : 24;
	const kickerSize = stacked ? 13 : 18;
	const titleSize = stacked ? 28 : 42;
	const laurelW = stacked ? 26 : 46;
	const laurelH = laurelW * 2;
	const titleGap = stacked ? 8 : 18;
	const titleTop = stacked ? 22 : 8;
	const titleBottom = stacked ? 28 : 44;
	const heroW = stacked ? 180 : 210;
	const heroH = heroW * 1.38;
	const bodyGap = stacked ? 28 : 48;
	const colGap = 24;
	const rowGap = stacked ? 18 : 26;
	const coverW = 84;
	const coverH = coverW * 1.38;
	const innerW = W - padX * 2;
	const listX = stacked ? padX : padX + heroW + bodyGap;
	const listW = stacked ? innerW : innerW - heroW - bodyGap;
	const colW = (listW - colGap * (columns - 1)) / columns;
	const textW = Math.max(40, colW - coverW - 12);
	// Measure first so the canvas height follows the content, like the panel.
	const measure = createEl('canvas').getContext('2d');
	if (!measure) throw new Error('无法创建图片，请稍后重试。');
	const meta = (book: ReadingWallBook): string =>
		[book.author, book.category, statusLabel(book, all)].filter(Boolean).join(' / ');
	const first = ranked[0];
	const heroTitle = first ? block(measure, first.title, 19, 700, heroW, 3) : [];
	const heroMeta = first ? block(measure, meta(first), 12.5, 400, heroW, 4) : [];
	const heroBlockH =
		heroH + 16 + heroTitle.length * 19 * 1.35 + 6 + heroMeta.length * 12.5 * 1.55;
	const items = ranked.slice(1).map((book) => {
		const title = block(measure, book.title, 15, 700, textW, 2);
		const lines = block(measure, meta(book), 12.5, 400, textW, 3);
		const h = Math.max(coverH, title.length * 15 * 1.35 + 6 + lines.length * 12.5 * 1.55);
		return { book, title, lines, h };
	});
	const rowHeights: number[] = [];
	items.forEach((item, i) => {
		const row = Math.floor(i / columns);
		rowHeights[row] = Math.max(rowHeights[row] ?? 0, item.h);
	});
	const gridH =
		rowHeights.reduce((a, b) => a + b, 0) + rowGap * Math.max(0, rowHeights.length - 1);
	const wordsH = kickerSize * 1.4 + 6 + titleSize * 1.2 + (signature ? 10 + 22 : 0);
	const titleBlockH = Math.max(laurelH, wordsH);
	const bodyH = stacked ? heroBlockH + bodyGap + gridH : Math.max(heroBlockH, gridH);
	const footH = 36 + 14 + 16;
	const H = padTop + titleTop + titleBlockH + titleBottom + bodyH + footH + padBottom;
	const [canvas, ctx] = canvasFor(H, W);
	paintBackground(ctx, palette, W, H);
	if (palette.dark) {
		const glow = ctx.createRadialGradient(W * 0.85, H * 0.18, 20, W * 0.85, H * 0.18, W * 0.75);
		const tint = isWine
			? '120,40,52'
			: palette === WALL_PALETTES.forest
				? '60,100,80'
				: channels(mix(palette.bg[1], '#ffffff', 0.25)).join(',');
		glow.addColorStop(0, `rgba(${tint},0.55)`);
		glow.addColorStop(1, `rgba(${tint},0)`);
		ctx.fillStyle = glow;
		ctx.fillRect(0, 0, W, H);
	}
	// Title row: laurel, centered words, mirrored laurel.
	const titleY = padTop + titleTop;
	const wordsY = titleY + (titleBlockH - wordsH) / 2;
	const kickerText = `微信读书 ${readingWallYearLabel(input.year, input.books)}`;
	const kickerSpacing = stacked ? 5 : all ? 4 : 10;
	spacing(ctx, `${kickerSpacing}px`);
	text(ctx, kickerText, W / 2 + kickerSpacing / 2, wordsY, kickerSize, palette.accent, {
		serif: true,
		align: 'center'
	});
	spacing(ctx, '2px');
	const titleText = `我的${topTitle(ranked.length, all)}`;
	font(ctx, titleSize, 900, true);
	const tw = ctx.measureText(titleText).width;
	const h2Y = wordsY + kickerSize * 1.4 + 6;
	// Preset palettes share the gold title gradient (as in the panel); custom uses its text color.
	if (optionsOf(input).background !== 'custom') {
		const gradient = ctx.createLinearGradient(0, h2Y, 0, h2Y + titleSize * 1.2);
		gradient.addColorStop(0, '#fbe7b5');
		gradient.addColorStop(0.6, '#d7a656');
		gradient.addColorStop(1, '#b88437');
		ctx.fillStyle = gradient;
	} else ctx.fillStyle = palette.accent;
	ctx.textAlign = 'center';
	ctx.fillText(titleText, W / 2 + 1, h2Y + titleSize * 0.1);
	ctx.textAlign = 'left';
	spacing(ctx, '0px');
	const laurelY = titleY + (titleBlockH - laurelH) / 2;
	const wordsW = Math.max(tw, 120);
	const scaleL = laurelW / 46;
	drawLaurel(
		ctx,
		W / 2 - wordsW / 2 - titleGap - laurelW,
		laurelY,
		(46 / 60) * scaleL,
		false,
		palette.accent
	);
	drawLaurel(
		ctx,
		W / 2 + wordsW / 2 + titleGap + laurelW,
		laurelY,
		(46 / 60) * scaleL,
		true,
		palette.accent
	);
	if (signature) {
		const by = h2Y + titleSize * 1.2 + 10;
		font(ctx, 16, 500, true);
		spacing(ctx, '1px');
		const shown = ellipsize(ctx, signature, innerW * 0.6);
		const sw = ctx.measureText(shown).width;
		ctx.fillStyle = palette.accent;
		ctx.globalAlpha = 0.6;
		ctx.fillRect(W / 2 - sw / 2 - 14 - 30, by + 11, 30, 1);
		ctx.fillRect(W / 2 + sw / 2 + 14, by + 11, 30, 1);
		ctx.globalAlpha = 1;
		text(ctx, shown, W / 2, by + 2, 16, palette.ink, {
			serif: true,
			weight: 500,
			align: 'center'
		});
		spacing(ctx, '0px');
	}
	const cream = palette.ink;
	const muted = palette.muted;
	const bodyY = titleY + titleBlockH + titleBottom;
	if (first) {
		const hx = stacked ? (W - heroW) / 2 : padX;
		drawCover(ctx, first, input.covers, hx, bodyY, heroW, heroH, 6, 0.2);
		roundRect(ctx, hx, bodyY, heroW, heroH, 6);
		ctx.strokeStyle = palette.accent;
		ctx.lineWidth = 2;
		ctx.stroke();
		drawRankChips(ctx, first, 1, hx, bodyY, heroW, true, palette, showTime);
		const align: CanvasTextAlign = stacked ? 'center' : 'left';
		const tx = stacked ? W / 2 : hx;
		let ty = bodyY + heroH + 16;
		for (const line of heroTitle) {
			text(ctx, line, tx, ty, 19, cream, { weight: 700, align });
			ty += 19 * 1.35;
		}
		ty += 6;
		for (const line of heroMeta) {
			text(ctx, line, tx, ty, 12.5, muted, { align });
			ty += 12.5 * 1.55;
		}
	}
	const gridY = stacked ? bodyY + heroBlockH + bodyGap : bodyY;
	let rowTop = gridY;
	items.forEach((item, i) => {
		const col = i % columns;
		const row = Math.floor(i / columns);
		if (col === 0 && row > 0) rowTop += rowHeights[row - 1] + rowGap;
		const x = listX + col * (colW + colGap);
		drawCover(ctx, item.book, input.covers, x, rowTop, coverW, coverH, 5, 0.28);
		drawRankChips(ctx, item.book, i + 2, x, rowTop, coverW, false, palette, showTime);
		const tx = x + coverW + 12;
		let ty = rowTop;
		for (const line of item.title) {
			text(ctx, line, tx, ty, 15, cream, { weight: 700 });
			ty += 15 * 1.35;
		}
		ty += 6;
		for (const line of item.lines) {
			text(ctx, line, tx, ty, 12.5, muted);
			ty += 12.5 * 1.55;
		}
	});
	const footY = H - padBottom - 16;
	ctx.fillStyle = palette.rule;
	ctx.fillRect(padX, footY - 14, innerW, 1);
	// The byline already shows the signature; keep the footer to stats and brand.
	drawFooter(ctx, { ...input, signature: '' }, palette, {
		left: padX,
		right: W - padX,
		y: footY,
		size: 11,
		stats: [`共读完 ${input.summary.count} 本`, '按阅读时长排序']
	});
	return canvas;
}

export function renderReadingWallCanvas(input: ReadingWallCanvasInput): HTMLCanvasElement {
	if (!input.books.length) throw new Error('这一年还没有可展示的书');
	if (input.template === 'top10') return renderTop10(input);
	return renderCalendar(input);
}
