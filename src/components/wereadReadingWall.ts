/** Reading wall tab: read-only views of one year's books plus PNG export. Never writes notes. */
import { App, Modal, Notice, setIcon } from 'obsidian';
import { get } from 'svelte/store';
import type WereadBookshelfService from '../bookshelf';
import type { ShelfBook } from '../models';
import {
	MONTH_LABELS,
	READING_WALL_BACKGROUNDS,
	READING_WALL_TEMPLATES,
	normalizeReadingWallShare,
	type ReadingWallShareOptions,
	fallbackColors,
	formatBadgeHours,
	formatReadingHours,
	formatTotalHours,
	posterGrid,
	rankReadingWall,
	readingWallBooks,
	readingWallCandidates,
	readingWallMonths,
	readingWallSummary,
	readingWallYears,
	statusLabel,
	topTitle,
	type ReadingWallBook,
	type ReadingWallOrientation,
	type ReadingWallSummary,
	type ReadingWallTemplate
} from '../readingWall';
import {
	LAUREL_LEAVES,
	READING_WALL_BRAND,
	renderReadingWallCanvas,
	resolveWallPalette
} from '../readingWallCanvas';
import { settingsStore } from '../settings';
import { loadCover, pngBlob } from './wereadQuoteShare';
import type { WereadBookSelection } from './wereadLibrary';
import { WereadPanel } from './wereadPanel';
import './wereadReadingWall.css';

type CoverCache = Map<string, Promise<HTMLImageElement | undefined>>;
const COVER_CONCURRENCY = 6;
const RENDER_DELAY = 200;

/** Gold laurel branch drawn as SVG so the panel and the PNG share one motif. */
function laurel(mirror: boolean): SVGSVGElement {
	const ns = 'http://www.w3.org/2000/svg';
	const svg = activeDocument.createElementNS(ns, 'svg');
	svg.setAttribute('viewBox', '0 0 60 120');
	svg.setAttribute('aria-hidden', 'true');
	svg.classList.add('weread-wall-laurel');
	if (mirror) svg.classList.add('is-mirror');
	const stem = activeDocument.createElementNS(ns, 'path');
	stem.setAttribute('d', 'M44 10 Q8 62 44 114');
	svg.append(stem);
	for (const leaf of LAUREL_LEAVES) {
		const ellipse = activeDocument.createElementNS(ns, 'ellipse');
		ellipse.setAttribute('cx', String(leaf.x));
		ellipse.setAttribute('cy', String(leaf.y));
		ellipse.setAttribute('rx', '3.4');
		ellipse.setAttribute('ry', '8.5');
		ellipse.setAttribute('transform', `rotate(${leaf.angle} ${leaf.x} ${leaf.y})`);
		svg.append(ellipse);
	}
	return svg;
}


export class WereadReadingWallPanel extends WereadPanel {
	private books: ShelfBook[] = [];
	private years: number[] = [];
	private year = new Date().getFullYear();
	private template: ReadingWallTemplate = 'calendar';
	private orientation: ReadingWallOrientation = 'horizontal';
	private orientationGroup!: HTMLElement;
	private orientationButtons: HTMLButtonElement[] = [];
	private generation = 0;
	private loading = false;
	private progress = { done: 0, total: 0 };
	private error?: string;
	private closed = false;
	private renderTimer?: number;
	private covers: CoverCache = new Map();
	private yearSelect!: HTMLSelectElement;
	private templateButtons: HTMLButtonElement[] = [];
	private exportButton!: HTMLButtonElement;
	private statusEl!: HTMLElement;
	private bodyEl!: HTMLElement;

	constructor(
		contentEl: HTMLElement,
		app: App,
		private bookshelf: WereadBookshelfService,
		private onOpenBookDetail?: (selection: WereadBookSelection) => Promise<void>
	) {
		super(contentEl, app);
	}

	async onOpen(): Promise<void> {
		this.closed = false;
		this.contentEl.empty();
		this.contentEl.addClass('weread-wall');
		const toolbar = this.contentEl.createDiv({ cls: 'weread-wall-toolbar' });
		this.yearSelect = toolbar.createEl('select', {
			cls: 'dropdown weread-wall-year',
			attr: { 'aria-label': '年份' }
		});
		this.yearSelect.onchange = () => {
			this.year = Number(this.yearSelect.value);
			void this.loadYear();
		};
		const templates = toolbar.createDiv({
			cls: 'weread-wall-seg',
			attr: { role: 'group', 'aria-label': '书墙模板' }
		});
		for (const template of READING_WALL_TEMPLATES) {
			const button = templates.createEl('button', {
				text: template.name,
				attr: { type: 'button', 'data-template': template.id, title: template.description }
			});
			button.onclick = () => {
				this.template = template.id;
				this.render();
			};
			this.templateButtons.push(button);
		}
		this.orientationGroup = toolbar.createDiv({
			cls: 'weread-wall-seg',
			attr: { role: 'group', 'aria-label': '月历墙方向' }
		});
		for (const [orientation, label, hint] of [
			['horizontal', '横向', '每月一行，封面横向排列'],
			['vertical', '纵向', '每月一列，封面纵向排列']
		] as const) {
			const button = this.orientationGroup.createEl('button', {
				text: label,
				attr: { type: 'button', 'data-orientation': orientation, title: hint }
			});
			button.onclick = () => {
				this.orientation = orientation;
				this.render();
			};
			this.orientationButtons.push(button);
		}
		toolbar.createDiv({ cls: 'weread-wall-spacer' });
		const refresh = toolbar.createEl('button', {
			cls: 'clickable-icon weread-wall-refresh',
			attr: { type: 'button', 'aria-label': '刷新书墙', title: '刷新' }
		});
		setIcon(refresh, 'refresh-cw');
		refresh.onclick = () => {
			void this.loadWall(true);
		};
		this.exportButton = toolbar.createEl('button', {
			cls: 'mod-cta weread-wall-export',
			text: '导出图片',
			attr: { type: 'button' }
		});
		this.exportButton.onclick = () => this.openExport();
		this.statusEl = this.contentEl.createEl('p', {
			cls: 'weread-wall-status',
			attr: { role: 'status' }
		});
		this.bodyEl = this.contentEl.createDiv({ cls: 'weread-wall-body' });
		await this.loadWall(false);
	}

	async onClose(): Promise<void> {
		this.closed = true;
		this.generation += 1;
		window.clearTimeout(this.renderTimer);
		this.covers.clear();
		this.templateButtons = [];
		this.orientationButtons = [];
		this.contentEl.empty();
	}

	private async loadWall(force: boolean): Promise<void> {
		const generation = ++this.generation;
		this.error = undefined;
		this.loading = true;
		this.progress = { done: 0, total: 0 };
		const settings = get(settingsStore);
		const loggedIn =
			Boolean(settings.wereadApiKey) ||
			Boolean(settings.isCookieValid && settings.cookies?.length);
		if (!loggedIn) {
			this.books = [];
			this.loading = false;
			this.error = '登录微信读书后即可生成书墙';
			this.render();
			return;
		}
		this.render();
		try {
			const collection = await this.bookshelf.getCollection('bookshelf', force);
			if (this.closed || generation !== this.generation) return;
			this.books = collection.books;
		} catch (error) {
			if (this.closed || generation !== this.generation) return;
			this.loading = false;
			this.error = error instanceof Error ? error.message : '书架加载失败';
			this.render();
			return;
		}
		if (force) {
			for (const id of readingWallCandidates(this.books, this.year))
				this.bookshelf.clearProgressCache(id);
		}
		await this.loadYear(generation);
	}

	/** Progress requests only cover books that can belong to the selected year. */
	private async loadYear(generation = ++this.generation): Promise<void> {
		if (this.closed || this.error) return;
		this.years = readingWallYears(this.books);
		if (!this.years.includes(this.year)) this.year = this.years[0];
		for (const book of this.books) book.progress = this.bookshelf.getProgress(book.bookId, book.progress);
		// Local note fallbacks are 'loaded' but carry no finish timestamp; only a remote
		// progress entry in the service cache counts as known.
		const ids = readingWallCandidates(this.books, this.year).filter(
			(id) => this.bookshelf.getProgress(id).state !== 'loaded'
		);
		this.loading = ids.length > 0;
		this.progress = { done: 0, total: ids.length };
		this.render();
		if (!ids.length) return;
		const byId = new Map(this.books.map((book) => [book.bookId, book]));
		try {
			await this.bookshelf.loadProgressForBooks(ids, (bookId, progress) => {
				const book = byId.get(bookId);
				if (book) book.progress = progress;
				if (this.closed || generation !== this.generation) return;
				if (progress.state === 'loaded' || progress.state === 'error') this.progress.done += 1;
				this.scheduleRender();
			});
		} catch (error) {
			console.error('[weread plugin] 书墙阅读进度加载失败', error);
		}
		if (this.closed || generation !== this.generation) return;
		// Loaded finish times can reveal earlier years and drop guessed ones.
		this.years = readingWallYears(this.books);
		if (!this.years.includes(this.year)) this.years = [...this.years, this.year].sort((x, y) => y - x);
		this.loading = false;
		window.clearTimeout(this.renderTimer);
		this.render();
	}

	private scheduleRender(): void {
		if (this.renderTimer !== undefined) return;
		this.renderTimer = window.setTimeout(() => {
			this.renderTimer = undefined;
			if (!this.closed) this.render();
		}, RENDER_DELAY);
	}

	private current(): { books: ReadingWallBook[]; summary: ReadingWallSummary } {
		const books = readingWallBooks(this.books, this.year);
		return { books, summary: readingWallSummary(books) };
	}

	private render(): void {
		if (this.closed || !this.bodyEl) return;
		this.yearSelect.empty();
		for (const year of this.years.length ? this.years : [this.year]) {
			this.yearSelect.createEl('option', { text: `${year} 年`, attr: { value: String(year) } });
		}
		this.yearSelect.value = String(this.year);
		this.yearSelect.disabled = !this.years.length;
		for (const button of this.templateButtons) {
			const selected = button.dataset.template === this.template;
			button.classList.toggle('is-active', selected);
			button.setAttribute('aria-pressed', String(selected));
		}
		this.orientationGroup.hidden = this.template !== 'calendar';
		for (const button of this.orientationButtons) {
			const selected = button.dataset.orientation === this.orientation;
			button.classList.toggle('is-active', selected);
			button.setAttribute('aria-pressed', String(selected));
		}
		const { books, summary } = this.current();
		this.exportButton.disabled = this.loading || !books.length;
		this.statusEl.setText(
			this.loading
				? this.progress.total
					? `正在读取阅读进度 ${this.progress.done}/${this.progress.total}…`
					: '正在加载书架…'
				: ''
		);
		this.statusEl.hidden = !this.loading;
		this.bodyEl.empty();
		if (this.error) {
			const state = this.bodyEl.createDiv({ cls: 'weread-wall-empty', text: this.error });
			if (this.error !== '登录微信读书后即可生成书墙')
				state.createEl('button', { text: '重试', attr: { type: 'button' } }).onclick = () => {
					void this.loadWall(true);
				};
			return;
		}
		if (!books.length) {
			if (this.loading) return;
			const state = this.bodyEl.createDiv({
				cls: 'weread-wall-empty',
				text: `${this.year} 年还没有读完的书`
			});
			state.createEl('small', { text: '书墙只收录有读完时间的书' });
			return;
		}
		if (this.template === 'poster') this.renderPoster(books, summary);
		else if (this.template === 'top10') this.renderTop10(books, summary);
		else this.renderCalendar(books, summary);
	}

	private cover(parent: HTMLElement, book: ReadingWallBook, cls = ''): HTMLButtonElement {
		const button = parent.createEl('button', {
			cls: `weread-wall-cover ${cls}`.trim(),
			attr: {
				type: 'button',
				'aria-label': `${book.title} · ${book.author}`,
				title: `${book.title} · ${book.author} · ${statusLabel(book)}`
			}
		});
		const fallback = (): void => {
			const [dark, light] = fallbackColors(book.bookId);
			button.style.background = `linear-gradient(160deg, ${light}, ${dark})`;
			button.createSpan({ cls: 'weread-wall-cover-title', text: book.title });
		};
		if (book.cover) {
			button.addClass('has-image');
			const image = button.createEl('img', { attr: { alt: '' } });
			image.loading = 'lazy';
			image.decoding = 'async';
			image.onerror = () => {
				image.remove();
				button.removeClass('has-image');
				fallback();
			};
			image.src = book.cover;
		} else fallback();
		button.onclick = () => {
			if (this.onOpenBookDetail)
				void this.onOpenBookDetail({
					bookId: book.bookId,
					bookTitle: book.title,
					bookCover: book.cover
				});
		};
		return button;
	}

	/** One card, one row per month: label on the left, covers wrapping on the right. */
	private renderCalendar(books: ReadingWallBook[], summary: ReadingWallSummary): void {
		const card = this.bodyEl.createDiv({
			cls: `weread-wall-calendar is-${this.orientation}`
		});
		const head = card.createDiv({ cls: 'weread-wall-cal-head' });
		const title = head.createDiv({ cls: 'weread-wall-cal-title' });
		title.createSpan({ cls: 'weread-wall-cal-year', text: String(this.year) });
		title.createSpan({ cls: 'weread-wall-cal-sub', text: '年度书墙' });
		const count = head.createDiv({
			cls: 'weread-wall-cal-count',
			attr: {
				title: `读完 ${summary.count} 本 · 阅读 ${formatTotalHours(summary.readingTime)} 小时`
			}
		});
		count.createSpan({ cls: 'weread-wall-cal-num', text: String(summary.count) });
		count.createSpan({ cls: 'weread-wall-cal-unit', text: '本' });
		const download = head.createEl('button', {
			cls: 'clickable-icon weread-wall-cal-export',
			attr: { type: 'button', 'aria-label': '导出图片', title: '导出图片' }
		});
		setIcon(download, 'download');
		download.onclick = () => this.openExport();
		const rows = card.createDiv({ cls: 'weread-wall-cal-rows' });
		readingWallMonths(books).forEach((list, month) => {
			const row = rows.createDiv({
				cls: `weread-wall-month${list.length ? '' : ' is-empty'}`,
				attr: { 'data-month': String(month + 1) }
			});
			const label = row.createDiv({ cls: 'weread-wall-month-head' });
			label.createEl('b', { text: MONTH_LABELS[month] });
			if (list.length) label.createSpan({ text: String(list.length) });
			const strip = row.createDiv({ cls: 'weread-wall-month-covers' });
			if (!list.length)
				strip.createSpan({
					cls: 'weread-wall-month-none',
					text: this.orientation === 'vertical' ? '无' : `${MONTH_LABELS[month]} · 无`
				});
			for (const book of list) this.cover(strip, book);
		});
	}

	private renderPoster(books: ReadingWallBook[], summary: ReadingWallSummary): void {
		const poster = this.bodyEl.createDiv({ cls: 'weread-wall-poster' });
		const head = poster.createDiv({ cls: 'weread-wall-poster-head' });
		const title = head.createEl('h2');
		title.setText(String(this.year));
		title.createEl('small', { text: 'MY READING YEAR' });
		const kpis = head.createDiv({ cls: 'weread-wall-poster-kpis' });
		const kpi = (value: string, label: string): void => {
			const item = kpis.createDiv({ cls: 'weread-wall-kpi' });
			item.createEl('b', { text: value });
			item.createSpan({ text: label });
		};
		kpi(String(summary.count), '本读完');
		kpi(formatTotalHours(summary.readingTime), '小时');
		if (summary.topCategory) kpi(summary.topCategory, '最常读');
		const layout = posterGrid(books);
		const wall = poster.createDiv({ cls: 'weread-wall-poster-rows' });
		wall.style.setProperty('--wall-columns', String(layout.columns));
		let rank = 0;
		for (const row of layout.rows) {
			const line = wall.createDiv({ cls: 'weread-wall-poster-row' });
			for (const book of row) {
				rank += 1;
				const button = this.cover(line, book, 'is-poster');
				if (rank <= 3 && book.readingTime > 0)
					button.createSpan({ cls: 'weread-wall-rank', text: `TOP ${rank}` });
			}
		}
		const foot = poster.createDiv({ cls: 'weread-wall-poster-foot' });
		foot.createSpan({ text: layout.hidden ? `另有 ${layout.hidden} 本未展示` : '' });
		foot.createSpan({ text: READING_WALL_BRAND });
	}

	private renderTop10(books: ReadingWallBook[], summary: ReadingWallSummary): void {
		const ranked = rankReadingWall(books, 10);
		const sheet = this.bodyEl.createDiv({ cls: 'weread-wall-top10' });
		const title = sheet.createDiv({ cls: 'weread-wall-top10-title' });
		title.append(laurel(false));
		const words = title.createDiv({ cls: 'weread-wall-top10-words' });
		words.createDiv({ cls: 'weread-wall-top10-kicker', text: `微信读书 ${this.year}` });
		words.createEl('h2', { text: `我的${topTitle(ranked.length)}` });
		title.append(laurel(true));
		const body = sheet.createDiv({ cls: 'weread-wall-top10-body' });
		const meta = (book: ReadingWallBook): string =>
			[book.author, book.category, statusLabel(book)].filter(Boolean).join(' / ');
		const decorate = (cover: HTMLElement, book: ReadingWallBook, rank: number): void => {
			cover.createSpan({ cls: 'weread-wall-top10-rank', text: String(rank) });
			cover.createSpan({
				cls: 'weread-wall-top10-score',
				text: formatBadgeHours(book.readingTime),
				attr: { title: `阅读时长 ${formatReadingHours(book.readingTime)}` }
			});
		};
		const first = ranked[0];
		const hero = body.createDiv({ cls: 'weread-wall-top10-first' });
		decorate(this.cover(hero, first, 'is-hero'), first, 1);
		hero.createEl('h3', { text: first.title });
		hero.createEl('p', { text: meta(first) });
		const grid = body.createDiv({ cls: 'weread-wall-top10-grid' });
		ranked.slice(1).forEach((book, index) => {
			const item = grid.createDiv({ cls: 'weread-wall-top10-item' });
			decorate(this.cover(item, book), book, index + 2);
			const text = item.createDiv({ cls: 'weread-wall-top10-text' });
			text.createEl('h4', { text: book.title });
			text.createEl('p', { text: meta(book) });
		});
		const foot = sheet.createDiv({ cls: 'weread-wall-top10-foot' });
		foot.createSpan({ text: `共读完 ${summary.count} 本 · 按阅读时长排序` });
		foot.createSpan({ text: READING_WALL_BRAND });
	}

	private openExport(): void {
		const { books, summary } = this.current();
		if (!books.length || this.loading) return;
		new WereadReadingWallExportModal(
			this.app,
			{
				template: this.template,
				orientation: this.orientation,
				year: this.year,
				books,
				summary
			},
			this.covers
		).open();
	}
}

export function readingWallFilename(year: number, template: ReadingWallTemplate): string {
	const name = READING_WALL_TEMPLATES.find((entry) => entry.id === template)?.name ?? '书墙';
	return `书墙-${year}-${name}-${Date.now()}.png`;
}

type ExportInput = {
	template: ReadingWallTemplate;
	orientation: ReadingWallOrientation;
	year: number;
	books: ReadingWallBook[];
	summary: ReadingWallSummary;
};

export class WereadReadingWallExportModal extends Modal {
	private closed = true;
	private blob?: Blob;
	private canvas?: HTMLCanvasElement;
	private previewUrl?: string;
	private busy = false;
	private generation = 0;
	private buttons: HTMLButtonElement[] = [];
	private status!: HTMLElement;
	private preview!: HTMLElement;
	private coverImages?: Promise<Map<string, CanvasImageSource>>;
	private options: ReadingWallShareOptions;
	private signature: string;
	private signatureTimer?: number;
	private signatureDirty = false;
	private swatches: HTMLButtonElement[] = [];
	private signatureInput?: HTMLInputElement;
	private customRow?: HTMLElement;
	private customChip?: HTMLElement;
	private colorTimer?: number;

	constructor(
		app: App,
		private input: ExportInput,
		private covers: CoverCache
	) {
		super(app);
		const settings = get(settingsStore);
		this.options = normalizeReadingWallShare(settings.readingWallShare);
		this.signature = settings.quoteShareUsername?.trim() || settings.user?.trim() || '';
	}

	onOpen(): void {
		this.closed = false;
		this.modalEl.addClass('weread-wall-export-shell');
		this.contentEl.addClass('weread-wall-export-modal');
		this.contentEl.createEl('h2', { text: '导出书墙图片' });
		const layout = this.contentEl.createDiv({ cls: 'weread-wall-export-layout' });
		this.preview = layout.createDiv({
			cls: 'weread-wall-export-preview',
			attr: { 'aria-label': '书墙图片预览' }
		});
		const side = layout.createDiv({ cls: 'weread-wall-export-side' });
		this.renderSettings(side.createDiv({ cls: 'weread-wall-share-settings' }));
		this.status = side.createEl('p', {
			cls: 'weread-wall-export-status',
			attr: { role: 'status' }
		});
		const actions = side.createDiv({ cls: 'weread-wall-export-actions' });
		const add = (text: string, action: () => void, cls = ''): void => {
			const button = actions.createEl('button', { text, cls, attr: { type: 'button' } });
			button.disabled = true;
			button.onclick = action;
			this.buttons.push(button);
		};
		add('保存图片', () => this.saveLocal(), 'mod-cta');
		add('复制图片', () => void this.copyImage());
		add('保存到笔记库', () => void this.saveToVault());
		this.coverImages = this.loadCovers();
		void this.build();
	}

	/** Image content controls; every change persists globally and re-renders the preview. */
	private renderSettings(root: HTMLElement): void {
		root.createEl('h3', { text: '分享设置' });
		const toggle = (key: 'showReadingTime' | 'showSignature' | 'showBrand', label: string): void => {
			const row = root.createEl('label', { cls: 'weread-wall-share-toggle' });
			const box = row.createEl('input', { attr: { type: 'checkbox', 'data-option': key } });
			box.checked = this.options[key];
			row.createSpan({ text: label });
			box.onchange = () => this.update({ [key]: box.checked });
		};
		toggle('showReadingTime', '显示阅读时长');
		toggle('showSignature', '显示署名');
		const name = root.createEl('label', { cls: 'weread-wall-share-name' });
		this.signatureInput = name.createEl('input', {
			attr: {
				type: 'text',
				placeholder: '填写署名',
				'aria-label': '署名',
				maxlength: '40'
			}
		});
		this.signatureInput.value = this.signature;
		this.signatureInput.disabled = !this.options.showSignature;
		this.signatureInput.oninput = () => {
			this.signature = this.signatureInput?.value ?? '';
			this.signatureDirty = true;
			window.clearTimeout(this.signatureTimer);
			this.signatureTimer = window.setTimeout(() => {
				this.signatureTimer = undefined;
				void this.persistSignature();
				void this.build();
			}, 250);
		};
		name.createEl('small', { text: '与分享卡片共用；留空使用微信读书用户名' });
		toggle('showBrand', '显示 OBSIDIAN WEREAD 标识');
		root.createEl('h4', { text: '背景' });
		const swatches = root.createDiv({
			cls: 'weread-wall-share-swatches',
			attr: { role: 'group', 'aria-label': '背景' }
		});
		for (const entry of READING_WALL_BACKGROUNDS) {
			const palette = resolveWallPalette(this.input.template, {
				...this.options,
				background: entry.id
			});
			const button = swatches.createEl('button', {
				cls: 'weread-wall-share-swatch',
				attr: { type: 'button', 'data-background': entry.id, title: entry.name }
			});
			const chip = button.createSpan({ cls: 'weread-wall-share-chip' });
			chip.style.background = `linear-gradient(160deg, ${palette.bg[0]}, ${palette.bg[1]})`;
			chip.style.color = palette.accent;
			chip.setText('Aa');
			button.createSpan({ text: entry.name });
			button.onclick = () => this.update({ background: entry.id });
			this.swatches.push(button);
			if (entry.id === 'custom') this.customChip = chip;
		}
		const customRow = root.createDiv({ cls: 'weread-wall-share-custom' });
		this.customRow = customRow;
		const picker = (key: 'customBackground' | 'customText', label: string): void => {
			const field = customRow.createEl('label');
			const input = field.createEl('input', {
				attr: { type: 'color', 'data-color': key, 'aria-label': label }
			});
			input.value = this.options[key];
			field.createSpan({ text: label });
			// `input` fires while dragging; debounce so the preview follows without thrashing.
			input.oninput = () => {
				this.options = normalizeReadingWallShare({ ...this.options, [key]: input.value });
				this.paintCustomChip();
				window.clearTimeout(this.colorTimer);
				this.colorTimer = window.setTimeout(() => {
					this.colorTimer = undefined;
					this.update({ [key]: input.value });
				}, 200);
			};
		};
		picker('customBackground', '背景色');
		picker('customText', '文字色');
		this.syncSwatches();
	}

	private paintCustomChip(): void {
		if (!this.customChip) return;
		this.customChip.style.background = this.options.customBackground;
		this.customChip.style.color = this.options.customText;
	}

	private syncSwatches(): void {
		for (const button of this.swatches) {
			const selected = button.dataset.background === this.options.background;
			button.classList.toggle('is-selected', selected);
			button.setAttribute('aria-pressed', String(selected));
		}
		if (this.signatureInput) this.signatureInput.disabled = !this.options.showSignature;
		if (this.customRow) this.customRow.hidden = this.options.background !== 'custom';
		this.paintCustomChip();
	}

	private update(patch: Partial<ReadingWallShareOptions>): void {
		this.options = normalizeReadingWallShare({ ...this.options, ...patch });
		try {
			settingsStore.actions.setReadingWallShare(patch);
		} catch {
			new Notice('分享设置保存失败，请重试');
		}
		this.syncSwatches();
		void this.build();
	}

	private async persistSignature(): Promise<void> {
		if (!this.signatureDirty) return;
		this.signatureDirty = false;
		try {
			await settingsStore.actions.setQuoteShareUsername(this.signature);
		} catch {
			new Notice('分享署名保存失败，请重试');
		}
	}

	private setButtons(): void {
		for (const button of this.buttons) button.disabled = this.busy || !this.blob;
	}

	private async loadCovers(): Promise<Map<string, CanvasImageSource>> {
		const result = new Map<string, CanvasImageSource>();
		const books = this.input.books.filter((book) => book.cover);
		let done = 0;
		let next = 0;
		const worker = async (): Promise<void> => {
			while (next < books.length && !this.closed) {
				const book = books[next++];
				const url = book.cover ?? '';
				let pending = this.covers.get(url);
				if (pending === undefined) {
					pending = loadCover(url);
					this.covers.set(url, pending);
				}
				const image = await pending;
				if (image) result.set(book.bookId, image);
				done += 1;
				if (!this.closed) this.status.setText(`正在加载书封 ${done}/${books.length}…`);
			}
		};
		await Promise.all(Array.from({ length: COVER_CONCURRENCY }, worker));
		return result;
	}

	/** Each change starts a new generation; stale renders never replace a newer preview. */
	private async build(): Promise<void> {
		const generation = ++this.generation;
		this.blob = undefined;
		this.setButtons();
		this.status.setText('正在生成图片…');
		try {
			const covers = (await this.coverImages) ?? new Map<string, CanvasImageSource>();
			if (this.closed || generation !== this.generation) return;
			const settings = get(settingsStore);
			const canvas = renderReadingWallCanvas({
				...this.input,
				covers,
				options: this.options,
				signature: this.signature.trim() || settings.user?.trim() || ''
			});
			const blob = await pngBlob(canvas);
			if (this.closed || generation !== this.generation) return;
			const url = URL.createObjectURL(blob);
			const image = this.preview.ownerDocument.createElement('img');
			image.alt = '书墙图片预览';
			image.src = url;
			this.preview.replaceChildren(image);
			if (this.previewUrl) URL.revokeObjectURL(this.previewUrl);
			this.previewUrl = url;
			this.canvas = canvas;
			this.blob = blob;
			const missing = this.input.books.filter((book) => book.cover && !covers.has(book.bookId)).length;
			this.status.setText(
				`${canvas.width} × ${canvas.height} · PNG${missing ? ` · ${missing} 本使用文字书封` : ''}`
			);
			this.setButtons();
		} catch (error) {
			if (!this.closed && generation === this.generation)
				this.status.setText(error instanceof Error ? error.message : '图片生成失败，请重试');
		}
	}

	private saveLocal(): void {
		if (!this.canvas || this.closed) return;
		try {
			const link = this.contentEl.ownerDocument.createElement('a');
			link.download = readingWallFilename(this.input.year, this.input.template);
			link.href = this.canvas.toDataURL('image/png');
			this.contentEl.ownerDocument.body.append(link);
			link.click();
			link.remove();
		} catch {
			new Notice('图片保存失败，可尝试保存到笔记库');
		}
	}

	private async copyImage(): Promise<void> {
		if (!this.blob || this.busy || this.closed) return;
		if (typeof navigator.clipboard?.write !== 'function' || typeof ClipboardItem === 'undefined') {
			new Notice('当前环境不支持复制图片，请使用保存图片或保存到笔记库');
			return;
		}
		this.busy = true;
		this.setButtons();
		try {
			await navigator.clipboard.write([new ClipboardItem({ 'image/png': this.blob })]);
			if (!this.closed) new Notice('图片已复制');
		} catch {
			if (!this.closed) new Notice('图片复制失败，请使用保存图片或保存到笔记库');
		} finally {
			this.busy = false;
			if (!this.closed) this.setButtons();
		}
	}

	private async saveToVault(): Promise<void> {
		if (!this.blob || this.busy || this.closed) return;
		this.busy = true;
		this.setButtons();
		const blob = this.blob;
		try {
			const filename = readingWallFilename(this.input.year, this.input.template);
			for (let attempt = 0; attempt < 5; attempt++) {
				const name = attempt ? filename.replace(/\.png$/, `-${attempt}.png`) : filename;
				const path =
					typeof this.app.fileManager?.getAvailablePathForAttachment === 'function'
						? await this.app.fileManager.getAvailablePathForAttachment(name)
						: name;
				if (this.app.vault.getAbstractFileByPath(path)) continue;
				try {
					await this.app.vault.createBinary(path, await blob.arrayBuffer());
					new Notice(`图片已保存：${path}`);
					return;
				} catch (error) {
					if (!this.app.vault.getAbstractFileByPath(path)) throw error;
				}
			}
			throw new Error('文件名已被占用，请重试');
		} catch (error) {
			new Notice(error instanceof Error ? error.message : '图片保存失败，请重试');
		} finally {
			this.busy = false;
			if (!this.closed) this.setButtons();
		}
	}

	onClose(): void {
		window.clearTimeout(this.signatureTimer);
		window.clearTimeout(this.colorTimer);
		void this.persistSignature();
		this.closed = true;
		this.generation += 1;
		if (this.previewUrl) URL.revokeObjectURL(this.previewUrl);
		this.previewUrl = undefined;
		this.blob = undefined;
		this.canvas = undefined;
		this.contentEl.empty();
	}
}
