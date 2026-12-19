/** Quote sharing owns its snapshot and preview; it never mutates journal or favorites data. */
import { App, Modal, Notice, requestUrl, setIcon } from 'obsidian';
import { get } from 'svelte/store';
import { settingsStore } from '../settings';
import {
	QUOTE_SHARE_HEADING,
	QUOTE_SHARE_TEMPLATES,
	defaultQuoteShareVisibility,
	renderQuoteShareCard,
	resolveQuoteShareTemplate,
	type QuoteShareContent,
	type QuoteShareTemplate,
	type QuoteShareVisibility
} from '../quoteShareCard';
import { QuoteShareFontPicker } from './quoteShareFontPicker';
import './wereadQuoteShare.css';

const visibilityFields: ReadonlyArray<[keyof QuoteShareVisibility, string]> = [
	['header', '页眉'],
	['cover', '封面'],
	['signature', '署名'],
	['bookTitle', '书名'],
	['author', '作者'],
	['chapter', '章节'],
	['date', '日期']
];

export function quoteShareFilename(note: QuoteShareContent, template: QuoteShareTemplate): string {
	const title =
		 
		// eslint-disable-next-line no-control-regex -- sanitize control chars from a title for filesystem safety
		Array.from(note.bookTitle.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '').trim())
			.slice(0, 28)
			.join('') || '书摘';
	return `${QUOTE_SHARE_HEADING}-${title}-${Date.now()}-${template}.png`;
}

export async function loadCover(url?: string): Promise<HTMLImageElement | undefined> {
	if (!url || !/^https?:\/\//i.test(url)) return;
	let timeout: number | undefined;
	let objectUrl: string | undefined;
	try {
		// Native requests avoid cross-origin canvas taint. A failed cover must not block sharing.
		const response = await Promise.race([
			requestUrl({ url, method: 'GET' }),
			new Promise<never>((_, reject) => {
				timeout = window.setTimeout(() => reject(new Error('书封加载超时')), 8000);
			})
		]);
		if (response.status < 200 || response.status >= 300) return;
		const mime = response.headers['content-type']?.split(';')[0] || 'image/jpeg';
		objectUrl = URL.createObjectURL(new Blob([response.arrayBuffer], { type: mime }));
		const image = new Image();
		await new Promise<void>((resolve, reject) => {
			image.onload = () => resolve();
			image.onerror = () => reject(new Error('书封无法读取'));
			image.src = objectUrl!;
		});
		return image;
	} catch {
		return;
	} finally {
		window.clearTimeout(timeout);
		if (objectUrl) URL.revokeObjectURL(objectUrl);
	}
}

export function pngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
	return new Promise((resolve, reject) => {
		canvas.toBlob(
			(blob) => (blob ? resolve(blob) : reject(new Error('无法生成 PNG 图片'))),
			'image/png'
		);
	});
}

export class WereadQuoteShareModal extends Modal {
	private readonly note: QuoteShareContent;
	private template!: QuoteShareTemplate;
	private fonts!: QuoteShareFontPicker;
	private fontScale = 1;
	private sizeTimer?: number;
	private visibilityOverrides: Partial<QuoteShareVisibility> = {};
	private visibilityInputs = new Map<keyof QuoteShareVisibility, HTMLInputElement>();
	private username!: string;
	private cover?: Promise<HTMLImageElement | undefined>;
	private preview!: HTMLElement;
	private status!: HTMLElement;
	private templateButtons: HTMLButtonElement[] = [];
	private exportButtons: HTMLButtonElement[] = [];
	private defaultButton!: HTMLButtonElement;
	private nativeButton!: HTMLButtonElement;
	private canvas?: HTMLCanvasElement;
	private blob?: Blob;
	private previewUrl?: string;
	private generation = 0;
	private closed = true;
	private copying = false;
	private inputTimer?: number;
	private usernameDirty = false;
	private usernameRevision = 0;

	constructor(app: App, note: QuoteShareContent) {
		super(app);
		this.note = { ...note };
	}

	onOpen(): void {
		const settings = get(settingsStore);
		this.template = resolveQuoteShareTemplate(settings.quoteShareTemplate);
		this.username = settings.quoteShareUsername?.trim() || settings.user?.trim() || '';
		this.visibilityOverrides = {};
		this.closed = false;
		this.modalEl.addClass('weread-quote-share-shell');
		this.contentEl.addClass('weread-quote-share-modal');
		this.contentEl.createEl('h2', { text: '分享阅读卡片' });
		const layout = this.contentEl.createDiv({ cls: 'weread-quote-share-layout' });
		this.preview = layout.createDiv({
			cls: 'weread-quote-share-preview',
			attr: { 'aria-label': '分享卡片预览' }
		});
		const controls = layout.createDiv({ cls: 'weread-quote-share-controls' });
		controls.createEl('h3', { text: '选择模板' });
		const templates = controls.createDiv({
			cls: 'weread-quote-share-templates',
			attr: { role: 'group', 'aria-label': '分享卡片模板' }
		});
		for (const template of QUOTE_SHARE_TEMPLATES) {
			const button = templates.createEl('button', {
				cls: 'weread-quote-share-template',
				attr: { type: 'button', 'data-template': template.id }
			});
			button.createSpan({
				cls: `weread-quote-share-swatch is-${template.id}`,
				attr: { 'aria-hidden': 'true' }
			});
			const labels = button.createSpan();
			labels.createEl('strong', { text: template.name });
			labels.createEl('small', { text: template.description });
			button.onclick = () => {
				this.template = template.id;
				void this.refreshPreview();
			};
			this.templateButtons.push(button);
		}
		this.fonts = new QuoteShareFontPicker(controls, () => void this.refreshPreview());
		this.fontScale = 1;
		const sizeLabel = controls.createEl('label', { cls: 'weread-quote-share-font-size' });
		sizeLabel.createSpan({ text: '正文字号' });
		const percent = sizeLabel.createSpan({ text: '100%', attr: { 'aria-hidden': 'true' } });
		const slider = sizeLabel.createEl('input', {
			type: 'range',
			attr: { min: '75', max: '150', step: '5', value: '100', 'aria-valuetext': '100%' }
		});
		slider.oninput = () => {
			this.fontScale = slider.valueAsNumber / 100;
			const label = `${slider.value}%`;
			percent.setText(label);
			slider.setAttribute('aria-valuetext', label);
			this.setBusy();
			window.clearTimeout(this.sizeTimer);
			this.sizeTimer = window.setTimeout(() => {
				void this.refreshPreview();
			}, 80);
		};
		const nameLabel = controls.createEl('label', { cls: 'weread-quote-share-name' });
		nameLabel.createSpan({ text: '分享署名' });
		const name = nameLabel.createEl('input', {
			type: 'text',
			attr: { placeholder: '填写用户名', 'aria-label': '分享署名', maxlength: '80' }
		});
		name.value = this.username;
		name.oninput = () => {
			this.username = name.value;
			this.usernameDirty = true;
			this.usernameRevision += 1;
			window.clearTimeout(this.inputTimer);
			this.setBusy();
			this.inputTimer = window.setTimeout(() => {
				this.inputTimer = undefined;
				void this.persistUsername();
				void this.refreshPreview();
			}, 150);
		};
		name.onchange = () => {
			void this.persistUsername();
		};
		nameLabel.createEl('small', {
			cls: 'weread-quote-share-hint',
			text: '全局分享署名，自动保存；留空使用微信读书用户名'
		});
		const fields = controls.createEl('fieldset', { cls: 'weread-quote-share-fields' });
		fields.createEl('legend', { text: '本次分享显示' });
		for (const [key, label] of visibilityFields) {
			const field = fields.createEl('label');
			const input = field.createEl('input', {
				type: 'checkbox',
				attr: { 'data-visibility': key }
			});
			field.createSpan({ text: label });
			this.visibilityInputs.set(key, input);
			input.onchange = () => {
				this.visibilityOverrides[key] = input.checked;
				void this.refreshPreview();
			};
		}
		this.defaultButton = controls.createEl('button', {
			cls: 'weread-quote-share-default',
			attr: { type: 'button' }
		});
		this.defaultButton.onclick = () => {
			try {
				settingsStore.actions.setQuoteShareTemplate(this.template);
				if (!this.closed) this.updateControls();
			} catch {
				new Notice('默认模板保存失败，请重试');
			}
		};
		this.status = controls.createEl('p', {
			cls: 'weread-quote-share-status',
			attr: { role: 'status' }
		});
		const actions = controls.createDiv({ cls: 'weread-quote-share-export' });
		this.addExportButton(actions, '保存图片', () => this.saveLocal(), 'download', 'mod-cta');
		this.addExportButton(actions, '复制图片', () => void this.copyImage(), 'copy');
		this.nativeButton = this.addExportButton(actions, '系统分享', () => {
			void this.shareNative();
		});
		this.nativeButton.hidden = true;
		controls.createEl('p', {
			cls: 'weread-quote-share-hint',
			text: 'PNG 图片 · 完整保留原文，长内容自动延长'
		});
		void this.refreshPreview();
	}

	private addExportButton(
		parent: HTMLElement,
		text: string,
		action: () => void,
		icon?: string,
		cls = ''
	): HTMLButtonElement {
		const button = parent.createEl('button', { cls, attr: { type: 'button' } });
		if (icon) setIcon(button.createSpan({ attr: { 'aria-hidden': 'true' } }), icon);
		button.createSpan({ text });
		button.onclick = action;
		this.exportButtons.push(button);
		return button;
	}

	private setBusy(): void {
		this.generation += 1;
		this.blob = undefined;
		for (const button of this.exportButtons) button.disabled = true;
		if (this.status) this.status.setText('正在生成分享卡片…');
	}

	private updateControls(): void {
		for (const button of this.templateButtons) {
			const selected = button.dataset.template === this.template;
			button.classList.toggle('is-selected', selected);
			button.setAttribute('aria-pressed', String(selected));
		}
		const isDefault =
			resolveQuoteShareTemplate(get(settingsStore).quoteShareTemplate) === this.template;
		this.defaultButton.setText(isDefault ? '当前默认模板' : '设为默认模板');
		this.defaultButton.disabled = isDefault;
	}

	private async refreshPreview(): Promise<void> {
		if (this.closed) return;
		this.setBusy();
		this.updateControls();
		const generation = this.generation;
		const visibility = {
			...defaultQuoteShareVisibility(this.template),
			...this.visibilityOverrides
		};
		for (const [key, input] of this.visibilityInputs) input.checked = visibility[key];
		try {
			if (visibility.cover) this.cover ??= loadCover(this.note.cover);
			const [cover, fontFamily] = await Promise.all([
				visibility.cover ? this.cover : undefined,
				this.fonts.loadedFamily()
			]);
			if (this.closed || generation !== this.generation) return;
			const canvas = renderQuoteShareCard(this.note, {
				template: this.template,
				font: this.fonts.preset,
				fontScale: this.fontScale,
				fontFamily,
				ownerDocument: this.preview.ownerDocument,
				visibility,
				username: this.username.trim() || get(settingsStore).user?.trim() || '',
				cover
			});
			const blob = await pngBlob(canvas);
			if (this.closed || generation !== this.generation) return;
			const url = URL.createObjectURL(blob);
			const image = this.preview.ownerDocument.createElement('img');
			image.alt = `${QUOTE_SHARE_TEMPLATES.find((entry) => entry.id === this.template).name}分享卡片预览`;
			image.src = url;
			this.preview.replaceChildren(image);
			if (this.previewUrl) URL.revokeObjectURL(this.previewUrl);
			this.previewUrl = url;
			this.canvas = canvas;
			this.blob = blob;
			for (const button of this.exportButtons) button.disabled = this.copying;
			this.nativeButton.hidden = !this.canShare(blob);
			this.status.setText(
				`${canvas.width} × ${canvas.height} · PNG${visibility.cover && this.note.cover && !cover ? ' · 使用文字书封' : ''}`
			);
		} catch (error) {
			if (this.closed || generation !== this.generation) return;
			this.status.setText(error instanceof Error ? error.message : '图片生成失败，请重试');
		}
	}

	private async copyImage(): Promise<void> {
		if (!this.blob || this.closed || this.copying) return;
		if (
			typeof navigator.clipboard?.write !== 'function' ||
			typeof ClipboardItem === 'undefined'
		) {
			new Notice('当前环境不支持复制图片，请使用「保存图片」');
			return;
		}
		const generation = this.generation;
		this.copying = true;
		for (const button of this.exportButtons) button.disabled = true;
		try {
			// Write the prepared PNG in the original click stack, preserving Safari/iOS activation.
			await navigator.clipboard.write([new ClipboardItem({ 'image/png': this.blob })]);
			if (!this.closed && generation === this.generation) new Notice('图片已复制');
		} catch {
			if (!this.closed && generation === this.generation)
				new Notice('图片复制失败，请允许剪贴板访问，或使用「保存图片」');
		} finally {
			this.copying = false;
			if (!this.closed)
				for (const button of this.exportButtons)
					button.disabled = !this.blob;
		}
	}

	private saveLocal(): void {
		if (!this.blob || !this.canvas || this.closed) return;
		try {
			const link = this.contentEl.ownerDocument.createElement('a');
			link.download = quoteShareFilename(this.note, this.template);
			link.href = this.canvas.toDataURL('image/png');
			this.contentEl.ownerDocument.body.append(link);
			link.click();
			link.remove();
		} catch {
			new Notice('图片保存失败，请重试');
		}
	}

	private canShare(blob: Blob): boolean {
		try {
			return (
				typeof navigator.canShare === 'function' &&
				navigator.canShare({ files: [new File([blob], '书摘.png', { type: 'image/png' })] })
			);
		} catch {
			return false;
		}
	}

	private async shareNative(): Promise<void> {
		if (!this.blob || this.closed || !this.canShare(this.blob)) return;
		try {
			// The image is prepared before the click, preserving the native share user gesture.
			await navigator.share({
				files: [
					new File([this.blob], quoteShareFilename(this.note, this.template), {
						type: 'image/png'
					})
				],
				title: this.note.bookTitle
			});
		} catch (error) {
			if (!(error instanceof Error && error.name === 'AbortError'))
				new Notice('系统分享失败，可先保存图片');
		}
	}

	private async persistUsername(): Promise<void> {
		if (!this.usernameDirty) return;
		const revision = this.usernameRevision;
		const value = this.username;
		this.usernameDirty = false;
		try {
			await settingsStore.actions.setQuoteShareUsername(value);
		} catch {
			// An older receipt must never mark a newer edit dirty or rewrite global settings.
			if (
				revision === this.usernameRevision &&
				get(settingsStore).quoteShareUsername === value.trim()
			)
				this.usernameDirty = true;
			new Notice('分享署名保存失败，请重试');
		}
	}

	onClose(): void {
		void this.persistUsername();
		this.closed = true;
		this.fonts.close();
		window.clearTimeout(this.sizeTimer);
		this.generation += 1;
		window.clearTimeout(this.inputTimer);
		if (this.previewUrl) URL.revokeObjectURL(this.previewUrl);
		this.previewUrl = undefined;
		this.blob = undefined;
		this.canvas = undefined;
		this.cover = undefined;
		for (const button of this.exportButtons) button.disabled = true;
		this.exportButtons = [];
		this.templateButtons = [];
		this.visibilityInputs.clear();
		this.contentEl.empty();
	}
}
