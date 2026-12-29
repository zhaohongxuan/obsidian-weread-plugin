import { TFile } from 'obsidian';
import type { JournalNote } from './journalHelpers';

export interface FavoriteEntry {
	id: string;
	note: JournalNote;
	favoritedAt: number;
	updatedAt: number;
	deletedAt?: number;
}

export interface FavoritesState {
	favorites: FavoriteEntry[];
	loaded: boolean;
	loading: boolean;
	writable: boolean;
	error: string;
	warning: string;
	pendingIds: string[];
}

export interface HighlightResponse {
	synckey: number;
	updated: {
		bookId: string;
		bookVersion: number;
		chapterName: string;
		chapterUid: number;
		colorStyle: number;
		contextAbstract: string;
		markText: string;
		range: string;
		style: number;
		type: number;
		createTime: number;
		bookmarkId: string;
		refMpReviewId?: string;
	}[];
	removed: any[];
	chapters: {
		bookId: string;
		chapterUid: number;
		chapterIdx: number;
		title: string;
	}[];
	refMpInfos?: {
		reviewId: string;
		title: string;
		pic_url: string;
		createTime: number;
	}[];
	book: {
		bookId: string;
		version: number;
		format: string;
		soldout: number;
		bookStatus: number;
		cover: string;
		title: string;
		author: string;
		coverBoxInfo: {
			blurhash: string;
			colors: {
				key: string;
				hex: string;
			}[];
			dominate_color: {
				hex: string;
				hsv: number[];
			};
			custom_cover: string;
			custom_rec_cover: string;
		};
	};
}

export interface BookReviewResponse {
	synckey: number;
	totalCount: number;
	reviews: {
		reviewId: string;
		review: {
			abstract: string;
			atUserVids: any[];
			bookId: string;
			bookVersion: number;
			refMpInfo: {
				reviewId: string;
				title: string;
				pic_url: string;
				createTime: number;
			};
			chapterName: string;
			chapterUid: number;
			content: string;
			contextAbstract: string;
			friendship: number;
			htmlContent: string;
			isPrivate: number;
			range: string;
			createTime: number;
			title: string;
			type: number;
			reviewId: string;
			userVid: number;
			topics: any[];
			isLike: number;
			isReposted: number;
			book: {
				bookId: string;
				format: string;
				version: number;
				soldout: number;
				bookStatus: number;
				type: number;
				cover: string;
				title: string;
				author: string;
				payType: number;
			};
			chapterIdx: number;
			chapterTitle: string;
			author: {
				userVid: number;
				name: string;
				avatar: string;
				isFollowing: number;
				isFollower: number;
				isHide: number;
				medalInfo: {
					id: string;
					desc: string;
					title: string;
					levelIndex: number;
				};
			};
		};
	}[];
	removed: any[];
	atUsers: any[];
	refUsers: any[];
	columns: any[];
	hasMore: number;
}

export type ChapterResponse = {
	data: {
		bookId: string;
		chapterUpdateTime: number;
		updated: Chapter[];
	}[];
};
export interface BookProgressResponse {
	bookId: string;
	book: {
		appId: string;
		bookVersion: number;
		reviewId: string;
		chapterUid: number;
		chapterOffset: number;
		chapterIdx: number;
		updateTime: number;
		synckey: number;
		summary: string;
		repairOffsetTime: number;
		readingTime: number;
		progress: number;
		isStartReading: number;
		ttsTime: number;
		startReadingTime: number;
		installId: string;
		recordReadingTime: number;
		finishTime: number;
	};
	canFreeRead: number;
	timestamp: number;
}

export type BookReadInfoResponse = {
	finishedBookCount: number;
	finishedBookIndex: number;
	finishedDate: number;
	readingBookCount: number;
	readingBookDate: number;
	readingProgress: number;
	readingReviewId: string;
	canCancelReadstatus: number;
	markedStatus: number;
	readingTime: number;
	totalReadDay: number;
	recordReadingTime: number;
	continueReadDays: number;
	continueBeginDate: number;
	continueEndDate: number;
	showSummary: number;
	showDetail: number;
	readDetail: {
		totalReadingTime: number;
		totalReadDay: number;
		continueReadDays: number;
		continueBeginDate: number;
		continueEndDate: number;
		beginReadingDate: number;
		lastReadingDate: number;
		longestReadingDate: number;
		avgReadingTime: number;
		longestReadingTime: number;
		data: {
			readDate: number;
			readTime: number;
		}[];
	};
	bookInfo: {
		bookId: string;
		title: string;
		author: string;
		translator: string;
		intro: string;
		cover: string;
		version: number;
		format: string;
		type: number;
		soldout: number;
		bookStatus: number;
		payType: number;
		finished: number;
		maxFreeChapter: number;
		free: number;
		mcardDiscount: number;
		ispub: number;
		extra_type: number;
		cpid: number;
		publishTime: string;
		lastChapterIdx: number;
		paperBook: {
			skuId: string;
		};
		centPrice: number;
		readingCount: number;
		maxfreeInfo: {
			maxfreeChapterIdx: number;
			maxfreeChapterUid: number;
			maxfreeChapterRatio: number;
		};
		blockSaveImg: number;
		language: string;
		hideUpdateTime: boolean;
		isEPUBComics: number;
		webBookControl: number;
	};
};

export type BookDetailResponse = {
	bookId: string;
	title: string;
	author: string;
	cover: string;
	version: number;
	format: string;
	type: number;
	price: number;
	originalPrice: number;
	soldout: number;
	bookStatus: number;
	payType: number;
	intro: string;
	centPrice: number;
	finished: number;
	maxFreeChapter: number;
	free: number;
	mcardDiscount: number;
	ispub: number;
	extra_type: number;
	cpid: number;
	publishTime: string;
	category: string;
	categories: {
		categoryId: number;
		subCategoryId: number;
		categoryType: number;
		title: string;
	}[];
	hasLecture: number;
	lastChapterIdx: number;
	paperBook: { skuId: string };
	blockSaveImg: number;
	language: string;
	hideUpdateTime: boolean;
	isEPUBComics: number;
	webBookControl: number;
	payingStatus: number;
	chapterSize: number;
	updateTime: number;
	onTime: number;
	lastChapterCreateTime: number;
	unitPrice: number;
	marketType: number;
	isbn: string;
	publisher: string;
	totalWords: number;
	bookSize: number;
	shouldHideTTS: number;
	recommended: number;
	lectureRecommended: number;
	follow: number;
	secret: number;
	offline: number;
	lectureOffline: number;
	finishReading: number;
	hideReview: number;
	hideFriendMark: number;
	blacked: number;
	isAutoPay: number;
	availables: number;
	paid: number;
	isChapterPaid: number;
	showLectureButton: number;
	wxtts: number;
	ratingCount: number;
	newRating: number;
	newRatingCount: number;
	newRatingDetail: {
		good: number;
		fair: number;
		poor: number;
		recent: number;
		myRating: string;
		title: string;
	};
};

export type Chapter = {
	chapterUid?: number;
	chapterIdx?: number;
	updateTime: number;
	title: string;
	isMPChapter: number;
	refMpReviewId?: string;
	level: number;
};

export type PopularHighlight = {
	bookmarkId: string;
	chapterUid: number;
	chapterTitle: string;
	range: string;
	markText: string;
	totalCount: number;
};

export type PopularChapterHighlight = {
	chapterUid: number;
	chapterIdx: number;
	chapterTitle: string;
	highlights: PopularHighlight[];
};

export type Notebook = {
	metaData: Metadata;
	chapterHighlights: ChapterHighlightReview[];
	bookReview: BookReview;
	popularHighlights?: PopularChapterHighlight[];
};

export type Metadata = {
	bookId: string;
	author: string;
	title: string;
	url: string;
	pcUrl?: string;
	cover: string;
	bookType: number;
	publishTime: string;
	noteCount: number;
	reviewCount: number;
	isbn?: string;
	category?: string;
	publisher?: string;
	intro?: string;
	duplicate?: boolean;
	lastReadDate: string;
	file?: AnnotationFile;
	totalWords?: number;
	rating?: string;
	readInfo?: {
		markedStatus?: number;
		readingTime: number;
		totalReadDay?: number;
		continueReadDays?: number;
		readingBookCount?: number;
		readingBookDate: number;
		finishedBookCount?: number;
		finishedBookIndex?: number;
		finishedDate: number;
		readingProgress: number;
	};
};

export type SyncFilterResult = {
	excludedByArticleType: boolean;
	excludedByNoteCount: boolean;
	excludedByBlacklist: boolean;
	excludedByWhitelist: boolean;
	includedByCurrentSettings: boolean;
	reasonLabels: string[];
};

export type Highlight = {
	bookmarkId: string;
	created: number;
	createTime: string;
	chapterUid: number;
	chapterIdx: number;
	chapterTitle: string;
	markText: string;
	/**
	 * 多行划线的原始段落行（已去缩进、去空行）。仅在划线原文含换行且拆出两行以上时提供；
	 * 单行划线不提供，模板继续输出原来的「整段作为链接」形式。
	 */
	markTextLines?: string[];
	style: number;
	colorStyle: number;
	reviewContent?: string;
	range: string;
	refMpReviewId?: string;
	isPopular?: boolean;
	popularCount?: number;
	isUserHighlight?: boolean;
};

export type BookReview = {
	chapterReviews: ChapterReview[];
	bookReviews: Review[];
};

export type ChapterReview = {
	chapterUid: number;
	chapterTitle: string;
	chapterReviews?: Review[];
	reviews: Review[];
};

export type Review = {
	reviewId: string;
	chapterUid?: number;
	chapterTitle?: string;
	created: number;
	createTime: string;
	content: string;
	mdContent?: string;
	abstract?: string;
	range?: string;
	type: number;
	refMpInfo?: {
		reviewId: string;
		title: string;
		pic_url: string;
		createTime: number;
	};
};

export type ChapterHighlightReview = {
	chapterUid?: number;
	chapterIdx?: number;
	chapterTitle: string;
	level: number;
	isMPChapter: number;
	// highlight and review can be empty, just output title
	highlights?: Highlight[];
	chapterReviews?: Review[];
	popularHighlights?: PopularHighlight[];
};

export type RenderTemplate = {
	metaData: Metadata;
	chapterHighlights: ChapterHighlightReview[];
	bookReview: BookReview;
	popularHighlights?: PopularChapterHighlight[];
	syncPopularHighlightsToggle?: boolean;
};

export type DailyNoteReferenece = {
	metaData: Metadata;
	refBlocks: Highlight[];
};

export type AnnotationFile = {
	bookId?: string;
	title?: string;
	author?: string;
	cover?: string;
	progress?: string;
	readingDate?: string;
	finishedDate?: string;
	noteCount: number;
	reviewCount: number;
	new: boolean;
	file: TFile;
};

export type BookshelfSourceMode = 'bookshelf' | 'notebooks';

export interface ShelfSyncResponse {
	books: Record<string, any>[];
	archive?: { name?: string; bookIds?: (string | number)[] }[];
	albums?: { albumInfo?: Record<string, any>; albumInfoExtra?: Record<string, any> }[];
	mp?: unknown;
}

export interface BookshelfFolder {
	id: string;
	name: string;
	bookIds: string[];
}

export interface BookshelfAlbum {
	id: string;
	title: string;
	author: string;
	cover?: string;
	trackCount?: number;
}

export type ShelfBook = BookshelfBook & {
	finished?: boolean;
	/** Raw bookshelf `readUpdateTime` in seconds, kept numeric for year attribution. */
	lastReadTime?: number;
	countsKnown?: boolean;
};

export interface BookshelfCollection {
	books: ShelfBook[];
	folders: BookshelfFolder[];
	albums: BookshelfAlbum[];
	hasArticleCollection: boolean;
	remoteEntryCount: number;
}

export type BookshelfProgressState = 'idle' | 'loading' | 'loaded' | 'error';

export type BookshelfProgress = {
	state: BookshelfProgressState;
	readingProgress?: number;
	readingProgressText?: string;
	readingDate?: number;
	readingDateText?: string;
	finishedDate?: number;
	finishedDateText?: string;
	readingTime?: number;
	error?: string;
};

export type BookshelfBook = {
	bookId: string;
	title: string;
	author: string;
	cover?: string;
	/** Canonical primary classification from the official bookshelf category. */
	category?: string;
	noteCount: number;
	reviewCount: number;
	lastReadDate?: string;
	isArticle: boolean;
	hasLocalFile: boolean;
	localFile?: AnnotationFile;
	remoteExists: boolean;
	isLocalOnly: boolean;
	syncFilter?: SyncFilterResult;
	progress: BookshelfProgress;
};

export type SyncedNote = {
	bookId: string;
	title: string;
	filePath: string;
};

export type SyncLogEntry = {
	id: string;
	timestamp: number;
	totalBooks: number;
	syncedBooks: number;
	skippedBooks: number;
	duration: number; // in seconds
	notes: SyncedNote[];
	success: boolean;
	errorMessage?: string;
	failedBooks?: number;
	cancelled?: boolean;
	failures?: { bookId: string; title: string; stage: string; errorMessage: string }[];
};

export type RecentBook = {
	bookId: string;
	title: string;
	recentTime: number;
};

// ── 阅读统计（Agent API /readdata/detail）──────────────────────────────────

export type ReadingStatsMode = 'weekly' | 'monthly' | 'annually' | 'overall';

export type ReadingStatItem = {
	stat: string;   // 如"读过""读完""阅读""笔记"
	counts: string; // 如"98本""305天"
};

export type ReadingCategoryPref = {
	categoryId: number;
	categoryTitle: string;
	parentCategoryTitle: string;
	readingCount: number;
	readingTime: number; // 秒
};

export type ReadingAuthorPref = {
	authorId: number;
	name: string;
	count: number;
	readTime: string; // 格式化字符串，如"5小时30分钟"
};

export type ReadingLongestItem = {
	book?: {
		bookId: string;
		title: string;
		author: string;
		cover?: string;
	};
	albumInfo?: {
		albumId: string;
		name: string;
		authorName: string;
		cover?: string;
	};
	readTime: number; // 秒
	tags: string[];
};

export type YearReportEntry = {
	year: number;
	times: number[]; // 12 个月的阅读时长（秒）
};

export type ReadingStatsResponse = {
	baseTime: number;
	totalReadTime: number;       // 秒
	readDays: number;
	dayAverageReadTime: number;  // 秒
	compare?: number;            // 与上期日均对比，如 0.2 = +20%
	readStat: ReadingStatItem[];
	readLongest: ReadingLongestItem[];
	readTimes: Record<string, number>; // key=时间戳字符串, value=秒
	preferCategory: ReadingCategoryPref[];
	preferCategoryWord?: string;
	preferTimeWord?: string;
	preferTime?: number[];       // 24h 分布，从 6 点开始
	preferAuthor?: ReadingAuthorPref[];
	preferPublisher?: { name: string; count: number }[];
	authorCount?: number;
	yearReport?: YearReportEntry[];
	registTime?: number;
	readRate?: number;
	wrReadTime?: number;
	wrListenTime?: number;
};

// Runtime-only fields the stats view attaches to a ReadingStatsResponse while
// loading heatmap data. Kept off the wire type above to mirror the API shape.
export type ReadingStatsResponseWithCache = ReadingStatsResponse & {
	_dailyReadTimes?: Record<string, number>;
	_allDailyReadTimes?: Record<string, number>;
	_statsStartYear?: number;
};

export interface Theme {
	id: string;
	name: string;
	description?: string;
	template: string;
	trimBlocks: boolean;
	isBuiltIn: boolean;
	isReadOnly: boolean;
	source: 'builtin' | 'custom' | 'legacy';
	author?: string;
	version?: string;
}

export type PopularHighlightCache = {
	bookId: string;
	cachedAt: number;
	ttl: number;
	items: PopularHighlight[];
	chapters: {
		bookId: string;
		chapterUid: number;
		chapterIdx: number;
		title: string;
	}[];
};
