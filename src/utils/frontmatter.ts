import { Notice, parseYaml, stringifyYaml, TFile, App } from 'obsidian';
import type { Notebook } from '../models';
import { formatTimeDuration, formatTimestampToDate } from './dateUtil';
import { settingsStore } from '../settings';
import { get } from 'svelte/store';

type FrontMatterContent = {
	doc_type: string;
	bookId: string;
	title?: string;
	noteCount: number;
	reviewCount: number;
	author?: string;
	cover?: string;
	readingStatus?: string;
	progress?: string;
	readingTime?: string;
	totalReadDay?: number;
	readingDate?: string;
	finishedDate?: string;
};

export const frontMatterDocType = 'weread-highlights-reviews';

const managedKeys: (keyof FrontMatterContent)[] = [
	'doc_type',
	'bookId',
	'title',
	'noteCount',
	'reviewCount',
	'author',
	'cover',
	'readingStatus',
	'progress',
	'readingTime',
	'totalReadDay',
	'readingDate',
	'finishedDate'
];

enum ReadingStatus {
	'未标记' = 1,
	'在读' = 2,
	'读过' = 3,
	'读完' = 4
}

// 只有内容开头的 `---` 块才是模板的 front matter，正文里的分割线和划线文字中的 `---` 不算。
const splitTemplateFrontMatter = (content: string): { yaml: string; rest: string } | undefined => {
	const opening = /^\s*---[^\S\n]*\n/.exec(content);
	if (!opening) return undefined;
	const block = content.substring(opening[0].length - 1);
	const closingIndex = block.search(/\n---[^\S\n]*(?:\n|$)/);
	if (closingIndex === -1) return undefined;
	return { yaml: block.substring(0, closingIndex), rest: block.substring(closingIndex) };
};

export const buildFrontMatter = (
	markdownContent: string,
	noteBook: Notebook,
	existFile?: TFile,
	app?: App
) => {
	const frontMatter: FrontMatterContent = {
		doc_type: frontMatterDocType,
		bookId: noteBook.metaData.bookId,
		title: noteBook.metaData.title,
		reviewCount: noteBook.metaData.reviewCount,
		noteCount: noteBook.metaData.noteCount
	};

	const saveReadingInfoToggle = get(settingsStore).saveReadingInfoToggle;

	if (saveReadingInfoToggle) {
		frontMatter.author = noteBook.metaData.author;
		frontMatter.cover = noteBook.metaData.cover;

		const readInfo = noteBook.metaData.readInfo;
		if (readInfo) {
			// Use finishedDate to determine reading status since markedStatus is no longer available in new API
			// If finishedDate exists and is valid (> 0), status is "读完", otherwise "在读"
			if (readInfo.finishedDate && readInfo.finishedDate > 0) {
				frontMatter.readingStatus = ReadingStatus['读完'].toString();
			} else {
				frontMatter.readingStatus = ReadingStatus['在读'].toString();
			}
			frontMatter.progress =
				readInfo.readingProgress === undefined ? '-1' : readInfo.readingProgress + '%';
			frontMatter.totalReadDay = readInfo.totalReadDay;
			frontMatter.readingTime = formatTimeDuration(readInfo.readingTime);
			frontMatter.readingDate = formatTimestampToDate(readInfo.readingBookDate);
			if (readInfo.finishedDate) {
				frontMatter.finishedDate = formatTimestampToDate(readInfo.finishedDate);
			}
		}
	}
	let existFrontMatter = Object();
	if (existFile) {
		const cache = app.metadataCache.getFileCache(existFile);
		existFrontMatter = cache.frontmatter;
		if (existFrontMatter === undefined) {
			new Notice('weread front matter invalid');
			throw Error('weread front matter invalid');
		}
		delete existFrontMatter['position'];
	}

	const template = splitTemplateFrontMatter(markdownContent);
	if (template) {
		const templateFrontMatter = parseYaml(template.yaml);
		const freshFrontMatter = { ...existFrontMatter, ...frontMatter, ...templateFrontMatter };
		const frontMatterStr = stringifyYaml(freshFrontMatter);
		return '---\n' + frontMatterStr + template.rest;
	}

	// 模板没有 front matter 时，也保留用户自己添加的属性
	const ownProperties = { ...existFrontMatter };
	managedKeys.forEach((key) => delete ownProperties[key]);
	const frontMatterStr = stringifyYaml({ ...frontMatter, ...ownProperties });
	return '---\n' + frontMatterStr + '---\n' + markdownContent;
};
