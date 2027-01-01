// Run: node --test tests/frontMatter.mjs
// Real buildFrontMatter; the vault cache and settings are synthetic.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import { transformSync } from 'esbuild';
import { get, writable } from 'svelte/store';

const require = createRequire(import.meta.url);
const yaml = require('yaml');
const settingsStore = writable({ saveReadingInfoToggle: false });
const mocks = {
	obsidian: { Notice: class {}, parseYaml: yaml.parse, stringifyYaml: yaml.stringify },
	'./dateUtil': { formatTimeDuration: String, formatTimestampToDate: String },
	'../settings': { settingsStore },
	'svelte/store': { get }
};
const module = { exports: {} };
const source = readFileSync('src/utils/frontmatter.ts', 'utf8');
const { code } = transformSync(source, { loader: 'ts', format: 'cjs', target: 'es2020' });
new Function('require', 'module', 'exports', code)((name) => mocks[name], module, module.exports);
const { buildFrontMatter } = module.exports;

const notebook = {
	metaData: { bookId: '42', title: 'Fixture book', noteCount: 2, reviewCount: 0, author: 'A' }
};
const build = (content, existing) =>
	buildFrontMatter(content, notebook, existing && {}, {
		metadataCache: { getFileCache: () => ({ frontmatter: { ...existing } }) }
	});
// Properties as Obsidian reads them, and everything below the closing line.
const split = (note) => {
	const match = /^---\n([\s\S]*?)\n---\n/.exec(note);
	assert.ok(match, 'the note needs a closed properties block');
	return { properties: yaml.parse(match[1]), body: note.slice(match[0].length) };
};
const managed = {
	doc_type: 'weread-highlights-reviews',
	bookId: '42',
	title: 'Fixture book',
	reviewCount: 0,
	noteCount: 2
};

for (const [name, body] of Object.entries({
	'a divider after every highlight': '# 划线\n## 第一章\n- 甲\n\n---\n## 第二章\n- 乙\n\n---\n',
	'one highlight with dashes': '# 划线\n- 前文\n- 他说---算了吧\n',
	'two highlights with dashes': '# 划线\n- 等等---我来了\n- 他说---算了吧\n',
	'a single divider': '# 划线\n- 甲\n\n---\n'
}))
	test(`template without front matter keeps the whole note: ${name}`, () => {
		assert.deepEqual(split(build(body)), { properties: managed, body });
	});

test('template front matter is merged and dashes below it stay text', () => {
	const body = '# 划线\n- 他说---算了吧\n\n---\n- 乙\n';
	assert.deepEqual(split(build(`---\nisbn: 9787\n---\n${body}`, { rating: 5 })), {
		properties: { rating: 5, ...managed, isbn: 9787 },
		body
	});
	assert.deepEqual(split(build(`\n---\nisbn: 9787\n---\n${body}`)), {
		properties: { ...managed, isbn: 9787 },
		body
	});
	assert.deepEqual(split(build(`---\n---\n${body}`)), { properties: managed, body });
});

test('dashes inside a template property do not end the front matter', () => {
	assert.deepEqual(split(build('---\nintro: 上篇---下篇\nisbn: 9787\n---\n正文\n')), {
		properties: { ...managed, intro: '上篇---下篇', isbn: 9787 },
		body: '正文\n'
	});
});

test('template without front matter keeps own properties, not outdated reading info', () => {
	const existing = { ...managed, noteCount: 1, author: 'A', progress: '50%', rating: 5 };
	assert.deepEqual(split(build('- 甲\n\n---\n', existing)), {
		properties: { ...managed, rating: 5 },
		body: '- 甲\n\n---\n'
	});
});
