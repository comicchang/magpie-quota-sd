import { execFile } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import type { HistoryEntry, HistoryLine, QuotaEntry, QuotaWindow } from "./quota";

const execFileAsync = promisify(execFile);

/** Hard minimum poll interval (5 minutes) to keep official `agy usage --json` strictly low-frequency. */
export const AGY_MIN_POLL_MS = 5 * 60_000;
export const AGY_HISTORY_MAX_AGE_MS = 24 * 3600_000;
export const AGY_HISTORY_MAX_POINTS = 144;

const AGY_HISTORY_PATH = path.join(os.homedir(), ".cache", "magpie-quota-sd", "agy-history.json");

type AgyCliResult = { ok: true; stdout: string } | { ok: false; error: string };

export type AgyDeps = {
	hasLiveAgyAgent?: () => Promise<boolean>;
	isMacUnlocked?: () => Promise<boolean>;
	runAgyUsageCli?: () => Promise<AgyCliResult>;
	now?: () => number;
	historyPath?: string | null;
};

export type AgyReadResult = {
	entry?: QuotaEntry;
	history?: HistoryEntry;
	gated?: "no_agent" | "locked";
	at: number;
	error?: string;
};

type AgyBucketRaw = {
	id?: string;
	name?: string;
	window?: string;
	remaining_fraction?: number;
	reset_time?: string;
};

type AgyGroupRaw = {
	name?: string;
	buckets?: AgyBucketRaw[];
};

type AgyUsageRaw = {
	status?: string;
	command?: {
		name?: string;
		data?: {
			groups?: AgyGroupRaw[];
		};
	};
};

type HerdrTerminalRaw = {
	state?: string;
	status?: { app?: string; state?: string } | null;
	foreground?: { name?: string; argv?: string[] } | null;
};

/**
 * Parse official `agy usage --json` output into a Gemini-only QuotaEntry.
 * Strictly ignores "Claude and GPT models" (`3p-*`) per user preference.
 */
export function parseAgyUsageJson(raw: string, nowIso = new Date().toISOString()): QuotaEntry | undefined {
	const trimmed = raw.trim();
	const jsonStart = trimmed.indexOf("{");
	if (jsonStart < 0) return undefined;

	let doc: AgyUsageRaw;
	try {
		doc = JSON.parse(trimmed.slice(jsonStart)) as AgyUsageRaw;
	} catch {
		return undefined;
	}
	if (doc.status && doc.status !== "SUCCESS") return undefined;

	const groups = doc.command?.data?.groups;
	if (!Array.isArray(groups)) return undefined;

	const geminiGroup = groups.find((g) => typeof g?.name === "string" && /gemini/i.test(g.name));
	if (!geminiGroup || !Array.isArray(geminiGroup.buckets)) return undefined;

	const windows: QuotaWindow[] = [];
	for (const bucket of geminiGroup.buckets) {
		const id = String(bucket.id ?? "").toLowerCase();
		const win = String(bucket.window ?? "").toLowerCase();
		// Defensive guard: never include third-party (Claude/GPT) buckets even if group layout changes.
		if (id.startsWith("3p-") || /claude|gpt/i.test(String(bucket.name ?? ""))) continue;

		const frac = typeof bucket.remaining_fraction === "number" ? bucket.remaining_fraction : NaN;
		if (!Number.isFinite(frac)) continue;

		const remaining = Math.max(0, Math.min(100, Math.round(frac * 1000) / 10));
		const used = Math.max(0, Math.min(100, Math.round((100 - remaining) * 10) / 10));
		const resetsAt = typeof bucket.reset_time === "string" && bucket.reset_time ? bucket.reset_time : undefined;

		if (win === "5h" || id.includes("5h")) {
			windows.push({ name: "5h", used, remaining, resetsAt, span: 5 * 3600 });
		} else if (win === "weekly" || win === "7d" || id.includes("weekly")) {
			windows.push({ name: "7d", used, remaining, resetsAt, span: 7 * 86400 });
		}
	}

	if (windows.length === 0) return undefined;
	return {
		provider: "antigravity",
		name: "AGY",
		plan: "Gemini",
		kind: "subscription",
		windows,
		asOf: nowIso,
	};
}

/** True when a Herdr terminal entry represents a live Antigravity (`agy`) agent session. */
export function isHerdrAgyTerminal(term: HerdrTerminalRaw | null | undefined): boolean {
	if (!term || term.state !== "live") return false;
	const app = String(term.status?.app ?? "").toLowerCase();
	if (app === "antigravity" || app === "agy") return true;
	const fgName = String(term.foreground?.name ?? "").toLowerCase();
	if (fgName === "antigravity" || fgName === "agy") return true;
	const argv0 = String(term.foreground?.argv?.[0] ?? "").toLowerCase();
	return argv0.endsWith("/antigravity") || argv0.endsWith("/agy");
}

function defaultHerdrSocketPath(): string {
	if (process.env.HC_SOCKET) return process.env.HC_SOCKET;
	const session = process.env.HC_SESSION || "default";
	const stateHome = process.env.XDG_STATE_HOME || path.join(os.homedir(), ".local", "state");
	return path.join(stateHome, "herdr-core", session, `${session}.sock`);
}

function queryHerdrTerminals(socketPath: string, timeoutMs = 1500): Promise<HerdrTerminalRaw[] | undefined> {
	return new Promise((resolve) => {
		if (!fs.existsSync(socketPath)) {
			resolve(undefined);
			return;
		}
		let settled = false;
		const finish = (val: HerdrTerminalRaw[] | undefined) => {
			if (settled) return;
			settled = true;
			clearTimeout(timer);
			sock.destroy();
			resolve(val);
		};
		const sock = net.createConnection(socketPath);
		const timer = setTimeout(() => finish(undefined), timeoutMs);
		let buf = "";
		sock.on("connect", () => {
			sock.write(`${JSON.stringify({ jsonrpc: "2.0", id: 1, method: "terminal.list", params: {} })}\n`);
		});
		sock.on("data", (chunk) => {
			buf += chunk.toString("utf8");
			const nl = buf.indexOf("\n");
			if (nl < 0) return;
			try {
				const reply = JSON.parse(buf.slice(0, nl)) as { result?: { terminals?: HerdrTerminalRaw[] } };
				finish(reply.result?.terminals ?? []);
			} catch {
				finish(undefined);
			}
		});
		sock.on("error", () => finish(undefined));
		sock.on("end", () => finish(undefined));
	});
}

/**
 * Gate #1: Check if at least one live Antigravity agent exists (via local/multi-host Herdr socket,
 * falling back to local `pgrep -x antigravity` if Herdr is absent). Fail-closed on error.
 */
export async function hasLiveAgyAgent(socketPath = defaultHerdrSocketPath()): Promise<boolean> {
	const terminals = await queryHerdrTerminals(socketPath);
	if (terminals !== undefined) {
		return terminals.some(isHerdrAgyTerminal);
	}
	try {
		await execFileAsync("pgrep", ["-x", "antigravity"], { timeout: 1500 });
		return true;
	} catch {
		return false;
	}
}

const MACOS_UNLOCK_PY = [
	"import ctypes, sys",
	"cg = ctypes.CDLL('/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics')",
	"cf = ctypes.CDLL('/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation')",
	"cg.CGSessionCopyCurrentDictionary.restype = ctypes.c_void_p",
	"cf.CFStringCreateWithCString.argtypes = [ctypes.c_void_p, ctypes.c_char_p, ctypes.c_uint32]",
	"cf.CFStringCreateWithCString.restype = ctypes.c_void_p",
	"cf.CFDictionaryGetValue.argtypes = [ctypes.c_void_p, ctypes.c_void_p]",
	"cf.CFDictionaryGetValue.restype = ctypes.c_void_p",
	"cf.CFBooleanGetValue.argtypes = [ctypes.c_void_p]",
	"cf.CFBooleanGetValue.restype = ctypes.c_bool",
	"cf.CFRelease.argtypes = [ctypes.c_void_p]",
	"key = cf.CFStringCreateWithCString(None, b'CGSSessionScreenIsLocked', 0x08000100)",
	"d = cg.CGSessionCopyCurrentDictionary()",
	"if not d: sys.exit(2)",
	"try:",
	"    v = cf.CFDictionaryGetValue(d, key)",
	"    print('LOCKED' if (v and cf.CFBooleanGetValue(v)) else 'UNLOCKED')",
	"finally:",
	"    cf.CFRelease(d)",
].join("\n");

/**
 * Gate #2: Fail-closed macOS screen-unlock check via CoreGraphics CGSSessionScreenIsLocked.
 * Returns true ONLY when macOS explicitly reports unlocked (non-darwin returns true).
 */
export async function isMacUnlocked(): Promise<boolean> {
	if (process.platform !== "darwin") return true;
	try {
		const { stdout } = await execFileAsync("/usr/bin/python3", ["-c", MACOS_UNLOCK_PY], { timeout: 2500 });
		return stdout.trim() === "UNLOCKED";
	} catch {
		return false;
	}
}

function findAgyBinary(): string | undefined {
	const candidates = [
		process.env.AGY_BIN,
		path.join(os.homedir(), ".local", "bin", "agy"),
		"/opt/homebrew/bin/agy",
		"/usr/local/bin/agy",
		"agy",
	].filter((p): p is string => Boolean(p));
	for (const p of candidates) {
		if (p === "agy" || fs.existsSync(p)) return p;
	}
	return undefined;
}

/** Invoke official `agy usage --json` CLI (read-only, zero third-party OAuth proxy). */
export async function runAgyUsageCli(): Promise<AgyCliResult> {
	const bin = findAgyBinary();
	if (!bin) return { ok: false, error: "AGY NOT FOUND" };
	const extraPath = `${path.join(os.homedir(), ".local", "bin")}:/opt/homebrew/bin:/usr/local/bin`;
	const env = { ...process.env, PATH: `${extraPath}:${process.env.PATH ?? ""}` };
	try {
		const { stdout, stderr } = await execFileAsync(bin, ["usage", "--json"], {
			timeout: 15_000,
			maxBuffer: 512 * 1024,
			env,
		});
		const combined = `${stdout}\n${stderr}`;
		if (/please sign in/i.test(combined)) {
			return { ok: false, error: "SIGN IN AGY" };
		}
		return { ok: true, stdout };
	} catch (e) {
		const err = e as { stdout?: string; stderr?: string; message?: string; code?: string };
		const combined = `${err.stdout ?? ""}\n${err.stderr ?? ""}\n${err.message ?? ""}`;
		if (/please sign in/i.test(combined)) {
			return { ok: false, error: "SIGN IN AGY" };
		}
		if (err.code === "ENOENT") return { ok: false, error: "AGY NOT FOUND" };
		return { ok: false, error: "AGY READ ERR" };
	}
}

function loadHistoryFromDisk(filePath: string | null): HistoryEntry | undefined {
	if (!filePath) return undefined;
	try {
		const raw = fs.readFileSync(filePath, "utf8");
		const parsed = JSON.parse(raw) as HistoryEntry;
		if (parsed && parsed.provider === "antigravity" && Array.isArray(parsed.lines)) {
			return parsed;
		}
	} catch {
		// ignore missing/corrupt cache
	}
	return undefined;
}

function saveHistoryToDisk(filePath: string | null, history: HistoryEntry): void {
	if (!filePath) return;
	try {
		fs.mkdirSync(path.dirname(filePath), { recursive: true });
		fs.writeFileSync(filePath, JSON.stringify(history), "utf8");
	} catch {
		// best-effort persistence
	}
}

function recordHistory(prev: HistoryEntry | undefined, entry: QuotaEntry, nowMs: number, filePath: string | null): HistoryEntry {
	const cutoff = nowMs - AGY_HISTORY_MAX_AGE_MS;
	const nowIso = new Date(nowMs).toISOString();
	const linesMap = new Map<string, HistoryLine>();
	for (const line of prev?.lines ?? []) {
		const kept = (line.points ?? []).filter((pt) => {
			const ts = Date.parse(pt.at);
			return Number.isFinite(ts) && ts >= cutoff;
		});
		linesMap.set(line.name, { name: line.name, points: kept.slice(-AGY_HISTORY_MAX_POINTS) });
	}
	for (const w of entry.windows ?? []) {
		if (w.remaining === undefined && w.used === undefined) continue;
		const existing = linesMap.get(w.name) ?? { name: w.name, points: [] };
		const pts = existing.points ?? [];
		pts.push({ at: nowIso, left: w.remaining, used: w.used });
		existing.points = pts.slice(-AGY_HISTORY_MAX_POINTS);
		linesMap.set(w.name, existing);
	}
	const next: HistoryEntry = { provider: "antigravity", lines: [...linesMap.values()] };
	saveHistoryToDisk(filePath, next);
	return next;
}

type AgyCache = {
	at: number;
	entry?: QuotaEntry;
	history?: HistoryEntry;
	historyLoaded: boolean;
	error?: string;
	pending?: Promise<AgyReadResult>;
};

let cache: AgyCache = { at: 0, historyLoaded: false };

export function _resetAgyCacheForTest(): void {
	cache = { at: 0, historyLoaded: false };
}

/**
 * Low-frequency, strictly gated official `agy usage --json` collector:
 *   1) Hard minimum 5-minute cooldown between CLI calls (unless manual `live: true`)
 *   2) Requires at least one live Antigravity agent (Herdr / local process)
 *   3) Requires macOS screen to be explicitly unlocked (fail-closed)
 *   4) Parses ONLY Gemini Models (5h + 7d); ignores Claude & GPT models completely
 */
export async function readAgyQuota(opts: { live?: boolean; minPollMs?: number; deps?: AgyDeps } = {}): Promise<AgyReadResult> {
	if (cache.pending) return cache.pending;

	const deps = opts.deps ?? {};
	const nowFn = deps.now ?? Date.now;
	const histPath = deps.historyPath === undefined ? AGY_HISTORY_PATH : deps.historyPath;
	if (!cache.historyLoaded) {
		cache.history = loadHistoryFromDisk(histPath);
		cache.historyLoaded = true;
	}

	const now = nowFn();
	const cooldown = Math.max(AGY_MIN_POLL_MS, opts.minPollMs ?? 0);
	if (!opts.live && cache.at > 0 && now - cache.at < cooldown) {
		return { entry: cache.entry, history: cache.history, at: cache.at, error: cache.error };
	}

	const pending = (async (): Promise<AgyReadResult> => {
		const checkAgent = deps.hasLiveAgyAgent ?? hasLiveAgyAgent;
		const checkUnlocked = deps.isMacUnlocked ?? isMacUnlocked;
		const runCli = deps.runAgyUsageCli ?? runAgyUsageCli;

		// Gate 1: Must have a live AGY agent (cheap 1ms Herdr Unix socket check first).
		if (!(await checkAgent())) {
			return { entry: cache.entry, history: cache.history, gated: "no_agent", at: cache.at };
		}

		// Gate 2: Must be explicitly unlocked (fail-closed).
		if (!(await checkUnlocked())) {
			return { entry: cache.entry, history: cache.history, gated: "locked", at: cache.at };
		}

		// Both gates satisfied -> invoke official `agy usage --json`.
		const res = await runCli();
		const ts = nowFn();
		if (!res.ok) {
			cache.at = ts;
			cache.error = res.error;
			const errEntry: QuotaEntry = cache.entry
				? { ...cache.entry, readError: res.error }
				: { provider: "antigravity", name: "AGY", plan: "Gemini", kind: "subscription", error: res.error };
			return { entry: errEntry, history: cache.history, at: ts, error: res.error };
		}

		const parsed = parseAgyUsageJson(res.stdout, new Date(ts).toISOString());
		if (!parsed) {
			cache.at = ts;
			cache.error = "AGY PARSE ERR";
			const errEntry: QuotaEntry = cache.entry
				? { ...cache.entry, readError: "AGY PARSE ERR" }
				: { provider: "antigravity", name: "AGY", plan: "Gemini", kind: "subscription", error: "AGY PARSE ERR" };
			return { entry: errEntry, history: cache.history, at: ts, error: "AGY PARSE ERR" };
		}

		cache.at = ts;
		cache.entry = parsed;
		cache.error = undefined;
		cache.history = recordHistory(cache.history, parsed, ts, histPath);
		return { entry: parsed, history: cache.history, at: ts };
	})();

	cache.pending = pending;
	try {
		return await pending;
	} finally {
		cache.pending = undefined;
	}
}
