import { Menu, Notice, Platform, Plugin, setIcon, TFile, WorkspaceLeaf } from 'obsidian';
import FileManager from './src/fileManager';
import SyncNotebooks from './src/syncNotebooks';
import ApiRouter from './src/api-router';
import WereadBookshelfService from './src/bookshelf';
import SyncReadingStats from './src/syncReadingStats';
import { settingsStore } from './src/settings';
import type { ReadingOpenMode } from './src/settings';
import { get } from 'svelte/store';
import { WereadSettingsTab } from './src/settingTab';
import WereadBrowserWindow from './src/components/wereadBrowserWindow';
import { WEREAD_BROWSER_VIEW_ID, WereadReadingView } from './src/components/wereadReading';
import { readReaderImportableCookies, resetReaderSession } from './src/utils/webReaderSession';
import {
	getReaderUrlForBookmark,
	type WereadBookmarkLocation
} from './src/utils/webReaderBookmark';
import { WEREAD_BOOKSHELF_VIEW_ID } from './src/components/wereadBookshelf';
import { WEREAD_READING_STATS_VIEW_ID } from './src/components/wereadReadingStats';
import { WEREAD_BOOK_DETAIL_VIEW_ID, WereadBookDetailView } from './src/components/wereadBookDetailView';
import { WereadJournalService } from './src/journal';
import type { QuoteShareContent } from './src/quoteShareCard';
import { WereadQuoteShareModal } from './src/components/wereadQuoteShare';
import { WereadFavoritesService } from './src/favorites';
import { WEREAD_TODAY_VIEW_ID, WEREAD_REVIEW_VIEW_ID } from './src/components/wereadJournal';
import { WereadLibraryView, WEREAD_LIBRARY_VIEW_ID } from './src/components/wereadLibrary';
import type { WereadTab } from './src/components/wereadPanel';
import type { JournalMode } from './src/components/wereadJournal';
import './style.css';
export default class WereadPlugin extends Plugin {
	private syncNotebooks: SyncNotebooks;
	private bookshelfService: WereadBookshelfService;
	private journalService: WereadJournalService;
	public favoritesService: WereadFavoritesService;
	private fileManager: FileManager;
	private syncReadingStats: SyncReadingStats;
	private wereadSettingsTab!: WereadSettingsTab;
	private syncing = false;
	private scheduledSyncTimer: number | null = null;
	private libraryNavigation: Promise<void> = Promise.resolve();

	public getJournalService(): WereadJournalService {
		return this.journalService;
	}

	onload() {
		console.debug('load weread plugin');
		void settingsStore.initialise(this)
			.then(() => {
				this.initializePlugin();
			})
			.catch((e) => {
				console.error('[weread plugin] 初始化失败', e);
			});
	}

	private initializePlugin() {
		const fileManager = new FileManager(this.app.vault, this.app.metadataCache, this.app);
		this.fileManager = fileManager;
		const apiRouter = new ApiRouter();
		this.syncNotebooks = new SyncNotebooks(fileManager, apiRouter, this.app.vault);
		this.bookshelfService = new WereadBookshelfService(fileManager, apiRouter);
		this.journalService = new WereadJournalService(this, apiRouter);
		this.favoritesService = new WereadFavoritesService(this, {
			folder: get(settingsStore).favoritesCanvasFolder,
			locationVersion: get(settingsStore).favoritesCanvasLocationVersion,
			commitLocation: settingsStore.actions.commitFavoritesCanvasLocation
		});
		this.addCommand({
			id: 'open-weread-favorites',
			name: '打开微信读书收藏',
			callback: () => { void this.activateLibraryTab('favorites'); }
		});
		this.addCommand({
			id: 'open-weread-reading-wall',
			name: '打开微信读书书墙',
			callback: () => { void this.activateLibraryTab('wall'); }
		});
		this.addCommand({
			id: 'open-weread-favorites-canvas',
			name: '打开微信读书收藏画布',
			callback: async () => {
				try {
					const path = await this.favoritesService.ensureCanvas();
					await this.app.workspace.openLinkText(path, '', true);
				} catch (error) {
					new Notice(error instanceof Error ? error.message : '收藏画布打开失败，请重试');
				}
			}
		});
		for (const [type, tab] of [
			[WEREAD_LIBRARY_VIEW_ID, 'today'],
			[WEREAD_TODAY_VIEW_ID, 'today'],
			[WEREAD_REVIEW_VIEW_ID, 'review'],
			[WEREAD_BOOKSHELF_VIEW_ID, 'bookshelf'],
			[WEREAD_READING_STATS_VIEW_ID, 'stats']
		] as const) {
			this.registerView(type, (leaf) => new WereadLibraryView(leaf, this, apiRouter, this.bookshelfService, this.journalService, fileManager, tab, type));
		}
		for (const mode of ['today', 'review'] as const) {
			this.addCommand({ id: `open-weread-${mode}`, name: mode === 'today' ? '打开微信读书今日' : '打开微信读书回顾', callback: () => { void this.activateJournalView(mode); } });
		}
		this.syncReadingStats = new SyncReadingStats(this.app.vault, apiRouter);

		// 初始化时验证 Cookie 有效性
		const settings = get(settingsStore);
		if (settings.cookies && settings.cookies.length > 0) {
			console.debug('[weread plugin] 初始化时检验 Cookie 有效性');
			apiRouter.verifyCookieValidity().catch((e) => {
				console.error('[weread plugin] 初始化 Cookie 验证失败', e);
			});
		}

		// 启动时同步 Cookie 到 partition，供 webview 使用（非阻塞）
		void this.syncCookiesToPartition();

		const ribbonEl = this.addRibbonIcon('book-open', '打开微信读书书架', (event) => {
			if (event.button === 0) {
				void this.activateBookshelfView();
			}
		});

		ribbonEl.addEventListener('contextmenu', (event: MouseEvent) => {
			event.preventDefault();
			event.stopPropagation(); // 阻止事件传播

			const preventDefaultMouseDown = (mouseDownEvent: MouseEvent) => {
				mouseDownEvent.preventDefault();
			};

			// 额外阻止mousedown事件的默认行为
			window.addEventListener('mousedown', preventDefaultMouseDown);

			const menu = new Menu();
			menu.addItem((item) =>
				item
					.setTitle('同步微信读书笔记')
					.setIcon('refresh-ccw')
					.onClick(() => {
						void this.startSync();
					})
			);

			menu.addItem((item) =>
				item
					.setTitle('强制同步微信读书笔记')
					.setIcon('refresh-ccw-dot')
					.onClick(() => {
						void this.startSync(true);
					})
			);

			menu.addItem((item) =>
				item
					.setTitle('打开微信读书书架')
					.setIcon('library')
					.onClick(() => {
						void this.activateBookshelfView();
					})
			);

			menu.showAtMouseEvent(event);
			menu.onHide(() => {
				window.removeEventListener('mousedown', preventDefaultMouseDown);
			});
		});

		this.addCommand({
			id: 'sync-weread-notes-command',
			name: '同步微信读书笔记',
			callback: () => {
				void this.startSync();
			}
		});

		this.addCommand({
			id: 'Force-sync-weread-notes-command',
			name: '强制同步微信读书笔记',
			callback: () => {
				void this.startSync(true);
			}
		});

		this.registerView(WEREAD_BROWSER_VIEW_ID, (leaf) => new WereadReadingView(leaf));
		this.registerView(
			WEREAD_BOOK_DETAIL_VIEW_ID,
			(leaf) => new WereadBookDetailView(leaf, apiRouter, this)
		);

		this.addCommand({
			id: 'open-weread-book-detail',
			name: '打开当前书籍详情',
			checkCallback: (checking) => {
				const file = this.app.workspace.getActiveFile();
				if (!(file instanceof TFile)) return false;
				const annotation = fileManager.getWereadNoteAnnotationFile(file);
				if (!annotation?.bookId) return false;
				if (!checking) {
					void this.activateBookDetailView(
						annotation.bookId,
						annotation.title,
						annotation.cover,
						file.path,
						true
					);
				}
				return true;
			}
		});

		this.addCommand({
			id: 'open-weread-reading-view-tab',
			name: '在新标签页打开微信读书',
			callback: () => {
				void this.activateReadingView('TAB');
			}
		});

		this.addCommand({
			id: 'open-weread-reading-view-window',
			name: '在新窗口打开微信读书',
			callback: () => {
				void this.activateReadingView('WINDOW');
			}
		});

		this.addCommand({
			id: 'weread-reader-refresh-login',
			name: '刷新微信读书登录状态',
			callback: () => {
				void this.importReaderSessionCookies();
			}
		});

		this.addCommand({
			id: 'weread-reader-reset-session',
			name: '重置微信读书阅读会话',
			callback: () => {
				void this.resetReaderSession();
			}
		});

		this.addCommand({
			id: 'open-weread-bookshelf-view',
			name: '打开微信读书书架',
			callback: () => {
				void this.activateBookshelfView();
			}
		});

		this.addCommand({
			id: 'open-weread-stats',
			name: '打开微信读书统计',
			callback: () => { void this.activateReadingStatsView(); }
		});

		this.addCommand({
			id: 'sync-weread-reading-stats',
			name: '同步阅读统计数据',
			callback: () => {
				void this.syncReadingStats.sync();
			}
		});

		this.registerEvent(
			this.app.workspace.on('editor-menu', (menu, editor, view) => {
				const noteFile = fileManager.getWereadNoteAnnotationFile(view.file);
				if (noteFile == null) {
					return;
				}

				menu.addSeparator();
				menu.addItem((item) =>
					item
						.setIcon('refresh-ccw')
						.setTitle('同步当前读书笔记')
						.onClick(() => {
							void this.syncNotebooks.syncNotebook(noteFile).catch((error) => {
								new Notice(error instanceof Error ? error.message : String(error));
								console.error('[weread plugin] 同步当前笔记失败', error);
							});
						})
				);
			})
		);

		this.wereadSettingsTab = new WereadSettingsTab(this.app, this);
		this.addSettingTab(this.wereadSettingsTab);

		this.setupFloatingPanel();
		this.setupScheduledSync();
	}

	openWereadSettingsTab(section?: 'sync') {
		const settingManager = (this.app as unknown as { setting?: unknown }).setting as
			| {
					open: () => void;
					openTabById?: (id: string) => void;
			  }
			| undefined;

		settingManager?.open();
		settingManager?.openTabById?.(this.manifest.id);
		this.wereadSettingsTab.display();

		if (section) {
			window.setTimeout(() => {
				this.wereadSettingsTab.scrollToSection(section);
			}, 50);
		}
	}

	private getPreferredReadingOpenMode(): ReadingOpenMode {
		return get(settingsStore).readingOpenMode ?? 'TAB';
	}

	/** Re-copies the reader session's login cookies into settings after an in-reader QR scan. */
	async importReaderSessionCookies(): Promise<boolean> {
		if (!Platform.isDesktopApp) return false;
		try {
			const cookies = await readReaderImportableCookies();
			const hasLogin = cookies.some((cookie) => cookie.name === 'wr_vid');
			if (!hasLogin) {
				new Notice('尚未在阅读页登录，请先扫码登录后再刷新登录状态');
				return false;
			}
			settingsStore.actions.setCookies(cookies);
			new Notice('已更新微信读书登录状态，可以重新打开书籍');
			return true;
		} catch (error) {
			console.error('[weread plugin] import reader cookies failed', error);
			new Notice('读取阅读器登录状态失败，请重试');
			return false;
		}
	}

	/** Clears the reader's persisted guest/login data so the next open starts fresh. */
	async resetReaderSession(): Promise<void> {
		if (!Platform.isDesktopApp) {
			new Notice('重置阅读会话仅支持桌面端');
			return;
		}
		try {
			await resetReaderSession();
			new Notice('已重置阅读会话，请重新打开书籍');
		} catch (error) {
			console.error('[weread plugin] reset reader session failed', error);
			new Notice('重置阅读会话失败，请重试');
		}
	}

	async openPreferredReadingView(url?: string, bookmark?: WereadBookmarkLocation) {
		await this.activateReadingView(this.getPreferredReadingOpenMode(), url, bookmark);
	}

	async startSync(force = false, signal?: { cancelled: boolean }): Promise<number | undefined> {
		if (this.syncing) {
			new Notice('正在同步微信读书笔记，请勿重复点击');
			return;
		}
		this.syncing = true;
		try {
			const syncedCount = await this.syncNotebooks.syncNotebooks(
				force,
				window.moment().format('YYYY-MM-DD'),
				signal
			);
			// 更新最近同步信息
			const settings = get(settingsStore);
			const bookTitles = settings.lastSyncBookTitles || [];
			settingsStore.actions.updateLastSyncInfo(syncedCount || 0, bookTitles);
			console.debug('syncing Weread note finish');
			return syncedCount;
		} catch (e) {
			if (Platform.isDesktopApp) {
				new Notice('同步微信读书笔记异常,请打开控制台查看详情');
			} else {
				new Notice('同步微信读书笔记异常,请使用电脑端打开控制台查看详情' + e);
			}
			console.error('同步微信读书笔记异常', e);
		} finally {
			this.syncing = false;
		}
	}

	async syncBookById(bookId: string) {
		if (this.syncing) {
			throw new Error(`(${bookId}) 正在同步微信读书笔记，请稍后再试`);
		}
		this.syncing = true;
		try {
			await this.syncNotebooks.syncBookById(bookId);
		} catch (e) {
			console.error(`同步当前书籍 (${bookId}) 异常`, e);
			throw e;
		} finally {
			this.syncing = false;
		}
	}

	async deleteLocalBookByPath(filePath: string) {
		const targetFile = this.app.vault.getAbstractFileByPath(filePath);
		if (!(targetFile instanceof TFile)) {
			new Notice('未找到本地文件');
			return;
		}
		await this.fileManager.deleteNotebookFile(targetFile);
		new Notice('本地文件已删除');
	}

	async activateReadingView(type: string, url?: string, bookmark?: WereadBookmarkLocation) {
		const { workspace } = this.app;
		const targetUrl =
			url ?? (bookmark ? getReaderUrlForBookmark(bookmark) : 'https://weread.qq.com/web/shelf');

		if (type === 'WINDOW') {
			const browserWindow = new WereadBrowserWindow();
			await browserWindow.open(targetUrl, bookmark);
			return;
		}

		let leaf: WorkspaceLeaf | null = null;
		const leaves = workspace.getLeavesOfType(WEREAD_BROWSER_VIEW_ID);
		leaf = leaves[0] ?? workspace.getLeaf('split', 'vertical');

		if (!leaf) {
			return;
		}

		await leaf.setViewState({
			type: WEREAD_BROWSER_VIEW_ID,
			active: true,
			state: {
				url: targetUrl,
				bookmark
			}
		});

		void workspace.revealLeaf(leaf);
	}

	private activateLibraryTab(tab: WereadTab): Promise<void> {
		this.libraryNavigation = this.libraryNavigation.catch((): void => undefined).then(async () => {
			const workspace = this.app.workspace;
			const active = workspace.getActiveViewOfType(WereadLibraryView);
			const existing = [WEREAD_LIBRARY_VIEW_ID, WEREAD_TODAY_VIEW_ID, WEREAD_REVIEW_VIEW_ID, WEREAD_BOOKSHELF_VIEW_ID, WEREAD_READING_STATS_VIEW_ID]
				.flatMap((type) => workspace.getLeavesOfType(type))[0];
			const leaf = active?.leaf ?? existing ?? workspace.getLeaf('tab');
			if (leaf.view instanceof WereadLibraryView) {
				await leaf.view.selectTab(tab);
			} else {
				await leaf.setViewState({ type: WEREAD_LIBRARY_VIEW_ID, active: true, state: { tab } });
			}
			await workspace.revealLeaf(leaf);
		});
		return this.libraryNavigation;
	}

	shareJournalNote(note: QuoteShareContent): void {
		new WereadQuoteShareModal(this.app, note).open();
	}

	async activateJournalView(mode: JournalMode) { await this.activateLibraryTab(mode); }
	async activateBookshelfView() { await this.activateLibraryTab('bookshelf'); }
	async activateReadingStatsView() { await this.activateLibraryTab('stats'); }

	async activateBookDetailView(
		bookId: string,
		bookTitle?: string,
		bookCover?: string,
		localFilePath?: string,
		replaceCurrentLeaf = false
	): Promise<void> {
		this.libraryNavigation = this.libraryNavigation.catch((): void => undefined).then(async () => {
			const { workspace } = this.app;
			const selection = { bookId, bookTitle, bookCover, localFilePath };
			const active = workspace.getActiveViewOfType(WereadLibraryView);
			const existing = [WEREAD_LIBRARY_VIEW_ID, WEREAD_TODAY_VIEW_ID, WEREAD_REVIEW_VIEW_ID, WEREAD_BOOKSHELF_VIEW_ID, WEREAD_READING_STATS_VIEW_ID]
				.flatMap((type) => workspace.getLeavesOfType(type))
				.find((candidate) => candidate.view instanceof WereadLibraryView);
			const leaf = replaceCurrentLeaf
				? workspace.getLeaf(false)
				: active?.leaf ?? existing ?? workspace.getLeaf(false);
			if (leaf.view instanceof WereadLibraryView) {
				await leaf.view.openBookDetail(selection);
			} else {
				await leaf.setViewState({
					type: WEREAD_LIBRARY_VIEW_ID,
					active: true,
					state: { tab: 'bookshelf', bookDetail: selection, originTab: 'bookshelf' }
				});
			}
			await workspace.revealLeaf(leaf);
		});
		return this.libraryNavigation;
	}

	private async syncCookiesToPartition(): Promise<void> {
		if (!Platform.isDesktopApp) {
			return;
		}
		const cookies = get(settingsStore).cookies ?? [];
		if (cookies.length === 0) {
			return;
		}

		try {
			type HiddenSession = {
				cookies: { set: (opts: Record<string, unknown>) => Promise<void> };
			};
			type HiddenWindow = {
				webContents: { session: HiddenSession; isDestroyed?: () => boolean };
				loadURL(u: string): Promise<void>;
				destroy(): void;
				close(): void;
			};
			const { remote } = window.require('electron') as unknown as {
				remote: { BrowserWindow: new (opts: unknown) => HiddenWindow; getCurrentWindow?: () => unknown };
			};
			const { BrowserWindow: RemoteBrowserWindow } = remote;
			const WEREAD_PARTITION = 'persist:weread-plugin-browser';

			// Create a hidden window with the same partition as webview
			const hiddenWindow = new RemoteBrowserWindow({
				width: 1,
				height: 1,
				show: false,
				webPreferences: {
					partition: WEREAD_PARTITION
				}
			});

			const session = hiddenWindow.webContents.session;
			for (const cookie of cookies) {
				try {
					await session.cookies.set({
						url: 'https://weread.qq.com',
						name: cookie.name,
						value: cookie.value,
						domain: '.weread.qq.com',
						path: '/',
						secure: true,
						httpOnly: false
					});
				} catch (e) {
					console.debug('[weread plugin] cookie set failed:', cookie.name, e);
				}
			}

			hiddenWindow.close();
			console.debug('[weread plugin] startup cookie sync complete');
		} catch (e) {
			console.error('[weread plugin] startup cookie sync failed', e);
		}
	}

	private setupFloatingPanel(): void {
		const fileManager = this.fileManager;
		let currentBtn: HTMLElement | null = null;
		let currentBookId: string | null = null;

		const removeBtn = () => {
			currentBtn?.remove();
			currentBtn = null;
			currentBookId = null;
		};

		this.registerEvent(
			this.app.workspace.on('active-leaf-change', (leaf) => {
				const view = leaf?.view;
				const file: unknown = (view as { file?: unknown } | undefined)?.file;
				if (!(file instanceof TFile)) {
					removeBtn();
					return;
				}

				const annotation = fileManager.getWereadNoteAnnotationFile(file);
				if (!annotation?.bookId) {
					removeBtn();
					return;
				}

				if (currentBookId === annotation.bookId) return;

				removeBtn();
				currentBookId = annotation.bookId;

				const viewContentEl = (view as unknown as { contentEl?: HTMLElement }).contentEl;
				if (!viewContentEl) return;

				const btn = viewContentEl.createDiv({ cls: 'weread-floating-btn' });
				setIcon(btn, 'book-open');
				btn.setAttr('aria-label', '查看微信读书详情');
				btn.addEventListener('click', () => {
					void this.activateBookDetailView(
						annotation.bookId,
						annotation.title || '',
						annotation.cover || '',
						file.path,
						true // 在当前标签页打开，替换当前内容
					);
				});
				currentBtn = btn;
			})
		);
	}

	onunload() {
		console.debug('unloading weread plugin', new Date().toLocaleString());
		this.journalService?.dispose();
		this.favoritesService?.dispose();
		this.clearScheduledSyncTimer();
	}



	setupScheduledSync() {
		this.clearScheduledSyncTimer();
		const { scheduledSyncToggle, scheduledSyncInterval } = get(settingsStore);
		if (!scheduledSyncToggle) {
			return;
		}
		const intervalMs = Math.max(1, scheduledSyncInterval) * 60 * 1000;
		console.debug(`[weread plugin] 设置定时同步，间隔 ${scheduledSyncInterval} 分钟`);
		this.scheduledSyncTimer = window.setInterval(() => {
			void (async () => {
				console.debug('[weread plugin] 执行定时同步');
				try {
					const syncedCount = await this.syncNotebooks.syncNotebooks(
						false,
						window.moment().format('YYYY-MM-DD')
					);
					// 获取同步的书籍信息并更新设置
					const settings = get(settingsStore);
					const bookTitles = settings.lastSyncBookTitles || [];
					settingsStore.actions.updateLastSyncInfo(syncedCount || 0, bookTitles);
					new Notice(`定时同步结束，共更新 ${syncedCount || 0} 本书`);
				} catch (e) {
					console.error('[weread plugin] 定时同步失败', e);
					new Notice('定时同步失败，请查看控制台');
				}
			})();
		}, intervalMs);
	}

	private clearScheduledSyncTimer() {
		if (this.scheduledSyncTimer !== null) {
			window.clearInterval(this.scheduledSyncTimer);
			this.scheduledSyncTimer = null;
		}
	}
}
