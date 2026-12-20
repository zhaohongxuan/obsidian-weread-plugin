import * as nunjucks from 'nunjucks';
import type { Highlight, Notebook, RenderTemplate } from './models';
import { settingsStore } from './settings';
import { get } from 'svelte/store';

const addDateFilters = (env: nunjucks.Environment) => {
	env.addFilter('formatDate', function (timestamp: number, format?: string): string {
		if (!timestamp) return '';
		const dateStr = window.moment(timestamp * 1000).format(format ?? 'YYYY-MM-DD');
		return dateStr;
	});
	env.addFilter('formatDateTime', function (timestamp: number, format?: string): string {
		if (!timestamp) return '';
		return window.moment(timestamp * 1000).format(format ?? 'YYYY-MM-DD HH:mm:ss');
	});
	env.addFilter('formatTime', function (timestamp: number, format?: string): string {
		if (!timestamp) return '';
		return window.moment(timestamp * 1000).format(format ?? 'HH:mm:ss');
	});
	env.addFilter('split', function (str: string, separator: string): string[] {
		if (!str) return [];
		return str.split(separator);
	});
	env.addFilter('replace', function (str, pattern, replacement) {
		if (!str) return '';

		if (typeof pattern === 'string') {
			try {
				// 如果 pattern 以 /.../ 开头和结尾，解析为正则表达式
				if (pattern.startsWith('/') && pattern.lastIndexOf('/') > 0) {
					const regexBody = pattern.slice(1, pattern.lastIndexOf('/'));
					const flags = pattern.slice(pattern.lastIndexOf('/') + 1);
					pattern = new RegExp(regexBody, flags);
				} else {
					return str.replaceAll(pattern, replacement);
				}
			} catch {
				// 如果正则表达式无效，回退到字符串替换
				return String(str).replaceAll(pattern, replacement);
			}
		} else if (pattern instanceof RegExp) {
			return String(str).replace(pattern, replacement);
		}
		return String(str).replaceAll(pattern, replacement);
	});
	env.addFilter('trim', function (str: string): string {
		if (!str) return '';
		return String(str).trim();
	});
};

export class Renderer {
	constructor() {
		const env = nunjucks.configure({ autoescape: false });
		addDateFilters(env);
	}

	validate(template: string): boolean {
		try {
			nunjucks.renderString(template, {});
			return true;
		} catch (error) {
			console.error('validate weread template error,please check', error);
			return false;
		}
	}

	render(entry: Notebook): string {
		const { metaData, chapterHighlights, bookReview, popularHighlights } = entry;

		const settings = get(settingsStore);
		const context: RenderTemplate = {
			metaData,
			chapterHighlights,
			bookReview,
			popularHighlights,
			syncPopularHighlightsToggle: settings.syncPopularHighlightsToggle
		};
		console.debug('[weread renderer] popularHighlights in context:', popularHighlights?.length ?? 'undefined');
		// Use active theme's template and trimBlocks, fallback to legacy settings
		const activeTheme = settings.themes?.find((t) => t.id === settings.activeThemeId);
		// For legacy themes (source === 'legacy' or id === 'legacy_template'), always use the top-level settings.template
		const isLegacyTheme =
			activeTheme?.source === 'legacy' || activeTheme?.id === 'legacy_template';
		const template = isLegacyTheme
			? settings.template
			: activeTheme?.template ?? settings.template;
		const trimBlocks = activeTheme?.trimBlocks ?? settings.trimBlocks;

		// 如果启用了 trimBlocks，使用配置的环境
		if (trimBlocks) {
			const env = new nunjucks.Environment(null, {
				autoescape: false,
				trimBlocks: true,
				lstripBlocks: true
			});
			addDateFilters(env);

			const content = env.renderString(template, context);
			return content;
		} else {
			// 使用默认配置（不去空白）
			const content = nunjucks.renderString(template, context);
			return content;
		}
	}

	/**
	 * Render a notebook with a custom template string (without using global settings)
	 * @param templateStr - The template string to use for rendering
	 * @param entry - The notebook data to render
	 * @param trimBlocks - Whether to automatically remove newlines after template tags
	 * @returns The rendered content
	 */
	renderDailyNoteBlockId(template: string, highlight: Highlight): string {
		try {
			return nunjucks.renderString(template, { highlight }).trim() || `^${highlight.bookmarkId}`;
		} catch (error) {
			console.error('[weread renderer] daily note block ID template error:', error);
			return `^${highlight.bookmarkId}`;
		}
	}

	renderWithTemplate(templateStr: string, entry: Notebook, trimBlocks = false): string {
		const { metaData, chapterHighlights, bookReview, popularHighlights } = entry;

		const settings = get(settingsStore);
		const context: RenderTemplate = {
			metaData,
			chapterHighlights,
			bookReview,
			popularHighlights,
			syncPopularHighlightsToggle: settings.syncPopularHighlightsToggle
		};

		// 创建临时环境以支持 trimBlocks 配置
		const env = new nunjucks.Environment(null, {
			autoescape: false,
			trimBlocks: trimBlocks,
			lstripBlocks: trimBlocks
		});
		addDateFilters(env);

		try {
			const content = env.renderString(templateStr, context);
			return content;
		} catch (error) {
			console.error('[weread renderer] nunjucks error:', error);
			throw error;
		}
	}
}
