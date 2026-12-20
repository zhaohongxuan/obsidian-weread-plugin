import './wereadBookshelf.css';
import {
	App,
	ItemView,
	Modal,
	Notice,
	Platform,
	WorkspaceLeaf,
	moment,
	setIcon,
	Menu
} from 'obsidian';
import { applyTooltip } from '../utils/tooltip';
import WereadPlugin from '../../main';
import WereadBookshelfService, { getBookshelfCategory } from '../bookshelf';
import type { BookshelfCollection, BookshelfSourceMode, ShelfBook } from '../bookshelf';
import type { BookshelfBook, BookshelfFolder } from '../models';

type ShelfGridItem =
	| { kind: 'book'; book: BookshelfBook }
	| { kind: 'folder'; folder: BookshelfFolder; books: BookshelfBook[] };
import { SyncLogModal } from './syncLogModal';
import { normalizeBookshelfViewMode, settingsStore, type BookshelfViewMode } from '../settings';
import { isArticleSyncEnabled } from '../syncFilter';
import { get } from 'svelte/store';
import { getPcUrl } from '../parser/parseResponse';
import { WereadPanel, type WereadNavigate } from './wereadPanel';
import type { WereadBookSelection } from './wereadLibrary';

// 计算相对时间（中文显示）
function getRelativeTimeInChinese(timestamp: number): string {
	const now = Date.now();
	const diff = now - timestamp;
	const seconds = Math.floor(diff / 1000);
	const minutes = Math.floor(seconds / 60);
	const hours = Math.floor(minutes / 60);
	const days = Math.floor(hours / 24);

	if (seconds < 60) {
		return '刚刚';
	} else if (minutes < 60) {
		return `${minutes}分钟前`;
	} else if (hours < 24) {
		return `${hours}小时前`;
	} else if (days < 30) {
		return `${days}天前`;
	} else {
		return `${Math.floor(days / 30)}月前`;
	}
}

export const WEREAD_BOOKSHELF_VIEW_ID = 'weread-bookshelf-view';

type CategoryFilter = 'all' | 'book' | 'article';
type SyncStatusFilter = 'all' | 'remoteOnly' | 'synced' | 'localOnly';
type ReadingStatusFilter = 'all' | 'reading' | 'finished';
type BookshelfSort = 'recent' | 'title';

/** View toggle order and presentation; the icon shows the current view. */
const VIEW_MODES: readonly { mode: BookshelfViewMode; label: string; icon: string }[] = [
	{ mode: 'card', label: '卡片', icon: 'list' },
	{ mode: 'cover', label: '封面', icon: 'layout-grid' },
	{ mode: 'shelf', label: '拟物书架', icon: 'library' }
];
const BOOKSHELF_PAGE_SIZE = 60;

class ConfirmDeleteModal extends Modal {
	constructor(
		app: App,
		private titleText: string,
		private onConfirm: () => Promise<void>
	) {
		super(app);
	}

	onOpen() {
		const { contentEl } = this;
		contentEl.empty();
		contentEl.createEl('h3', { text: '删除本地文件' });
		contentEl.createEl('p', { text: `确认删除《${this.titleText}》的本地文件吗？` });
		const actionRow = contentEl.createDiv({ cls: 'weread-bookshelf-modal-actions' });
		actionRow.createEl('button', { text: '取消' }).onclick = () => this.close();
		actionRow.createEl('button', { text: '删除', cls: 'mod-warning' }).onclick = async () => {
			await this.onConfirm();
			this.close();
		};
	}

	onClose() {
		this.contentEl.empty();
	}
}

export class WereadBookshelfView extends ItemView {
	private panel: WereadBookshelfPanel | null = null;

	constructor(
		leaf: WorkspaceLeaf,
		private plugin: WereadPlugin,
		private bookshelfService: WereadBookshelfService
	) {
		super(leaf);
	}

	getViewType(): string {
		return WEREAD_BOOKSHELF_VIEW_ID;
	}
	getDisplayText(): string {
		return '微信读书书架';
	}
	getIcon(): string {
		return 'library';
	}
	onMoreOptionsMenu(menu: Menu): void {
		this.panel?.onMoreOptionsMenu(menu);
	}

	async onOpen(): Promise<void> {
		if (this.panel) return;
		const panel = new WereadBookshelfPanel(this.contentEl, this.plugin, this.bookshelfService);
		this.panel = panel;
		this.addChild(panel);
		await panel.onOpen();
	}

	async onClose(): Promise<void> {
		const panel = this.panel;
		this.panel = null;
		if (panel) this.removeChild(panel);
	}
}

export class WereadBookshelfPanel extends WereadPanel {
	private shelfBooks: ShelfBook[] = [];
	private sourceMode: BookshelfSourceMode = get(settingsStore).bookshelfSourceMode ?? 'bookshelf';
	private collection: BookshelfCollection = {
		books: [],
		folders: [],
		albums: [],
		hasArticleCollection: false,
		remoteEntryCount: 0
	};
	private activeFolderId: string | null = null;
	private loadGeneration = 0;
	private closed = false;
	private previousCredentials = '';
	private searchKeyword = '';
	private categoryFilter: CategoryFilter = 'all';
	private genreFilter = 'all';
	private genreSelect?: HTMLSelectElement;
	private syncStatusFilter: SyncStatusFilter =
		get(settingsStore).bookshelfDefaultSyncStatusFilter;
	private readingStatusFilter: ReadingStatusFilter = 'all';
	private sortMode: BookshelfSort = 'recent';
	private viewMode: BookshelfViewMode = normalizeBookshelfViewMode(
		get(settingsStore).bookshelfViewMode
	);
	private updateViewButton?: () => void;
	private syncFilterControls?: () => void;
	private loading = false;
	private emptyStateEl: HTMLElement;
	private summaryEl: HTMLElement;
	private noticeEl: HTMLElement;
	private gridEl: HTMLElement;
	private settingsUnsubscribe: (() => void) | null = null;
	private batchObserver?: IntersectionObserver;
	private shelfCleanup?: () => void;
	private renderEpoch = 0;

	constructor(
		contentEl: HTMLElement,
		private plugin: WereadPlugin,
		private bookshelfService: WereadBookshelfService,
		private navigate?: WereadNavigate,
		private onOpenBookDetail?: (selection: WereadBookSelection) => Promise<void>
	) {
		super(contentEl, plugin.app);
		const settings = get(settingsStore);
		this.previousCredentials = JSON.stringify([
			settings.wereadApiKey,
			settings.cookies,
			settings.isCookieValid
		]);
	}

	onMoreOptionsMenu(menu: Menu) {
		menu.addItem((item) =>
			item
				.setTitle('刷新书架')
				.setIcon('refresh-ccw')
				.onClick(() => {
					void this.loadBookshelf(true);
				})
		);
		menu.addSeparator();
	}

	async onOpen() {
		this.closed = false;
		this.contentEl.empty();
		this.contentEl.addClass('weread-bookshelf-view');

		// const header = this.contentEl.createDiv({ cls: 'weread-bookshelf-header' });
		// const headerTitle = header.createDiv({ cls: 'weread-bookshelf-header-title' });
		// headerTitle.createEl('h2', { text: '📚 微信读书书架' });
		// headerTitle.createEl('p', {
		// 	cls: 'weread-bookshelf-header-subtitle',
		// 	text: '读万卷书，行万里路'
		// });

		// One row: stats on the left, every tool as an icon on the right.
		const toolbar = this.contentEl.createDiv({ cls: 'weread-bookshelf-toolbar' });
		this.summaryEl = toolbar.createDiv({ cls: 'weread-bookshelf-summary' });
		const toolbarFilters = toolbar.createDiv({ cls: 'weread-bookshelf-toolbar-filters' });
		// Search is an icon that expands in place into the input; it stays open while it
		// holds a query so the active condition is always visible.
		const searchBox = toolbarFilters.createDiv({ cls: 'weread-bookshelf-search-box' });
		const searchToggle = searchBox.createEl('button', {
			cls: 'clickable-icon weread-bookshelf-tool weread-bookshelf-search-toggle',
			attr: { type: 'button', 'aria-label': '搜索书名或作者（/）', 'aria-expanded': 'false' }
		});
		setIcon(searchToggle, 'search');
		applyTooltip(searchToggle, '搜索（/）');
		const searchInput = searchBox.createEl('input', {
			type: 'search',
			cls: 'weread-bookshelf-search',
			attr: { 'aria-label': '搜索书名或作者' }
		});
		searchInput.placeholder = '搜索书名或作者';
		const setSearchOpen = (open: boolean): void => {
			searchBox.classList.toggle('is-open', open);
			searchToggle.setAttr('aria-expanded', String(open));
		};
		const openSearch = (): void => {
			setSearchOpen(true);
			searchInput.focus();
		};
		searchToggle.onclick = () => {
			if (searchBox.classList.contains('is-open') && !searchInput.value) setSearchOpen(false);
			else openSearch();
		};
		searchInput.addEventListener('input', () => {
			this.searchKeyword = searchInput.value.trim().toLowerCase();
			searchBox.classList.toggle('has-query', Boolean(searchInput.value));
			this.renderBooks();
		});
		searchInput.addEventListener('blur', () => {
			if (!searchInput.value) setSearchOpen(false);
		});
		searchInput.addEventListener('keydown', (event) => {
			if (event.key !== 'Escape') return;
			event.stopPropagation();
			if (searchInput.value) {
				searchInput.value = '';
				searchInput.dispatchEvent(new Event('input'));
			}
			setSearchOpen(false);
			searchToggle.focus();
		});
		// "/" opens search while focus is anywhere in the bookshelf (not inside a field).
		this.registerDomEvent(this.contentEl, 'keydown', (event: KeyboardEvent) => {
			if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey) return;
			const target = event.target as HTMLElement | null;
			if (target?.closest('input, textarea, select, [contenteditable="true"]')) return;
			event.preventDefault();
			openSearch();
		});

		// One 筛选 button opens a grouped panel of chips. The native selects stay in the DOM
		// as the single source of truth (their change handlers drive filtering) but are
		// visually hidden; chips set the select value and dispatch its change event.
		const filterAnchor = toolbarFilters.createDiv({ cls: 'weread-bookshelf-filter-anchor' });
		const filterToggle = filterAnchor.createEl('button', {
			cls: 'clickable-icon weread-bookshelf-tool weread-bookshelf-filter-toggle',
			attr: { type: 'button', 'aria-label': '筛选', 'aria-expanded': 'false' }
		});
		setIcon(
			filterToggle.createSpan({ cls: 'weread-bookshelf-filter-toggle-icon', attr: { 'aria-hidden': 'true' } }),
			'sliders-horizontal'
		);
		filterToggle.createSpan({ cls: 'weread-bookshelf-filter-toggle-label', text: '筛选' });
		const filterBadge = filterToggle.createSpan({ cls: 'weread-bookshelf-filter-badge' });
		filterBadge.hidden = true;

		const filterDropdowns = filterAnchor.createDiv({
			cls: 'weread-bookshelf-filter-dropdowns weread-bookshelf-filter-panel'
		});
		const chipGroups: { select: HTMLSelectElement; chips: HTMLElement }[] = [];
		const addGroup = (title: string, label: string, cls = 'dropdown'): HTMLSelectElement => {
			const group = filterDropdowns.createDiv({ cls: 'weread-bookshelf-filter-group' });
			group.createDiv({ cls: 'weread-bookshelf-filter-group-title', text: title });
			const chips = group.createDiv({
				cls: 'weread-bookshelf-filter-chips',
				attr: { role: 'group', 'aria-label': title }
			});
			const select = group.createEl('select', {
				cls: `${cls} weread-bookshelf-native-select`,
				attr: { 'aria-label': label, tabindex: '-1', 'aria-hidden': 'true' }
			});
			chipGroups.push({ select, chips });
			return select;
		};

		const readingStatusSelect = addGroup('阅读状态', '筛选阅读状态');
		[
			['all', '在读+已读'],
			['reading', '在读'],
			['finished', '已读']
		].forEach(([value, label]) => {
			const option = readingStatusSelect.createEl('option', { value, text: label });
			option.selected = value === this.readingStatusFilter;
		});
		readingStatusSelect.onchange = () => {
			this.readingStatusFilter = readingStatusSelect.value as ReadingStatusFilter;
			this.renderBooks();
		};

		const syncStatusSelect = addGroup('同步状态', '筛选同步状态');
		[
			['all', '全部状态', ''],
			['remoteOnly', '仅远程', '只在微信读书有，本地还没同步'],
			['synced', '已同步', '本地和微信读书都有，笔记保持同步'],
			['localOnly', '仅本地', '只在本地有，微信读书已删除']
		].forEach(([value, label, tooltip]) => {
			const option = syncStatusSelect.createEl('option', { value, text: label });
			if (tooltip) {
				option.title = tooltip;
			}
			option.selected = value === this.syncStatusFilter;
		});
		syncStatusSelect.onchange = () => {
			this.syncStatusFilter = syncStatusSelect.value as SyncStatusFilter;
			this.renderBooks();
		};

		const categorySelect = addGroup('类型', '筛选书籍类型');
		[
			['all', '全部类型'],
			['book', '图书'],
			['article', '公众号']
		].forEach(([value, label]) => {
			categorySelect.createEl('option', { value, text: label });
		});
		categorySelect.onchange = () => {
			this.categoryFilter = categorySelect.value as CategoryFilter;
			this.renderBooks();
		};

		this.genreSelect = addGroup('分类', '筛选书籍分类', 'dropdown weread-bookshelf-genre-filter');
		this.genreSelect.onchange = () => {
			this.genreFilter = this.genreSelect.value;
			this.activeFolderId = null;
			this.renderBooks();
		};

		const resetFilters = filterDropdowns.createEl('button', {
			cls: 'weread-bookshelf-filter-reset',
			text: '清除筛选',
			attr: { type: 'button' }
		});
		resetFilters.onclick = () => {
			for (const { select } of chipGroups) select.value = 'all';
			this.readingStatusFilter = 'all';
			this.syncStatusFilter = 'all';
			this.categoryFilter = 'all';
			this.genreFilter = 'all';
			this.activeFolderId = null;
			this.renderBooks();
		};

		const sortButton = toolbarFilters.createEl('button', {
			cls: 'clickable-icon weread-bookshelf-tool weread-bookshelf-sort-button',
			attr: { type: 'button' }
		});
		const sortIcon = sortButton.createSpan({ cls: 'weread-bookshelf-sort-icon', attr: { 'aria-hidden': 'true' } });
		setIcon(sortIcon, 'arrow-down-wide-narrow');
		const sortLabel = sortButton.createSpan({ cls: 'weread-bookshelf-sort-label' });
		sortButton.onclick = () => {
			this.sortMode = this.sortMode === 'recent' ? 'title' : 'recent';
			settingsStore.actions.setBookshelfSortMode(this.sortMode);
			this.renderBooks();
		};

		this.syncFilterControls = () => {
			for (const { select, chips } of chipGroups) {
				const options = Array.from(select.options).map((option) => [
					option.value,
					option.value === 'all' ? '全部' : option.text,
					option.title
				]);
				const key = JSON.stringify(options);
				if (chips.dataset.options !== key) {
					const focused = chips.contains(activeDocument.activeElement)
						? (activeDocument.activeElement as HTMLElement).dataset.value
						: undefined;
					chips.dataset.options = key;
					chips.empty();
					for (const [value, text, title] of options) {
						const chip = chips.createEl('button', {
							cls: 'weread-bookshelf-filter-chip',
							text,
							attr: { type: 'button', 'data-value': value }
						});
						if (title) chip.setAttr('title', title);
						chip.onclick = (event) => {
							event.stopPropagation();
							select.value = value;
							select.dispatchEvent(new Event('change'));
							chip.focus();
						};
						if (value === focused) chip.focus();
					}
				}
				for (const chip of Array.from(chips.children) as HTMLElement[]) {
					const selected = chip.dataset.value === select.value;
					chip.classList.toggle('is-active', selected);
					chip.setAttr('aria-pressed', String(selected));
				}
			}
			const active = chipGroups.filter(({ select }) => select.value !== 'all').length;
			filterBadge.setText(active ? String(active) : '');
			filterBadge.hidden = !active;
			filterToggle.classList.toggle('is-filtered', active > 0);
			filterToggle.setAttr('aria-label', active ? `筛选（已启用 ${active} 项）` : '筛选');
			resetFilters.hidden = !active;
			const sortText = this.sortMode === 'title' ? '书名' : '最近阅读';
			sortLabel.setText(sortText);
			sortButton.setAttr('aria-label', `排序：${sortText}（点击切换为${this.sortMode === 'title' ? '最近阅读' : '书名'}）`);
			applyTooltip(sortButton, `排序：${sortText}`);
		};

		// 筛选按钮点击事件
		filterToggle.addEventListener('click', (event) => {
			event.stopPropagation();
			const open = filterDropdowns.classList.toggle('is-open');
			filterToggle.setAttr('aria-expanded', String(open));
		});
		this.registerDomEvent(activeDocument, 'keydown', (event: KeyboardEvent) => {
			if (event.key === 'Escape' && filterDropdowns.classList.contains('is-open')) {
				filterDropdowns.classList.remove('is-open');
				filterToggle.setAttr('aria-expanded', 'false');
				filterToggle.focus();
			}
		});

		// 点击外部关闭popover
		this.registerDomEvent(activeDocument, 'click', (event) => {
			if (!filterAnchor.contains(event.target as Node)) {
				filterDropdowns.classList.remove('is-open');
				filterToggle.setAttr('aria-expanded', 'false');
			}
		});

		const toolbarActions = toolbar.createDiv({ cls: 'weread-bookshelf-toolbar-actions' });
		const syncButton = toolbarActions.createEl('button', {
			cls: 'clickable-icon weread-bookshelf-icon-button weread-toolbar-icon-button weread-bookshelf-sync-button mod-cta'
		});
		setIcon(syncButton, 'refresh-ccw');

		// 根据 Alt/Opt 状态切换按钮外观
		let isHovering = false;
		let isAltPressed = false;
		let isSyncing = false;
		const modKey = Platform.isMacOS ? 'Opt' : 'Alt';
		const updateSyncButton = (force: boolean) => {
			if (isSyncing) return;
			if (force) {
				setIcon(syncButton, 'refresh-ccw-dot');
				syncButton.addClass('mod-warning');
				syncButton.removeClass('mod-cta');
				applyTooltip(syncButton, '强制同步（重新同步所有书籍）');
			} else {
				setIcon(syncButton, 'refresh-ccw');
				syncButton.addClass('mod-cta');
				syncButton.removeClass('mod-warning');
				applyTooltip(syncButton, `同步 (按住 ${modKey} 强制同步)`);
			}
		};
		applyTooltip(syncButton, `同步 (按住 ${modKey} 强制同步)`);
		syncButton.addEventListener('mouseenter', () => {
			isHovering = true;
			updateSyncButton(isAltPressed);
		});
		syncButton.addEventListener('mouseleave', () => {
			isHovering = false;
			updateSyncButton(false);
		});
		// 用 e.code 追踪 Alt 键，比 e.key 在 macOS Electron 下更可靠
		this.registerDomEvent(activeDocument, 'keydown', (e: KeyboardEvent) => {
			if (e.code === 'AltLeft' || e.code === 'AltRight') {
				isAltPressed = true;
				if (isHovering) updateSyncButton(true);
			}
		});
		this.registerDomEvent(activeDocument, 'keyup', (e: KeyboardEvent) => {
			if (e.code === 'AltLeft' || e.code === 'AltRight') {
				isAltPressed = false;
				if (isHovering) updateSyncButton(false);
			}
		});

		const syncLogButton = toolbarActions.createEl('button', {
			cls: 'clickable-icon weread-bookshelf-icon-button weread-toolbar-icon-button',
			attr: { 'aria-label': '同步日志' }
		});
		setIcon(syncLogButton, 'history');

		// Segmented 卡片 | 封面 | 拟物书架 control; the choice is saved as the default view.
		const viewGroup = toolbarActions.createDiv({
			cls: 'weread-bookshelf-view-toggle',
			attr: { role: 'group', 'aria-label': '书架视图' }
		});
		const viewButtons = VIEW_MODES.map((entry) => {
			const button = viewGroup.createEl('button', {
				cls: 'clickable-icon weread-bookshelf-view-option',
				attr: { type: 'button', 'data-view': entry.mode, 'aria-label': `${entry.label}视图` }
			});
			setIcon(button, entry.icon);
			applyTooltip(button, `${entry.label}视图`);
			button.onclick = () => {
				let next = entry.mode;
				if (this.viewMode === entry.mode) {
					// Very narrow panes show only the current view, so its button cycles on.
					const collapsed = viewButtons.some(
						(other) => other !== button && !other.offsetParent
					);
					if (!collapsed) return;
					const index = VIEW_MODES.findIndex((candidate) => candidate.mode === entry.mode);
					next = VIEW_MODES[(index + 1) % VIEW_MODES.length].mode;
				}
				this.viewMode = next;
				settingsStore.actions.setBookshelfViewMode(this.viewMode);
				updateViewButton();
				this.renderBooks();
			};
			return button;
		});
		const updateViewButton = () => {
			for (const button of viewButtons) {
				const selected = button.dataset.view === this.viewMode;
				button.classList.toggle('is-active', selected);
				button.setAttr('aria-pressed', String(selected));
			}
		};
		updateViewButton();
		this.updateViewButton = updateViewButton;
		// Order: view | history, sync (primary, last). Thin dividers separate the groups.
		const divider = (): HTMLElement =>
			toolbarActions.createSpan({ cls: 'weread-bookshelf-tool-divider', attr: { 'aria-hidden': 'true' } });
		toolbarActions.append(divider(), viewGroup, divider(), syncLogButton, syncButton);

		syncButton.onclick = async () => {
			if (isSyncing) return;
			const force = isAltPressed;

			// 同步中：切换为取消按钮
			isSyncing = true;
			const signal = { cancelled: false };
			setIcon(syncButton, 'square');
			applyTooltip(syncButton, '取消同步');
			syncButton.removeClass('mod-cta');
			syncButton.addClass('mod-warning');

			// 点击取消
			const cancelHandler = () => {
				signal.cancelled = true;
			};
			syncButton.addEventListener('click', cancelHandler, { once: true });

			try {
				const updatedCount = await this.plugin.startSync(force, signal);
				if ((updatedCount ?? 0) > 0) {
					this.bookshelfService.clearProgressCache();
					// 等待 Obsidian 的 metadataCache 更新新创建的文件
					await new Promise((resolve) => window.setTimeout(resolve, 500));
					await this.loadBookshelf();
				}
			} catch (error: unknown) {
				new Notice(error instanceof Error ? error.message : '同步失败');
			} finally {
				// 恢复同步按钮
				isSyncing = false;
				syncButton.removeEventListener('click', cancelHandler);
				updateSyncButton(isAltPressed);
			}
		};
		syncLogButton.onclick = () => {
			new SyncLogModal(this.app).open();
		};
		// Login prompts and load errors need room, so they sit below the toolbar.
		this.noticeEl = this.contentEl.createDiv({ cls: 'weread-bookshelf-notice' });
		this.emptyStateEl = this.contentEl.createDiv({ cls: 'weread-bookshelf-empty' });
		this.gridEl = this.contentEl.createDiv({ cls: 'weread-bookshelf-grid' });

		// 订阅设置变化，监听登录状态改变
		this.settingsUnsubscribe = settingsStore.subscribe((settings) => {
			const credentials = JSON.stringify([
				settings.wereadApiKey,
				settings.cookies,
				settings.isCookieValid
			]);
			const sourceChanged = this.sourceMode !== settings.bookshelfSourceMode;
			if (credentials !== this.previousCredentials || sourceChanged) {
				this.previousCredentials = credentials;
				this.sourceMode = settings.bookshelfSourceMode ?? 'bookshelf';
				this.activeFolderId = null;
				this.categoryFilter = 'all';
				categorySelect.value = 'all';
				this.genreFilter = 'all';
				void this.loadBookshelf();
			}
		});

		await this.loadBookshelf();
	}

	private disconnectBatchObserver(): void {
		this.batchObserver?.disconnect();
		this.batchObserver = undefined;
	}

	/**
	 * Shelf mode: one real board element per grid row, so each board can have a proper
	 * shape (top face narrowing toward the wall, rounded front lip). Rows have a fixed
	 * height, so boards are placed from the row count; they follow resizes (column
	 * count) and batched appends (item count).
	 */
	private attachShelfBoards(grid: HTMLElement): void {
		if (this.viewMode !== 'shelf' || typeof getComputedStyle !== 'function') return;
		const layer = grid.createDiv({ cls: 'weread-bookshelf-shelf-boards', attr: { 'aria-hidden': 'true' } });
		const sync = (): void => {
			const style = getComputedStyle(grid);
			const columns = style.gridTemplateColumns.split(' ').filter(Boolean).length || 1;
			const slot = Number.parseFloat(style.gridAutoRows) || 0;
			const gap = Number.parseFloat(style.rowGap) || 0;
			const items = grid.children.length - 1;
			const rows = items > 0 ? Math.ceil(items / columns) : 0;
			while (layer.children.length > rows) layer.lastElementChild?.remove();
			while (layer.children.length < rows) layer.createDiv({ cls: 'weread-bookshelf-shelf-board' });
			Array.from(layer.children).forEach((board, row) => {
				(board as HTMLElement).style.top = `${row * (slot + gap) + slot}px`;
			});
		};
		sync();
		const observers: { disconnect(): void }[] = [];
		if (typeof ResizeObserver !== 'undefined') {
			const resize = new ResizeObserver(() => sync());
			resize.observe(grid);
			observers.push(resize);
		}
		if (typeof MutationObserver !== 'undefined') {
			const mutation = new MutationObserver(() => sync());
			mutation.observe(grid, { childList: true });
			observers.push(mutation);
		}
		this.shelfCleanup = () => {
			for (const observer of observers) observer.disconnect();
		};
	}

	private nextRenderEpoch(): number {
		this.disconnectBatchObserver();
		// Batch loading reconnects its own observer; shelf boards live for the whole render.
		this.shelfCleanup?.();
		this.shelfCleanup = undefined;
		this.renderEpoch = (this.renderEpoch ?? 0) + 1;
		return this.renderEpoch;
	}

	async onClose() {
		if (this.closed) return;
		this.closed = true;
		this.loadGeneration++;
		this.nextRenderEpoch();
		if (this.settingsUnsubscribe) {
			this.settingsUnsubscribe();
			this.settingsUnsubscribe = null;
		}
		this.contentEl.empty();
	}

	private async loadBookshelf(force = false): Promise<void> {
		if (this.closed) return;
		const generation = ++this.loadGeneration;
		this.nextRenderEpoch();
		this.shelfBooks = [];
		this.collection = {
			books: [],
			folders: [],
			albums: [],
			hasArticleCollection: false,
			remoteEntryCount: 0
		};
		this.loading = true;
		this.noticeEl.empty();
		this.summaryEl.empty();
		this.summaryEl.createDiv({
			cls: 'weread-bookshelf-summary-loading',
			text: '加载书架中...'
		});
		this.emptyStateEl.empty();
		this.gridEl.empty();

		// Check if user is logged in
		const settings = get(settingsStore);
		const hasApiKey = Boolean(settings.wereadApiKey);
		const hasCookie = settings.isCookieValid && settings.cookies.length > 0;
		try {
			if (!hasCookie && !hasApiKey) {
				const local = await this.bookshelfService.getLocalCollection();
				if (generation !== this.loadGeneration) return;
				this.collection = local;
				this.shelfBooks = local.books;
				this.loading = false;
				this.renderBooks();
				this.renderUnloggedState();
				return;
			}
			const collection = await this.bookshelfService.getCollection(this.sourceMode, force);
			if (generation !== this.loadGeneration) return;
			this.collection = collection;
			this.shelfBooks = collection.books;
			this.sortMode = settings.bookshelfSortMode;
			this.viewMode = normalizeBookshelfViewMode(settings.bookshelfViewMode);
			this.updateViewButton?.();
			this.loading = false;
			this.renderBooks();
		} catch (error: unknown) {
			if (generation !== this.loadGeneration) return;
			try {
				const local = await this.bookshelfService.getLocalCollection();
				if (generation !== this.loadGeneration) return;
				this.collection = local;
				this.shelfBooks = local.books;
				this.loading = false;
				this.renderBooks();
			} catch (localError: unknown) {
				if (generation !== this.loadGeneration) return;
				console.error('[weread plugin] 本地书架加载失败', localError);
				this.shelfBooks = [];
				this.nextRenderEpoch();
				this.gridEl.empty();
			}
			this.noticeEl.empty();
			this.noticeEl.createDiv({
				cls: 'weread-bookshelf-summary-error',
				text: '远程书架加载失败，本地笔记仍可查看'
			});
			this.emptyStateEl.setText(error instanceof Error ? error.message : '加载书架失败');
			this.emptyStateEl.createEl('button', { text: '重试' }).onclick = () => {
				void this.loadBookshelf(true);
			};
		} finally {
			if (generation === this.loadGeneration) this.loading = false;
		}
	}

	private renderUnloggedState(): void {
		this.noticeEl.empty();
		const card = this.noticeEl.createDiv({ cls: 'weread-bookshelf-unlogged-card' });

		const content = card.createDiv({ cls: 'weread-bookshelf-unlogged-content' });
		content.createDiv({
			cls: 'weread-bookshelf-unlogged-title',
			text: '请配置 API Key 或登录微信读书'
		});
		content.createDiv({
			cls: 'weread-bookshelf-unlogged-description',
			text: '请在 Obsidian 设置 → Weread 中配置 API Key 或扫码登录'
		});

		const button = content.createEl('button', {
			cls: 'weread-bookshelf-unlogged-button',
			text: '前往设置'
		});
		button.onclick = () => {
			this.plugin.openWereadSettingsTab();
		};
	}

	private updateGenreFilter(): void {
		if (!this.genreSelect) return;
		const categories = [
			...new Set(
				this.shelfBooks
					.map((book) => getBookshelfCategory(book.category))
					.filter((category): category is string => Boolean(category))
			)
		].sort((a, b) => a.localeCompare(b, 'zh-CN'));
		const options = [
			['all', '全部分类'],
			...categories.map((category) => [`category:${category}`, category])
		];
		if (this.shelfBooks.some((book) => !getBookshelfCategory(book.category)))
			options.push(['unknown', '暂未获取分类']);
		if (!options.some(([value]) => value === this.genreFilter)) this.genreFilter = 'all';
		if (
			JSON.stringify(
				Array.from(this.genreSelect.options).map((option) => [option.value, option.text])
			) !== JSON.stringify(options)
		) {
			this.genreSelect.replaceChildren();
			for (const [value, text] of options)
				this.genreSelect.createEl('option', { value, text });
		}
		this.genreSelect.value = this.genreFilter;
	}

	private renderBatched<T>(items: T[], renderItem: (item: T) => void, epoch: number): void {
		let rendered = 0;
		let moreBar: HTMLElement | undefined;
		const appendNext = (count = BOOKSHELF_PAGE_SIZE): void => {
			if (this.closed || (this.renderEpoch ?? 0) !== epoch) return;
			moreBar?.remove();
			moreBar = undefined;
			this.disconnectBatchObserver();
			const end = Math.min(rendered + count, items.length);
			for (; rendered < end; rendered++) {
				renderItem(items[rendered]);
			}
			const remaining = items.length - rendered;
			if (remaining <= 0) return;
			moreBar = this.gridEl.createDiv({ cls: 'weread-bookshelf-more-bar' });
			const moreBtn = moreBar.createEl('button', {
				cls: 'weread-bookshelf-more-btn',
				text: `加载更多（剩余 ${remaining} 项）`,
				attr: { type: 'button' }
			});
			moreBtn.onclick = () => appendNext(BOOKSHELF_PAGE_SIZE);
			if (typeof IntersectionObserver !== 'undefined') {
				this.batchObserver = new IntersectionObserver(
					(entries) => {
						if (
							!this.closed &&
							(this.renderEpoch ?? 0) === epoch &&
							entries.some((entry) => entry.isIntersecting)
						) {
							appendNext(BOOKSHELF_PAGE_SIZE);
						}
					},
					{ rootMargin: '400px 0px' }
				);
				this.batchObserver.observe(moreBar);
			}
		};
		appendNext(BOOKSHELF_PAGE_SIZE);
	}

	private renderBooks(): void {
		const epoch = this.nextRenderEpoch();
		this.updateGenreFilter();
		this.syncFilterControls?.();
		const filteredBooks = this.getFilteredBooks();
		this.gridEl.empty();
		this.emptyStateEl.empty();
		// Card mode lays books out as horizontal cover-plus-details cards.
		this.gridEl.classList?.toggle('weread-bookshelf-card-mode', this.viewMode === 'card');
		// Shelf mode reuses the cover cards; CSS stands them on floating shelves.
		this.gridEl.classList?.toggle('weread-bookshelf-shelf-mode', this.viewMode === 'shelf');
		// The whole panel takes the shelf wall color so toolbar and shelves read as one room.
		this.contentEl.classList?.toggle('weread-bookshelf-shelf-view', this.viewMode === 'shelf');

		const settings = get(settingsStore);
		this.renderSummaryCard(filteredBooks, settings);
		if (this.sourceMode === 'bookshelf') {
			this.renderShelfNavigation(filteredBooks, epoch);
			return;
		}

		if (filteredBooks.length === 0) {
			if (this.gridEl.childElementCount > 0) return;
			this.emptyStateEl.setText(this.loading ? '加载中...' : '没有找到匹配的书籍');
			return;
		}

		if (this.viewMode === 'card') {
			const cardGrid = this.gridEl.createDiv({ cls: 'weread-bookshelf-card-grid' });
			this.renderBatched(filteredBooks, (book) => this.renderBookCard(book, cardGrid), epoch);
			return;
		}

		const coverGrid = this.gridEl.createDiv({ cls: 'weread-bookshelf-cover-grid' });
		this.attachShelfBoards(coverGrid);
		this.renderBatched(filteredBooks, (book) => this.renderCoverCard(book, coverGrid), epoch);
	}

	private buildFolderBookIndex(): {
		bookToFolders: Map<string, string[]>;
		folderBooksMap: Map<string, BookshelfBook[]>;
		groupedIds: Set<string>;
	} {
		const bookToFolders = new Map<string, string[]>();
		const folderBooksMap = new Map<string, BookshelfBook[]>();
		const groupedIds = new Set<string>();
		for (const folder of this.collection.folders) {
			folderBooksMap.set(folder.id, []);
			for (const id of new Set(folder.bookIds)) {
				groupedIds.add(id);
				let list = bookToFolders.get(id);
				if (!list) {
					list = [];
					bookToFolders.set(id, list);
				}
				list.push(folder.id);
			}
		}
		for (const book of this.shelfBooks) {
			if (!book.remoteExists) continue;
			const folderIds = bookToFolders.get(book.bookId);
			if (!folderIds) continue;
			for (const folderId of folderIds) {
				folderBooksMap.get(folderId).push(book);
			}
		}
		return { bookToFolders, folderBooksMap, groupedIds };
	}

	/** Folders inherit their latest book date and participate in the same sort as books. */
	private getShelfItems(
		filteredBooks: BookshelfBook[],
		index = this.buildFolderBookIndex()
	): ShelfGridItem[] {
		if (this.genreFilter && this.genreFilter !== 'all')
			return filteredBooks.map((book) => ({ kind: 'book', book }));
		const { bookToFolders, folderBooksMap, groupedIds } = index;
		const items: ShelfGridItem[] = filteredBooks
			.filter((book) => !book.remoteExists || !groupedIds.has(book.bookId))
			.map((book) => ({ kind: 'book', book }));
		const hasStatusFilter =
			this.categoryFilter !== 'all' ||
			this.syncStatusFilter !== 'all' ||
			this.readingStatusFilter !== 'all';
		const eligibleFolderIds = new Set<string>();
		if (hasStatusFilter) {
			for (const book of this.getFilteredBooks('')) {
				if (!book.remoteExists) continue;
				for (const folderId of bookToFolders.get(book.bookId) ?? []) {
					eligibleFolderIds.add(folderId);
				}
			}
		}
		const filteredFolderIds = new Set<string>();
		if (this.searchKeyword) {
			for (const book of filteredBooks) {
				if (!book.remoteExists) continue;
				for (const folderId of bookToFolders.get(book.bookId) ?? []) {
					filteredFolderIds.add(folderId);
				}
			}
		}
		for (const folder of this.collection.folders) {
			const books = folderBooksMap.get(folder.id) ?? [];
			if (hasStatusFilter && !eligibleFolderIds.has(folder.id)) continue;
			if (
				this.searchKeyword &&
				!folder.name.toLowerCase().includes(this.searchKeyword) &&
				!filteredFolderIds.has(folder.id)
			)
				continue;
			items.push({ kind: 'folder', folder, books });
		}
		const title = (item: ShelfGridItem) =>
			item.kind === 'book' ? item.book.title : item.folder.name;
		const recent = (item: ShelfGridItem) =>
			item.kind === 'book'
				? this.getRecentValue(item.book)
				: item.books.reduce(
						(latest, book) => Math.max(latest, this.getRecentValue(book)),
						0
					);
		return items.sort(
			(left, right) =>
				(this.sortMode === 'title' ? 0 : recent(right) - recent(left)) ||
				title(left).localeCompare(title(right))
		);
	}

	private renderShelfNavigation(
		filteredBooks: BookshelfBook[],
		epoch = this.nextRenderEpoch()
	): void {
		const folders = this.collection.folders;
		const activeFolder = folders.find((folder) => folder.id === this.activeFolderId);
		const folderIndex = activeFolder ? undefined : this.buildFolderBookIndex();
		let items: ShelfGridItem[];
		if (activeFolder) {
			const navigation = this.gridEl.createDiv({ cls: 'weread-bookshelf-folder-navigation' });
			navigation.createEl('button', { text: '← 全部书架' }).onclick = () => {
				this.activeFolderId = null;
				this.renderBooks();
			};
			navigation.createEl('strong', { text: activeFolder.name });
			const ids = new Set(activeFolder.bookIds);
			const source =
				this.searchKeyword && activeFolder.name.toLowerCase().includes(this.searchKeyword)
					? this.getFilteredBooks('')
					: filteredBooks;
			items = source
				.filter((book) => ids.has(book.bookId) && book.remoteExists)
				.map((book) => ({ kind: 'book', book }));
			if (!items.length) navigation.createEl('p', { text: '此文件夹没有匹配的书籍' });
		} else {
			this.activeFolderId = null;
			items = this.getShelfItems(filteredBooks, folderIndex);
		}
		if (!items.length) {
			if (!activeFolder)
				this.emptyStateEl.setText(
					this.loading ? '加载中...' : '没有找到匹配的书籍或文件夹'
				);
			return;
		}
		const hasFilter =
			Boolean(this.searchKeyword) ||
			this.categoryFilter !== 'all' ||
			this.syncStatusFilter !== 'all' ||
			this.readingStatusFilter !== 'all';
		const filteredCountByFolder = new Map<string, number>();
		if (!activeFolder && hasFilter && folderIndex) {
			for (const book of filteredBooks) {
				if (!book.remoteExists) continue;
				for (const folderId of folderIndex.bookToFolders.get(book.bookId) ?? []) {
					filteredCountByFolder.set(
						folderId,
						(filteredCountByFolder.get(folderId) ?? 0) + 1
					);
				}
			}
		}
		const isCardView = this.viewMode === 'card';
		const folderGrid = this.gridEl.createDiv({
			cls: isCardView
				? 'weread-bookshelf-card-grid'
				: 'weread-bookshelf-folder-grid weread-bookshelf-mixed-grid'
		});
		this.attachShelfBoards(folderGrid);
		this.renderBatched(
			items,
			(item) => {
				if (item.kind === 'book') {
					if (isCardView) this.renderBookCard(item.book, folderGrid);
					else this.renderCoverCard(item.book, folderGrid);
					return;
				}
				const folder = item.folder;
				const availableCount = item.books.length;
				const matchedCount = filteredCountByFolder.get(folder.id) ?? 0;
				const button = folderGrid.createEl('button', {
					cls: 'weread-bookshelf-folder-card',
					attr: {
						type: 'button',
						title: folder.name,
						'aria-label': `打开文件夹 ${folder.name}，${availableCount} 本`
					}
				});
				const previews = item.books.filter((book) => book.cover).slice(0, 4);
				if (isCardView) {
					// Card view draws the folder as a small pile of books: up to three covers
					// fanned out, newest in front.
					const stack = button.createSpan({
						cls: 'weread-bookshelf-folder-stack',
						attr: { 'aria-hidden': 'true' }
					});
					const stackCovers = previews.slice(0, 3);
					const layers = ['front', 'mid', 'back'];
					// Paint the oldest cover first so the newest one ends up on top.
					[...stackCovers].reverse().forEach((book, index) => {
						const image = stack.createEl('img', {
							cls: `weread-bookshelf-folder-stack-cover is-${layers[layers.length - 1 - index]}`,
							attr: { src: book.cover, alt: '', loading: 'lazy', decoding: 'async' }
						});
						image.onerror = () => {
							image.remove();
						};
					});
					if (!stackCovers.length) {
						const fallback = stack.createSpan({
							cls: 'weread-bookshelf-folder-stack-fallback'
						});
						setIcon(fallback, 'folder');
					}
					const info = button.createSpan({ cls: 'weread-bookshelf-folder-info' });
					const title = info.createEl('strong', { cls: 'weread-bookshelf-folder-title' });
					const icon = title.createSpan({ cls: 'weread-bookshelf-folder-card-icon' });
					setIcon(icon, 'folder');
					title.createSpan({ cls: 'weread-bookshelf-folder-title-text', text: folder.name });
					info.createSpan({
						cls: 'weread-bookshelf-folder-card-count',
						text: `${availableCount} 本`
					});
					const preview = info.createSpan({ cls: 'weread-bookshelf-folder-preview' });
					preview.setText(
						item.books
							.slice(0, 4)
							.map((book) => `《${book.title}》`)
							.join('')
					);
					if (hasFilter) {
						info.createSpan({
							cls: 'weread-bookshelf-folder-caption',
							text: `匹配 ${matchedCount} 本`
						});
					}
				} else {
					// Shelf view draws the folder as a magazine box: the box opening behind, covers
					// peeking out, and a front face carrying the name and count (hidden elsewhere).
					button.createSpan({
						cls: 'weread-bookshelf-folder-back',
						attr: { 'aria-hidden': 'true' }
					});
					const collage = button.createDiv({
						cls: 'weread-bookshelf-folder-covers',
						attr: { 'data-count': String(previews.length), 'aria-hidden': 'true' }
					});
					for (const book of previews) {
						const cell = collage.createSpan({ cls: 'weread-bookshelf-folder-cell' });
						const image = cell.createEl('img', {
							cls: 'weread-bookshelf-folder-cover',
							attr: { src: book.cover, alt: '', loading: 'lazy', decoding: 'async' }
						});
						image.onerror = () => {
							image.remove();
							setIcon(cell, 'book-open');
						};
					}
					if (!previews.length) {
						const fallback = collage.createSpan({
							cls: 'weread-bookshelf-folder-placeholder'
						});
						setIcon(fallback, 'folder');
					}
					const mark = collage.createSpan({ cls: 'weread-bookshelf-folder-mark' });
					setIcon(mark, 'folder');
					collage.createSpan({
						cls: 'weread-bookshelf-folder-count',
						text: String(availableCount)
					});
					button.createEl('strong', {
						cls: 'weread-bookshelf-folder-title',
						text: folder.name
					});
					if (hasFilter) {
						button.createSpan({
							cls: 'weread-bookshelf-folder-caption',
							text: `匹配 ${matchedCount} 本`
						});
					}
				}
				const face = button.createSpan({
					cls: 'weread-bookshelf-folder-face',
					attr: { 'aria-hidden': 'true' }
				});
				face.createSpan({ cls: 'weread-bookshelf-folder-face-name', text: folder.name });
				face.createSpan({ cls: 'weread-bookshelf-folder-face-count', text: `${availableCount} 本` });
				button.onclick = () => {
					this.activeFolderId = folder.id;
					this.renderBooks();
				};
			},
			epoch
		);
	}

	private renderSummaryCard(filteredBooks: BookshelfBook[], settings: any): void {
		this.summaryEl.empty();
		const card = this.summaryEl.createDiv({ cls: 'weread-bookshelf-summary-card' });
		// A large figure followed by a small unit; the unit is dropped on narrow panes.
		const stat = (value: number, unit: string, short: string, tooltip: string, cls = ''): void => {
			const item = card.createDiv({ cls: `weread-bookshelf-summary-item ${cls}`.trim() });
			const text = item.createDiv({ cls: 'weread-bookshelf-summary-value' });
			text.createSpan({ cls: 'weread-bookshelf-summary-num', text: String(value) });
			text.createSpan({ cls: 'weread-bookshelf-summary-unit', text: unit, attr: { 'data-short': short } });
			applyTooltip(item, tooltip);
		};
		const remoteCount = this.collection.books.filter((book) => book.remoteExists).length;
		stat(
			this.sourceMode === 'bookshelf' ? remoteCount : filteredBooks.length,
			'本书',
			'本',
			this.sourceMode === 'bookshelf'
				? `书籍 ${remoteCount} · 文件夹 ${this.collection.folders.length}；本地笔记 ${this.shelfBooks.filter((book) => book.isLocalOnly).length}；筛选匹配 ${filteredBooks.length} 本`
				: `展示书籍: ${filteredBooks.length} 本`
		);
		const totalNotes = filteredBooks.reduce(
			(sum, book) => sum + book.noteCount + book.reviewCount,
			0
		);
		stat(
			totalNotes,
			this.sourceMode === 'bookshelf' ? '条本地笔记' : '条笔记',
			'笔记',
			`笔记总数: ${totalNotes}`
		);

		let syncText: string;
		let syncTooltip: string;
		if (settings.lastSyncTime > 0) {
			syncText = `${getRelativeTimeInChinese(settings.lastSyncTime)}同步`;
			syncTooltip = `上次同步: ${new Date(settings.lastSyncTime).toLocaleString()}，更新 ${settings.lastSyncBookCount} 本`;
		} else {
			syncText = '尚未同步';
			syncTooltip = '尚未同步';
		}
		const syncSection = card.createDiv({ cls: 'weread-bookshelf-summary-item is-sync' });
		syncSection.createDiv({ cls: 'weread-bookshelf-summary-value', text: syncText });
		applyTooltip(syncSection, syncTooltip);
		// The sync time also lives in the sync button tooltip, so it can hide when narrow.
		this.summaryEl.setAttr('data-sync', syncTooltip);

		// Matched count, only while a filter or search narrows the shelf.
		const narrowed =
			Boolean(this.searchKeyword) ||
			this.categoryFilter !== 'all' ||
			this.genreFilter !== 'all' ||
			this.syncStatusFilter !== 'all' ||
			this.readingStatusFilter !== 'all';
		if (this.sourceMode === 'bookshelf' && narrowed) {
			card.createDiv({ cls: 'weread-bookshelf-summary-item is-match' }).createDiv({
				cls: 'weread-bookshelf-summary-value',
				text: `筛选出 ${filteredBooks.length} 本`
			});
		}
	}

	/** Card view: cover on the left, title/author/badges/counts/last read on the right. */
	private renderBookCard(book: BookshelfBook, container: HTMLElement): void {
		const card = container.createDiv({ cls: 'weread-bookshelf-card is-clickable' });
		card.setAttr('title', `查看《${book.title}》详情`);
		card.onclick = () => {
			this.openBookDetail(book);
		};
		const cardTopActions = card.createDiv({ cls: 'weread-bookshelf-card-top-actions' });
		this.renderActionIcons(book, cardTopActions);

		const coverWrap = card.createDiv({
			cls: `weread-bookshelf-card-cover-wrap${book.hasLocalFile ? ' is-clickable' : ''}`
		});
		if (book.hasLocalFile) {
			coverWrap.setAttr('title', `查看《${book.title}》详情`);
			coverWrap.onclick = async (event) => {
				event.stopPropagation();
				this.openBookDetail(book);
			};
		}
		if (book.cover) {
			const cover = coverWrap.createEl('img', {
				cls: 'weread-bookshelf-card-cover'
			});
			cover.src = book.cover;
			cover.alt = book.title;
			cover.loading = 'lazy';
			cover.decoding = 'async';
		} else {
			coverWrap.createDiv({
				cls: 'weread-bookshelf-card-cover-placeholder',
				text: '无封面'
			});
		}

		const details = card.createDiv({ cls: 'weread-bookshelf-card-details' });
		const title = details.createDiv({
			cls: 'weread-bookshelf-card-title',
			text: book.title,
			attr: { title: book.title }
		});
		if (book.hasLocalFile) {
			title.addClass('is-clickable');
			title.setAttr('title', `打开《${book.title}》本地文件`);
			title.onclick = async (event) => {
				event.stopPropagation();
				await this.openLocalFile(book);
			};
		}
		details.createDiv({
			cls: 'weread-bookshelf-card-author',
			text: book.author
		});

		const badgeGroup = details.createDiv({ cls: 'weread-bookshelf-badges' });
		this.renderBadges(book, badgeGroup);

		details.createDiv({
			cls: 'weread-bookshelf-card-meta',
			text:
				(book as ShelfBook).countsKnown === false
					? '笔记数量未提供'
					: `划线 ${book.noteCount} · 想法 ${book.reviewCount}`
		});
		details.createDiv({
			cls: 'weread-bookshelf-card-meta',
			text: `最近阅读 ${this.getLastReadDateText(book)}`
		});
	}

	private renderCoverCard(book: BookshelfBook, container: HTMLElement): void {
		const card = container.createDiv({ cls: 'weread-bookshelf-cover-card' });
		card.setAttr('title', `查看《${book.title}》详情`);
		card.onclick = () => {
			this.openBookDetail(book);
		};

		// 悬浮操作图标（复用现有同步/删除/阅读按钮逻辑）
		const coverTopActions = card.createDiv({ cls: 'weread-bookshelf-card-top-actions' });
		this.renderActionIcons(book, coverTopActions);

		if (book.cover) {
			const cover = card.createEl('img', {
				cls: 'weread-bookshelf-cover-card-img'
			});
			cover.src = book.cover;
			cover.alt = book.title;
			cover.loading = 'lazy';
			cover.decoding = 'async';
		} else {
			card.createDiv({
				cls: 'weread-bookshelf-card-cover-placeholder',
				text: '无封面'
			});
		}

		// Spine shading and gloss for the skeuomorphic shelf (hidden in other views).
		card.createSpan({ cls: 'weread-bookshelf-cover-gloss', attr: { 'aria-hidden': 'true' } });
		// Covers stand alone; the card tooltip names the book.
	}

	private renderActionIcons(book: BookshelfBook, container: HTMLElement): void {
		if (book.remoteExists && !book.hasLocalFile) {
			const syncButton = container.createEl('button', {
				cls: 'clickable-icon weread-bookshelf-icon-button',
				attr: { 'aria-label': '同步此书' }
			});
			setIcon(syncButton, 'refresh-ccw');
			syncButton.onclick = async (event) => {
				event.stopPropagation();
				syncButton.disabled = true;
				try {
					await this.plugin.syncBookById(book.bookId);
					// 等待 Obsidian 的 metadataCache 更新新创建的文件
					await new Promise((resolve) => window.setTimeout(resolve, 500));
					await this.loadBookshelf();
				} catch (error: unknown) {
					new Notice(error instanceof Error ? error.message : '同步失败');
				} finally {
					syncButton.disabled = false;
				}
			};
		}

		if (this.isDisplayLocalOnly(book) && book.localFile?.file?.path) {
			const deleteButton = container.createEl('button', {
				cls: 'clickable-icon weread-bookshelf-icon-button',
				attr: { 'aria-label': '删除本地文件' }
			});
			setIcon(deleteButton, 'trash');
			deleteButton.onclick = async (event) => {
				event.stopPropagation();
				new ConfirmDeleteModal(this.app, book.title, async () => {
					deleteButton.disabled = true;
					try {
						await this.plugin.deleteLocalBookByPath(book.localFile.file.path);
						await this.loadBookshelf();
					} finally {
						deleteButton.disabled = false;
					}
				}).open();
			};
		}

		// 公众号类型的书和移动端设备不显示阅读按钮
		if (book.remoteExists && !book.isArticle && Platform.isDesktopApp) {
			const readButton = container.createEl('button', {
				cls: 'clickable-icon weread-bookshelf-icon-button',
				attr: { 'aria-label': '阅读此书' }
			});
			setIcon(readButton, 'book-open');
			readButton.onclick = async (event) => {
				event.stopPropagation();
				const settings = get(settingsStore);
				const url =
					settings.bookOpenMode === 'app'
						? `weread://reading?bId=${book.bookId}`
						: getPcUrl(book.bookId);
				if (settings.bookOpenMode === 'app') {
					window.open(url);
				} else {
					await this.plugin.openPreferredReadingView(url);
				}
			};
		}
	}

	private renderBadges(book: BookshelfBook, container: HTMLElement): void {
		const labels: string[] = [];
		if (this.isDisplayLocalOnly(book)) {
			labels.push('仅本地');
		} else if (this.isDisplaySynced(book)) {
			labels.push('已同步');
		} else if (!book.hasLocalFile) {
			labels.push('仅远程');
		}
		labels.push(book.isArticle ? '公众号' : '图书');

		// 添加阅读状态标签
		if (this.isBookFinished(book)) {
			labels.push('已读');
		} else if (book.progress.readingProgress !== undefined && book.progress.readingProgress > 0) {
			labels.push('在读');
		}

		if (book.syncFilter && !book.syncFilter.includedByCurrentSettings) {
			labels.push(...book.syncFilter.reasonLabels);
		}

		for (const label of labels) {
			container.createDiv({
				cls: 'weread-bookshelf-badge',
				text: label
			});
		}
	}

	private getFilteredBooks(keyword = this.searchKeyword): BookshelfBook[] {
		const saveArticleToggle = isArticleSyncEnabled(get(settingsStore));
		return [...this.shelfBooks]
			.filter((book) => {
				const category = getBookshelfCategory(book.category);
				if (
					this.genreFilter &&
					this.genreFilter !== 'all' &&
					(category ? `category:${category}` : 'unknown') !== this.genreFilter
				)
					return false;
				const searchMatched =
					keyword.length === 0 ||
					`${book.title} ${book.author}`.toLowerCase().includes(keyword);
				if (!searchMatched) {
					return false;
				}

				// 如果关闭了公众号同步，自动过滤掉公众号书籍
				if (this.sourceMode === 'notebooks' && !saveArticleToggle && book.isArticle) {
					return false;
				}

				if (this.categoryFilter === 'book' && book.isArticle) {
					return false;
				}
				if (this.categoryFilter === 'article' && !book.isArticle) {
					return false;
				}

				if (
					this.syncStatusFilter === 'remoteOnly' &&
					(this.isDisplayLocalOnly(book) || book.hasLocalFile)
				) {
					return false;
				}
				if (this.syncStatusFilter === 'synced' && !this.isDisplaySynced(book)) {
					return false;
				}
				if (this.syncStatusFilter === 'localOnly' && !this.isDisplayLocalOnly(book)) {
					return false;
				}

				if (this.readingStatusFilter !== 'all') {
					const isFinished = this.isBookFinished(book);
					if (this.readingStatusFilter === 'finished' && !isFinished) {
						return false;
					}
					if (
						this.readingStatusFilter === 'reading' &&
						(isFinished ||
							!(this.getRecentValue(book) > 0 || book.progress.readingProgress > 0))
					) {
						return false;
					}
				}

				return true;
			})
			.sort((left, right) => this.sortBooks(left, right));
	}

	private sortBooks(left: BookshelfBook, right: BookshelfBook): number {
		if (this.sortMode === 'title') {
			return left.title.localeCompare(right.title);
		}
		return this.getRecentValue(right) - this.getRecentValue(left);
	}

	private getRecentValue(book: BookshelfBook): number {
		if (book.lastReadDate) {
			const parsedDate = moment(book.lastReadDate, 'YYYY-MM-DD', true);
			if (parsedDate.isValid()) {
				return parsedDate.unix();
			}
		}
		return 0;
	}

	private getLastReadDateText(book: BookshelfBook): string {
		return (
			book.lastReadDate ??
			book.progress.readingDateText ??
			book.progress.finishedDateText ??
			'暂无'
		);
	}

	private isDisplaySynced(book: BookshelfBook): boolean {
		return book.hasLocalFile && this.isRemoteIncludedInCurrentSettings(book);
	}

	private isDisplayLocalOnly(book: BookshelfBook): boolean {
		return book.hasLocalFile && !this.isRemoteIncludedInCurrentSettings(book);
	}

	private isBookFinished(book: BookshelfBook): boolean {
		// 检查本地文件的 finishedDate 来判断是否已读
		return (
			(book as ShelfBook).finished === true ||
			Boolean(book.localFile?.finishedDate) ||
			book.progress.readingProgress === 100
		);
	}

	private isRemoteIncludedInCurrentSettings(book: BookshelfBook): boolean {
		if (!book.remoteExists) {
			return false;
		}
		return book.syncFilter?.includedByCurrentSettings ?? true;
	}

	private openBookDetail(book: BookshelfBook): void {
		const localPath = book.localFile?.file?.path || '';
		if (this.onOpenBookDetail) {
			void this.onOpenBookDetail({
				bookId: book.bookId,
				bookTitle: book.title,
				bookCover: book.cover,
				localFilePath: localPath
			});
		} else {
			void this.plugin.activateBookDetailView(book.bookId, book.title, book.cover, localPath);
		}
	}

	private async openLocalFile(book: BookshelfBook): Promise<void> {
		if (!book.localFile?.file) {
			new Notice('该书暂无本地文件');
			return;
		}
		const leaf = this.app.workspace.getLeaf(true);
		await leaf.openFile(book.localFile.file);
		void this.app.workspace.revealLeaf(leaf);
	}
}
