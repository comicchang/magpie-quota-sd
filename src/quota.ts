export type QuotaWindow = {
	name: string;
	used?: number;
	remaining?: number;
	resetsAt?: string;
	span?: number;
	unlimited?: boolean;
	display?: string;
	amount?: number;
	limit?: number;
	unit?: string;
	text?: boolean;
	balance?: number;
	balanceText?: string;
	aside?: boolean;
};

export type QuotaEntry = {
	provider: string;
	name: string;
	user?: string;
	plan?: string;
	kind: "subscription" | "plan" | "balance";
	windows?: QuotaWindow[];
	balance?: string;
	error?: string;
	asOf?: string;
	readError?: string;
	readAt?: string;
	last?: boolean;
	resets?: { count?: number };
};

export type HistoryPoint = { at: string; left?: number; used?: number };
export type HistoryLine = { name: string; points?: HistoryPoint[] };
export type HistoryEntry = { provider: string; user?: string; lines?: HistoryLine[] };

export type UsageBucket = { label?: string; time?: string; calls?: number; cost?: number };

export type Telemetry = {
	/** Usage curve series (normalized or raw positive numbers, oldest -> newest). */
	curve: number[];
	/** Label for curve mode ("USE%" or "SPEND"). */
	curveKind: "percent" | "spend";
	/** Concise estimated remaining time / reset countdown string. */
	etaText?: string;
	/** Parsed hours remaining if known (for alert coloring). */
	etaHours?: number;
};

export type Gateway = { url: string; key?: string };

export const DEFAULT_GATEWAY = "http://127.0.0.1:3425";

type Cached<T> = { at: number; data?: T; error?: string; pending?: Promise<Cached<T>> };
const quotaCache = new Map<string, Cached<QuotaEntry[]>>();
const historyCache = new Map<string, Cached<HistoryEntry[]>>();
const usageCache = new Map<string, Cached<UsageBucket[]>>();

const baseOf = (url: string) => (url.trim() || DEFAULT_GATEWAY).replace(/\/+$/, "").replace(/\/v1$/, "");

function authHeaders(gw: Gateway): Record<string, string> {
	const headers: Record<string, string> = { accept: "application/json" };
	if (gw.key) headers.authorization = `Bearer ${gw.key}`;
	return headers;
}

/**
 * Reads GET /v1/magpie/quotas. With `live` false it asks for the kept readings (`?kept=1`), which never
 * reaches the vendors; readings younger than `maxAgeMs` are shared between keys on the same gateway.
 */
export async function readQuotas(gw: Gateway, { live = false, maxAgeMs = 0 } = {}): Promise<Cached<QuotaEntry[]>> {
	const base = baseOf(gw.url);
	const id = `${base}\n${gw.key ?? ""}`;
	const hit = quotaCache.get(id);
	if (hit?.pending) return hit.pending;
	if (!live && hit && Date.now() - hit.at < maxAgeMs) return hit;

	const pending = (async (): Promise<Cached<QuotaEntry[]>> => {
		try {
			const res = await fetch(`${base}/v1/magpie/quotas${live ? "" : "?kept=1"}`, {
				headers: authHeaders(gw),
				signal: AbortSignal.timeout(live ? 20_000 : 5_000),
			});
			if (!res.ok) return { at: Date.now(), data: hit?.data, error: `HTTP ${res.status}` };
			const body = (await res.json()) as { data?: QuotaEntry[] };
			return { at: Date.now(), data: body.data ?? [] };
		} catch (e) {
			const err = e as Error;
			const why = err.name === "TimeoutError" ? "timeout" : (err.cause as { code?: string })?.code ?? err.message;
			return { at: Date.now(), data: hit?.data, error: why === "ECONNREFUSED" ? "magpie off" : why };
		}
	})();
	quotaCache.set(id, { ...(hit ?? { at: 0 }), pending });
	const done = await pending;
	quotaCache.set(id, done);
	return done;
}

/** Reads GET /v1/magpie/quotas/history?days=7 for quota usage sparkline curves. */
export async function readHistory(gw: Gateway, maxAgeMs = 60_000): Promise<Cached<HistoryEntry[]>> {
	const base = baseOf(gw.url);
	const id = `${base}\n${gw.key ?? ""}`;
	const hit = historyCache.get(id);
	if (hit?.pending) return hit.pending;
	if (hit && Date.now() - hit.at < maxAgeMs) return hit;

	const pending = (async (): Promise<Cached<HistoryEntry[]>> => {
		try {
			const res = await fetch(`${base}/v1/magpie/quotas/history?days=7`, {
				headers: authHeaders(gw),
				signal: AbortSignal.timeout(5_000),
			});
			if (!res.ok) return { at: Date.now(), data: hit?.data, error: `HTTP ${res.status}` };
			const body = (await res.json()) as { data?: HistoryEntry[] };
			return { at: Date.now(), data: body.data ?? [] };
		} catch {
			return { at: Date.now(), data: hit?.data };
		}
	})();
	historyCache.set(id, { ...(hit ?? { at: 0 }), pending });
	const done = await pending;
	historyCache.set(id, done);
	return done;
}

/** Reads GET /v1/magpie/usage?period=today for hourly spend sparkline fallback (e.g. a6api). */
export async function readTodayUsage(gw: Gateway, maxAgeMs = 60_000): Promise<Cached<UsageBucket[]>> {
	const base = baseOf(gw.url);
	const id = `${base}\n${gw.key ?? ""}`;
	const hit = usageCache.get(id);
	if (hit?.pending) return hit.pending;
	if (hit && Date.now() - hit.at < maxAgeMs) return hit;

	const pending = (async (): Promise<Cached<UsageBucket[]>> => {
		try {
			const res = await fetch(`${base}/v1/magpie/usage?period=today`, {
				headers: authHeaders(gw),
				signal: AbortSignal.timeout(5_000),
			});
			if (!res.ok) return { at: Date.now(), data: hit?.data, error: `HTTP ${res.status}` };
			const body = (await res.json()) as { series?: UsageBucket[] };
			return { at: Date.now(), data: body.series ?? [] };
		} catch {
			return { at: Date.now(), data: hit?.data };
		}
	})();
	usageCache.set(id, { ...(hit ?? { at: 0 }), pending });
	const done = await pending;
	usageCache.set(id, done);
	return done;
}

function downsample(values: number[], target = 20): number[] {
	if (values.length <= target) return values;
	const out: number[] = [];
	const step = (values.length - 1) / (target - 1);
	for (let i = 0; i < target; i++) {
		const lo = Math.floor(i * step);
		const hi = Math.min(values.length - 1, Math.ceil((i + 1) * step));
		let sum = 0;
		let n = 0;
		for (let j = lo; j <= hi; j++) {
			sum += values[j];
			n++;
		}
		out.push(n > 0 ? sum / n : values[lo]);
	}
	return out;
}

function formatCountdownMs(ms: number): string {
	if (!Number.isFinite(ms) || ms <= 0) return "0m";
	const mins = Math.max(1, Math.round(ms / 60_000));
	if (mins < 60) return `${mins}m`;
	if (mins < 24 * 60) return `${Math.floor(mins / 60)}h${String(mins % 60).padStart(2, "0")}m`;
	const d = Math.floor(mins / (24 * 60));
	const h = Math.floor((mins % (24 * 60)) / 60);
	return h > 0 ? `${d}d${h}h` : `${d}d`;
}

function formatDurationHours(hours: number): string {
	if (!Number.isFinite(hours) || hours < 0) return "--";
	if (hours < 1) return `${Math.max(1, Math.round(hours * 60))}m`;
	if (hours < 48) return `${hours.toFixed(1).replace(/\.0$/, "")}h`;
	const d = Math.floor(hours / 24);
	const h = Math.round(hours % 24);
	return h > 0 ? `${d}d${h}h` : `${d}d`;
}

/** Builds usage curve & estimated remaining time telemetry for an entry + selected window. */
export function buildTelemetry(
	entry: QuotaEntry,
	w: QuotaWindow | undefined,
	history?: HistoryEntry[],
	todayUsage?: UsageBucket[],
): Telemetry {
	// 1. Parse explicit burn rate / ETA from entry windows (e.g. a6api "速率/耗尽": "$0.21/h · 约 12.4h")
	let etaText: string | undefined;
	let etaHours: number | undefined;
	const rateWin = (entry.windows ?? []).find((x) => /速率|耗尽|burn|eta/i.test(x.name) && x.display);
	if (rateWin?.display) {
		const hMatch = rateWin.display.match(/(?:约|~)\s*([0-9]+(?:\.[0-9]+)?)\s*([hmd天时分])/i);
		const rateMatch = rateWin.display.match(/([$¥€][0-9]+(?:\.[0-9]+)?\/h)/i);
		if (hMatch) {
			const val = parseFloat(hMatch[1]);
			const unit = hMatch[2].toLowerCase();
			etaHours = unit === "d" || unit === "天" ? val * 24 : unit === "m" || unit === "分" ? val / 60 : val;
			const dur = formatDurationHours(etaHours);
			etaText = rateMatch ? `~${dur} · ${rateMatch[1]}` : `ETA ~${dur}`;
		} else {
			etaText = rateWin.display;
		}
	}

	// 2. Try quota history points for subscription / plan windows (e.g. opencode-go, antigravity)
	let curve: number[] = [];
	let curveKind: "percent" | "spend" = "percent";

	if (history && history.length > 0) {
		const hEntry = history.find((h) => h.provider === entry.provider && (h.user ?? "") === (entry.user ?? "")) ??
			history.find((h) => h.provider === entry.provider);
		if (hEntry?.lines?.length) {
			const wanted = w?.name;
			const line = (wanted ? hEntry.lines.find((l) => l.name === wanted) : undefined) ?? hEntry.lines[0];
			const pts = (line?.points ?? []).filter((p) => typeof p.left === "number" || typeof p.used === "number");
			if (pts.length >= 2) {
				// Plot usage % (100 - left) so higher curve = higher usage
				const usedSeries = pts.map((p) => (typeof p.used === "number" ? p.used : Math.max(0, 100 - (p.left ?? 100))));
				curve = downsample(usedSeries, 22);
				curveKind = "percent";

				// Estimate depletion ETA if actively burning over recent 24h
				if (!etaText && w && w.used !== undefined) {
					const rem = Math.max(0, Math.min(100, w.remaining ?? 100 - w.used));
					const last = pts[pts.length - 1];
					const lastTs = Date.parse(last.at);
					const cutoff = lastTs - 24 * 3600_000;
					const recent = pts.filter((p) => Date.parse(p.at) >= cutoff);
					if (recent.length >= 2) {
						const first = recent[0];
						const dtH = (lastTs - Date.parse(first.at)) / 3600_000;
						const firstLeft = first.left ?? 100 - (first.used ?? 0);
						const lastLeft = last.left ?? 100 - (last.used ?? 0);
						const drop = firstLeft - lastLeft;
						if (dtH >= 0.5 && drop >= 1) {
							const ratePerH = drop / dtH;
							const projH = rem / ratePerH;
							const resetH = w.resetsAt ? (Date.parse(w.resetsAt) - Date.now()) / 3600_000 : Infinity;
							if (projH < resetH && projH < 24 * 30) {
								etaHours = projH;
								etaText = `ETA ~${formatDurationHours(projH)}`;
							}
						}
					}
				}
			}
		}
	}

	// 3. Fallback curve from today's hourly spend (for balance/relay accounts like a6api)
	if (curve.length < 2 && todayUsage && todayUsage.length >= 2) {
		const nowHour = new Date().getHours();
		const slice = todayUsage.slice(0, Math.max(2, Math.min(todayUsage.length, nowHour + 1)));
		const vals = slice.map((b) => (typeof b.cost === "number" && b.cost > 0 ? b.cost : b.calls ?? 0));
		if (vals.some((v) => v > 0)) {
			curve = vals;
			curveKind = "spend";
		}
	}

	// 4. Fallback ETA from resetsAt countdown (pure countdown only, never a wall-clock timestamp)
	if (!etaText && w?.resetsAt) {
		const ms = Date.parse(w.resetsAt) - Date.now();
		if (Number.isFinite(ms) && ms > 0) {
			etaText = `RST ${formatCountdownMs(ms)}`;
		}
	}

	return { curve, curveKind, etaText, etaHours };
}

export const accountId = (e: QuotaEntry) => `${e.provider}|${e.user ?? ""}`;

export const accountLabel = (e: QuotaEntry) =>
	[e.name, e.user, e.plan && `(${e.plan})`].filter(Boolean).join(" · ").replace(" · (", " (");

export const hasReading = (w: QuotaWindow) => !w.text && (w.used !== undefined || w.balance !== undefined || !!w.unlimited);

export function rankedWindows(e: QuotaEntry): QuotaWindow[] {
	const ws = (e.windows ?? []).filter((w) => hasReading(w) || w.display);
	const score = (w: QuotaWindow) =>
		(w.aside ? 1000 : 0) + (w.unlimited ? 500 : 0) + (w.used !== undefined ? (w.remaining ?? 100 - w.used) : w.balance !== undefined ? 200 : 400);
	return ws.sort((a, b) => score(a) - score(b));
}

export const BALANCE = "$balance";

export function views(e: QuotaEntry): (QuotaWindow | undefined)[] {
	const ws: (QuotaWindow | undefined)[] = rankedWindows(e);
	if (!e.balance) return ws.length ? ws : [undefined];
	const balanceFirst = e.kind === "balance" || ws.every((w) => w?.aside);
	return balanceFirst ? [undefined, ...ws] : [...ws, undefined];
}

export const viewName = (w?: QuotaWindow) => w?.name ?? BALANCE;

const SPANS: Record<string, { secs: number; name: RegExp }> = {
	"5h": { secs: 5 * 3600, name: /(^|\D)5\s*(h\b|hours?|小时)/i },
	"7d": { secs: 7 * 86400, name: /(^|\D)7\s*(d\b|days?|天)|week|周/i },
};

export function viewIndex(list: (QuotaWindow | undefined)[], setting = "") {
	if (!setting) return 0;
	const span = SPANS[setting];
	const i = list.findIndex((w) => (span ? !!w && (w.span === span.secs || span.name.test(w.name)) : viewName(w) === setting));
	return Math.max(0, i);
}
