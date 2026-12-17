// Run: node --test tests/syncFilter.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { transformSync } from 'esbuild';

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

const { createSyncFilterContext, evaluateMetadataSyncFilter, isArticleSyncEnabled } = load(
	'src/syncFilter.ts',
	{
		'./utils/bookIdUtils': {
			parseBookIdList: (value) => new Set(String(value || '').split(','))
		}
	}
);

const base = {
	noteCountLimit: -1,
	syncMode: 'blacklist',
	notesBlacklist: '',
	notesWhitelist: ''
};
const cookies = [{ name: 'wr_skey', value: 'synthetic' }];
const article = { bookId: 'mp', bookType: 3, noteCount: 5 };
const book = { bookId: 'b', bookType: 1, noteCount: 5 };

test('article sync needs the saved toggle and a valid cookie login', () => {
	const on = { saveArticleToggle: true, isCookieValid: true, cookies };
	assert.equal(isArticleSyncEnabled(on), true);
	assert.equal(isArticleSyncEnabled({ ...on, saveArticleToggle: false }), false);
	assert.equal(isArticleSyncEnabled({ ...on, isCookieValid: false }), false);
	assert.equal(isArticleSyncEnabled({ ...on, cookies: [] }), false);
});

test('API-key-only login filters articles even when the saved toggle is still the default true', () => {
	// The settings page shows this toggle disabled and off when no valid cookie exists.
	const context = createSyncFilterContext({
		...base,
		saveArticleToggle: true,
		isCookieValid: false,
		cookies: []
	});
	const result = evaluateMetadataSyncFilter(article, context);
	assert.equal(result.includedByCurrentSettings, false);
	assert.equal(result.excludedByArticleType, true);
	assert.equal(evaluateMetadataSyncFilter(book, context).includedByCurrentSettings, true);
});

test('articles sync when the toggle is on and the cookie login is valid', () => {
	const context = createSyncFilterContext({
		...base,
		saveArticleToggle: true,
		isCookieValid: true,
		cookies
	});
	assert.equal(evaluateMetadataSyncFilter(article, context).includedByCurrentSettings, true);
});

test('articles stay filtered when the toggle is off even with a valid cookie', () => {
	const context = createSyncFilterContext({
		...base,
		saveArticleToggle: false,
		isCookieValid: true,
		cookies
	});
	assert.equal(evaluateMetadataSyncFilter(article, context).excludedByArticleType, true);
});
