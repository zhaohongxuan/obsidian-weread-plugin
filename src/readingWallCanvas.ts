/** PNG renderers for the reading wall. Fixed colors: the preview and the saved file are one artifact. */
import {
	MONTH_LABELS,
	fallbackColors,
	formatReadingHours,
	formatTotalHours,
	posterLayout,
	rankReadingWall,
	readingWallMonths,
	statusLabel,
	topTitle,
	type ReadingWallBook,
	type ReadingWallScope,
	type ReadingWallSummary,
	type ReadingWallTemplate
} from './readingWall';

export const READING_WALL_BRAND = 'OBSIDIAN WEREAD';
const WIDTH = 1080;
const MAX_HEIGHT = 16000;
const SERIF = '"Songti SC", "STSong", "Noto Serif CJK SC", serif';
const SANS = '-apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';

export interface ReadingWallCanvasInput {
	template: ReadingWallTemplate;
	year: number;
	scope: ReadingWallScope;
	books: ReadingWallBook[];
	summary: ReadingWallSummary;
	covers?: Map<string, CanvasImageSource>;
}

type Ctx = CanvasRenderingContext2D;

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
	return [read(['naturalWidth', 'videoWidth', 'width']), read(['naturalHeight', 'videoHeight', 'height'])];
}

function drawCover(
	ctx: Ctx,
	book: ReadingWallBook,
	covers: Map<string, CanvasImageSource> | undefined,
	x: number,
	y: number,
	w: number,
	h: number,
	r = 6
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
				ctx.drawImage(image, x + (w - iw * scale) / 2, y + (h - ih * scale) / 2, iw * scale, ih * scale);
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
		ctx.fillStyle = '#ffffff';
		const size = Math.max(12, Math.round(w / 6));
		font(ctx, size, 700, true);
		ctx.textBaseline = 'top';
		wrapLines(ctx, book.title, w * 0.8, 3).forEach((line, i) =>
			ctx.fillText(line, x + w * 0.1, y + h * 0.12 + i * size * 1.3)
		);
	}
	ctx.restore();
}

function canvasFor(height: number): [HTMLCanvasElement, Ctx] {
	if (height > MAX_HEIGHT) throw new Error('这一年的书太多，超出图片的安全尺寸，请改用其他模板。');
	const canvas = createEl('canvas');
	canvas.width = WIDTH;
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

function scopeWord(scope: ReadingWallScope): string {
	return scope === 'finished' ? '读完' : '读过';
}

// ---------- 月历墙 ----------
function renderCalendar(input: ReadingWallCanvasInput): HTMLCanvasElement {
	const pad = 56;
	const gap = 20;
	const colW = (WIDTH - pad * 2 - gap * 2) / 3;
	const cardPad = 18;
	const coverW = 82;
	const coverH = 112;
	const coverGap = 10;
	const perRow = Math.max(1, Math.floor((colW - cardPad * 2 + coverGap) / (coverW + coverGap)));
	const months = readingWallMonths(input.books);
	const cardHeight = (list: ReadingWallBook[]): number => {
		const rows = Math.ceil(list.length / perRow);
		return cardPad * 2 + 40 + (rows ? rows * (coverH + coverGap) - coverGap : 28);
	};
	const rowHeights = [0, 1, 2, 3].map((r) =>
		Math.max(...[0, 1, 2].map((c) => cardHeight(months[r * 3 + c])))
	);
	const headerH = 150;
	const footerH = 96;
	const height = pad + headerH + rowHeights.reduce((a, b) => a + b, 0) + gap * 3 + footerH;
	const [canvas, ctx] = canvasFor(height);
	ctx.fillStyle = '#f6f4ef';
	ctx.fillRect(0, 0, WIDTH, canvas.height);
	const ink = '#2b2a27';
	const muted = '#8a867d';
	const accent = '#2f6fd6';
	const yearWidth = text(ctx, String(input.year), pad, pad, 72, ink, { weight: 800 });
	text(ctx, '年度书墙', pad + yearWidth + 16, pad + 36, 30, muted);
	text(ctx, `${scopeWord(input.scope)} · 阅读 ${formatTotalHours(input.summary.readingTime)} 小时`, WIDTH - pad, pad + 48, 22, muted, { align: 'right' });
	text(ctx, `${input.summary.count} 本`, WIDTH - pad, pad, 44, accent, { weight: 800, align: 'right' });
	let y = pad + headerH;
	for (let r = 0; r < 4; r++) {
		for (let c = 0; c < 3; c++) {
			const month = r * 3 + c;
			const list = months[month];
			const x = pad + c * (colW + gap);
			roundRect(ctx, x, y, colW, rowHeights[r], 14);
			ctx.fillStyle = list.length ? '#ffffff' : '#efede8';
			ctx.fill();
			text(ctx, MONTH_LABELS[month], x + cardPad, y + cardPad, 24, list.length ? ink : muted, { weight: 700 });
			if (list.length) text(ctx, `${list.length} 本`, x + colW - cardPad, y + cardPad + 4, 18, muted, { align: 'right' });
			else text(ctx, '无', x + cardPad, y + cardPad + 40, 18, '#b9b4aa');
			list.forEach((book, i) => {
				const cx = x + cardPad + (i % perRow) * (coverW + coverGap);
				const cy = y + cardPad + 40 + Math.floor(i / perRow) * (coverH + coverGap);
				drawCover(ctx, book, input.covers, cx, cy, coverW, coverH, 5);
			});
		}
		y += rowHeights[r] + gap;
	}
	text(ctx, `按${input.scope === 'finished' ? '读完' : '阅读'}时间排列`, pad, canvas.height - 64, 18, muted);
	spacing(ctx, '3px');
	text(ctx, READING_WALL_BRAND, WIDTH - pad, canvas.height - 64, 16, muted, { align: 'right' });
	spacing(ctx, '0px');
	return canvas;
}

// ---------- 海报 ----------
function renderPoster(input: ReadingWallCanvasInput): HTMLCanvasElement {
	const pad = 60;
	const gap = 12;
	const layout = posterLayout(input.books);
	const cw = (WIDTH - pad * 2 - gap * 5) / 6;
	const ch = cw * 1.4;
	const headerH = 230;
	const gridH = layout.rows ? layout.rows * (ch + gap) - gap : 0;
	const footerH = 120;
	const [canvas, ctx] = canvasFor(pad + headerH + gridH + footerH);
	ctx.fillStyle = '#151515';
	ctx.fillRect(0, 0, WIDTH, canvas.height);
	const cream = '#f4efe6';
	const gold = '#f2c879';
	const muted = '#9d968a';
	text(ctx, String(input.year), pad - 4, pad - 10, 136, cream, { weight: 900 });
	spacing(ctx, '6px');
	text(ctx, 'MY READING YEAR', pad, pad + 150, 20, muted);
	spacing(ctx, '0px');
	const kpis: [string, string][] = [
		[String(input.summary.count), `本${scopeWord(input.scope)}`],
		[formatTotalHours(input.summary.readingTime), '小时']
	];
	if (input.summary.topCategory) kpis.push([input.summary.topCategory, '最常读']);
	let right = WIDTH - pad;
	for (const [value, label] of [...kpis].reverse()) {
		font(ctx, 46, 800);
		const width = Math.max(ctx.measureText(value).width, 60);
		text(ctx, value, right, pad + 70, 46, gold, { weight: 800, align: 'right' });
		text(ctx, label, right, pad + 128, 18, muted, { align: 'right' });
		right -= width + 44;
	}
	const top = rankReadingWall(layout.cells.filter((cell) => cell.big).map((cell) => cell.book), 3);
	const gridY = pad + headerH;
	for (const cell of layout.cells) {
		const x = pad + cell.col * (cw + gap);
		const y = gridY + cell.row * (ch + gap);
		const w = cell.big ? cw * 2 + gap : cw;
		const h = cell.big ? ch * 2 + gap : ch;
		drawCover(ctx, cell.book, input.covers, x, y, w, h, 8);
		if (cell.big) {
			const rank = `TOP ${top.indexOf(cell.book) + 1}`;
			font(ctx, 20, 800);
			const rw = ctx.measureText(rank).width + 24;
			roundRect(ctx, x + 14, y + h - 50, rw, 36, 18);
			ctx.fillStyle = gold;
			ctx.fill();
			text(ctx, rank, x + 26, y + h - 42, 20, '#151515', { weight: 800 });
			const hours = formatReadingHours(cell.book.readingTime);
			font(ctx, 18, 600);
			const hw = ctx.measureText(hours).width + 22;
			roundRect(ctx, x + w - 14 - hw, y + h - 48, hw, 32, 16);
			ctx.fillStyle = 'rgba(0,0,0,0.55)';
			ctx.fill();
			text(ctx, hours, x + w - 14 - hw + 11, y + h - 42, 18, cream, { weight: 600 });
		}
	}
	const footY = canvas.height - footerH + 36;
	ctx.fillStyle = '#2c2c2c';
	ctx.fillRect(pad, footY, WIDTH - pad * 2, 1);
	const longest = top[0];
	const note = [
		longest ? `年度最久 · 《${longest.title}》 ${formatReadingHours(longest.readingTime)}` : '',
		layout.hidden ? `另有 ${layout.hidden} 本未展示` : ''
	].filter(Boolean).join('　');
	text(ctx, note, pad, footY + 28, 18, muted, { max: WIDTH - pad * 2 - 260 });
	spacing(ctx, '3px');
	text(ctx, READING_WALL_BRAND, WIDTH - pad, footY + 30, 16, muted, { align: 'right' });
	spacing(ctx, '0px');
	return canvas;
}

// ---------- 年度十本 ----------
export const TOP10_COLORS = {
	paper: '#f4eee3',
	ink: '#2a2520',
	muted: '#8b8172',
	accent: '#b8432f',
	rule: '#ddd3c2'
};

function renderTop10(input: ReadingWallCanvasInput): HTMLCanvasElement {
	const { paper, ink, muted, accent, rule } = TOP10_COLORS;
	const pad = 72;
	const ranked = rankReadingWall(input.books, 10);
	const heroTop = 400;
	const heroH = 420;
	const rowH = 140;
	const listTop = heroTop + heroH + 64;
	const rows = Math.max(0, ranked.length - 1);
	const height = listTop + rows * rowH + 150;
	const [canvas, ctx] = canvasFor(height);
	ctx.fillStyle = paper;
	ctx.fillRect(0, 0, WIDTH, canvas.height);
	spacing(ctx, '6px');
	text(ctx, `READING · ${input.year}`, pad, pad + 8, 20, muted);
	spacing(ctx, '0px');
	ctx.fillStyle = accent;
	roundRect(ctx, WIDTH - pad - 76, pad - 8, 76, 76, 8);
	ctx.fill();
	text(ctx, '读', WIDTH - pad - 38, pad + 8, 44, '#fbf3e6', { serif: true, weight: 700, align: 'center' });
	const title = topTitle(ranked.length);
	text(ctx, title, pad - 4, 150, 104, ink, { serif: true, weight: 900 });
	text(ctx, `这一年，陪我最久的${title.slice(2)}书`, pad, 284, 30, muted, { serif: true });
	ctx.fillStyle = rule;
	ctx.fillRect(pad, 350, WIDTH - pad * 2, 2);
	const first = ranked[0];
	if (first) {
		ctx.save();
		ctx.shadowColor = 'rgba(60,40,20,0.28)';
		ctx.shadowBlur = 30;
		ctx.shadowOffsetY = 14;
		ctx.fillStyle = paper;
		roundRect(ctx, pad, heroTop, 300, heroH, 8);
		ctx.fill();
		ctx.restore();
		drawCover(ctx, first, input.covers, pad, heroTop, 300, heroH, 8);
		const x = pad + 300 + 56;
		const max = WIDTH - pad - x;
		font(ctx, 150, 700, true);
		ctx.strokeStyle = accent;
		ctx.lineWidth = 2;
		ctx.strokeText('01', x, heroTop - 18);
		font(ctx, 52, 800, true);
		ctx.fillStyle = ink;
		const lines = wrapLines(ctx, first.title, max, 2);
		lines.forEach((line, i) => ctx.fillText(line, x, heroTop + 150 + i * 66));
		let y = heroTop + 150 + lines.length * 66 + 10;
		text(ctx, first.author, x, y, 26, muted, { max });
		y += 42;
		text(ctx, [first.category, statusLabel(first)].filter(Boolean).join(' · '), x, y, 24, muted, { max });
		text(ctx, '阅读时长', x, heroTop + heroH - 92, 20, muted);
		text(ctx, formatReadingHours(first.readingTime), x, heroTop + heroH - 62, 48, accent, { weight: 800 });
	}
	const longest = Math.max(1, first?.readingTime ?? 1);
	ranked.slice(1).forEach((book, index) => {
		const y = listTop + index * rowH;
		const rank = String(index + 2).padStart(2, '0');
		text(ctx, rank, pad, y + 22, 52, index < 2 ? accent : muted, { serif: true, weight: 700 });
		drawCover(ctx, book, input.covers, pad + 92, y, 80, 112, 5);
		const x = pad + 200;
		const hours = formatReadingHours(book.readingTime);
		font(ctx, 28, 700);
		const hw = ctx.measureText(hours).width;
		text(ctx, book.title, x, y + 6, 32, ink, { weight: 700, max: WIDTH - pad - x - hw - 32 });
		text(ctx, hours, WIDTH - pad, y + 10, 28, ink, { weight: 700, align: 'right' });
		text(ctx, [book.author, book.category, statusLabel(book)].filter(Boolean).join(' · '), x, y + 52, 22, muted, { max: WIDTH - pad - x });
		const barW = WIDTH - pad - x;
		roundRect(ctx, x, y + 96, barW, 8, 4);
		ctx.fillStyle = rule;
		ctx.fill();
		roundRect(ctx, x, y + 96, Math.max(8, (barW * book.readingTime) / longest), 8, 4);
		ctx.fillStyle = index < 2 ? accent : '#c98f7e';
		ctx.fill();
	});
	const footY = canvas.height - 100;
	ctx.fillStyle = rule;
	ctx.fillRect(pad, footY, WIDTH - pad * 2, 2);
	text(ctx, `共${scopeWord(input.scope)} ${input.summary.count} 本 · 按阅读时长排序`, pad, footY + 32, 20, muted);
	spacing(ctx, '3px');
	text(ctx, READING_WALL_BRAND, WIDTH - pad, footY + 34, 16, muted, { align: 'right' });
	spacing(ctx, '0px');
	return canvas;
}

export function renderReadingWallCanvas(input: ReadingWallCanvasInput): HTMLCanvasElement {
	if (!input.books.length) throw new Error('这一年还没有可展示的书');
	if (input.template === 'poster') return renderPoster(input);
	if (input.template === 'top10') return renderTop10(input);
	return renderCalendar(input);
}
