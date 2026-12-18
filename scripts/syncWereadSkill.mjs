#!/usr/bin/env node
// Check the official WeRead agent skill (Tencent/WeChatReading) against the version this plugin
// reports, verify that every gateway endpoint the plugin calls is still documented upstream,
// and optionally bump the version.
//
//   node scripts/syncWereadSkill.mjs                 report only
//   node scripts/syncWereadSkill.mjs --apply         bump version when compatible
//   node scripts/syncWereadSkill.mjs --local <dir>   read an already cloned repo instead of git clone
//
// Exit codes: 0 up to date, 10 update available and compatible, 11 update available but a used
// endpoint is missing upstream (never bumped automatically), 1 error.
// With --apply and a compatible update the script rewrites the version and exits 0.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const REPO = 'https://github.com/Tencent/WeChatReading.git';
const ROOT = new URL('..', import.meta.url).pathname;
const PROTOCOL_FILE = join(ROOT, 'src/wereadProtocol.ts');
const VERSIONED_FILES = [PROTOCOL_FILE, join(ROOT, 'docs/weread-agent-api.md')];
const PLUGIN_SOURCES = ['src/api.ts', 'src/api-v2.ts'].map((f) => join(ROOT, f));

// Endpoints the plugin calls that upstream never documented. They already fall back to the
// V1 API on failure (see src/api-router.ts), so they must not block a version bump.
const KNOWN_UNDOCUMENTED = new Set(['/user/info']);

const args = process.argv.slice(2);
const apply = args.includes('--apply');
const localIndex = args.indexOf('--local');
const localDir = localIndex >= 0 ? args[localIndex + 1] : undefined;

function fetchUpstream() {
	if (localDir) return localDir;
	const dir = mkdtempSync(join(tmpdir(), 'weread-skill-'));
	execFileSync('git', ['clone', '--depth', '1', '--quiet', REPO, dir], { stdio: 'inherit' });
	return dir;
}

function currentVersion() {
	const match = /WEREAD_SKILL_VERSION = '(\d+\.\d+\.\d+)'/.exec(
		readFileSync(PROTOCOL_FILE, 'utf8')
	);
	if (!match) throw new Error('WEREAD_SKILL_VERSION not found in src/wereadProtocol.ts');
	return match[1];
}

function pluginEndpoints() {
	const found = new Set();
	for (const file of PLUGIN_SOURCES) {
		const text = readFileSync(file, 'utf8');
		for (const m of text.matchAll(/['"`](\/[a-z]+\/[a-zA-Z/]+)['"`]/g)) found.add(m[1]);
	}
	return [...found].sort();
}

const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function main() {
	const upstream = fetchUpstream();
	const skillDir = join(upstream, 'skills');
	const skillMd = readFileSync(join(skillDir, 'SKILL.md'), 'utf8');
	const latest = /^version:\s*(\d+\.\d+\.\d+)\s*$/m.exec(skillMd)?.[1];
	if (!latest) throw new Error('Cannot read version from upstream skills/SKILL.md');
	const current = currentVersion();

	console.log(`plugin skill version : ${current}`);
	console.log(`upstream skill version: ${latest}`);
	if (current === latest) {
		console.log('Already up to date.');
		return 0;
	}

	const docs = readdirSync(skillDir)
		.filter((f) => f.endsWith('.md'))
		.map((f) => readFileSync(join(skillDir, f), 'utf8'))
		.join('\n');
	const endpoints = pluginEndpoints();
	const undocumented = endpoints.filter(
		(e) => !new RegExp(`${escapeRegExp(e)}(?![A-Za-z0-9_/])`).test(docs)
	);
	const missing = undocumented.filter((e) => !KNOWN_UNDOCUMENTED.has(e));
	const tolerated = undocumented.filter((e) => KNOWN_UNDOCUMENTED.has(e));
	if (tolerated.length) console.log(`undocumented but tolerated: ${tolerated.join(', ')}`);
	console.log(`plugin endpoints checked: ${endpoints.join(', ')}`);
	if (missing.length) {
		console.log(
			`MISSING upstream (review manually, version not bumped): ${missing.join(', ')}`
		);
		return 11;
	}

	if (!apply) {
		console.log('Compatible. Re-run with --apply to bump the version.');
		return 10;
	}
	for (const file of VERSIONED_FILES) {
		if (!existsSync(file)) continue;
		const before = readFileSync(file, 'utf8');
		const after = before.replaceAll(current, latest);
		if (after !== before) writeFileSync(file, after);
	}
	console.log(
		`Bumped ${current} -> ${latest} in src/wereadProtocol.ts and docs/weread-agent-api.md.`
	);
	return 0;
}

try {
	process.exitCode = main();
} catch (error) {
	console.error(error instanceof Error ? error.message : error);
	process.exitCode = 1;
}
