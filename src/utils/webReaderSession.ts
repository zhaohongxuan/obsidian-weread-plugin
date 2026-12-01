/**
 * The reader runs inside its own persistent session. OpenAI-compatible sign-in state
 * lives there, not in the plugin's settings cookie store, so these helpers detect a
 * reader that silently fell back to the WeRead guest mode ("无法打开该书籍").
 */

export const WEREAD_PARTITION = 'persist:weread-plugin-browser';

/** Reads the login cookies WeRead leaves in the reader session, if any. */
export const READER_LOGIN_HOOK_SCRIPT = `(() => {
	try {
		const raw = document.cookie || '';
		if (!raw) return { signedIn: false, reason: '没有微信读书登录 Cookie' };
		const map = {};
		for (const part of raw.split(';')) {
			const index = part.indexOf('=');
			if (index < 0) continue;
			map[part.slice(0, index).trim()] = part.slice(index + 1).trim();
		}
		const hasValue = (name) => typeof map[name] === 'string' && map[name] !== '';
		if (!hasValue('wr_vid')) return { signedIn: false, reason: '阅读器缺少登录标识 wr_vid' };
		if (!hasValue('wr_skey') && !hasValue('wr_name')) {
			return { signedIn: false, reason: '阅读器登录已失效，缺少 wr_skey' };
		}
		return { signedIn: true };
	} catch (error) {
		return { signedIn: false, reason: '无法读取阅读器登录状态' };
	}
})()`;

export type ReaderLoginState = { signedIn: boolean; reason?: string };

/** Parses the hook result defensively; an unknown document state is "not signed in". */
export function parseReaderLoginState(result: unknown): ReaderLoginState {
	if (result && typeof result === 'object' && 'signedIn' in result) {
		const signedIn = Boolean((result as { signedIn?: unknown }).signedIn);
		const reason =
			'reason' in result && typeof (result as { reason?: unknown }).reason === 'string'
				? (result as { reason: string }).reason
				: undefined;
		return { signedIn, reason };
	}
	return { signedIn: false, reason: '无法确认阅读器登录状态' };
}

/** Drops the reader's persisted login/guest data so the next open starts clean. */
export async function resetReaderSession(): Promise<void> {
	// electron.remote is only available in the desktop (Electron) runtime
	const { remote } = window.require('electron') as unknown as {
		remote: {
			session: {
				fromPartition: (partition: string) => { clearStorageData: () => Promise<void> };
			};
		};
	};
	await remote.session.fromPartition(WEREAD_PARTITION).clearStorageData();
}

/** Copies the reader session's login cookies back into the plugin settings. */
export async function readReaderImportableCookies(): Promise<
	Array<{ name: string; value: string }>
> {
	// electron.remote is only available in the desktop (Electron) runtime
	const { remote } = window.require('electron') as unknown as {
		remote: {
			session: {
				fromPartition: (partition: string) => {
					cookies: {
						get: (filter: {
							domain: string;
						}) => Promise<Array<{ name: string; value: string }>>;
					};
				};
			};
		};
	};
	const cookies = remote.session.fromPartition(WEREAD_PARTITION).cookies;
	const all = [
		...(await cookies.get({ domain: '.weread.qq.com' })),
		...(await cookies.get({ domain: 'weread.qq.com' }))
	];
	const unique = new Map<string, { name: string; value: string }>();
	for (const cookie of all) {
		if (!unique.has(cookie.name))
			unique.set(cookie.name, { name: cookie.name, value: cookie.value });
	}
	return Array.from(unique.values());
}
