/** Reading wall tab: read-only views of one year's (or every year's) books plus PNG export. Never writes notes. */
import { App, Modal, Notice, setIcon } from 'obsidian';
import { get } from 'svelte/store';
import type WereadBookshelfService from '../bookshelf';
import {
	READING_WALL_BACKGROUNDS,
	READING_WALL_TEMPLATES,
	normalizeReadingWallShare,
	type ReadingWallShareOptions,
	fallbackColors,
	formatBadgeHours,
	formatReadingHours,
	formatTotalHours,
	rankReadingWall,
	readingWallBooks,
	readingWallCandidates,
	readingWallSections,
	readingWallExcludedIds,
	ORDER_LABELS,
	type ReadingWallOrder,
	readingWallYearLabel,
	ALL_YEARS,
	type ReadingWallYear,
	readingWallSummary,
	readingWallYears,
	statusLabel,
	topTitle,
	type ReadingWallBook,
	type ReadingWallSource,
	type ReadingWallSummary,
	type ReadingWallTemplate
} from '../readingWall';
import {
	LAUREL_LEAVES,
	READING_WALL_BRAND,
	WALL_PALETTES,
	type ReadingWallLayout,
	renderReadingWallCanvas,
	resolveWallPalette,
	shelfColors,
	WALL_BOARD
} from '../readingWallCanvas';
import { settingsStore } from '../settings';
import {
	READING_WALL_TTL_MS,
	ReadingWallProgressCache,
	cachedToProgress,
	readingWallAccountId
} from '../readingWallCache';
import type { BookshelfProgress } from '../models';
import { WereadAccessError } from '../wereadProtocol';
import { loadCover, pngBlob } from './wereadQuoteShare';
import type { WereadBookSelection } from './wereadLibrary';
import { WereadPanel } from './wereadPanel';
import './wereadReadingWall.css';

type CoverCache = Map<string, Promise<HTMLImageElement | undefined>>;
const COVER_CONCURRENCY = 6;
const RENDER_DELAY = 200;

const TEMPLATE_ICONS: Record<ReadingWallTemplate, string> = { calendar: 'calendar', top10: 'trophy' };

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
	private books: ReadingWallSource[] = [];
	private years: number[] = [];
	private year: ReadingWallYear = new Date().getFullYear();
	private template: ReadingWallTemplate = 'calendar';
	private generation = 0;
	private loading = false;
	private progress = { done: 0, total: 0 };
	private error?: string;
	private closed = false;
	private renderTimer?: number;
	private covers: CoverCache = new Map();
	private yearSelect!: HTMLSelectElement;
	private templateButtons: HTMLButtonElement[] = [];
	private boardObservers: { disconnect(): void }[] = [];
	private templatePill!: HTMLElement;
	private order: ReadingWallOrder = 'asc';
	private orderButton!: HTMLButtonElement;
	private refreshButton?: HTMLButtonElement;
	/** Shown above the wall when progress stopped early (rejected key, throttling). */
	private warning?: string;
	private unsubscribeSettings?: () => void;
	private exportButton!: HTMLButtonElement;
	private statusEl!: HTMLElement;
	private bodyEl!: HTMLElement;

	constructor(
		contentEl: HTMLElement,
		app: App,
		private bookshelf: WereadBookshelfService,
		private onOpenBookDetail?: (selection: WereadBookSelection) => Promise<void>,
		private progressCache?: ReadingWallProgressCache
	) {
		super(contentEl, app);
	}

	async onOpen(): Promise<void> {
		this.closed = false;
		this.contentEl.empty();
		// The panel shows exactly what will be exported, so share changes re-render it.
		let shareKey = '';
		let filterKey = '';
		this.unsubscribeSettings = settingsStore.subscribe((settings) => {
			// Blacklist edits apply at once; newly visible books may need their progress.
			const nextFilter = JSON.stringify([settings.syncMode, settings.notesBlacklist]);
			if (nextFilter !== filterKey) {
				const firstFilter = filterKey === '';
				filterKey = nextFilter;
				if (!firstFilter && this.bodyEl && this.books.length) {
					void this.loadYear();
					return;
				}
			}
			const key = JSON.stringify([
				settings.readingWallShare,
				settings.quoteShareUsername,
				settings.user
			]);
			if (key === shareKey) return;
			const first = shareKey === '';
			shareKey = key;
			if (!first && this.bodyEl) this.render();
		});
		this.contentEl.addClass('weread-wall');
		const toolbar = this.contentEl.createDiv({ cls: 'weread-wall-toolbar' });
		this.yearSelect = toolbar.createEl('select', {
			cls: 'dropdown weread-wall-year',
			attr: { 'aria-label': '年份' }
		});
		this.yearSelect.onchange = () => {
			const value = this.yearSelect.value;
			this.year = value === ALL_YEARS ? ALL_YEARS : Number(value);
			void this.loadYear();
		};
		// Segmented pill: equal-width options and one sliding thumb under the selected one.
		this.templatePill = toolbar.createDiv({
			cls: 'weread-wall-pill',
			attr: { role: 'group', 'aria-label': '书墙模板' }
		});
		this.templatePill.style.setProperty('--wall-pill-count', String(READING_WALL_TEMPLATES.length));
		this.templatePill.createSpan({ cls: 'weread-wall-pill-thumb', attr: { 'aria-hidden': 'true' } });
		for (const template of READING_WALL_TEMPLATES) {
			const button = this.templatePill.createEl('button', {
				cls: 'weread-wall-pill-option',
				attr: { type: 'button', 'data-template': template.id, title: template.description }
			});
			setIcon(
				button.createSpan({ cls: 'weread-wall-pill-icon', attr: { 'aria-hidden': 'true' } }),
				TEMPLATE_ICONS[template.id]
			);
			button.createSpan({ text: template.name });
			button.onclick = () => {
				this.template = template.id;
				this.render();
			};
			this.templateButtons.push(button);
		}
		toolbar.createDiv({ cls: 'weread-wall-spacer' });
		// Order, refresh and export stay together so a narrow pane never splits them.
		const actions = toolbar.createDiv({ cls: 'weread-wall-actions' });
		const refresh = actions.createEl('button', {
			cls: 'clickable-icon weread-wall-refresh',
			attr: { type: 'button', 'aria-label': '刷新书墙', title: '刷新' }
		});
		// Calendar time order as one icon toggle beside refresh.
		this.orderButton = actions.createEl('button', {
			cls: 'clickable-icon weread-wall-order',
			attr: { type: 'button' }
		});
		this.orderButton.onclick = () => {
			this.order = this.order === 'asc' ? 'desc' : 'asc';
			this.render();
		};
		refresh.before(this.orderButton);
		this.refreshButton = refresh;
		setIcon(refresh, 'refresh-cw');
		refresh.onclick = () => {
			void this.loadWall(true);
		};
		this.exportButton = actions.createEl('button', {
			cls: 'clickable-icon weread-wall-export',
			attr: { type: 'button', 'aria-label': '导出图片', title: '导出图片' }
		});
		setIcon(this.exportButton, 'image-down');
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
		this.unsubscribeSettings?.();
		this.unsubscribeSettings = undefined;
		this.generation += 1;
		window.clearTimeout(this.renderTimer);
		this.covers.clear();
		this.disconnectBoards();
		this.templateButtons = [];
		this.contentEl.empty();
	}

	private async loadWall(force: boolean): Promise<void> {
		const generation = ++this.generation;
		this.error = undefined;
		this.warning = undefined;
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
		const account = this.account();
		try {
			// Within the TTL the shelf comes from the persistent snapshot, not the network.
			const cachedShelf = force ? undefined : await this.progressCache?.freshShelf(account);
			if (this.closed || generation !== this.generation) return;
			if (cachedShelf) {
				this.books = cachedShelf.map((book) => ({ ...book, progress: { state: 'idle' } }));
			} else {
				const collection = await this.bookshelf.getCollection('bookshelf', force);
				if (this.closed || generation !== this.generation) return;
				this.books = collection.books;
				void this.progressCache?.rememberShelf(account, this.books);
			}
		} catch (error) {
			if (this.closed || generation !== this.generation) return;
			this.loading = false;
			this.error = error instanceof Error ? error.message : '书架加载失败';
			this.render();
			return;
		}
		if (force) {
			const ids = readingWallCandidates(this.visibleBooks(), this.year);
			for (const id of ids) this.bookshelf.clearProgressCache(id);
			await this.progressCache?.forget(account, ids);
			await this.progressCache?.rememberShelf(account, this.books);
			if (this.closed || generation !== this.generation) return;
		}
		void this.updateRefreshTitle(account);
		await this.loadYear(generation);
	}

	/** Progress requests only cover books that can belong to the selected year. */
	private async loadYear(generation = ++this.generation): Promise<void> {
		if (this.closed || this.error) return;
		this.years = readingWallYears(this.visibleBooks());
		if (this.year !== ALL_YEARS && !this.years.includes(this.year)) this.year = this.years[0];
		// Cached progress is reused: finished books until a manual refresh, unfinished ones
		// within the TTL. Expired unfinished entries are dropped so they are fetched again.
		const account = this.account();
		const snapshot = await this.progressCache?.load(account);
		if (this.closed || generation !== this.generation) return;
		for (const [bookId, entry] of snapshot?.progress ?? []) {
			if (this.progressCache?.isFresh(entry)) this.bookshelf.seedProgress(bookId, cachedToProgress(entry));
			else this.bookshelf.clearProgressCache(bookId);
		}
		for (const book of this.books)
			book.progress = this.bookshelf.getProgress(book.bookId, book.progress);
		// Local note fallbacks are 'loaded' but carry no finish timestamp; only a remote
		// progress entry in the service cache counts as known.
		const candidates = readingWallCandidates(this.visibleBooks(), this.year);
		const ids = candidates.filter((id) => this.bookshelf.getProgress(id).state !== 'loaded');
		// Persist every candidate known in memory, including ones loaded earlier.
		const persist = (): void => {
			const known = new Map<string, BookshelfProgress>();
			for (const id of candidates) known.set(id, this.bookshelf.getProgress(id));
			void this.progressCache?.remember(account, known);
		};
		this.loading = ids.length > 0;
		this.progress = { done: 0, total: ids.length };
		this.render();
		if (!ids.length) {
			persist();
			return;
		}
		const byId = new Map(this.books.map((book) => [book.bookId, book]));
		try {
			await this.bookshelf.loadProgressForBooks(ids, (bookId, progress) => {
				const book = byId.get(bookId);
				if (book) book.progress = progress;
				if (this.closed || generation !== this.generation) return;
				if (progress.state === 'loaded' || progress.state === 'error')
					this.progress.done += 1;
				this.scheduleRender();
			});
		} catch (error) {
			if (error instanceof WereadAccessError) this.warning = `${error.message} 已显示目前读取到的书。`;
			else console.error('[weread plugin] 书墙阅读进度加载失败', error);
		}
		persist();
		if (this.closed || generation !== this.generation) return;
		// Loaded finish times can reveal earlier years and drop guessed ones.
		this.years = readingWallYears(this.visibleBooks());
		const selected = this.year;
		if (selected !== ALL_YEARS && !this.years.includes(selected))
			this.years = [...this.years, selected].sort((x, y) => y - x);
		this.loading = false;
		window.clearTimeout(this.renderTimer);
		this.render();
	}

	private async updateRefreshTitle(account: string): Promise<void> {
		const fetchedAt = await this.progressCache?.shelfFetchedAt(account);
		if (this.closed || !this.refreshButton) return;
		const hours = Math.round(READING_WALL_TTL_MS / 3600000);
		const when = fetchedAt
			? new Date(fetchedAt).toLocaleString('zh-CN', {
					month: 'numeric',
					day: 'numeric',
					hour: '2-digit',
					minute: '2-digit'
				})
			: '';
		const label = when
			? `刷新书墙（数据更新于 ${when}，${hours} 小时内沿用缓存）`
			: '刷新书墙';
		this.refreshButton.setAttribute('aria-label', label);
		this.refreshButton.setAttribute('title', label);
	}

	/** Shelf books minus the sync blacklist (blacklist mode). */
	private visibleBooks(): ReadingWallSource[] {
		const excluded = readingWallExcludedIds(get(settingsStore));
		return excluded.size ? this.books.filter((book) => !excluded.has(book.bookId)) : this.books;
	}

	private account(): string {
		return readingWallAccountId(get(settingsStore));
	}

	private scheduleRender(): void {
		if (this.renderTimer !== undefined) return;
		this.renderTimer = window.setTimeout(() => {
			this.renderTimer = undefined;
			if (!this.closed) this.render();
		}, RENDER_DELAY);
	}

	private current(): { books: ReadingWallBook[]; summary: ReadingWallSummary } {
		const books = readingWallBooks(this.visibleBooks(), this.year);
		return { books, summary: readingWallSummary(books) };
	}

	/**
	 * One board element per wrapped row of covers, so each board can have the bookshelf's
	 * shape (trapezoid top face, rounded lip). Rows are read from the covers' offsets and
	 * re-read when the strip resizes.
	 */
	private attachBoards(strip: HTMLElement): void {
		if (typeof getComputedStyle !== 'function') return;
		const layer = strip.createDiv({ cls: 'weread-wall-boards', attr: { 'aria-hidden': 'true' } });
		const sync = (): void => {
			const slot = Number.parseFloat(getComputedStyle(strip).getPropertyValue('--shelf-cover-h')) || 0;
			const tops = new Set<number>();
			for (const child of Array.from(strip.children) as HTMLElement[])
				if (child !== layer && child.classList.contains('weread-wall-cover')) tops.add(child.offsetTop);
			const rows = [...(tops.size ? tops : new Set([0]))].sort((a, b) => a - b);
			while (layer.children.length > rows.length) layer.lastElementChild?.remove();
			while (layer.children.length < rows.length) layer.createDiv({ cls: 'weread-wall-board' });
			rows.forEach((top, i) => {
				(layer.children[i] as HTMLElement).style.top = `${top + slot}px`;
			});
		};
		sync();
		if (typeof ResizeObserver !== 'undefined') {
			const observer = new ResizeObserver(() => sync());
			observer.observe(strip);
			this.boardObservers.push(observer);
		}
	}

	private disconnectBoards(): void {
		for (const observer of this.boardObservers) observer.disconnect();
		this.boardObservers = [];
	}

	private render(): void {
		if (this.closed || !this.bodyEl) return;
		this.disconnectBoards();
		this.yearSelect.empty();
		this.yearSelect.createEl('option', { text: '全部年份', attr: { value: ALL_YEARS } });
		for (const year of this.years.length ? this.years : [new Date().getFullYear()]) {
			this.yearSelect.createEl('option', {
				text: `${year} 年`,
				attr: { value: String(year) }
			});
		}
		this.yearSelect.value = String(this.year);
		this.yearSelect.disabled = !this.years.length;
		this.orderButton.hidden = this.template !== 'calendar';
		const next = this.order === 'asc' ? 'desc' : 'asc';
		const orderLabel = `时间${ORDER_LABELS[this.order]}（${this.order === 'asc' ? '1 月在前' : '12 月在前'}），点击切换为${ORDER_LABELS[next]}`;
		this.orderButton.dataset.order = this.order;
		this.orderButton.setAttribute('aria-label', orderLabel);
		this.orderButton.setAttribute('title', orderLabel);
		setIcon(this.orderButton, this.order === 'asc' ? 'arrow-up-narrow-wide' : 'arrow-down-wide-narrow');
		this.templatePill.style.setProperty(
			'--wall-pill-index',
			String(Math.max(0, READING_WALL_TEMPLATES.findIndex((entry) => entry.id === this.template)))
		);
		for (const button of this.templateButtons) {
			const selected = button.dataset.template === this.template;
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
		if (!this.loading && this.warning) this.statusEl.setText(this.warning);
		this.statusEl.classList.toggle('is-warning', !this.loading && Boolean(this.warning));
		this.statusEl.hidden = !this.loading && !this.warning;
		this.bodyEl.empty();
		if (this.error) {
			const state = this.bodyEl.createDiv({ cls: 'weread-wall-empty', text: this.error });
			if (this.error !== '登录微信读书后即可生成书墙')
				state.createEl('button', { text: '重试', attr: { type: 'button' } }).onclick =
					() => {
						void this.loadWall(true);
					};
			return;
		}
		if (!books.length) {
			if (this.loading) return;
			const state = this.bodyEl.createDiv({
				cls: 'weread-wall-empty',
				text: this.year === ALL_YEARS ? '还没有读完的书' : `${this.year} 年还没有读完的书`
			});
			state.createEl('small', { text: '书墙只收录有读完时间的书' });
			return;
		}
		if (this.template === 'top10') this.renderTop10(books, summary);
		else this.renderCalendar(books, summary);
	}

	private cover(parent: HTMLElement, book: ReadingWallBook, cls = ''): HTMLButtonElement {
		const button = parent.createEl('button', {
			cls: `weread-wall-cover ${cls}`.trim(),
			attr: {
				type: 'button',
				'aria-label': `${book.title} · ${book.author}`,
				title: `${book.title} · ${book.author} · ${statusLabel(book, this.year === ALL_YEARS)}`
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
			// Shelf slots fit the cover by its own ratio: tall covers fill the height, wide ones the width.
			image.onload = () => {
				const slot = button.getBoundingClientRect();
				const ratio = image.naturalHeight / Math.max(1, image.naturalWidth);
				const slotRatio = slot.height / Math.max(1, slot.width);
				image.classList.toggle('is-tall', ratio >= slotRatio);
				image.classList.toggle('is-wide', ratio < slotRatio);
			};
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

	/**
	 * Wooden bookcase: twelve month compartments for a year, or one full-width
	 * compartment per year for all years.
	 */
	private renderCalendar(books: ReadingWallBook[], summary: ReadingWallSummary): void {
		const all = this.year === ALL_YEARS;
		const card = this.bodyEl.createDiv({
			cls: `weread-wall-calendar${all ? ' is-all-years' : ''}`
		});
		const colors = shelfColors(resolveWallPalette('calendar', this.share()));
		card.style.setProperty('--shelf-card', colors.card);
		card.style.setProperty('--shelf-board', colors.board);
		card.style.setProperty('--shelf-ink', colors.ink);
		card.style.setProperty('--shelf-muted', colors.muted);
		card.style.setProperty('--shelf-shadow', colors.shadow);
		for (const [name, value] of [
			['--shelf-top-back', colors.topBack],
			['--shelf-top-front', colors.topFront],
			['--shelf-front-a', colors.frontA],
			['--shelf-front-b', colors.frontB],
			['--shelf-edge', colors.edge],
			['--shelf-depth', `${WALL_BOARD.depth}px`],
			['--shelf-setback', `${WALL_BOARD.setback}px`],
			['--shelf-lip', `${WALL_BOARD.lip}px`],
			['--shelf-plank', `${WALL_BOARD.plank}px`]
		])
			card.style.setProperty(name, value);
		const head = card.createDiv({ cls: 'weread-wall-cal-head' });
		const title = head.createDiv({ cls: 'weread-wall-cal-title' });
		title.createSpan({
			cls: 'weread-wall-cal-year',
			text: readingWallYearLabel(this.year, books)
		});
		title.createSpan({ cls: 'weread-wall-cal-sub', text: all ? '历年书架墙' : '年度书架墙' });
		const count = head.createDiv({ cls: 'weread-wall-cal-count' });
		count.createSpan({ cls: 'weread-wall-cal-num', text: String(summary.count) });
		const share = this.share();
		count.createSpan({ cls: 'weread-wall-cal-unit', text: '本读完' });
		if (share.showReadingTime) {
			// Hours read get the same large figure as the book count.
			count.createSpan({ cls: 'weread-wall-cal-sep', text: '·', attr: { 'aria-hidden': 'true' } });
			count.createSpan({
				cls: 'weread-wall-cal-num',
				text: formatTotalHours(summary.readingTime)
			});
			count.createSpan({ cls: 'weread-wall-cal-unit', text: '小时' });
		}
		const grid = card.createDiv({ cls: 'weread-wall-cal-grid' });
		readingWallSections(books, this.year, this.order).forEach((section) => {
			const cell = grid.createDiv({
				cls: `weread-wall-month${section.books.length ? '' : ' is-empty'}`,
				attr: { 'data-section': section.label }
			});
			const label = cell.createDiv({ cls: 'weread-wall-month-head' });
			label.createEl('b', { text: section.label });
			label.createSpan({ text: section.books.length ? `${section.books.length} 本` : '无' });
			const strip = cell.createDiv({ cls: 'weread-wall-month-covers' });
			for (const book of section.books) this.cover(strip, book);
			this.attachBoards(strip);
		});
		this.renderFooter(
			this.bodyEl,
			'weread-wall-cal-foot',
			[`按读完时间${ORDER_LABELS[this.order]}`],
			this.signature()
		);
	}

	/** Footer line shared by the panel templates; mirrors the exported image footer. */
	private renderFooter(
		parent: HTMLElement,
		cls: string,
		stats: string[],
		signature: string
	): void {
		const share = this.share();
		const foot = parent.createDiv({ cls });
		const left = foot.createSpan();
		if (signature) left.createEl('b', { text: signature });
		if (signature && stats.length) left.createSpan({ text: '　·　' });
		if (stats.length) left.createSpan({ text: stats.join(' · ') });
		if (share.showBrand)
			foot.createSpan({ cls: 'weread-wall-brand', text: READING_WALL_BRAND });
	}

	private renderTop10(books: ReadingWallBook[], summary: ReadingWallSummary): void {
		const ranked = rankReadingWall(books, 10);
		const sheet = this.bodyEl.createDiv({ cls: 'weread-wall-top10' });
		const share = this.share();
		const palette = resolveWallPalette('top10', share);
		if (palette !== WALL_PALETTES.wine) {
			// Same colors as the export; the wine default keeps its gradient styling in CSS.
			sheet.addClass('is-custom-palette');
			sheet.style.background = `linear-gradient(${palette.bg[0]}, ${palette.bg[1]} 25%, ${palette.bg[1]})`;
			sheet.style.setProperty('--wall-gold', palette.accent);
			sheet.style.setProperty('--wall-rank-ink', palette.accentInk);
			if (share.background === 'custom') sheet.addClass('is-solid-title');
			sheet.style.setProperty('--wall-cream', palette.ink);
			sheet.style.setProperty('--wall-muted', palette.muted);
			sheet.style.setProperty('--wall-rule', palette.rule);
		}
		const title = sheet.createDiv({ cls: 'weread-wall-top10-title' });
		title.append(laurel(false));
		const words = title.createDiv({ cls: 'weread-wall-top10-words' });
		const all = this.year === ALL_YEARS;
		words.createDiv({
			cls: 'weread-wall-top10-kicker',
			text: `微信读书 ${readingWallYearLabel(this.year, books)}`
		});
		words.createEl('h2', { text: `我的${topTitle(ranked.length, all)}` });
		const signature = this.signature();
		if (signature) words.createDiv({ cls: 'weread-wall-top10-byline', text: signature });
		title.append(laurel(true));
		const body = sheet.createDiv({ cls: 'weread-wall-top10-body' });
		const meta = (book: ReadingWallBook): string =>
			[book.author, book.category, statusLabel(book, all)].filter(Boolean).join(' / ');
		const decorate = (cover: HTMLElement, book: ReadingWallBook, rank: number): void => {
			cover.createSpan({ cls: 'weread-wall-top10-rank', text: String(rank) });
			if (!share.showReadingTime) return;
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
		this.renderFooter(
			sheet,
			'weread-wall-top10-foot',
			[`共读完 ${summary.count} 本`, '按阅读时长排序'],
			''
		);
	}

	private share(): ReadingWallShareOptions {
		return normalizeReadingWallShare(get(settingsStore).readingWallShare);
	}

	/** Signature shown on the panel and exports; follows the share setting. */
	private signature(): string {
		const settings = get(settingsStore);
		if (!normalizeReadingWallShare(settings.readingWallShare).showSignature) return '';
		return settings.quoteShareUsername?.trim() || settings.user?.trim() || '';
	}

	/** Geometry of the rendered panel (CSS px) that the export reproduces. */
	measureLayout(): ReadingWallLayout | undefined {
		const px = (value: string): number => Number.parseFloat(value) || 0;
		const columnsOf = (el: Element | null): number =>
			el ? getComputedStyle(el).gridTemplateColumns.split(' ').filter(Boolean).length : 0;
		if (this.template === 'top10') {
			const sheet = this.bodyEl.querySelector('.weread-wall-top10');
			if (!sheet) return undefined;
			const width = sheet.getBoundingClientRect().width;
			if (width <= 0) return undefined;
			const body = sheet.querySelector('.weread-wall-top10-body');
			return {
				width,
				columns: columnsOf(sheet.querySelector('.weread-wall-top10-grid')) || 3,
				stacked: body ? getComputedStyle(body).flexDirection === 'column' : false
			};
		}
		const card = this.bodyEl.querySelector('.weread-wall-calendar');
		if (!card) return undefined;
		const width = card.getBoundingClientRect().width;
		if (width <= 0) return undefined;
		const style = getComputedStyle(card);
		const grid = card.querySelector('.weread-wall-cal-grid');
		return {
			width,
			columns: columnsOf(grid) || 3,
			coverW: px(style.getPropertyValue('--shelf-cover-w')),
			coverH: px(style.getPropertyValue('--shelf-cover-h')),
			padTop: px(style.paddingTop),
			padX: px(style.paddingLeft),
			padBottom: px(style.paddingBottom),
			gap: grid ? px(getComputedStyle(grid).columnGap) : undefined
		};
	}

	private openExport(): void {
		const { books, summary } = this.current();
		if (!books.length || this.loading) return;
		new WereadReadingWallExportModal(
			this.app,
			{
				template: this.template,
				year: this.year,
				order: this.order,
				books,
				summary,
				layout: this.measureLayout()
			},
			this.covers
		).open();
	}
}

export function readingWallFilename(year: ReadingWallYear, template: ReadingWallTemplate): string {
	const name = READING_WALL_TEMPLATES.find((entry) => entry.id === template)?.name ?? '书墙';
	return `书墙-${year === ALL_YEARS ? '全部年份' : year}-${name}-${Date.now()}.png`;
}

type ExportInput = {
	template: ReadingWallTemplate;
	year: ReadingWallYear;
	order: ReadingWallOrder;
	layout?: ReadingWallLayout;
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
	private swatches: HTMLButtonElement[] = [];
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
		const add = (text: string, icon: string, action: () => void, cls = ''): void => {
			const button = actions.createEl('button', {
				cls: `weread-wall-export-action ${cls}`.trim(),
				attr: { type: 'button', 'data-action': icon }
			});
			setIcon(button.createSpan({ cls: 'weread-wall-export-icon', attr: { 'aria-hidden': 'true' } }), icon);
			button.createSpan({ text });
			button.disabled = true;
			button.onclick = action;
			this.buttons.push(button);
		};
		add('保存图片', 'download', () => this.saveLocal(), 'mod-cta');
		add('复制图片', 'copy', () => void this.copyImage());
		add('保存到笔记库', 'folder-down', () => void this.saveToVault());
		this.coverImages = this.loadCovers();
		void this.build();
	}

	/** Image content controls; every change persists globally and re-renders the preview. */
	private renderSettings(root: HTMLElement): void {
		root.createEl('h3', { text: '分享设置' });
		const toggle = (
			key: 'showReadingTime' | 'showSignature' | 'showBrand',
			label: string
		): void => {
			const row = root.createEl('label', { cls: 'weread-wall-share-toggle' });
			const box = row.createEl('input', { attr: { type: 'checkbox', 'data-option': key } });
			box.checked = this.options[key];
			row.createSpan({ text: label });
			box.onchange = () => this.update({ [key]: box.checked });
		};
		toggle('showReadingTime', '显示阅读时长');
		toggle('showSignature', '显示署名');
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
			const missing = this.input.books.filter(
				(book) => book.cover && !covers.has(book.bookId)
			).length;
			this.status.setText(
				`${canvas.width} × ${canvas.height} · PNG${missing ? ` · ${missing} 本使用文字书封` : ''}`
			);
			this.setButtons();
		} catch (error) {
			if (!this.closed && generation === this.generation)
				this.status.setText(
					error instanceof Error ? error.message : '图片生成失败，请重试'
				);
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
		if (
			typeof navigator.clipboard?.write !== 'function' ||
			typeof ClipboardItem === 'undefined'
		) {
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
		window.clearTimeout(this.colorTimer);
		this.closed = true;
		this.generation += 1;
		if (this.previewUrl) URL.revokeObjectURL(this.previewUrl);
		this.previewUrl = undefined;
		this.blob = undefined;
		this.canvas = undefined;
		this.contentEl.empty();
	}
}
