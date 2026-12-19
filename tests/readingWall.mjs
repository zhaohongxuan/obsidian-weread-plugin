// Run: node --test tests/readingWall.mjs
// Synthetic shelf data only; no WeRead credentials, network or Obsidian vault.
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { build, transformSync } from 'esbuild';
import { browserHarness, chromeAvailable } from './helpers/detailBrowserHarness.mjs';

const module = { exports: {} };
new Function(
	'module',
	'exports',
	transformSync(readFileSync('src/readingWall.ts', 'utf8'), {
		loader: 'ts',
		format: 'cjs',
		target: 'es2020'
	}).code
)(module, module.exports);
const wall = module.exports;

const sec = (y, m, d) => new Date(y, m - 1, d, 12).getTime() / 1000;
const book = (id, overrides = {}) => ({
	bookId: id,
	title: `书${id}`,
	author: '作者',
	category: '文学',
	isArticle: false,
	remoteExists: true,
	finished: true,
	lastReadTime: sec(2026, 6, 1),
	progress: { state: 'idle' },
	...overrides
});
const loaded = (finish, readingTime = 3600) => ({
	state: 'loaded',
	finishedDate: finish,
	readingTime
});

test('only books with a finish time in the year appear, placed by finish time', () => {
	const books = [
		book('a', { progress: loaded(sec(2026, 3, 5)), lastReadTime: sec(2026, 9, 1) }),
		book('b', { progress: loaded(sec(2025, 12, 30)), lastReadTime: sec(2026, 2, 1) }),
		book('c', { finished: false, progress: loaded(0), lastReadTime: sec(2026, 11, 2) }),
		book('d', { progress: loaded(sec(2026, 1, 9)), lastReadTime: sec(2027, 1, 3) }),
		book('e', { isArticle: true, progress: loaded(sec(2026, 4, 1)) }),
		book('f', { remoteExists: false, progress: loaded(sec(2026, 4, 1)) }),
		book('g', { lastReadTime: sec(2026, 7, 7) }),
		book('h', { progress: loaded(0), lastReadTime: sec(2026, 8, 8) })
	];
	assert.deepEqual(
		wall.readingWallBooks(books, 2026).map((entry) => [entry.bookId, entry.month]),
		[
			['d', 0],
			['a', 2]
		],
		'last read time never places a book; unloaded or missing finish times are excluded'
	);
	assert.deepEqual(wall.readingWallBooks(books, 2025).map((entry) => entry.bookId), ['b']);
	assert.equal(wall.statusLabel(wall.readingWallBooks(books, 2026)[1]), '3月5日读完');
});

test('all years: candidates, books, sections and labels', () => {
	const books = [
		book('a', { progress: loaded(sec(2026, 3, 5)), lastReadTime: sec(2026, 9, 1) }),
		book('b', { progress: loaded(sec(2023, 12, 30)), lastReadTime: sec(2024, 2, 1) }),
		book('c', { finished: false, lastReadTime: sec(2020, 1, 1) }),
		book('d', { lastReadTime: sec(2019, 1, 1) })
	];
	assert.deepEqual(wall.readingWallCandidates(books, 'all'), ['a', 'b', 'd'], 'every possibly finished book');
	const list = wall.readingWallBooks(books, 'all');
	assert.deepEqual(list.map((x) => x.bookId), ['b', 'a']);
	assert.deepEqual(wall.readingWallSections(list, 'all').map((x) => [x.label, x.books.length]), [['2023年', 1], ['2024年', 0], ['2025年', 0], ['2026年', 1]]);
	assert.equal(wall.readingWallSections(list, 2026).length, 12);
	assert.deepEqual(wall.readingWallSections(list, 'all', 'desc').map((x) => x.label), ['2026年', '2025年', '2024年', '2023年'], 'desc puts the newest year first');
	const months = wall.readingWallSections([...list, { ...list[1], bookId: 'a2', time: list[1].time + 86400 }], 2026, 'desc');
	assert.equal(months[0].label, '12月');
	assert.deepEqual(months.find((m) => m.label === '3月').books.map((x) => x.bookId), ['a2', 'a'], 'desc lists the latest finish first within a month');
	assert.equal(wall.readingWallYearLabel('all', list), '2023–2026');
	assert.equal(wall.readingWallYearLabel('all', [list[0]]), '2023');
	assert.equal(wall.readingWallYearLabel('all', []), '全部');
	assert.equal(wall.readingWallYearLabel(2026, list), '2026');
	assert.equal(wall.topTitle(10, true), '历年十本');
	assert.equal(wall.statusLabel(list[1], true), '2026年3月5日读完');
});

test('sync blacklist hides books in blacklist mode only', () => {
	assert.deepEqual([...wall.readingWallExcludedIds({ syncMode: 'blacklist', notesBlacklist: 'a, b\nc，d' })], ['a', 'b', 'c', 'd']);
	assert.equal(wall.readingWallExcludedIds({ syncMode: 'whitelist', notesBlacklist: 'a' }).size, 0, 'whitelist mode does not hide books');
	assert.equal(wall.readingWallExcludedIds({ syncMode: 'blacklist', notesBlacklist: '' }).size, 0);
});

test('candidates and years follow possible finish times', () => {
	const books = [
		book('this-year', { lastReadTime: sec(2026, 2, 1) }),
		book('later', { lastReadTime: sec(2027, 2, 1) }),
		book('unfinished', { finished: false, lastReadTime: sec(2026, 2, 1) }),
		book('older', { lastReadTime: sec(2024, 2, 1) }),
		book('article', { isArticle: true }),
		book('no-time', { lastReadTime: undefined })
	];
	assert.deepEqual(wall.readingWallCandidates(books, 2026), ['this-year', 'later']);
	assert.deepEqual(wall.readingWallYears(books, new Date(2026, 5, 1)), [2027, 2026, 2024]);
	books[1].progress = loaded(sec(2023, 5, 1));
	books[3].progress = loaded(0);
	assert.deepEqual(
		wall.readingWallYears(books, new Date(2026, 5, 1)),
		[2026, 2023],
		'loaded finish years replace last-read guesses'
	);
});

test('ranking, summary and labels', () => {
	const books = Array.from({ length: 14 }, (_, i) =>
		book(String(i), {
			category: i % 3 ? '历史' : '文学',
			progress: loaded(sec(2026, (i % 12) + 1, 2), (i + 1) * 3600)
		})
	);
	const list = wall.readingWallBooks(books, 2026);
	assert.deepEqual(
		wall.rankReadingWall(list, 3).map((entry) => entry.bookId),
		['13', '12', '11']
	);
	const summary = wall.readingWallSummary(list);
	assert.equal(summary.count, 14);
	assert.equal(summary.readingTime, 105 * 3600);
	assert.equal(summary.topCategory, '历史');
	assert.equal(wall.topTitle(10), '年度十本');
	assert.equal(wall.topTitle(3), '年度三本');
	assert.equal(wall.formatReadingHours(0), '—');
	assert.equal(wall.formatReadingHours(1800), '30 分钟');
	assert.equal(wall.formatReadingHours(5400), '1.5 小时');
	assert.equal(wall.resolveReadingWallTemplate('nope'), 'calendar');
});

const obsidianMock = `
export class Component { constructor(){this.children=new Set();} addChild(c){this.children.add(c);return c;} removeChild(c){this.children.delete(c);c.onunload?.();return c;} onunload(){} }
export class Modal { constructor(app){this.app=app;this.modalEl=document.createElement('div');this.modalEl.className='modal';this.contentEl=document.createElement('div');this.modalEl.append(this.contentEl);}
  open(){document.body.append(this.modalEl);window.wallModal=this;this.onOpen();} close(){this.onClose();this.modalEl.remove();} }
export class Notice { constructor(text){window.wallNotices.push(text);} }
export const requestUrl = async () => { throw new Error('offline'); };
export function setIcon(el, name){ const svg = document.createElementNS('http://www.w3.org/2000/svg','svg'); svg.setAttribute('viewBox','0 0 24 24'); svg.dataset.icon = name; el.replaceChildren(svg); }`;
const settingsMock = `export const settingsStore = { subscribe(fn){fn(window.wallSettings);return()=>{};},
  actions: { setReadingWallShare(p){ window.wallSettings = { ...window.wallSettings, readingWallShare: { ...(window.wallSettings.readingWallShare||{}), ...p } }; window.wallShareCalls.push(p); },
    async setQuoteShareUsername(v){ window.wallSettings = { ...window.wallSettings, quoteShareUsername: v }; } } };`;

async function bundle() {
	const output = await build({
		stdin: {
			resolveDir: process.cwd(),
			loader: 'ts',
			contents: `
import { WereadReadingWallPanel } from './src/components/wereadReadingWall';
import { ReadingWallProgressCache } from './src/readingWallCache';
import { WereadAccessError } from './src/wereadProtocol';
import { renderReadingWallCanvas } from './src/readingWallCanvas';
import * as wall from './src/readingWall';
const proto = HTMLElement.prototype;
proto.createEl = function(tag, o = {}) { const n = document.createElement(tag); if (o.cls) n.className = o.cls; if (o.text !== undefined) n.textContent = o.text; for (const [k, v] of Object.entries(o.attr || {})) n.setAttribute(k, v); this.append(n); return n; };
proto.createDiv = function(o) { return this.createEl('div', o); };
proto.createSpan = function(o) { return this.createEl('span', o); };
proto.empty = function() { this.replaceChildren(); };
proto.addClass = function(...c) { this.classList.add(...c); };
proto.setText = function(t) { this.textContent = t; };
window.createEl = (tag) => document.createElement(tag);
window.wallNotices = []; window.wallShareCalls = [];
window.wallSettings = { wereadApiKey: 'synthetic', cookies: [], isCookieValid: false, quoteShareUsername: '小读者', user: '' };
window.WallFixture = { WereadReadingWallPanel, renderReadingWallCanvas, wall, ReadingWallProgressCache, WereadAccessError };`
		},
		bundle: true,
		platform: 'browser',
		format: 'iife',
		write: false,
		plugins: [
			{
				name: 'wall-mocks',
				setup(b) {
					b.onResolve({ filter: /^obsidian$/ }, () => ({ path: 'obsidian', namespace: 'mock' }));
					b.onResolve({ filter: /^svelte\/store$/ }, () => ({ path: 'store', namespace: 'mock' }));
					b.onResolve({ filter: /(?:^|\/)settings$/ }, () => ({ path: 'settings', namespace: 'mock' }));
					b.onLoad({ filter: /.*/, namespace: 'mock' }, ({ path: name }) => ({
						contents:
							name === 'obsidian'
								? obsidianMock
								: name === 'store'
									? 'export const get = (s) => { let v; s.subscribe((x) => (v = x))(); return v; };'
									: settingsMock,
						loader: 'js'
					}));
					b.onLoad({ filter: /\.css$/ }, ({ path: file }) => ({
						contents: `const s=document.createElement('style');s.textContent=${JSON.stringify(readFileSync(file, 'utf8'))};document.head.append(s);`,
						loader: 'js'
					}));
				}
			}
		]
	});
	return output.outputFiles[0].text;
}

const TITLES = ['置身事内', '人类简史', '三体', '被讨厌的勇气', '长安的荔枝', '乡土中国', '原则', '百年孤独', '思考，快与慢', '明朝那些事儿', '额尔古纳河右岸', '枪炮、病菌与钢铁', '活着', '黑客与画家', '苏菲的世界', '我与地坛', '深度学习入门', '万历十五年', '穷查理宝典', '小王子', '白夜行', '鼠疫'];
const CATEGORIES = ['文学', '历史', '社科', '科技', '哲学', '经管'];

async function setup(t, width) {
	const browser = await browserHarness(t);
	await browser.viewport(width, 1000);
	await browser.evaluate(`(() => { const s = document.createElement('script'); s.textContent = ${JSON.stringify(await bundle())}; document.head.append(s); })()`);
	await browser.evaluate(`(async () => {
		const sec = (m, d) => new Date(2026, m, d, 12).getTime() / 1000;
		const titles = ${JSON.stringify(TITLES)}, cats = ${JSON.stringify(CATEGORIES)};
		const books = titles.map((title, i) => ({ bookId: 'b' + i, title, author: '作者' + i, category: cats[i % cats.length],
			cover: i % 3 === 0 ? 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="30" height="40"><rect width="30" height="40" fill="#3a6"/></svg>') : undefined,
			isArticle: false, remoteExists: true, finished: i % 7 !== 3, lastReadTime: sec(i % 11, 20),
			// Odd books have local notes: a 'loaded' fallback with date text but no finish timestamp.
			progress: i % 2 ? { state: 'loaded', readingDateText: '2026-01-01', finishedDateText: '2026-02-02' } : { state: 'idle' } }));
		books.push({ bookId: 'old', title: '旧书', author: '旧作者', isArticle: false, remoteExists: true, finished: true,
			lastReadTime: new Date(2024, 4, 1).getTime() / 1000, progress: { state: 'idle' } });
		// Earlier years with finished books (2025 and 2022; 2023-2024 stay empty).
		const earlier = { e1: [2025, 3], e2: [2025, 9], e3: [2022, 5] };
		for (const [id, [year, month]] of Object.entries(earlier))
			books.push({ bookId: id, title: id + '之书', author: '往年', category: '历史', isArticle: false, remoteExists: true, finished: true,
				lastReadTime: new Date(year, month, 20).getTime() / 1000, progress: { state: 'idle' } });
		const progress = new Map();
		window.wallOpened = [];
		window.wallService = {
			calls: [],
			async getCollection(source) { this.calls.push(source); return { books: books.map((b) => ({ ...b })), folders: [], albums: [] }; },
			getProgress(id, fallback) { return progress.get(id) ?? fallback ?? { state: 'idle' }; },
			// Mirrors the service: local fallbacks are never cached, so they are reloaded remotely.
			clearProgressCache(id) { progress.delete(id); },
			async loadProgressForBooks(ids, onUpdate) { this.loaded = ids.length; for (const id of ids) { const i = id === 'old' ? 3 : Number(id.slice(1));
				const past = earlier[id];
				const p = past ? { state: 'loaded', finishedDate: new Date(past[0], past[1], 10, 12).getTime() / 1000, readingTime: 7200 }
					: { state: 'loaded', finishedDate: i % 7 === 3 ? 0 : sec(i % 11, 10), readingTime: (30 - i) * 3600 + i * 60 };
				progress.set(id, p); onUpdate(id, p); } }
		};
		const host = document.createElement('div'); host.className = 'weread-library-panel'; host.id = 'host';
		host.style.cssText = 'height:1000px;overflow:auto'; document.body.style.margin = '0'; document.body.append(host);
		window.panel = new WallFixture.WereadReadingWallPanel(host, {}, wallService, async (selection) => { wallOpened.push(selection.bookId); });
		await panel.onOpen();
	})()`);
	return browser;
}

const geometry = `(() => {
	const host = document.getElementById('host');
	const covers = [...host.querySelectorAll('.weread-wall-cover')];
	const overflow = host.scrollWidth - host.clientWidth;
	const tiny = covers.filter((c) => { const r = c.getBoundingClientRect(); return r.width < 30 || r.height < 40; }).length;
	const outside = covers.filter((c) => { const r = c.getBoundingClientRect(); return r.right > host.getBoundingClientRect().right + 1 || r.left < -1; }).length;
	// Image covers must not paint a light background behind antialiased rounded corners.
	const fringe = covers.filter((c) => c.classList.contains('has-image') && getComputedStyle(c).backgroundColor !== 'rgba(0, 0, 0, 0)').length;
	const logo = host.querySelectorAll('.weread-wall-top10-logo').length;
	const poster = host.querySelectorAll('.weread-wall-poster').length;
	return { covers: covers.length, overflow, tiny, outside, fringe, logo, poster };
})()`;

for (const width of [1100, 420]) {
	test(`reading wall templates render without overflow at ${width}px`, { skip: !chromeAvailable, timeout: 60000 }, async (t) => {
		const browser = await setup(t, width);
		const shots = process.env.READING_WALL_SCREENSHOTS;
		if (shots) await mkdir(shots, { recursive: true });
		const state = await browser.evaluate(`({
			calls: wallService.calls, loaded: wallService.loaded,
			status: document.querySelector('.weread-wall-status').hidden,
			finished: document.querySelector('.weread-wall-cal-num').textContent,
			months: document.querySelectorAll('.weread-wall-month').length,
			year: document.querySelector('.weread-wall-year').value
		})`);
		assert.deepEqual(state.calls, ['bookshelf']);
		assert.equal(state.loaded, TITLES.filter((_, i) => i % 7 !== 3).length, 'progress is requested only for possibly finished books of the year');
		assert.equal(state.status, true, 'loading status hides when done');
		assert.equal(state.months, 12);
		assert.equal(state.year, '2026');
		assert.equal(Number(state.finished), TITLES.filter((_, i) => i % 7 !== 3).length);
		assert.deepEqual(await browser.evaluate(`[...document.querySelectorAll('[data-template]')].map((b) => b.dataset.template)`), ['calendar', 'top10'], 'poster template is gone');
		const pill = async () => browser.evaluate(`new Promise((resolve) => setTimeout(() => {
			const thumb = document.querySelector('.weread-wall-pill-thumb').getBoundingClientRect();
			const active = document.querySelector('.weread-wall-pill-option.is-active');
			const r = active.getBoundingClientRect(), box = document.querySelector('.weread-wall-pill').getBoundingClientRect();
			resolve({ active: active.dataset.template, under: Math.abs(thumb.left - r.left) < 1.5 && Math.abs(thumb.width - r.width) < 1.5,
				icons: [...document.querySelectorAll('.weread-wall-pill-option')].map((b) => b.querySelector('.weread-wall-pill-icon svg')?.dataset.icon),
				labels: [...document.querySelectorAll('.weread-wall-pill-option')].map((b) => b.textContent.trim()),
				fits: [...document.querySelectorAll('.weread-wall-pill-option')].every((b) => b.scrollWidth <= b.clientWidth + 1) && box.right <= document.getElementById('host').getBoundingClientRect().right + 1 });
		}, 300))`);
		const before = await pill();
		assert.deepEqual(before.icons, ['calendar', 'trophy']);
		assert.deepEqual(before.labels, ['书架墙', '年度十本']);
		assert.equal(before.active, 'calendar');
		assert.equal(before.under, true, 'thumb sits under the selected option');
		assert.equal(before.fits, true, 'pill options fit');
		await browser.evaluate(`document.querySelector('[data-template="top10"]').click()`);
		const after = await pill();
		assert.deepEqual([after.active, after.under], ['top10', true], 'thumb slides to 年度十本');
		await browser.evaluate(`document.querySelector('[data-template="calendar"]').click()`);
		for (const template of ['calendar', 'top10']) {
			await browser.evaluate(`document.querySelector('[data-template="${template}"]').click()`);
			const g = await browser.evaluate(geometry);
			assert(g.covers > 0, `${template} renders covers`);
			assert(g.overflow <= 1, `${template} has no horizontal overflow (${g.overflow})`);
			assert.equal(g.tiny, 0, `${template} covers stay readable`);
			assert.equal(g.outside, 0, `${template} covers stay inside the pane`);
			assert.equal(g.poster, 0, 'no poster markup');
			assert.equal(g.fringe, 0, `${template} image covers have no background fringe`);
			assert.equal(g.logo, 0, 'no 读 logo');
			if (template === 'top10') assert.equal(g.covers, 10);
			if (template === 'top10')
				assert.equal(await browser.evaluate(`document.querySelector('.weread-wall-top10-byline')?.textContent`), '小读者', 'top10 shows the signature under its title');
			if (shots) await browser.screenshot(path.join(shots, `wall-${template}-${width}.png`));
		}
		await browser.evaluate(`document.querySelector('[data-template="calendar"]').click()`);
		assert.equal(await browser.evaluate(`document.querySelectorAll('[data-orientation]').length`), 0, 'no orientation toggle');
		const sectionLabels = () => browser.evaluate(`[...document.querySelectorAll('.weread-wall-month')].map((m) => m.dataset.section)`);
		assert.equal((await sectionLabels())[0], '1月', 'default order starts with January');
		const orderBtn = () => browser.evaluate(`(() => { const b = document.querySelector('.weread-wall-order'); const r = b.getBoundingClientRect(), f = document.querySelector('.weread-wall-refresh').getBoundingClientRect();
			return { order: b.dataset.order, label: b.getAttribute('aria-label'), icon: b.querySelector('svg')?.dataset.icon, besideRefresh: b.nextElementSibling?.classList.contains('weread-wall-refresh') && Math.abs(r.top - f.top) < 2 && r.right <= f.left + 1, hidden: b.hidden }; })()`);
		const asc = await orderBtn();
		assert.equal(asc.order, 'asc');
		assert.equal(asc.icon, 'arrow-up-narrow-wide');
		assert.match(asc.label, /正序.*点击切换为倒序/);
		assert.equal(asc.besideRefresh, true, 'order icon sits right before the refresh icon');
		assert.equal(await browser.evaluate(`document.querySelectorAll('[data-order="desc"], .weread-wall-seg [data-order]').length`), 0, 'no 正序/倒序 text buttons');
		await browser.evaluate(`document.querySelector('.weread-wall-order').click()`);
		assert.deepEqual([(await orderBtn()).order, (await orderBtn()).icon], ['desc', 'arrow-down-wide-narrow']);
		const desc = await sectionLabels();
		assert.deepEqual([desc[0], desc.at(-1)], ['12月', '1月'], '倒序 starts with December');
		assert.match(await browser.evaluate(`document.querySelector('.weread-wall-cal-foot').textContent`), /按读完时间倒序/);
		await browser.evaluate(`document.querySelector('[data-template="top10"]').click()`);
		assert.equal((await orderBtn()).hidden, true, 'order toggle only shows for the calendar');
		await browser.evaluate(`document.querySelector('[data-template="calendar"]').click()`);
		assert.equal((await sectionLabels())[0], '12月', 'order survives template switches');
		await browser.evaluate(`document.querySelector('.weread-wall-order').click()`);
		assert.equal((await orderBtn()).order, 'asc');
		const calendar = await browser.evaluate(`(() => {
			const months = [...document.querySelectorAll('.weread-wall-cal-grid .weread-wall-month')];
			return { months: months.length, columns: new Set(months.map((m) => Math.round(m.getBoundingClientRect().left))).size };
		})()`);
		assert.equal(calendar.months, 12);
		const head = await browser.evaluate(`(() => { const nums = [...document.querySelectorAll('.weread-wall-cal-count .weread-wall-cal-num')];
			return { nums: nums.map((n) => n.textContent), sizes: nums.map((n) => getComputedStyle(n).fontSize), text: document.querySelector('.weread-wall-cal-count').textContent }; })()`);
		assert.equal(head.nums.length, 2, 'book count and hours are both large figures');
		assert.equal(head.sizes[0], head.sizes[1], 'hours use the same size as the count');
		assert.match(head.text, /^\d+本读完·\d+小时$/);
		assert.equal(calendar.columns, width > 700 ? 3 : 1, 'month cards form a 3-column grid, 1 column when narrow');
		const fit = await browser.evaluate(`new Promise((resolve) => setTimeout(() => {
			const imgs = [...document.querySelectorAll('.weread-wall-month-covers .weread-wall-cover img')];
			resolve(imgs.map((img) => { const slot = img.parentElement.getBoundingClientRect(), r = img.getBoundingClientRect();
				return { fills: Math.abs(r.height - slot.height) < 1.5 || Math.abs(r.width - slot.width) < 1.5,
					ratio: Math.abs(r.height / r.width - img.naturalHeight / img.naturalWidth) < 0.03,
					onShelf: Math.abs(r.bottom - slot.bottom) < 1.5 }; }));
		}, 100))`);
		assert(fit.length > 0, 'fixture has image covers on shelves');
		assert(fit.every((f) => f.fills && f.ratio && f.onShelf), `shelf images fill the slot, keep their ratio and stand on the board: ${JSON.stringify(fit)}`);
		// One board per row; books stand on its top face, set back from the front edge.
		const shelf = await browser.evaluate(`(() => {
			const style = getComputedStyle(document.querySelector('.weread-wall-calendar'));
			const n = (name) => parseFloat(style.getPropertyValue(name));
			const coverH = n('--shelf-cover-h'), plank = n('--shelf-plank'), depth = n('--shelf-depth'), setback = n('--shelf-setback');
			let off = 0, boards = 0, rows = 0, trapezoid = true, wider = true;
			for (const strip of document.querySelectorAll('.weread-wall-month-covers')) {
				const covers = [...strip.querySelectorAll('.weread-wall-cover')];
				const bottoms = [...new Set(covers.map((c) => Math.round(c.getBoundingClientRect().bottom)))];
				const stripRows = Math.max(1, bottoms.length);
				const list = [...strip.querySelectorAll('.weread-wall-board')];
				rows += stripRows; boards += list.length;
				for (const board of list) {
					const front = board.getBoundingClientRect().top + depth;
					if (covers.length && !bottoms.some((bottom) => Math.abs(front - setback - bottom) < 1.5)) off++;
					if (!getComputedStyle(board, '::before').clipPath.startsWith('polygon')) trapezoid = false;
					if (covers.length && board.getBoundingClientRect().left > covers[0].getBoundingClientRect().left - 8) wider = false;
				}
				const h = strip.getBoundingClientRect().height;
				if (Math.abs(h - stripRows * (coverH + plank)) > 1.5) off++;
			}
			return { off, boards, rows, trapezoid, wider, plank, setback, depth };
		})()`);
		assert.equal(shelf.boards, shelf.rows, `one board per row (${shelf.boards} boards / ${shelf.rows} rows)`);
		assert.equal(shelf.off, 0, 'books stand on the top face, set back from the front edge, and strips end on whole rows');
		assert.equal(shelf.trapezoid, true, 'board top faces are perspective trapezoids');
		assert.equal(shelf.wider, true, 'boards extend beyond the books');
		assert.deepEqual([shelf.plank, shelf.setback, shelf.depth], [34, 8, 14], 'panel uses the shared board geometry');
		assert.equal(await browser.evaluate(`document.querySelectorAll('[data-scope]').length`), 0, 'no 读完/读过 toggle');
		await browser.evaluate(`document.querySelector('[data-template="calendar"]').click()`);
		assert.equal(await browser.evaluate(`document.querySelectorAll('.weread-wall-cover').length`), Number(state.finished));
		await browser.evaluate(`document.querySelector('.weread-wall-cover').click()`);
		assert.equal((await browser.evaluate('wallOpened')).length, 1, 'cover opens in-library book detail');
		await browser.evaluate(`(() => { const s = document.querySelector('.weread-wall-year'); s.value = '2024'; s.dispatchEvent(new Event('change')); })()`);
		const empty = await browser.evaluate(`document.querySelector('.weread-wall-empty')?.textContent ?? ''`);
		assert.match(empty, /2024 年还没有读完的书/);
		assert.equal(await browser.evaluate(`document.querySelector('.weread-wall-export').disabled`), true);
		await browser.evaluate('panel.onClose()');
		assert.equal(await browser.evaluate(`document.getElementById('host').children.length`), 0);
	});
}

test('all years: selector, year shelves and top10 cover every finished book', { skip: !chromeAvailable, timeout: 60000 }, async (t) => {
	const browser = await setup(t, 1100);
	const shots = process.env.READING_WALL_SCREENSHOTS;
	const finished2026 = TITLES.filter((_, i) => i % 7 !== 3).length;
	const options = await browser.evaluate(`[...document.querySelectorAll('.weread-wall-year option')].map((o) => o.value)`);
	assert.deepEqual(options, ['all', '2026', '2025', '2024', '2022'], '全部年份 comes first, then years newest first');
	await browser.evaluate(`(() => { const s = document.querySelector('.weread-wall-year'); s.value = 'all'; s.dispatchEvent(new Event('change')); })()`);
	await browser.evaluate(`new Promise((resolve) => { const tick = () => document.querySelector('.weread-wall-status').hidden ? resolve() : setTimeout(tick, 20); tick(); })`);
	const calendar = await browser.evaluate(`(() => ({
		year: document.querySelector('.weread-wall-cal-year').textContent,
		sub: document.querySelector('.weread-wall-cal-sub').textContent,
		count: document.querySelector('.weread-wall-cal-num').textContent,
		sections: [...document.querySelectorAll('.weread-wall-month')].map((m) => [m.dataset.section, m.querySelectorAll('.weread-wall-cover').length]),
		lefts: new Set([...document.querySelectorAll('.weread-wall-month')].map((m) => Math.round(m.getBoundingClientRect().left))).size
	}))()`);
	assert.equal(calendar.year, '2022–2026');
	assert.equal(calendar.sub, '历年书架墙');
	assert.equal(Number(calendar.count), finished2026 + 3);
	assert.deepEqual(calendar.sections, [['2022年', 1], ['2023年', 0], ['2024年', 0], ['2025年', 2], ['2026年', finished2026]], 'one shelf per year, gap years kept');
	assert.equal(calendar.lefts, 1, 'year shelves are full width');
	const g = await browser.evaluate(geometry);
	assert(g.overflow <= 1 && g.tiny === 0 && g.outside === 0, JSON.stringify(g));
	if (process.env.READING_WALL_SCREENSHOTS) await browser.screenshot(path.join(process.env.READING_WALL_SCREENSHOTS, 'wall-calendar-all.png'));
	await browser.evaluate(`document.querySelector('[data-template="top10"]').click()`);
	const top = await browser.evaluate(`({ title: document.querySelector('.weread-wall-top10 h2').textContent,
		meta: document.querySelector('.weread-wall-top10-first p').textContent })`);
	assert.equal(top.title, '我的历年十本');
	assert.match(top.meta, /\d{4}年\d+月\d+日读完/, 'all-years labels include the year');
	const exported = await browser.evaluate(`(async () => {
		const source = (await wallService.getCollection('bookshelf')).books.map((b) => ({ ...b, progress: wallService.getProgress(b.bookId) }));
		const books = WallFixture.wall.readingWallBooks(source, 'all');
		const out = {};
		for (const template of ['calendar', 'top10']) {
			const canvas = WallFixture.renderReadingWallCanvas({ template, year: 'all', books, summary: WallFixture.wall.readingWallSummary(books), signature: '小读者' });
			out[template] = { w: canvas.width, h: canvas.height, url: ${shots ? 'canvas.toDataURL()' : "''"} };
		}
		return out;
	})()`);
	const fragments = await browser.evaluate(`(async () => {
		const source = (await wallService.getCollection('bookshelf')).books.map((b) => ({ ...b, progress: wallService.getProgress(b.bookId) }));
		const books = WallFixture.wall.readingWallBooks(source, 'all');
		const proto = CanvasRenderingContext2D.prototype, original = proto.fillText, texts = [];
		proto.fillText = function (value, ...rest) { texts.push(String(value)); return original.call(this, value, ...rest); };
		try { WallFixture.renderReadingWallCanvas({ template: 'top10', year: 'all', books, summary: WallFixture.wall.readingWallSummary(books) }); }
		finally { proto.fillText = original; }
		return texts.filter((t) => /\\d$/.test(t) || /^\\d{1,3}年/.test(t)).filter((t) => !/^\\d+$/.test(t) && !/^\\d+(\\.\\d)?h$/.test(t) && !/\\d{4}$/.test(t));
	})()`);
	assert.deepEqual(fragments, [], 'wrapped meta lines never split a number');
	for (const [template, size] of Object.entries(exported)) {
		assert(size.h > 600 && size.h < 16000, `${template} all-years export height ${size.h}`);
		if (process.env.READING_WALL_SCREENSHOTS) {
			const { writeFile } = await import('node:fs/promises');
			await writeFile(path.join(process.env.READING_WALL_SCREENSHOTS, `export-${template}-all.png`), Buffer.from(size.url.split(',')[1], 'base64'));
		}
	}
});

test('export keeps the panel layout: same columns and proportions at any pane width', { skip: !chromeAvailable, timeout: 90000 }, async (t) => {
	for (const width of [700, 1100, 1600]) {
		const browser = await setup(t, width);
		const out = await browser.evaluate(`(async () => {
			const source = (await wallService.getCollection('bookshelf')).books.map((b) => ({ ...b, progress: wallService.getProgress(b.bookId) }));
			const books = WallFixture.wall.readingWallBooks(source, 2026);
			const res = {};
			for (const template of ['calendar', 'top10']) {
				document.querySelector('[data-template="' + template + '"]').click();
				const el = document.querySelector(template === 'calendar' ? '.weread-wall-calendar' : '.weread-wall-top10');
				const r = el.getBoundingClientRect();
				const layout = panel.measureLayout();
				const c = WallFixture.renderReadingWallCanvas({ template, year: 2026, books, summary: WallFixture.wall.readingWallSummary(books), layout });
				// The calendar PNG adds a 24px page margin and a 44px footer around the card.
				const panelRatio = template === 'calendar' ? (r.height + 24 + 44) / (r.width + 48) : r.height / r.width;
				res[template] = { panelRatio, pngRatio: c.height / c.width, columns: layout.columns, width: c.width };
			}
			return res;
		})()`);
		for (const [template, m] of Object.entries(out)) {
			const drift = Math.abs(m.pngRatio - m.panelRatio) / m.panelRatio;
			assert(drift < 0.08, `${template} at ${width}px: panel ${m.panelRatio.toFixed(3)} vs PNG ${m.pngRatio.toFixed(3)}`);
			assert(m.width >= 1080, `${template} at ${width}px exports at least 1080px wide`);
		}
		assert.equal(out.calendar.columns, width > 800 ? 3 : 2, `calendar columns follow the pane at ${width}px`);
	}
});

test('the wall is served from cache until refresh or expiry; a rejected key shows a clear warning', { skip: !chromeAvailable, timeout: 60000 }, async (t) => {
	const browser = await setup(t, 1100);
	const result = await browser.evaluate(`(async () => {
		const files = new Map();
		const adapter = { async exists(p) { return files.has(p); }, async read(p) { return files.get(p); }, async write(p, d) { files.set(p, d); }, async mkdir() {} };
		let now = Date.now();
		const TTL = 24 * 3600 * 1000;
		const covers = () => document.querySelectorAll('.weread-wall-cover').length;
		const settle = () => new Promise((r) => { const tick = () => document.querySelector('.weread-wall-status').hidden || document.querySelector('.weread-wall-status').classList.contains('is-warning') ? r() : setTimeout(tick, 20); tick(); });
		const host = document.getElementById('host');
		await panel.onClose();
		const base = await wallService.getCollection('bookshelf');
		// A book marked finished on the shelf but with no finish time yet: re-checked after expiry.
		base.books.push({ bookId: 'u1', title: '未完', author: '某', isArticle: false, remoteExists: true, finished: true, lastReadTime: new Date(2026, 10, 1).getTime() / 1000, progress: { state: 'idle' } });
		// A service as after reloading Obsidian: empty memory, counts every network call.
		const freshService = (fail) => ({ collections: 0, requested: [], cache: new Map(),
			async getCollection() { this.collections++; return { ...base, books: base.books.map((b) => ({ ...b, progress: { state: 'idle' } })) }; },
			getProgress(id, fallback) { return this.cache.get(id) ?? fallback ?? { state: 'idle' }; },
			seedProgress(id, p) { if (this.cache.get(id)?.state !== 'loaded') this.cache.set(id, p); },
			clearProgressCache(id) { this.cache.delete(id); },
			async loadProgressForBooks(ids, onUpdate) { this.requested.push(...ids);
				if (fail) { for (const id of ids) onUpdate(id, { state: 'error', error: 'x' }); throw new WallFixture.WereadAccessError('微信读书拒绝了当前 API Key（可能已失效或被停用），请在设置中重新获取 API Key 后重试。', 403); }
				const known = ids.filter((id) => id !== 'u1');
				if (ids.includes('u1')) { const p = { state: 'loaded', finishedDate: 0, readingTime: 60 }; this.cache.set('u1', p); onUpdate('u1', p); }
				return wallService.loadProgressForBooks.call({ }, known, (id, p) => { this.cache.set(id, p); onUpdate(id, p); }); } });
		const open = async (service) => { const p = new WallFixture.WereadReadingWallPanel(host, {}, service, async () => {}, new WallFixture.ReadingWallProgressCache(adapter, 'plugins/weread', () => now)); await p.onOpen(); await settle(); await new Promise((r) => setTimeout(r, 50)); return p; };
		const s1 = freshService(false); const p1 = await open(s1);
		const first = { collections: s1.collections, requested: s1.requested.length, covers: covers() }; await p1.onClose();
		now += TTL - 60000;
		const s2 = freshService(true); const p2 = await open(s2);
		const cached = { collections: s2.collections, requested: s2.requested.length, covers: covers(),
			title: document.querySelector('.weread-wall-refresh').getAttribute('title') };
		await p2.onClose();
		now += 120000;
		const s3 = freshService(true); const p3 = await open(s3);
		const finishedIds = new Set(base.books.filter((b) => b.finished !== false).map((b) => b.bookId));
		const expired = { collections: s3.collections, requested: s3.requested, covers: covers(),
			warning: document.querySelector('.weread-wall-status').classList.contains('is-warning') ? document.querySelector('.weread-wall-status').textContent : '' };
		// Manual refresh always goes to the network.
		const s4 = freshService(false); const p4 = await open(s4);
		const beforeRefresh = s4.collections + s4.requested.length;
		document.querySelector('.weread-wall-refresh').click(); await new Promise((r) => setTimeout(r, 30)); await settle();
		const refreshed = { calls: s4.collections + s4.requested.length - beforeRefresh, collections: s4.collections };
		await p3.onClose(); await p4.onClose();
		return { first, cached, expired, refreshed };
	})()`);
	assert(result.first.collections === 1 && result.first.requested > 0, 'first open fetches the shelf and progress');
	assert.deepEqual([result.cached.collections, result.cached.requested], [0, 0], 'within the TTL nothing is requested');
	assert.equal(result.cached.covers, result.first.covers, 'cached wall shows the same books');
	assert.match(result.cached.title, /数据更新于 .+24 小时内沿用缓存/);
	assert.equal(result.expired.collections, 1, 'after the TTL the shelf is fetched again');
	assert.equal(result.expired.covers, result.first.covers, 'finished books still render from cache after expiry');
	assert.deepEqual(result.expired.requested, ['u1'], 'after expiry only books without a finish time are re-checked');
	assert.match(result.expired.warning, /拒绝了当前 API Key.*已显示目前读取到的书/);
	assert(result.refreshed.calls > 1 && result.refreshed.collections >= 1, 'manual refresh hits the network');
});

test('blacklisted books disappear from the wall, its counts and the export', { skip: !chromeAvailable, timeout: 60000 }, async (t) => {
	const browser = await setup(t, 1100);
	const state = () => browser.evaluate(`({ ids: [...document.querySelectorAll('.weread-wall-cover')].map((c) => c.getAttribute('aria-label')),
		count: Number(document.querySelector('.weread-wall-cal-num')?.textContent ?? 0) })`);
	const before = await state();
	const hidden = ['b0', 'b1'];
	const titles = await browser.evaluate(`${JSON.stringify(hidden)}.map((id) => panel.books.find((b) => b.bookId === id).title)`);
	await browser.evaluate(`(() => { window.wallSettings = { ...window.wallSettings, syncMode: 'blacklist', notesBlacklist: '${hidden.join(',')}' };
		document.querySelector('[data-template="top10"]').click(); document.querySelector('[data-template="calendar"]').click(); })()`);
	const after = await state();
	assert.equal(after.count, before.count - 2, 'count drops by the blacklisted books');
	for (const title of titles) assert(!after.ids.some((label) => label.startsWith(title + ' ·')), `${title} is hidden`);
	const exported = await browser.evaluate(`(() => { const { books } = panel.current(); return books.map((b) => b.bookId); })()`);
	assert(!exported.some((id) => hidden.includes(id)), 'export input excludes blacklisted books');
	await browser.evaluate(`(() => { window.wallSettings = { ...window.wallSettings, syncMode: 'whitelist' };
		document.querySelector('[data-template="top10"]').click(); document.querySelector('[data-template="calendar"]').click(); })()`);
	assert.equal((await state()).count, before.count, 'whitelist mode shows every book again');
});

test('calendar export follows the chosen time order', { skip: !chromeAvailable, timeout: 60000 }, async (t) => {
	const browser = await setup(t, 1100);
	const firstLabels = await browser.evaluate(`(async () => {
		const source = (await wallService.getCollection('bookshelf')).books.map((b) => ({ ...b, progress: wallService.getProgress(b.bookId) }));
		const books = WallFixture.wall.readingWallBooks(source, 2026);
		const proto = CanvasRenderingContext2D.prototype, original = proto.fillText;
		const out = {};
		for (const order of ['asc', 'desc']) {
			const texts = [];
			proto.fillText = function (value, ...rest) { texts.push(String(value)); return original.call(this, value, ...rest); };
			try { WallFixture.renderReadingWallCanvas({ template: 'calendar', year: 2026, order, books, summary: WallFixture.wall.readingWallSummary(books) }); }
			finally { proto.fillText = original; }
			out[order] = { first: texts.find((x) => /^\\d+月$/.test(x)), foot: texts.find((x) => x.startsWith('按读完时间')), head: texts.slice(2, 7) };
		}
		return out;
	})()`);
	// Drawn right to left: 小时, hours, ·, 本读完, count — each figure is its own large run.
	const [unitH, hours, dot, unitB, count] = firstLabels.asc.head;
	assert.deepEqual([unitH, dot, unitB], ['小时', '·', '本读完'], `export header: ${JSON.stringify(firstLabels.asc.head)}`);
	assert.match(hours, /^\d+$/);
	assert.match(count, /^\d+$/);
	delete firstLabels.asc.head; delete firstLabels.desc.head;
	assert.deepEqual(firstLabels, { asc: { first: '1月', foot: '按读完时间正序' }, desc: { first: '12月', foot: '按读完时间倒序' } });
});

test('PNG export renders every template with text fallbacks and opens the modal', { skip: !chromeAvailable, timeout: 60000 }, async (t) => {
	const browser = await setup(t, 1100);
	const shots = process.env.READING_WALL_SCREENSHOTS;
	const sizes = await browser.evaluate(`(async () => {
		const result = {};
		for (const template of ['calendar', 'top10']) {
			const books = WallFixture.wall.readingWallBooks((await wallService.getCollection('bookshelf')).books.map((b) => ({ ...b, progress: wallService.getProgress(b.bookId) })), 2026);
			const canvas = WallFixture.renderReadingWallCanvas({ template, year: 2026, books, summary: WallFixture.wall.readingWallSummary(books), signature: '小读者' });
			const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
			let ink = 0; for (let i = 0; i < data.length; i += 4 * 97) if (data[i] !== data[0] || data[i + 1] !== data[1]) ink++;
			result[template] = { width: canvas.width, height: canvas.height, ink, url: ${shots ? 'canvas.toDataURL()' : "''"} };
		}
		return result;
	})()`);
	for (const [template, size] of Object.entries(sizes)) {
		assert(size.width >= 1080, `${template} export is at least 1080px wide (${size.width})`);
		assert(size.height > 800 && size.height < 16000, `${template} height ${size.height}`);
		assert(size.ink > 500, `${template} paints content`);
		if (shots) {
			const { writeFile } = await import('node:fs/promises');
			await writeFile(path.join(shots, `export-${template}.png`), Buffer.from(size.url.split(',')[1], 'base64'));
		}
	}
	await browser.evaluate(`document.querySelector('[data-template="top10"]').click()`);
	await browser.evaluate(`document.querySelector('.weread-wall-export').click()`);
	const modal = await browser.evaluate(`new Promise((resolve) => { const start = Date.now(); const tick = () => {
		const img = document.querySelector('.weread-wall-export-preview img');
		if (img || Date.now() - start > 8000) resolve({ img: !!img, status: document.querySelector('.weread-wall-export-status').textContent,
			disabled: [...document.querySelectorAll('.weread-wall-export-actions button')].map((b) => b.disabled) });
		else setTimeout(tick, 50); }; tick(); })`);
	assert.equal(modal.img, true);
	assert.match(modal.status, /\d{4} × \d+ · PNG/);
	assert.deepEqual(modal.disabled, [false, false, false]);
	await browser.evaluate('wallModal.close()');
	assert.equal(await browser.evaluate(`!!document.querySelector('.weread-wall-export-preview')`), false);
});

test('云白 top10 uses the gold accent everywhere and gold rank triangles', { skip: !chromeAvailable, timeout: 60000 }, async (t) => {
	const browser = await setup(t, 1100);
	await browser.evaluate(`(() => { window.wallSettings = { ...window.wallSettings, readingWallShare: { background: 'light' } }; document.querySelector('[data-template="top10"]').click(); })()`);
	const colors = await browser.evaluate(`(() => {
		const sheet = document.querySelector('.weread-wall-top10');
		const css = (sel, prop) => getComputedStyle(sheet.querySelector(sel))[prop];
		return { gold: getComputedStyle(sheet).getPropertyValue('--wall-gold').trim(), kicker: css('.weread-wall-top10-kicker', 'color'),
			laurel: css('.weread-wall-laurel', 'fill'), small: css('.weread-wall-top10-item .weread-wall-top10-rank', 'backgroundImage'),
			hero: css('.is-hero .weread-wall-top10-rank', 'backgroundImage'), title: css('h2', 'backgroundImage') };
	})()`);
	const gold = 'rgb(176, 138, 66)';
	assert.equal(colors.gold, '#b08a42');
	assert.equal(colors.kicker, gold);
	assert.equal(colors.laurel, gold);
	assert(colors.small.includes(gold) && colors.hero.includes(gold), 'both rank triangles use the gold accent');
	assert(colors.title.includes('gradient'), 'title keeps the gold gradient');
	const pixels = await browser.evaluate(`(async () => {
		const source = (await wallService.getCollection('bookshelf')).books.map((b) => ({ ...b, progress: wallService.getProgress(b.bookId) }));
		const books = WallFixture.wall.readingWallBooks(source, 2026);
		const layout = panel.measureLayout();
		const canvas = WallFixture.renderReadingWallCanvas({ template: 'top10', year: 2026, books, summary: WallFixture.wall.readingWallSummary(books), layout, options: { ...WallFixture.wall.DEFAULT_READING_WALL_SHARE, background: 'light' } });
		const ctx = canvas.getContext('2d'), k = canvas.width / layout.width;
		const at = (x, y) => [...ctx.getImageData(Math.round(x * k), Math.round(y * k), 1, 1).data].slice(0, 3);
		let blue = 0; const d = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
		for (let i = 0; i < d.length; i += 4 * 53) if (d[i + 2] > 180 && d[i] < 90 && d[i + 1] > 80 && d[i + 1] < 140) blue++;
		// Canvas top10 geometry (wide): padX 48 + hero 210 + gap 48; body starts at 28 + 8 + 92 + 44.
		return { triangle: at(306 + 4, 172 + 18), blue, url: canvas.toDataURL() };
	})()`);
	assert.deepEqual(pixels.triangle, [176, 138, 66], 'exported small triangle is gold');
	if (process.env.READING_WALL_SCREENSHOTS) { const { writeFile } = await import('node:fs/promises'); await writeFile(path.join(process.env.READING_WALL_SCREENSHOTS, 'export-top10-light.png'), Buffer.from(pixels.url.split(',')[1], 'base64')); }
	assert.equal(pixels.blue, 0, 'no leftover blue accent in the 云白 export');
});

test('share options normalize unknown values to defaults', () => {
	assert.deepEqual(wall.normalizeReadingWallShare(undefined), wall.DEFAULT_READING_WALL_SHARE);
	assert.deepEqual(
		wall.normalizeReadingWallShare({ showReadingTime: false, showBrand: 'no', background: 'neon' }),
		{ showReadingTime: false, showSignature: true, showBrand: true, background: 'forest', customBackground: '#f3f1ec', customText: '#2b2a27' }
	);
	assert.equal(wall.normalizeReadingWallShare({ background: 'mist' }).background, 'forest', 'retired backgrounds fall back to 墨绿');
	assert.equal(wall.normalizeReadingWallShare({ background: 'default' }).background, 'forest', 'the removed 模板默认 falls back to 墨绿');
	assert.deepEqual(wall.READING_WALL_BACKGROUNDS.map((b) => b.name), ['云白', '墨绿', '酒红', '自定义']);
	assert.deepEqual(
		[wall.normalizeReadingWallShare({ customBackground: '#ABCDEF', customText: 'red' }).customBackground, wall.normalizeReadingWallShare({ customText: 'red' }).customText],
		['#abcdef', '#2b2a27']
	);
	assert.equal(wall.normalizeReadingWallShare({ background: 'wine' }).background, 'wine');
});

test('share settings change exported image contents and persist', { skip: !chromeAvailable, timeout: 60000 }, async (t) => {
	const browser = await setup(t, 1100);
	const result = await browser.evaluate(`(async () => {
		const books = WallFixture.wall.readingWallBooks((await wallService.getCollection('bookshelf')).books.map((b) => ({ ...b, progress: wallService.getProgress(b.bookId) })), 2026);
		const summary = WallFixture.wall.readingWallSummary(books);
		const proto = CanvasRenderingContext2D.prototype; const original = proto.fillText;
		const draw = (template, options, signature = '小读者') => {
			const texts = []; proto.fillText = function (value, ...rest) { texts.push(String(value)); return original.call(this, value, ...rest); };
			try {
				const canvas = WallFixture.renderReadingWallCanvas({ template, year: 2026, books, summary, options: { ...WallFixture.wall.DEFAULT_READING_WALL_SHARE, ...options }, signature });
				const pixel = [...canvas.getContext('2d').getImageData(2, 2, 1, 1).data].slice(0, 3);
				return { texts, pixel };
			} finally { proto.fillText = original; }
		};
		const out = {};
		for (const template of ['calendar', 'top10']) {
			const all = draw(template, {});
			const bare = draw(template, { showReadingTime: false, showSignature: false, showBrand: false });
			out[template] = {
				signature: all.texts.includes('小读者'), brand: all.texts.includes('OBSIDIAN WEREAD'),
				hours: all.texts.some((t) => /小时|\\dh$/.test(t)),
				signatureCount: all.texts.filter((t) => t === '小读者').length,
				bareSignature: bare.texts.includes('小读者'), bareBrand: bare.texts.includes('OBSIDIAN WEREAD'),
				bareHours: bare.texts.some((t) => /小时|^\\d+(\\.\\d)?h$|^\\d+分$/.test(t)),
				defaultPixel: all.pixel, paperPixel: draw(template, { background: 'custom', customBackground: '#efe7d8', customText: '#123456' }).pixel
			};
		}
		return out;
	})()`);
	for (const [template, r] of Object.entries(result)) {
		assert.equal(r.signature, true, `${template} shows signature`);
		assert.equal(r.signatureCount, 1, `${template} draws the signature exactly once`);
		assert.equal(r.brand, true, `${template} shows brand`);
		assert.equal(r.hours, true, `${template} shows reading time`);
		assert.equal(r.bareSignature, false, `${template} hides signature`);
		assert.equal(r.bareBrand, false, `${template} hides brand`);
		assert.equal(r.bareHours, false, `${template} hides reading time`);
		assert.deepEqual(r.paperPixel, [0xef, 0xe7, 0xd8], `${template} paints the custom background`);
		assert.notDeepEqual(r.defaultPixel, r.paperPixel, `${template} default background differs`);
	}
	await browser.evaluate(`document.querySelector('.weread-wall-export').click()`);
	const ready = () => browser.evaluate(`new Promise((resolve) => { const start = Date.now(); const tick = () => {
		const img = document.querySelector('.weread-wall-export-preview img');
		const buttons = [...document.querySelectorAll('.weread-wall-export-actions button')];
		if ((img && buttons.every((b) => !b.disabled)) || Date.now() - start > 8000) resolve(img?.src ?? ''); else setTimeout(tick, 30); }; tick(); })`);
	const first = await ready();
	assert(first.startsWith('blob:'));
	// Mirror Obsidian's default modal cap so the override is what makes it large.
	const size = await browser.evaluate(`(() => {
		const style = document.createElement('style'); style.textContent = '.modal{width:var(--dialog-width,600px);max-width:calc(100vw - 32px);max-height:calc(100vh - 32px)}'; document.head.prepend(style);
		const m = document.querySelector('.modal.weread-wall-export-shell').getBoundingClientRect();
		const p = document.querySelector('.weread-wall-export-preview').getBoundingClientRect();
		return { w: m.width / innerWidth, h: m.height / innerHeight, preview: p.height / m.height };
	})()`);
	assert(size.w > 0.9, `modal uses most of the window width (${size.w.toFixed(2)})`);
	assert(size.h > 0.85, `modal uses most of the window height (${size.h.toFixed(2)})`);
	assert(size.preview > 0.7, `preview fills the modal height (${size.preview.toFixed(2)})`);
	await browser.evaluate(`(() => { const box = document.querySelector('[data-option="showReadingTime"]'); box.checked = false; box.dispatchEvent(new Event('change')); })()`);
	const second = await ready();
	assert.notEqual(second, first, 'toggle re-renders the preview');
	assert.equal(await browser.evaluate(`document.querySelector('.weread-wall-share-custom').hidden`), true, 'color pickers hide until 自定义');
	await browser.evaluate(`document.querySelector('[data-background="custom"]').click()`);
	await ready();
	assert.equal(await browser.evaluate(`document.querySelector('.weread-wall-share-custom').hidden`), false);
	const beforeColor = await ready();
	await browser.evaluate(`(() => { const i = document.querySelector('[data-color="customBackground"]'); i.value = '#203040'; i.dispatchEvent(new Event('input')); })()`);
	await browser.evaluate('new Promise((r) => setTimeout(r, 350))');
	assert.notEqual(await ready(), beforeColor, 'custom color re-renders the preview');
	if (process.env.READING_WALL_SCREENSHOTS) await browser.screenshot(path.join(process.env.READING_WALL_SCREENSHOTS, 'export-modal.png'));
	const state = await browser.evaluate(`({ calls: wallShareCalls, selected: document.querySelector('.weread-wall-share-swatch.is-selected')?.dataset.background,
		nameInputs: document.querySelectorAll('.weread-wall-share-settings input[type="text"]').length,
		username: document.querySelector('.weread-wall-share-settings').textContent.includes('小读者'),
		actions: [...document.querySelectorAll('.weread-wall-export-action')].map((b) => {
			const icon = b.querySelector('.weread-wall-export-icon'); const r = icon.getBoundingClientRect();
			return { action: b.dataset.action, text: b.textContent.trim(), icon: r.width > 0 && icon.querySelector('svg')?.dataset.icon === b.dataset.action,
				fits: b.scrollWidth <= b.clientWidth + 1 };
		}) })`);
	assert.deepEqual(state.calls, [{ showReadingTime: false }, { background: 'custom' }, { customBackground: '#203040' }]);
	assert.equal(state.selected, 'custom');
	assert.equal(state.nameInputs, 0, 'share settings no longer show a signature input');
	assert.equal(state.username, false, 'share settings do not display the username');
	assert.deepEqual(state.actions.map((a) => [a.action, a.text]), [['download', '保存图片'], ['copy', '复制图片'], ['folder-down', '保存到笔记库']]);
	assert(state.actions.every((a) => a.icon && a.fits), `every action shows an icon and fits: ${JSON.stringify(state.actions)}`);
	await browser.evaluate(`(() => { const box = document.querySelector('[data-option="showSignature"]'); box.checked = false; box.dispatchEvent(new Event('change')); })()`);
	assert.deepEqual((await browser.evaluate('wallShareCalls')).at(-1), { showSignature: false }, 'signature toggle still works');
	const geometry = await browser.evaluate(`(() => { const m = document.querySelector('.weread-wall-export-modal'); const mr = m.getBoundingClientRect(); const wide = [...m.querySelectorAll('*')].filter((e) => e.getBoundingClientRect().right > mr.right + 1).map((e) => e.className + ':' + Math.round(e.getBoundingClientRect().right) + '/' + Math.round(mr.right)).slice(0, 5); return { overflow: m.scrollWidth - m.clientWidth, wide }; })()`);
	if (geometry.overflow > 1) console.log(JSON.stringify(geometry));
	assert(geometry.overflow <= 1);
	await browser.evaluate('wallModal.close()');
});

test('reading wall source stays read-only', () => {
	const source = readFileSync('src/components/wereadReadingWall.ts', 'utf8');
	assert(!/vault\.(modify|process|delete|rename)|favoritesService|syncNotebooks/.test(source));
	assert(existsSync('src/components/wereadReadingWall.css'));
});
