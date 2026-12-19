// Run: node --test tests/shareSettingsGroup.mjs
// The share group must be one heading with every share control under it, in order.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { transformSync } from 'esbuild';

const nodeRequire = createRequire(import.meta.url);
const stores = nodeRequire('svelte/store');

test('分享设置 is its own group with signature, quote template and wall image options', async () => {
	const settings = [];
	const calls = [];
	const settingsStore = stores.writable({
		quoteShareUsername: '小读者',
		quoteShareTemplate: 'night',
		readingWallShare: { showReadingTime: false, showSignature: true, showBrand: true, background: 'wine' }
	});
	settingsStore.actions = {
		setQuoteShareUsername: async (v) => calls.push(['name', v]),
		setQuoteShareTemplate: (v) => calls.push(['template', v]),
		setReadingWallShare: (v) => calls.push(['wall', v])
	};
	class Control {
		options = {};
		addOption(k, l) { this.options[k] = l; return this; }
		setValue(v) { this.value = v; return this; }
		setPlaceholder() { return this; }
		onChange(cb) { this.change = cb; return this; }
	}
	class Setting {
		constructor() { settings.push(this); }
		setName(v) { this.name = v; return this; }
		setDesc(v) { this.description = v; return this; }
		setHeading() { this.heading = true; return this; }
		addDropdown(cb) { this.control = new Control(); cb(this.control); return this; }
		addToggle(cb) { this.control = new Control(); cb(this.control); return this; }
		addText(cb) { this.control = new Control(); cb(this.control); return this; }
	}
	class Empty {}
	const obsidian = { Setting, Platform: { isDesktopApp: true }, Notice: Empty, PluginSettingTab: Empty, Modal: Empty, FuzzySuggestModal: Empty, ExtraButtonComponent: Empty, TextComponent: Empty, TFolder: Empty, TFile: Empty, App: Empty, setIcon() {} };
	const cache = new Map();
	const load = (filename) => {
		filename = path.resolve(filename);
		if (cache.has(filename)) return cache.get(filename);
		const module = { exports: {} };
		cache.set(filename, module.exports);
		const code = transformSync(readFileSync(filename, 'utf8'), { loader: 'ts', format: 'cjs', target: 'es2020' }).code;
		new Function('require', 'module', 'exports', code)((name) => {
			if (name === 'obsidian') return obsidian;
			if (name === 'svelte/store') return stores;
			if (name === './settings') return { settingsStore };
			if (name === './readingWall') return load('src/readingWall.ts');
			if (name.startsWith('.')) return new Proxy({}, { get: () => Empty });
			return {};
		}, module, module.exports);
		cache.set(filename, module.exports);
		return module.exports;
	};
	const { WereadSettingsTab } = load('src/settingTab.ts');
	const tab = Object.create(WereadSettingsTab.prototype);
	tab.containerEl = {};
	tab.shareSettings();
	assert.deepEqual(settings.map((s) => s.name), [
		'分享设置',
		'分享署名',
		'划线卡片默认模板',
		'书墙图片背景',
		'书墙图片显示阅读时长',
		'书墙图片显示署名',
		'书墙图片显示品牌标识'
	]);
	assert.equal(settings[0].heading, true);
	assert.equal(settings.filter((s) => s.heading).length, 1);
	const [, name, template, background, time, signature, brand] = settings;
	assert.equal(name.control.value, '小读者');
	assert.equal(template.control.value, 'night');
	assert.equal(background.control.value, 'wine');
	assert.equal(Object.keys(background.control.options).length, 7);
	assert.deepEqual([time.control.value, signature.control.value, brand.control.value], [false, true, true]);
	await name.control.change('新名字');
	template.control.change('paper');
	background.control.change('mist');
	time.control.change(true);
	brand.control.change(false);
	assert.deepEqual(calls, [
		['name', '新名字'],
		['template', 'paper'],
		['wall', { background: 'mist' }],
		['wall', { showReadingTime: true }],
		['wall', { showBrand: false }]
	]);
	const source = readFileSync('src/settingTab.ts', 'utf8');
	const start = source.indexOf("setName('书架设置')");
	const end = source.indexOf('setHeading()', start + 20);
	assert(start > 0 && end > start);
	assert(!/分享|书墙图片/.test(source.slice(start, end)), 'share controls no longer live under 书架设置');
	assert(source.indexOf('this.bookshelfSettings();') < source.indexOf('this.shareSettings();'));
});
