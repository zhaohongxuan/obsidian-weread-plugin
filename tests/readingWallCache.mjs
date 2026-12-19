// Run: node --test tests/readingWallCache.mjs
// Synthetic data only: no WeRead credentials, network or installed vault.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { transformSync } from 'esbuild';

const nodeRequire = createRequire(import.meta.url);
const stores = nodeRequire('svelte/store');
const cache = new Map();
function load(filename, mocks = {}) {
	filename = path.resolve(filename);
	if (cache.has(filename)) return cache.get(filename);
	const module = { exports: {} };
	cache.set(filename, module.exports);
	const code = transformSync(readFileSync(filename, 'utf8'), { loader: 'ts', format: 'cjs', target: 'es2020' }).code;
	new Function('require', 'module', 'exports', code)((name) => {
		if (name in mocks) return mocks[name];
		if (name === 'crypto-js') return nodeRequire('crypto-js');
		if (name === 'svelte/store') return stores;
		if (name.startsWith('.')) return load(path.resolve(path.dirname(filename), name + '.ts'), mocks);
		throw new Error('Unexpected dependency: ' + name);
	}, module, module.exports);
	cache.set(filename, module.exports);
	return module.exports;
}

function memoryAdapter() {
	const files = new Map();
	const writes = [];
	return {
		files,
		writes,
		async exists(p) { return files.has(p) || [...files.keys()].some((k) => k.startsWith(p + '/')); },
		async read(p) { return files.get(p); },
		async write(p, data) { writes.push(p); files.set(p, data); },
		async mkdir() {}
	};
}

test('progress cache keeps only finished books, survives reload and never stores credentials', async () => {
	const { ReadingWallProgressCache, readingWallAccountId, parseReadingWallCache } = load('src/readingWallCache.ts');
	const settings = { userVid: '12345', wereadApiKey: 'wrk-secret-key', cookies: [{ name: 'wr_skey', value: 'cookie-secret' }] };
	const account = readingWallAccountId(settings);
	assert.equal(readingWallAccountId({ ...settings, wereadApiKey: 'wrk-rotated' }), account, 'a new API key keeps the same account cache');
	assert.notEqual(readingWallAccountId({ wereadApiKey: 'a' }), readingWallAccountId({ wereadApiKey: 'b' }));
	const adapter = memoryAdapter();
	const store = new ReadingWallProgressCache(adapter, '.obsidian/plugins/obsidian-weread-plugin');
	await store.load(account);
	await store.remember(account, new Map([
		['done', { state: 'loaded', finishedDate: 1760000000, readingTime: 3600 }],
		['reading', { state: 'loaded', finishedDate: 0, readingTime: 100 }],
		['failed', { state: 'error', error: 'x' }]
	]));
	const [file] = adapter.files.keys();
	assert.equal(file, `.obsidian/plugins/obsidian-weread-plugin/reading-wall-cache/${account}.json`);
	const raw = adapter.files.get(file);
	for (const secret of ['wrk-secret-key', 'cookie-secret', '12345']) assert(!raw.includes(secret), 'no credentials or ids in the cache file');
	assert.deepEqual([...parseReadingWallCache(JSON.parse(raw)).keys()], ['done'], 'unfinished and failed books are not cached');
	const writes = adapter.writes.length;
	await store.remember(account, new Map([['done', { state: 'loaded', finishedDate: 1760000000, readingTime: 3600 }]]));
	assert.equal(adapter.writes.length, writes, 'unchanged entries do not rewrite the file');
	const reloaded = new ReadingWallProgressCache(adapter, '.obsidian/plugins/obsidian-weread-plugin');
	assert.deepEqual([...(await reloaded.load(account)).entries()], [['done', { finishedDate: 1760000000, readingTime: 3600 }]]);
	await reloaded.forget(account, ['done']);
	assert.equal((await new ReadingWallProgressCache(adapter, '.obsidian/plugins/obsidian-weread-plugin').load(account)).size, 0, 'refresh forgets entries');
	adapter.files.set(file, '{not json');
	assert.equal((await new ReadingWallProgressCache(adapter, '.obsidian/plugins/obsidian-weread-plugin').load(account)).size, 0, 'damaged files start empty');
	assert.equal(parseReadingWallCache({ version: 2, books: { a: { finishedDate: 1 } } }).size, 0);
	const unsafe = new ReadingWallProgressCache(adapter, '../outside');
	await unsafe.remember(account, new Map([['x', { state: 'loaded', finishedDate: 5, readingTime: 0 }]]));
	assert(![...adapter.files.keys()].some((k) => k.startsWith('../')), 'unsafe plugin dirs are never written');
});

test('401/403/429 become clear messages', () => {
	const { toWereadAccessError, WereadAccessError } = load('src/wereadProtocol.ts');
	const e403 = toWereadAccessError(Object.assign(new Error('Request failed, status 403'), { status: 403 }));
	assert(e403 instanceof WereadAccessError);
	assert.match(e403.message, /拒绝了当前 API Key.*重新获取/);
	assert.match(toWereadAccessError({ status: 429 }).message, /过于频繁/);
	const other = new Error('timeout');
	assert.equal(toWereadAccessError(other), other, 'other errors pass through');
});

test('a rejected key stops the progress batch instead of retrying every book', async () => {
	const { WereadAccessError } = load('src/wereadProtocol.ts');
	const settingsStore = stores.writable({ wereadApiKey: 'k', cookies: [], isCookieValid: false });
	const Service = load('src/bookshelf.ts', {
		'./settings': { settingsStore },
		'./api-router': {},
		'./fileManager': {},
		'./parser/parseResponse': { parseMetadata() {} },
		'./syncFilter': { createSyncFilterContext() {}, evaluateMetadataSyncFilter() {} },
		'./utils/dateUtil': { formatTimestampToDate: () => '' }
	}).default;
	let calls = 0;
	const api = { async getProgress() { calls++; throw new WereadAccessError('denied', 403); } };
	const service = new Service({}, api);
	const ids = Array.from({ length: 40 }, (_, i) => 'b' + i);
	const updates = new Map();
	await assert.rejects(service.loadProgressForBooks(ids, (id, p) => updates.set(id, p)), (e) => e instanceof WereadAccessError);
	assert(calls <= 4, `stops after the first batch (${calls} requests for 40 books)`);
	assert.equal([...updates.values()].filter((p) => p.state === 'error').length, 40, 'every book still settles');
	service.seedProgress('b0', { state: 'loaded', finishedDate: 9 });
	assert.equal(service.getProgress('b0').finishedDate, 9, 'seeded progress replaces an error');
	service.seedProgress('b0', { state: 'loaded', finishedDate: 1 });
	assert.equal(service.getProgress('b0').finishedDate, 9, 'seeding never overrides loaded progress');
});
