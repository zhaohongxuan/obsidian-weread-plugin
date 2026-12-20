import { Cookie } from 'set-cookie-parser';
import { writable, get } from 'svelte/store';
import { Platform } from 'obsidian';
import notebookTemolate from './themes/notebookTemplate.njk';
import wereadOfficialTemplate from './themes/wereadOfficialTemplate.njk';
import separatedTemplate from './themes/separatedTemplate.njk';
import WereadPlugin from '../main';
import type { SyncLogEntry, Theme } from './models';
import type { QuoteShareTemplate } from './quoteShareCard';
import {
	DEFAULT_READING_WALL_SHARE,
	normalizeReadingWallShare,
	type ReadingWallShareOptions
} from './readingWall';

function normalizeQuoteShareTemplate(value: unknown): QuoteShareTemplate {
	return value === 'cover' || value === 'night' || value === 'linen' ? value : 'paper';
}

function normalizeQuoteShareUsername(value: unknown): string {
	return typeof value === 'string' ? value.trim() : '';
}

export function normalizeJournalExcludedBookIds(value: unknown): string[] {
	if (!Array.isArray(value)) return [];
	const ids = value.map((id: unknown) =>
		typeof id === 'string'
			? id.trim()
			: typeof id === 'number' && Number.isFinite(id)
				? String(id)
				: ''
	);
	return [...new Set(ids.filter(Boolean))];
}

export type SyncMode = 'blacklist' | 'whitelist';
export type ReadingOpenMode = 'TAB' | 'WINDOW';
export type BookOpenMode = 'web' | 'app';
export type BookshelfSortMode = 'recent' | 'title';
/**
 * `card` shows a cover with its details, `cover` shows covers only and `shelf` shows covers
 * standing on skeuomorphic floating shelves.
 */
export type BookshelfViewMode = 'card' | 'cover' | 'shelf';
export type SyncStatusFilter = 'all' | 'remoteOnly' | 'synced' | 'localOnly';

/** Saved values that are not a known view (including the legacy 'list') fall back sensibly. */
export const normalizeBookshelfViewMode = (value: unknown): BookshelfViewMode => {
	if (value === 'shelf') return 'shelf';
	if (value === 'card' || value === 'list') return 'card';
	return 'cover';
};

type LegacyWereadPluginSettings = Partial<WereadPluginSettings> & {
	manualSyncMode?: boolean;
};

export const BUILT_IN_THEMES: Theme[] = [
	{
		id: 'builtin_merged',
		name: '合并式模板',
		description: '划线和想法 inline 展示，适合快速回顾',
		template: notebookTemolate,
		trimBlocks: true,
		isBuiltIn: true,
		isReadOnly: true,
		source: 'builtin'
	},
	{
		id: 'builtin_separated',
		name: '分离式模板',
		description: '先展示纯划线，笔记统一在底部，适合整理归纳',
		template: separatedTemplate,
		trimBlocks: true,
		isBuiltIn: true,
		isReadOnly: true,
		source: 'builtin'
	},
	{
		id: 'builtin_official',
		name: '微信官方笔记主题',
		description: '详细的元数据信息，适合生成书籍笔记',
		template: wereadOfficialTemplate,
		trimBlocks: true,
		isBuiltIn: true,
		isReadOnly: true,
		source: 'builtin'
	}
];

export interface WereadPluginSettings {
	loginMethod: string;
	cookies: Cookie[];
	noteLocation: string;
	dailyNotesLocation: string;
	dailyNotesFormat: string;
	dailyNotesBlockIdTemplate: string;
	insertAfter: string;
	insertBefore: string;
	lastCookieTime: number;
	isCookieValid: boolean;
	user: string;
	userVid: string;
	userAvatar: string;
	userSignature: string;
	template: string;
	noteCountLimit: number;
	subFolderType: string;
	fileNameType: string;
	removeParens: boolean;
	removeParensWhitelist: string;
	filterInlineImages: boolean;
	dailyNotesToggle: boolean;
	notesBlacklist: string;
	notesWhitelist: string;
	syncMode: SyncMode;
	showEmptyChapterTitleToggle: boolean;
	convertTags: boolean;
	saveArticleToggle: boolean;
	saveReadingInfoToggle: boolean;
	syncPopularHighlightsToggle: boolean;
	readingOpenMode: ReadingOpenMode;
	bookOpenMode: BookOpenMode;
	trimBlocks: boolean;
	cookieCloudInfo: {
		serverUrl: string;
		uuid: string;
		password: string;
	};
	cookieAutoRefreshToggle: boolean;
	cookieRefreshInterval: number;
	scheduledSyncToggle: boolean;
	scheduledSyncInterval: number;
	lastSyncTime: number;
	lastSyncBookCount: number;
	lastSyncBookTitles: string[];
	syncLogs: SyncLogEntry[];
	bookshelfSourceMode: 'bookshelf' | 'notebooks';
	journalRefreshHours: number;
	journalExcludedBookIds: string[];
	journalIncludeArticles: boolean;
	quoteShareTemplate: QuoteShareTemplate;
	quoteShareUsername: string;
	/** Reading wall export image contents; the signature text is `quoteShareUsername`. */
	readingWallShare: ReadingWallShareOptions;
	favoritesViewMode: 'cards' | 'list';
	favoritesCanvasFolder: string;
	favoritesCanvasLocationVersion: 0 | 1;
	bookshelfSortMode: BookshelfSortMode;
	bookshelfViewMode: BookshelfViewMode;
	bookshelfShowCoverTitle: boolean;
	bookshelfGroupByYear: boolean;
	bookshelfDefaultSyncStatusFilter: SyncStatusFilter;
	themes: Theme[];
	activeThemeId: string;
	wereadApiKey: string;
	apiKeyValid: boolean | null;
	readingStatsLocation: string;
	statsStartYear?: number;
	popularHighlightsCacheTtl: number; // 天数，默认7
}

const DEFAULT_SETTINGS: WereadPluginSettings = {
	loginMethod: 'scan',
	cookies: [],
	noteLocation: '/',
	dailyNotesLocation: '/',
	insertAfter: '<!-- start of weread -->',
	insertBefore: '<!-- end of weread -->',
	dailyNotesFormat: 'YYYY-MM-DD',
	dailyNotesBlockIdTemplate: '^{{ highlight.bookmarkId }}',
	lastCookieTime: -1,
	isCookieValid: false,
	user: '',
	userVid: '',
	userAvatar: '',
	userSignature: '',
	template: '',
	noteCountLimit: -1,
	subFolderType: '-1',
	fileNameType: 'BOOK_NAME',
	removeParens: false,
	removeParensWhitelist: '',
	filterInlineImages: false,
	dailyNotesToggle: false,
	notesBlacklist: '',
	notesWhitelist: '',
	syncMode: 'blacklist',
	showEmptyChapterTitleToggle: false,
	convertTags: false,
	saveArticleToggle: true,
	saveReadingInfoToggle: true,
	syncPopularHighlightsToggle: false,
	readingOpenMode: 'TAB',
	bookOpenMode: 'web',
	trimBlocks: false,
	cookieCloudInfo: {
		serverUrl: '',
		uuid: '',
		password: ''
	},
	cookieAutoRefreshToggle: false,
	cookieRefreshInterval: 12,
	scheduledSyncToggle: false,
	scheduledSyncInterval: 5,
	lastSyncTime: 0,
	lastSyncBookCount: 0,
	lastSyncBookTitles: [],
	syncLogs: [],
	bookshelfSourceMode: 'bookshelf',
	journalRefreshHours: 24,
	journalExcludedBookIds: [],
	journalIncludeArticles: true,
	quoteShareTemplate: 'paper',
	quoteShareUsername: '',
	readingWallShare: { ...DEFAULT_READING_WALL_SHARE },
	favoritesViewMode: 'cards',
	favoritesCanvasFolder: '',
	favoritesCanvasLocationVersion: 0,
	bookshelfSortMode: 'recent',
	bookshelfViewMode: 'cover',
	bookshelfShowCoverTitle: true,
	bookshelfGroupByYear: true,
	bookshelfDefaultSyncStatusFilter: 'all',
	themes: BUILT_IN_THEMES,
	activeThemeId: 'builtin_merged',
	wereadApiKey: '',
	apiKeyValid: null,
	readingStatsLocation: '/',
	statsStartYear: 0,  // 0 = use registTime from API
	popularHighlightsCacheTtl: 7, // 默认7天
};

const createSettingsStore = () => {
	const store = writable(DEFAULT_SETTINGS);

	let _plugin!: WereadPlugin;
	let persistence: Promise<void> | undefined;
	let lastSaveOperation: Promise<void> | undefined;
	let publishingLocation = false;
	const enqueueSave = (save: () => Promise<void>): Promise<void> => {
		const operation =
			persistence !== undefined ? persistence.then(save, save) : save();
		const settled = operation.catch((): void => undefined);
		persistence = settled;
		void settled.then(() => { if (persistence === settled) persistence = undefined; });
		return operation;
	};

	const initialise = async (plugin: WereadPlugin): Promise<void> => {
		const loadedData = await plugin.loadData();
		const rawData: LegacyWereadPluginSettings =
			loadedData && typeof loadedData === 'object' && !Array.isArray(loadedData)
				? loadedData
				: {};
		const data = Object.assign({}, DEFAULT_SETTINGS, rawData);
		const { manualSyncMode, ...restData } = data;
		const settings: WereadPluginSettings = {
			...restData,
			quoteShareTemplate: normalizeQuoteShareTemplate(data.quoteShareTemplate),
			quoteShareUsername: normalizeQuoteShareUsername(data.quoteShareUsername),
			readingWallShare: normalizeReadingWallShare(data.readingWallShare),
			// The card view used to be saved as 'list'; keep those vaults on the card view.
			bookshelfViewMode: normalizeBookshelfViewMode(data.bookshelfViewMode),
			journalExcludedBookIds: normalizeJournalExcludedBookIds(data.journalExcludedBookIds),
			journalIncludeArticles:
				typeof rawData.journalIncludeArticles === 'boolean'
					? rawData.journalIncludeArticles
					: DEFAULT_SETTINGS.journalIncludeArticles,
			syncMode:
				data.syncMode === 'blacklist' || data.syncMode === 'whitelist'
					? data.syncMode
					: manualSyncMode
					? 'whitelist'
					: 'blacklist'
		};
		console.debug(
			'[weread plugin] Cookie 详情: 数量=' +
				settings.cookies.length +
				', 用户=' +
				settings.user +
				', 登录状态=' +
				settings.isCookieValid +
				', 平台=' +
				(typeof Platform !== 'undefined'
					? Platform.isDesktopApp
						? '桌面端'
						: '移动端'
					: '未知')
		);
		if (settings.cookies.length > 0) {
			console.debug(
				'[weread plugin] Cookie 详细列表:',
				settings.cookies.map((c) => c.name).join(', ')
			);
		}
		if (settings.cookies.length > 1) {
			setUser(settings.cookies);
		}

		const wr_vid = settings.cookies.find((cookie) => cookie.name === 'wr_vid');
		if (wr_vid === undefined || wr_vid.value === '') {
			settings.userVid = '';
			// 仅在完全没有 Cookie 时才标记为无效
			if (settings.cookies.length === 0) {
				settings.isCookieValid = false;
			}
			// 否则保留已有状态，由后续验证过程更新
		}

		// Migration: Initialize themes system for existing users
		if (!settings.themes || settings.themes.length === 0) {
			settings.themes = [...BUILT_IN_THEMES];
			// Migrate user's legacy template to a custom theme
			const legacyTemplate = (rawData).template;
			const legacyTrimBlocks = (rawData).trimBlocks ?? false;

			if (legacyTemplate) {
				const userTheme: Theme = {
					id: `user_${Date.now()}`,
					name: '旧模板',
					description: '从旧版本迁移的模板，可复制后自定义',
					template: legacyTemplate,
					trimBlocks: legacyTrimBlocks,
					isBuiltIn: false,
					isReadOnly: true,
					source: 'legacy'
				};
				settings.themes.push(userTheme);
				settings.activeThemeId = userTheme.id;
			} else if (BUILT_IN_THEMES.length > 0) {
				settings.activeThemeId = BUILT_IN_THEMES[0].id;
			}
		} else {
			// Force reload built-in themes from theme.json to ensure they reflect latest changes
			// Filter out legacy_xxx themes (created by old migration logic)
			const userThemes = settings.themes.filter(
				(t) => !t.isBuiltIn && !t.id.startsWith('legacy_')
			);
			// Ensure legacy themes have source field and isReadOnly
			userThemes.forEach((t) => {
				if (!t.source) {
					t.source = 'legacy';
				}
				if (t.source === 'legacy') {
					t.isReadOnly = true;
				}
			});

			// Add a virtual "旧模板" theme if settings.template is non-empty
			const legacyTemplate = (rawData).template;
			const legacyTrimBlocks = (rawData).trimBlocks ?? false;
			if (legacyTemplate) {
				// Check if there's already a legacy theme
				const hasLegacyTheme = userThemes.some((t) => t.source === 'legacy');
				if (!hasLegacyTheme) {
					// Create a virtual legacy theme that uses settings.template
					const legacyTheme: Theme = {
						id: 'legacy_template',
						name: '旧模板',
						description: '从旧版本迁移的模板，可复制后自定义',
						template: '', // Will use settings.template at render time
						trimBlocks: legacyTrimBlocks,
						isBuiltIn: false,
						isReadOnly: true,
						source: 'legacy'
					};
					userThemes.unshift(legacyTheme);
				}
			}

			settings.themes = [...BUILT_IN_THEMES, ...userThemes];

			// If activeThemeId is built-in or invalid, try to use legacy theme first
			const currentActive = settings.themes.find((t) => t.id === settings.activeThemeId);
			if (!currentActive || currentActive.isBuiltIn) {
				const legacyTheme = settings.themes.find((t) => t.source === 'legacy');
				if (legacyTheme) {
					settings.activeThemeId = legacyTheme.id;
				} else if (settings.themes.length > 0) {
					settings.activeThemeId = settings.themes[0].id;
				}
			}
		}

		_plugin = plugin;
		store.set(settings);
		await persistence;
	};

	store.subscribe((settings) => {
		if (_plugin && !publishingLocation) {
			const data = { ...settings };
			lastSaveOperation = enqueueSave(() => _plugin.saveData({
				...data,
				favoritesCanvasFolder: get(store).favoritesCanvasFolder,
				favoritesCanvasLocationVersion: get(store).favoritesCanvasLocationVersion
			}));
			void lastSaveOperation.catch(() => console.error('[weread plugin] 设置保存失败'));
		}
	});

	const commitFavoritesCanvasLocation = (folder: string, version: 1): Promise<void> =>
		enqueueSave(async () => {
			if (!_plugin) throw new Error('收藏设置尚未加载');
			const next = { ...get(store), favoritesCanvasFolder: folder, favoritesCanvasLocationVersion: version };
			await _plugin.saveData(next);
			publishingLocation = true;
			try {
				store.update((current) => ({ ...current, favoritesCanvasFolder: folder, favoritesCanvasLocationVersion: version }));
			} finally { publishingLocation = false; }
		});

	const setLoginMethod = (method: string) => {
		store.update((settings) => {
			settings.loginMethod = method;
			return settings;
		});
	};

	const clearCookies = () => {
		console.debug('[weread plugin] cookie已失效，清理cookie...');
		store.update((state) => {
			state.cookies = [];
			state.lastCookieTime = new Date().getTime();
			state.user = '';
			state.userVid = '';
			state.userAvatar = '';
			state.userSignature = '';
			state.isCookieValid = false;
			return state;
		});
	};

	// 仅标记 Cookie 无效，不删除（用于移动端）
	const markCookiesInvalid = () => {
		console.debug('[weread plugin] cookie标记为无效，保留数据等待重新登录...');
		store.update((state) => {
			state.isCookieValid = false;
			return state;
		});
	};

	const setIsCookieValid = (valid: boolean) => {
		store.update((state) => {
			state.isCookieValid = valid;
			return state;
		});
	};

	const updateCookieRefreshTime = () => {
		store.update((state) => {
			state.lastCookieTime = new Date().getTime();
			return state;
		});
	};

	const setCookies = (cookies: Cookie[]) => {
		store.update((state) => {
			state.cookies = cookies;
			state.lastCookieTime = new Date().getTime();
			state.isCookieValid = true;
			setUser(cookies);
			return state;
		});
	};

	const setUser = (cookies: Cookie[]) => {
		for (const cookie of cookies) {
			if (cookie.name == 'wr_name') {
				if (cookie.value !== '') {
					console.debug('[weread plugin] setting user name=>', cookie.value);
					store.update((state) => {
						state.user = cookie.value;
						return state;
					});
				}
			}
			if (cookie.name == 'wr_vid') {
				if (cookie.value !== '') {
					console.debug('[weread plugin] setting user vid=>', cookie.value);
					store.update((state) => {
						state.userVid = cookie.value;
						return state;
					});
				}
			}
			if (cookie.name == 'wr_avatar') {
				if (cookie.value !== '') {
					// Cookie 中的值已经是 URL 编码的，需要解码
					const avatarUrl = decodeURIComponent(cookie.value);
					console.debug('[weread plugin] setting user avatar=>', avatarUrl);
					store.update((state) => {
						state.userAvatar = avatarUrl;
						return state;
					});
				}
			}
		}
	};

	const setUserSignature = (signature: string) => {
		store.update((state) => {
			state.userSignature = signature;
			return state;
		});
	};

	const setNoteLocationFolder = (value: string) => {
		store.update((state) => {
			state.noteLocation = value;
			return state;
		});
	};
	const setTemplate = (template: string) => {
		store.update((state) => {
			state.template = template;
			return state;
		});
	};
	const setNoteCountLimit = (noteCountLimit: number) => {
		store.update((state) => {
			state.noteCountLimit = noteCountLimit;
			return state;
		});
	};

	const setSubFolderType = (subFolderType: string) => {
		store.update((state) => {
			state.subFolderType = subFolderType;
			return state;
		});
	};

	const setDailyNotesToggle = (dailyNotesToggle: boolean) => {
		store.update((state) => {
			state.dailyNotesToggle = dailyNotesToggle;
			return state;
		});
	};

	const setDailyNotesFolder = (value: string) => {
		store.update((state) => {
			state.dailyNotesLocation = value;
			return state;
		});
	};

	const setDailyNotesFormat = (value: string) => {
		store.update((state) => {
			state.dailyNotesFormat = value;
			return state;
		});
	};

	const setDailyNotesBlockIdTemplate = (value: string) => {
		store.update((state) => {
			state.dailyNotesBlockIdTemplate = value;
			return state;
		});
	};

	const setInsertAfter = (value: string) => {
		store.update((state) => {
			state.insertAfter = value;
			return state;
		});
	};

	const setInsertBefore = (value: string) => {
		store.update((state) => {
			state.insertBefore = value;
			return state;
		});
	};

	const setFileNameType = (fileNameType: string) => {
		store.update((state) => {
			state.fileNameType = fileNameType;
			return state;
		});
	};

	const setRemoveParens = (removeParens: boolean) => {
		store.update((state) => {
			state.removeParens = removeParens;
			return state;
		});
	};

	const setFilterInlineImages = (filterInlineImages: boolean) => {
		store.update((state) => {
			state.filterInlineImages = filterInlineImages;
			return state;
		});
	};

	const setRemoveParensWhitelist = (whitelist: string) => {
		store.update((state) => {
			state.removeParensWhitelist = whitelist;
			return state;
		});
	};

	const setNoteBlacklist = (notebookBlacklist: string) => {
		store.update((state) => {
			state.notesBlacklist = notebookBlacklist;
			return state;
		});
	};

	const setSyncMode = (syncMode: SyncMode) => {
		store.update((state) => {
			state.syncMode = syncMode;
			return state;
		});
	};

	const setNotesWhitelist = (notesWhitelist: string) => {
		store.update((state) => {
			state.notesWhitelist = notesWhitelist;
			return state;
		});
	};

	const setEmptyChapterTitleToggle = (emtpyChapterTitleToggle: boolean) => {
		store.update((state) => {
			state.showEmptyChapterTitleToggle = emtpyChapterTitleToggle;
			return state;
		});
	};

	const setConvertTags = (convertTags: boolean) => {
		store.update((state) => {
			state.convertTags = convertTags;
			return state;
		});
	};

	const setSaveArticleToggle = (saveArticleToggle: boolean) => {
		store.update((state) => {
			state.saveArticleToggle = saveArticleToggle;
			return state;
		});
	};

	const setSaveReadingInfoToggle = (saveReadingInfoToggle: boolean) => {
		store.update((state) => {
			state.saveReadingInfoToggle = saveReadingInfoToggle;
			return state;
		});
	};

	const setSyncPopularHighlightsToggle = (value: boolean) => {
		store.update((state) => {
			state.syncPopularHighlightsToggle = value;
			return state;
		});
	};

	const setReadingOpenMode = (readingOpenMode: ReadingOpenMode) => {
		store.update((state) => {
			state.readingOpenMode = readingOpenMode;
			return state;
		});
	};

	const setBookOpenMode = (bookOpenMode: BookOpenMode) => {
		store.update((state) => {
			state.bookOpenMode = bookOpenMode;
			return state;
		});
	};

	const setCookieCloudInfo = (info: { serverUrl: string; uuid: string; password: string }) => {
		store.update((state) => {
			state.cookieCloudInfo = info;
			return state;
		});
	};

	const setTrimBlocks = (trimBlocks: boolean) => {
		store.update((state) => {
			state.trimBlocks = trimBlocks;
			return state;
		});
	};



	const setScheduledSyncToggle = (scheduledSyncToggle: boolean) => {
		store.update((state) => {
			state.scheduledSyncToggle = scheduledSyncToggle;
			return state;
		});
	};

	const setScheduledSyncInterval = (scheduledSyncInterval: number) => {
		store.update((state) => {
			state.scheduledSyncInterval = Math.max(1, scheduledSyncInterval);
			return state;
		});
	};

	const updateLastSyncInfo = (bookCount: number, bookTitles: string[]) => {
		store.update((state) => {
			state.lastSyncTime = new Date().getTime();
			state.lastSyncBookCount = bookCount;
			state.lastSyncBookTitles = bookTitles.slice(0, 5); // Keep only first 5 book titles
			return state;
		});
	};

	const addSyncLog = (log: SyncLogEntry) => {
		store.update((state) => {
			// Keep only the last 10 logs
			const logs = [log, ...state.syncLogs].slice(0, 10);
			state.syncLogs = logs;
			return state;
		});
	};

	const getSyncLogs = (): SyncLogEntry[] => {
		return get(store).syncLogs;
	};

	const setBookshelfSortMode = (sortMode: BookshelfSortMode) => {
		store.update((state) => {
			state.bookshelfSortMode = sortMode;
			return state;
		});
	};

	const setBookshelfViewMode = (viewMode: BookshelfViewMode) => {
		store.update((state) => {
			state.bookshelfViewMode = viewMode;
			return state;
		});
	};

	const setBookshelfGroupByYear = (groupByYear: boolean) => {
		store.update((state) => {
			state.bookshelfGroupByYear = groupByYear;
			return state;
		});
	};

	const setBookshelfShowCoverTitle = (show: boolean) => {
		store.update((state) => {
			state.bookshelfShowCoverTitle = show;
			return state;
		});
	};

	const setBookshelfDefaultSyncStatusFilter = (filter: SyncStatusFilter) => {
		store.update((state) => {
			state.bookshelfDefaultSyncStatusFilter = filter;
			return state;
		});
	};

	const setActiveTheme = (themeId: string) => {
		store.update((state) => {
			state.activeThemeId = themeId;
			return state;
		});
	};

	const saveTheme = (theme: Theme) => {
		store.update((state) => {
			const idx = state.themes.findIndex((t) => t.id === theme.id);
			if (idx >= 0) {
				state.themes[idx] = theme;
			} else {
				state.themes.push(theme);
			}
			return state;
		});
	};

	const deleteTheme = (themeId: string) => {
		store.update((state) => {
			const theme = state.themes.find((t) => t.id === themeId);
			if (theme && !theme.isBuiltIn) {
				state.themes = state.themes.filter((t) => t.id !== themeId);
				if (state.activeThemeId === themeId) {
					state.activeThemeId = 'builtin_merged';
				}
			}
			return state;
		});
	};

	const clearLegacyTemplate = () => {
		store.update((state) => {
			state.template = '';
			return state;
		});
	};

	const getActiveTheme = (): Theme => {
		const state = get(store);
		return state.themes.find((t) => t.id === state.activeThemeId) ?? state.themes[0];
	};

	const duplicateTheme = (themeId: string, newName: string): Theme | null => {
		const state = get(store);
		const sourceTheme = state.themes.find((t) => t.id === themeId);
		if (!sourceTheme) return null;

		// For legacy themes, use settings.template instead of sourceTheme.template (which is empty)
		const templateToUse =
			sourceTheme.source === 'legacy' || sourceTheme.id === 'legacy_template'
				? state.template
				: sourceTheme.template;

		const newTheme: Theme = {
			...sourceTheme,
			id: `user_${Date.now()}`,
			name: newName,
			template: templateToUse,
			isBuiltIn: false,
			isReadOnly: false,
			source: 'custom'
		};
		store.update((s) => {
			s.themes.push(newTheme);
			s.activeThemeId = newTheme.id;
			return s;
		});
		return newTheme;
	};

	const importTheme = (theme: Theme): boolean => {
		// Check if theme with same id already exists
		const state = get(store);
		if (state.themes.some((t) => t.id === theme.id)) {
			return false;
		}
		store.update((s) => {
			s.themes.push(theme);
			return s;
		});
		return true;
	};

	const exportTheme = (themeId: string): Theme | null => {
		const state = get(store);
		return state.themes.find((t) => t.id === themeId) ?? null;
	};

	const setWereadApiKey = (apiKey: string) => {
		store.update((state) => {
			state.wereadApiKey = apiKey;
			return state;
		});
	};

	const setApiKeyValid = (valid: boolean | null) => {
		store.update((state) => {
			state.apiKeyValid = valid;
			return state;
		});
	};

	const setStatsStartYear = (year: number) => {
		store.update((state) => {
			state.statsStartYear = year;
			return state;
		});
	};

	const setReadingStatsLocation = (location: string) => {
		store.update((state) => {
			state.readingStatsLocation = location;
			return state;
		});
	};

	const setBookshelfSourceMode = (mode: 'bookshelf' | 'notebooks') => {
		store.update((state) => ({ ...state, bookshelfSourceMode: mode }));
	};

	const setJournalRefreshHours = (hours: number) => {
		store.update((state) => ({ ...state, journalRefreshHours: hours === 12 ? 12 : 24 }));
	};

	const setJournalExcludedBookIds = (ids: unknown) => {
		store.update((state) => ({
			...state,
			journalExcludedBookIds: normalizeJournalExcludedBookIds(ids)
		}));
	};

	const setJournalIncludeArticles = (value: boolean) => {
		store.update((state) => ({ ...state, journalIncludeArticles: value }));
	};

	const setQuoteShareTemplate = (value: QuoteShareTemplate) => {
		store.update((state) => ({ ...state, quoteShareTemplate: normalizeQuoteShareTemplate(value) }));
	};

	const setQuoteShareUsername = (value: string): Promise<void> => {
		if (!_plugin) return Promise.reject(new Error('分享署名设置尚未加载'));
		store.update((state) => ({ ...state, quoteShareUsername: normalizeQuoteShareUsername(value) }));
		// Svelte subscribers run synchronously; return this update's actual save, not the settled queue.
		return lastSaveOperation;
	};

	const setReadingWallShare = (value: Partial<ReadingWallShareOptions>) => {
		store.update((state) => ({
			...state,
			readingWallShare: normalizeReadingWallShare({ ...state.readingWallShare, ...value })
		}));
	};

	const setFavoritesViewMode = (mode: 'cards' | 'list') => {
		store.update((state) => ({ ...state, favoritesViewMode: mode === 'list' ? 'list' : 'cards' }));
	};

	return {
		subscribe: store.subscribe,
		initialise,
		actions: {
			commitFavoritesCanvasLocation,
			setFavoritesViewMode,
			setBookshelfSourceMode,
			setJournalRefreshHours,
			setJournalExcludedBookIds,
			setJournalIncludeArticles,
			setQuoteShareTemplate,
			setQuoteShareUsername,
			setReadingWallShare,
			setLoginMethod,
			setNoteLocationFolder,
			setCookies,
			clearCookies,
			markCookiesInvalid,
			updateCookieRefreshTime,
			setTemplate,
			setNoteCountLimit,
			setSubFolderType,
			setFileNameType,
			setRemoveParens,
			setRemoveParensWhitelist,
			setFilterInlineImages,
			setDailyNotesToggle,
			setDailyNotesFolder,
			setDailyNotesFormat,
			setDailyNotesBlockIdTemplate,
			setInsertAfter,
			setInsertBefore,
			setNoteBlacklist,
			setSyncMode,
			setNotesWhitelist,
			setEmptyChapterTitleToggle,
			setConvertTags,
			setSaveArticleToggle,
			setSaveReadingInfoToggle,
			setSyncPopularHighlightsToggle,
			setReadingOpenMode,
			setBookOpenMode,
			setCookieCloudInfo,
			setTrimBlocks,
			setIsCookieValid,
			setScheduledSyncToggle,
			setScheduledSyncInterval,
			updateLastSyncInfo,
			addSyncLog,
			getSyncLogs,
			setBookshelfSortMode,
			setBookshelfShowCoverTitle,
			setBookshelfViewMode,
			setBookshelfGroupByYear,
			setBookshelfDefaultSyncStatusFilter,
			setActiveTheme,
			saveTheme,
			deleteTheme,
			clearLegacyTemplate,
			getActiveTheme,
			duplicateTheme,
			importTheme,
			exportTheme,
			setWereadApiKey,
			setApiKeyValid,
			setReadingStatsLocation,
			setStatsStartYear,
			setUserSignature,
		}
	};
};

export const settingsStore = createSettingsStore();
