// Run: node --test tests/multilineHighlights.mjs
// #481：多行划线按段落输出 + 独立「查看原文」链接；单行划线输出保持不变。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import { transformSync } from 'esbuild';
import { get, writable } from 'svelte/store';

const require = createRequire(import.meta.url);
function load(path, mocks) {
	const module = { exports: {} };
	const code = transformSync(readFileSync(path, 'utf8'), {
		loader: 'ts',
		format: 'cjs',
		target: 'es2020'
	}).code;
	new Function('require', 'module', 'exports', code)(
		(name) => {
			if (!(name in mocks)) throw new Error(`Unexpected dependency: ${name}`);
			return mocks[name];
		},
		module,
		module.exports
	);
	return module.exports;
}

const settingsStore = writable({
	convertTags: false,
	filterInlineImages: false,
	syncPopularHighlightsToggle: true
});
const parser = load('src/parser/parseResponse.ts', {
	'../settings': { settingsStore },
	'svelte/store': { get },
	'node-html-markdown': require('node-html-markdown'),
	'crypto-js': require('crypto-js')
});
const { Renderer } = load('src/renderer.ts', {
	'./settings': { settingsStore },
	'svelte/store': { get },
	nunjucks: require('nunjucks')
});
const renderer = new Renderer();
const { parseLocalUserHighlights, parseLocalPopularHighlights } = load(
	'src/utils/localHighlightParser.ts'
);

globalThis.window = { moment: (value) => ({ format: () => `time-${value}` }) };
if (!Array.prototype.first)
	Object.defineProperty(Array.prototype, 'first', {
		value() {
			return this[0];
		},
		configurable: true
	});

const bookId = 'fixture-book';
const CHAPTERS = [{ bookId, chapterUid: 7, chapterIdx: 7, title: 'Chapter title' }];
const raw = (bookmarkId, markText) => ({
	bookId,
	bookmarkId,
	range: '10-20',
	chapterUid: 7,
	markText,
	createTime: 1700000000,
	style: 0,
	colorStyle: 1
});
const parse = (...markTexts) =>
	parser.parseHighlights(
		{ updated: markTexts.map((text, index) => raw(`b${index + 1}`, text)), chapters: CHAPTERS },
		{ reviews: [] }
	);
const deeplink = (range = '10-20') =>
	`weread://bestbookmark?bookId=${bookId}&chapterUid=7&rangeStart=${range.split('-')[0]}&rangeEnd=${range.split('-')[1]}`;
const render = (theme, highlights) =>
	renderer.renderWithTemplate(
		readFileSync(`src/themes/${theme}.njk`, 'utf8'),
		{
			metaData: { bookId, title: 'Fixture book' },
			chapterHighlights: [{ level: 1, chapterTitle: 'Chapter title', highlights }],
			bookReview: {}
		},
		true
	);
const multiline = (overrides = {}) => ({
	...parse('第一段\n第二段\n第三段')[0],
	...overrides
});

test('parser exposes trimmed paragraph lines only for multi-line highlights', () => {
	const [multi, single, trailing, blank] = parse(
		'第一段\n第二段\n第三段',
		'只有一段',
		'行尾换行\n',
		'第一段\n\n  第二段  \r\n'
	);
	assert.deepEqual(multi.markTextLines, ['第一段', '第二段', '第三段']);
	assert.equal(single.markTextLines, undefined);
	assert.equal(trailing.markTextLines, undefined);
	assert.deepEqual(blank.markTextLines, ['第一段', '第二段']);
	// 自定义主题仍拿到原来的缩进文本
	assert.equal(multi.markText, '第一段\n   第二段\n   第三段');
	assert.equal(single.markText, '只有一段');
});

test('parser applies the inline image filter before splitting lines', () => {
	settingsStore.update((state) => ({ ...state, filterInlineImages: true }));
	try {
		const [kept, dropped] = parse('第一段\n[图片]\n第二段', '[图片]\n第二段');
		assert.deepEqual(kept.markTextLines, ['第一段', '第二段']);
		assert.equal(dropped.markTextLines, undefined);
	} finally {
		settingsStore.update((state) => ({ ...state, filterInlineImages: false }));
	}
});

test('single-line highlights keep the whole-text link in every built-in theme', () => {
	for (const theme of ['notebookTemplate', 'separatedTemplate', 'wereadOfficialTemplate']) {
		const markdown = render(theme, [parse('只有一段')[0]]);
		assert.ok(
			markdown.includes(`> 📌 [只有一段](<${deeplink()}>)`) ||
				markdown.includes(`> [只有一段](<${deeplink()}>)`),
			`${theme} 应保持整段链接`
		);
		assert.ok(!markdown.includes('查看原文'), `${theme} 单行划线不应出现「查看原文」`);
	}
});

test('notebook theme renders multi-line highlights as quoted paragraphs plus a source link', () => {
	const markdown = render('notebookTemplate', [multiline({ reviewContent: '我的想法' })]);
	assert.ok(
		markdown.includes(
			[
				'> 📌 第一段',
				'>',
				'> 第二段',
				'>',
				'> 第三段',
				'>',
				`> [查看原文](<${deeplink()}>)`,
				'> 💭 我的想法 ',
				'> ⏱ time-1700000000000 ^b1'
			].join('\n')
		),
		markdown
	);
	assert.ok(!markdown.includes('> 📌 ['), '多行划线不应再把整段作为链接');
});

test('notebook theme keeps personal and popular markers on the first paragraph', () => {
	const both = render('notebookTemplate', [
		multiline({ isPopular: true, isUserHighlight: true, popularCount: 37 })
	]);
	assert.ok(both.includes(`> 📌🔥 第一段\n>\n> 第二段\n>\n> 第三段\n>\n> [查看原文](<${deeplink()}>)`));
	assert.ok(both.includes('> 🔥 37 人共读'));

	const popularOnly = render('notebookTemplate', [
		multiline({ isPopular: true, isUserHighlight: false, popularCount: 23 })
	]);
	assert.ok(popularOnly.includes(`> 🔥 第一段\n>\n> 第二段\n>\n> 第三段\n>\n> [查看原文](<${deeplink()}>)`));
	assert.ok(popularOnly.includes('> 📊 23 人共读 ^b1'));
});

test('separated theme keeps exactly one block ID per multi-line highlight', () => {
	const popular = render('separatedTemplate', [
		multiline({ isPopular: true, isUserHighlight: true, popularCount: 37 })
	]);
	assert.ok(popular.includes(`> 📌🔥 第一段\n>\n> 第二段\n>\n> 第三段\n>\n> [查看原文](<${deeplink()}>)`));
	assert.equal(popular.match(/\^b1\b/g).length, 1, '热门分支的块 ID 只应出现在共读人数行');
	assert.ok(popular.includes('> 🔥 37 人共读 ^b1'));

	const personal = render('separatedTemplate', [multiline()]);
	assert.ok(personal.includes(`> [查看原文](<${deeplink()}>) ^b1`));
	assert.equal(personal.match(/\^b1\b/g).length, 1);

	const thoughts = render('separatedTemplate', [multiline({ reviewContent: '我的想法' })]);
	const [highlightSection, thoughtSection] = thoughts.split('# 笔记汇总');
	assert.ok(highlightSection.includes(`> [查看原文](<${deeplink()}>)`));
	assert.ok(thoughtSection.includes('> 📌 第一段\n>\n> 第二段\n>\n> 第三段'), '笔记汇总里的引用不带链接');
	assert.ok(!thoughtSection.includes('查看原文'), '笔记汇总原本就没有链接，不应新增');
});

test('official theme renders marker-free paragraphs and keeps the block ID on the source link', () => {
	const markdown = render('wereadOfficialTemplate', [multiline()]);
	assert.ok(
		markdown.includes(`> 第一段\n>\n> 第二段\n>\n> 第三段\n>\n> [查看原文](<${deeplink()}>) ^b1`),
		markdown
	);

	const popular = render('wereadOfficialTemplate', [
		multiline({ isPopular: true, isUserHighlight: false, popularCount: 23 })
	]);
	assert.ok(popular.includes(`> [查看原文](<${deeplink()}>) ^b1`));
	assert.ok(popular.includes('> 🔥 23 人共读'));
});

for (const theme of ['notebookTemplate', 'separatedTemplate', 'wereadOfficialTemplate']) {
	test(`${theme}: local fallback recovers multi-line personal highlights`, () => {
		const markdown = render(theme, [multiline({ reviewContent: '我的想法' })]);
		const result = parseLocalUserHighlights(markdown, bookId);
		assert.equal(result.updated.length, 1);
		assert.equal(result.updated[0].markText, '第一段\n第二段\n第三段');
		assert.equal(result.updated[0].bookId, bookId);
		assert.equal(result.updated[0].chapterUid, 7);
		assert.equal(result.updated[0].range, '10-20');
		assert.ok(result.chapters[0].title.includes('Chapter title'));
		assert.equal(parseLocalPopularHighlights(markdown, bookId).items.length, 0);
		assert.equal(parseLocalUserHighlights(markdown, 'other-book').updated.length, 0);
	});

	test(`${theme}: local fallback recovers multi-line popular highlights and counts`, () => {
		const markdown = render(theme, [multiline({ isPopular: true, popularCount: 37 })]);
		const popular = parseLocalPopularHighlights(markdown, bookId);
		assert.equal(popular.items.length, 1);
		assert.equal(popular.items[0].markText, '第一段\n第二段\n第三段');
		assert.equal(popular.items[0].totalCount, 37);
		assert.equal(popular.items[0].chapterUid, 7);
		assert.equal(popular.items[0].range, '10-20');
		assert.equal(parseLocalPopularHighlights(markdown, 'other-book').items.length, 0);
	});
}

test('local fallback keeps legacy links, paragraphs and timestamps in one document', () => {
	const markdown = [
		'## First chapter',
		`> 📌 [Legacy](<${deeplink('10-19')}>)`,
		'> ⏱ 2026-11-06 12:00:00 ^legacy',
		'> 📌 第一段',
		'>',
		'> 第二段',
		'>',
		`> [查看原文](<${deeplink('30-39')}>)`,
		'> 💭 我的想法',
		'> ⏱ 2026-11-07 08:00:00 ^multi'
	].join('\n');
	const personal = parseLocalUserHighlights(markdown, bookId);
	assert.deepEqual(
		personal.updated.map((entry) => [entry.markText, entry.range, entry.createTime]),
		[
			['Legacy', '10-19', Math.floor(new Date('2026-11-06T12:00:00').getTime() / 1000)],
			[
				'第一段\n第二段',
				'30-39',
				Math.floor(new Date('2026-11-07T08:00:00').getTime() / 1000)
			]
		]
	);
	assert.deepEqual(personal.chapters.map((chapter) => chapter.title), ['First chapter']);
});

test('an unfinished legacy link never swallows a following paragraph block', () => {
	const markdown = [
		'> 📌 [Malformed unfinished link',
		'> 📌 第一段',
		'>',
		'> 第二段',
		'>',
		`> [查看原文](<${deeplink()}>)`
	].join('\n');
	const personal = parseLocalUserHighlights(markdown, bookId);
	assert.deepEqual(
		personal.updated.map((entry) => entry.markText),
		['第一段\n第二段']
	);
});

test('the source link itself is never parsed as a highlight', () => {
	const markdown = [`> [查看原文](<${deeplink()}>)`].join('\n');
	assert.equal(parseLocalUserHighlights(markdown, bookId).updated.length, 0);
	assert.equal(parseLocalPopularHighlights(markdown, bookId).items.length, 0);
});
