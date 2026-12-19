/** Agent protocol version verified against the official weread-skills 1.0.7 archive.
 * Both gateway entry points must advance together; do not infer or auto-accept
 * a server version without reviewing its matching capability documentation.
 */
export const WEREAD_SKILL_VERSION = '1.0.7';

export class WereadUpgradeRequiredError extends Error {
	constructor(latestVersion?: string) {
		super(
			`微信读书接口${latestVersion ? `要求 Skill ${latestVersion}` : '要求更新 Skill 版本'}，请更新微信读书插件后重试。`
		);
		this.name = 'WereadUpgradeRequiredError';
	}
}

/**
 * The gateway rejected the credentials or throttled them. Callers should stop issuing
 * further requests in the same batch instead of repeating the failure for every book.
 */
export class WereadAccessError extends Error {
	constructor(
		message: string,
		public readonly status: number
	) {
		super(message);
		this.name = 'WereadAccessError';
	}
}

/** Map an Obsidian requestUrl failure to a user-facing error; other errors pass through. */
export function toWereadAccessError(error: unknown): unknown {
	const status = (error as { status?: unknown } | null)?.status;
	if (status === 401 || status === 403)
		return new WereadAccessError(
			'微信读书拒绝了当前 API Key（可能已失效或被停用），请在设置中重新获取 API Key 后重试。',
			status
		);
	if (status === 429)
		return new WereadAccessError('微信读书请求过于频繁，请稍等几分钟后再试。', status);
	return error;
}

/** Never display raw upstream instructions as actionable plugin UI copy. */
export function assertWereadProtocol(response: unknown): void {
	if (!response || typeof response !== 'object') return;
	const upgrade = (response as { upgrade_info?: unknown }).upgrade_info;
	if (!upgrade) return;
	const version =
		typeof upgrade === 'object'
			? (upgrade as { latest_version?: unknown }).latest_version
			: undefined;
	throw new WereadUpgradeRequiredError(
		typeof version === 'string' && /^\d+\.\d+\.\d+$/.test(version) ? version : undefined
	);
}
