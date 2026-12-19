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
		readingWallShare: { showReadingTime: false, showSignature: true, showBrand: true, background: 'wine', customBackground: '#112233', customText: '#eeddcc' }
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
		addColorPicker(cb) { this.control = new Control(); cb(this.control); return this; }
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
	let redraws = 0;
	tab.display = () => redraws++;
	tab.shareSettings();
	assert.deepEqual(settings.map((s) => s.name), ['分享设置', '分享署名', '划线卡片默认模板', '书墙图片背景'],
		'no reading-time / signature / brand toggles in settings');
	assert.equal(settings[0].heading, true);
	assert.equal(settings.filter((s) => s.heading).length, 1);
	const [, name, template, background] = settings;
	assert.equal(name.control.value, '小读者');
	assert.equal(template.control.value, 'night');
	assert.equal(background.control.value, 'wine');
	assert.deepEqual(Object.values(background.control.options), ['模板默认', '云白', '墨绿', '酒红', '自定义']);
	await name.control.change('新名字');
	template.control.change('paper');
	background.control.change('custom');
	assert.equal(redraws, 1, 'choosing a background redraws to show or hide color pickers');
	settings.length = 0;
	settingsStore.update((v) => ({ ...v, readingWallShare: { ...v.readingWallShare, background: 'custom' } }));
	tab.shareSettings();
	const bg = settings.find((s) => s.name === '自定义背景色');
	const fg = settings.find((s) => s.name === '自定义文字色');
	assert.equal(bg.control.value, '#112233');
	assert.equal(fg.control.value, '#eeddcc');
	bg.control.change('#000000');
	fg.control.change('#ffffff');
	assert.deepEqual(calls, [
		['name', '新名字'],
		['template', 'paper'],
		['wall', { background: 'custom' }],
		['wall', { customBackground: '#000000' }],
		['wall', { customText: '#ffffff' }]
	]);
	const source = readFileSync('src/settingTab.ts', 'utf8');
	const start = source.indexOf("setName('书架设置')");
	const end = source.indexOf('setHeading()', start + 20);
	assert(start > 0 && end > start);
	assert(!/分享|书墙图片/.test(source.slice(start, end)), 'share controls no longer live under 书架设置');
	assert(source.indexOf('this.bookshelfSettings();') < source.indexOf('this.shareSettings();'));
});
