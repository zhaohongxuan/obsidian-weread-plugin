/// <reference lib="dom.iterable" />
import { Notice } from 'obsidian';
import { QUOTE_SHARE_FONTS, type QuoteShareFont } from '../quoteShareCard';
import {
	listRecentFonts,
	loadRecentFontFile,
	saveRecentFont,
	type RecentFont
} from './quoteShareFontHistory';

interface SystemFont {
	family: string;
	style: string;
	fullName: string;
	postscriptName: string;
}

// Local Font Access exposes names and style, but no fixed-pitch flag. Include common
// monospace families whose names lack an explicit Mono marker (such as Cascadia Code).
const monospaceName =
	/\b(?:mono(?:spaced?)?|code|courier|menlo|monaco|consolas|inconsolata|iosevka|hack|fixed(?:sys)?|terminal|cascadia|caskaydia|lucida console)\b|等[宽寬]/i;
const variantName =
	/\b(?:bold|italic|oblique|semibold|demibold|light|thin|heavy|black|medium|condensed|expanded|small\s*caps|ornaments)\b|粗体|粗體|斜体|斜體/i;

function readingFonts(fonts: SystemFont[]): SystemFont[] {
	const families = new Map<string, { font: SystemFont; rank: number }>();
	for (const font of fonts) {
		const style = (font.style ?? '').trim().toLowerCase();
		const rank = /^(regular|normal|常规|常規|標準|标准|標準體|标准体|標準体)$/.test(style)
			? 0
			: 1;
		if (rank === 1 && !/^(book|roman|plain|standard)?$/.test(style)) continue;
		const names = [font.family, font.fullName, font.postscriptName]
			.join(' ')
			.normalize('NFKC')
			.replace(/([A-Z])([A-Z][a-z])/g, '$1 $2')
			.replace(/([a-z0-9])([A-Z])/g, '$1 $2')
			.replace(/[-_]/g, ' ');
		if (monospaceName.test(names) || variantName.test(names)) continue;
		const key = (font.family || font.fullName).trim().normalize('NFKC').toLowerCase();
		const current = families.get(key);
		if (
			!current ||
			rank < current.rank ||
			(rank === current.rank && font.postscriptName < current.font.postscriptName)
		) {
			families.set(key, { font, rank });
		}
	}
	return Array.from(families.values(), ({ font }) => font).sort((a, b) =>
		a.fullName.localeCompare(b.fullName)
	);
}

type FontWindow = Window & typeof globalThis & { queryLocalFonts?: () => Promise<SystemFont[]> };
let nextFaceId = 0;

/** Each open share owns one active font face, including while the file is decoding. */
export class QuoteShareFontPicker {
	preset: QuoteShareFont = 'song';
	private loading?: Promise<FontFace>;
	private registered?: FontFace;
	private closed = false;
	private readonly initialHistory: Promise<void>;
	private readonly doc: Document;

	constructor(parent: HTMLElement, refresh: () => void) {
		this.doc = parent.ownerDocument;
		const view = this.doc.defaultView as FontWindow;
		const label = parent.createEl('label', { cls: 'weread-quote-share-name' });
		label.createSpan({ text: '正文字体' });
		const select = label.createEl('select');
		let selected = 'song';
		let recent: RecentFont[] = [];
		let installed: SystemFont[] | undefined;
		let listing = false;
		let imported: { id: string; file: File } | undefined;
		const renderOptions = () => {
			select.replaceChildren();
			const values = new Set<string>();
			const option = (parent: HTMLElement, id: string, name: string) => {
				if (values.has(id)) return;
				values.add(id);
				return parent.createEl('option', { text: name, attr: { value: id } });
			};
			if (recent.length) {
				const group = select.createEl('optgroup', { attr: { label: '最近使用' } });
				for (const font of recent)
					option(group, font.id.replace(/^preset:/, ''), font.name);
			}
			for (const font of QUOTE_SHARE_FONTS) option(select, font.id, font.name);
			if (imported) option(select, imported.id, imported.file.name);
			if (installed) {
				const group = select.createEl('optgroup', { attr: { label: '系统字体' } });
				for (const font of installed)
					option(group, `system:${font.postscriptName}`, font.fullName);
			} else if (view?.queryLocalFonts) {
				option(select, 'list-system', '浏览系统字体…').disabled = listing;
			}
			option(select, 'pick-file', '选择字体文件…');
			select.value = selected;
		};
		renderOptions();
		const updateHistory = (entries: RecentFont[]) => {
			if (this.closed) return;
			recent = entries;
			renderOptions();
		};
		let userChose = false;
		const remember = (font: RecentFont, file?: File) => {
			void saveRecentFont(font, file)
				.then(updateHistory)
				.catch(() => {
					if (!this.closed) new Notice('本机未能保存最近字体，本次分享仍可使用');
				});
		};
		const upload = parent.createEl('input', {
			type: 'file',
			attr: { accept: '.ttf,.otf,.woff,.woff2', 'aria-label': '选择字体文件' }
		});
		upload.hidden = true;

		const choose = (restore = false) => {
			if (!restore) userChose = true;
			selected = select.value;
			this.releaseFace();
			const preset = QUOTE_SHARE_FONTS.find((font) => font.id === selected);
			if (preset) {
				this.preset = preset.id;
				if (!restore) remember({ id: `preset:${preset.id}`, name: preset.name });
			} else {
				const entry = { id: selected, name: select.selectedOptions[0].text };
				const file = imported?.id === selected ? imported.file : undefined;
				const source = selected.startsWith('file:')
					? file
						? file.arrayBuffer()
						: loadRecentFontFile(selected).then((blob) => blob.arrayBuffer())
					: Promise.resolve(`local(${JSON.stringify(selected.slice('system:'.length))})`);
				const family = `WereadShareFont${++nextFaceId}`;
				const pending = source.then((bytes) => new view.FontFace(family, bytes).load());
				this.loading = pending;
				void pending.then(
					() => {
						if (!restore && this.loading === pending) remember(entry, file);
					},
					() => {
						/* loadedFamily reports the decode failure in the preview. */
					}
				);
			}
			if (!restore) refresh();
		};
		this.initialHistory = listRecentFonts()
			.then((entries) => {
				if (this.closed) return;
				updateHistory(entries);
				if (!userChose && entries.length) {
					select.value = entries[0].id.replace(/^preset:/, '');
					if (select.selectedIndex >= 0) choose(true);
				}
			})
			.catch(() => {
				/* The picker also works without storage. */
			});
		upload.onchange = () => {
			const picked = upload.files?.[0];
			if (!picked) return;
			selected = `file:${picked.size}:${picked.lastModified}:${picked.name}`;
			imported = { id: selected, file: picked };
			upload.value = '';
			renderOptions();
			choose();
		};
		select.onchange = async () => {
			if (select.value === 'pick-file') {
				select.value = selected;
				upload.click();
			} else if (select.value === 'list-system' && !listing) {
				select.value = selected;
				listing = true;
				renderOptions();
				try {
					const allFonts = await view.queryLocalFonts();
					if (this.closed) return;
					const fonts = readingFonts(allFonts);
					if (!fonts.length) {
						new Notice('未找到适合正文的常规字体，可以选择本机字体文件');
						return;
					}
					installed = fonts;
					new Notice('系统字体已列出，请在「正文字体」中选择');
				} catch {
					if (!this.closed) new Notice('无法读取系统字体列表，可以选择本机字体文件');
				} finally {
					listing = false;
					if (!this.closed) renderOptions();
				}
			} else choose();
		};
	}

	async loadedFamily(): Promise<string | undefined> {
		await this.initialHistory;
		const pending = this.loading;
		if (pending === undefined) return;
		try {
			const face = await pending;
			if (this.closed || this.loading !== pending) return;
			this.doc.fonts.add(face);
			this.registered = face;
			return face.family;
		} catch {
			throw new Error('无法加载所选字体，请重新选择字体或使用其他字体文件。');
		}
	}

	private releaseFace(): void {
		if (this.registered) this.doc.fonts.delete(this.registered);
		this.registered = undefined;
		this.loading = undefined;
	}

	close(): void {
		this.closed = true;
		this.releaseFace();
	}
}
