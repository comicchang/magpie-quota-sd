/**
 * Evangelion UI (https://www.ff.bio/ui/evangelion/components — Original 1995)
 * Exact port of .eu-panel + .eu-kpi-card + .eu-ac + .eu-monolith-card:
 *   - Edge-to-edge horizontal span (x=6..138, 132px usable width, zero side decorations)
 *   - Subtle 6px 45° chamfered hull matching herdr-deck pixel-for-pixel
 *   - Authentic DIN Condensed (--eva-telop) + SF Mono (--eva-mono) + compressed Mincho kanji
 */
import type { QuotaEntry, QuotaWindow, Telemetry } from "./quota";

export type Surface = "key" | "dial";

const EU_BG = "#060405";
const EU_SURFACE = "#0b0607";
const EU_SURFACE_2 = "#12090a";
const EU_ACCENT = "#f08724";
const EU_BORDER = "#7d4614";
const EU_CHART_AMBER = "#f08724";
const EU_CHART_MINT = "#5ee39b";
const EU_CHART_RED = "#e31c18";
const EU_MINT = "#5ee39b";
const EU_MINT_BORDER = "#2e754f";
const EU_ALERT = "#e31c18";
const EU_ALERT_BG = "#160404";
const EU_INK = "#f4e8dc";
const EU_MUTED = "#a39589";
const EU_MONO_INK = "#f4f1ea";
const EU_BLUE = "#4c96ff";

const FONT_MONO = "'SF Mono',Menlo,Consolas,monospace";
const FONT_TELOP = "'DIN Condensed','Avenir Next Condensed','Arial Narrow',sans-serif";
const FONT_MINCHO = "'Hiragino Mincho ProN','YuMincho','Songti SC',Georgia,serif";

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function clip(s: string, maxChars: number) {
	const arr = [...s];
	return arr.length <= maxChars ? s : `${arr.slice(0, maxChars - 1).join("")}…`;
}

function chamferPts(x: number, y: number, w: number, h: number, c = 6): string {
	return [
		`${x + c},${y}`,
		`${x + w - c},${y}`,
		`${x + w},${y + c}`,
		`${x + w},${y + h - c}`,
		`${x + w - c},${y + h}`,
		`${x + c},${y + h}`,
		`${x},${y + h - c}`,
		`${x},${y + c}`,
	].join(" ");
}

/** Borderless-sides EVA panel: top & bottom horizontal rules only, zero left/right vertical borders. */
function euPanelShell(border: string, bg: string, inner: string): string {
	return (
		`<rect width="144" height="144" fill="${bg}"/>` +
		inner +
		`<rect x="0" y="0" width="144" height="2" fill="${border}"/>` +
		`<rect x="0" y="142" width="144" height="2" fill="${border}"/>`
	);
}

function evaKanji(x: number, y: number, word: string, size: number, fill: string, anchor: "start" | "middle" | "end" = "end"): string {
	return `<g transform="translate(${x},${y}) scale(0.78,1)"><text x="0" y="0" fill="${fill}" font-family="${FONT_MINCHO}" font-size="${size}" font-weight="800" text-anchor="${anchor}">${esc(word)}</text></g>`;
}

function toDataUrl(svgBody: string, w = 144, h = 144, dim?: boolean): string {
	const raw = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><g${dim ? ' opacity=".55"' : ""}>${svgBody}</g></svg>`;
	return `data:image/svg+xml;base64,${Buffer.from(raw).toString("base64")}`;
}

function shortCaption(raw: string): string {
	const low = raw.toLowerCase();
	if (low.includes("opencode")) return "OPENCODE";
	if (low.includes("a6api")) return "A6API";
	if (low.includes("antigrav") || low === "agy") return "AGY";
	return clip(raw.toUpperCase(), 10);
}

function shortTag(w?: QuotaWindow): string {
	if (!w) return "BAL";
	const n = w.name.toLowerCase();
	if (n.includes("5") && (n.includes("h") || n.includes("小时"))) return "5H";
	if (n.includes("7") || n.includes("week") || n.includes("周")) return "7D";
	if (n.includes("month") || n.includes("30")) return "30D";
	if (n.includes("速率") || n.includes("耗尽")) return "RATE";
	if (n.includes("今日")) return "DAY";
	return clip(w.name.toUpperCase(), 4);
}

/** Full-width .eu-ac area/line chart (x=0..144, y=67..109, zero left/right borders). */
function evaChartBox(curve: number[], curveKind: "percent" | "spend", accent: string): string {
	const x0 = 0;
	const y0 = 67;
	const w = 144;
	const h = 42;
	let s = `<rect x="${x0}" y="${y0}" width="${w}" height="${h}" fill="#050403"/>`;
	s += `<line x1="0" y1="${y0}" x2="144" y2="${y0}" stroke="${accent}" stroke-opacity="0.22" stroke-width="0.9"/>`;
	for (const frac of [0.33, 0.66]) {
		const gy = (y0 + h * frac).toFixed(1);
		s += `<line x1="0" y1="${gy}" x2="144" y2="${gy}" stroke="${accent}" stroke-opacity="0.16" stroke-width="0.8" stroke-dasharray="3 4"/>`;
	}
	s += `<line x1="0" y1="${y0 + h}" x2="144" y2="${y0 + h}" stroke="${accent}" stroke-opacity="0.6" stroke-width="1.4"/>`;

	if (curve.length < 2) {
		const baseY = (y0 + h - 6).toFixed(1);
		s += `<line x1="${x0 + 4}" y1="${baseY}" x2="${x0 + w - 4}" y2="${baseY}" stroke="${accent}" stroke-opacity="0.45" stroke-width="1.5" stroke-dasharray="3 3"/>`;
		return s;
	}

	const maxVal = Math.max(...curve);
	const minVal = Math.min(...curve);
	const lo = 0;
	const hi = curveKind === "percent" ? Math.max(10, maxVal * 1.18) : Math.max(maxVal * 1.15, minVal + 0.001, 0.01);

	const padX = 3;
	const padTop = 5;
	const padBot = 4;
	const plotW = w - padX * 2;
	const plotH = h - padTop - padBot;

	const pts: [number, number][] = curve.map((v, i) => {
		const px = x0 + padX + (i / (curve.length - 1)) * plotW;
		const norm = Math.max(0, Math.min(1, (v - lo) / (hi - lo)));
		const py = y0 + h - padBot - norm * plotH;
		return [Number(px.toFixed(1)), Number(py.toFixed(1))];
	});

	const lineCoords = pts.map(([x, y]) => `${x},${y}`).join(" ");
	const baseY = (y0 + h - 1).toFixed(1);
	const areaCoords = `${pts[0][0]},${baseY} ${lineCoords} ${pts[pts.length - 1][0]},${baseY}`;
	const [lx, ly] = pts[pts.length - 1];

	s += `<polygon points="${areaCoords}" fill="${accent}" fill-opacity="0.28"/>`;
	s += `<polyline points="${lineCoords}" fill="none" stroke="${accent}" stroke-width="1.9" stroke-linejoin="round" stroke-linecap="round"/>`;
	s += `<circle cx="${lx}" cy="${ly}" r="2.5" fill="${EU_INK}" stroke="${accent}" stroke-width="1.2"/>`;
	return s;
}

/** Full-width 10-seg energy bar (x=2..142). */
function evaGaugeBar(pct: number, isCritical: boolean): string {
	const filled = Math.round(Math.max(0, Math.min(100, pct)) / 10);
	let s = "";
	for (let i = 0; i < 10; i++) {
		const x = 2 + i * 14.2;
		const col = i < filled ? (isCritical ? EU_ALERT : EU_MINT) : "#1a0e0c";
		s += `<rect x="${x.toFixed(1)}" y="59.5" width="12" height="3.5" fill="${col}"/>`;
	}
	return s;
}

export function resetText(iso?: string, now = Date.now()) {
	const at = iso ? Date.parse(iso) : NaN;
	if (Number.isNaN(at)) return undefined;
	const mins = Math.max(0, Math.round((at - now) / 60_000));
	if (mins < 60) return `${mins}m`;
	if (mins < 24 * 60) return `${Math.floor(mins / 60)}h${String(mins % 60).padStart(2, "0")}m`;
	return `${Math.floor(mins / (24 * 60))}d${Math.floor((mins % (24 * 60)) / 60)}h`;
}

export type View = { entry: QuotaEntry; window?: QuotaWindow; showUsed: boolean; stale: boolean; telemetry?: Telemetry };

/** Reserved Key 4 (AGY): Authentic .eu-monolith-card with zero side borders. */
export function renderStandby(_surface: Surface, caption: string): string {
	const title = shortCaption(caption || "AGY");
	let inner = "";
	inner += `<rect x="0" y="2" width="144" height="23" fill="#0d0d11"/>`;
	inner += `<line x1="0" y1="25" x2="144" y2="25" stroke="#52525a" stroke-width="1"/>`;
	inner += `<text x="2" y="19" fill="${EU_MONO_INK}" fill-opacity="0.78" font-family="${FONT_TELOP}" font-size="14.5" font-weight="700" letter-spacing="0.5">${esc(title)}</text>`;
	inner += `<text x="142" y="18" fill="${EU_MUTED}" font-family="${FONT_MONO}" font-size="9.5" font-weight="700" text-anchor="end">STBY</text>`;
	inner += `<text x="72" y="92" fill="none" stroke="${EU_MONO_INK}" stroke-width="2" font-family="${FONT_TELOP}" font-size="66" font-weight="700" letter-spacing="3" text-anchor="middle">00</text>`;
	inner += `<rect x="0" y="115" width="144" height="27" fill="#0d0d11"/>`;
	inner += `<line x1="0" y1="115" x2="144" y2="115" stroke="${EU_ALERT}" stroke-width="1.6"/>`;
	inner += `<text x="72" y="133.5" fill="${EU_MONO_INK}" font-family="${FONT_TELOP}" font-size="16" font-weight="700" letter-spacing="2.4" text-anchor="middle">SOUND ONLY</text>`;
	return toDataUrl(euPanelShell("#5e5e66", "#060608", inner));
}

export function renderLoading(_surface: Surface): string {
	const inner =
		`<text x="72" y="68" fill="${EU_ACCENT}" font-family="${FONT_TELOP}" font-size="22" font-weight="700" letter-spacing="1" text-anchor="middle">MAGPIE</text>` +
		`<text x="72" y="92" fill="${EU_MUTED}" font-family="${FONT_MONO}" font-size="11.5" font-weight="700" text-anchor="middle">SYNCING…</text>`;
	return toDataUrl(euPanelShell(EU_BORDER, EU_SURFACE, inner));
}

export function renderMessage(_surface: Surface, caption: string, message: string): string {
	let inner = "";
	inner += `<rect x="2" y="2" width="140" height="23" fill="#240505"/>`;
	inner += `<line x1="2" y1="25" x2="142" y2="25" stroke="${EU_ALERT}" stroke-width="1"/>`;
	inner += `<text x="6" y="19" fill="${EU_ALERT}" font-family="${FONT_TELOP}" font-size="14.5" font-weight="700" letter-spacing="0.6">${esc(shortCaption(caption))}</text>`;
	inner += `<text x="72" y="76" fill="${EU_INK}" font-family="${FONT_MONO}" font-size="12.5" font-weight="700" text-anchor="middle">${esc(clip(message.toUpperCase(), 14))}</text>`;
	inner += `<rect x="2" y="115" width="140" height="27" fill="${EU_ALERT}"/>`;
	inner += `<text x="6" y="134" fill="${EU_INK}" font-family="${FONT_TELOP}" font-size="16.5" font-weight="700" letter-spacing="0.7">OFFLINE</text>`;
	inner += evaKanji(138, 133, "断絶", 13.5, EU_INK, "end");
	return toDataUrl(euPanelShell(EU_ALERT, EU_ALERT_BG, inner));
}

export function renderEntry(_surface: Surface, { entry, window: w, showUsed, stale, telemetry }: View): string {
	const title = shortCaption(entry.name || entry.provider);
	const tag = shortTag(w);

	let primary = "—";
	let isCritical = false;
	let accent = EU_CHART_AMBER;
	let gaugePct: number | undefined;

	if (!w) {
		primary = entry.balance ?? "—";
		const num = parseFloat(primary.replace(/[^0-9.]/g, ""));
		if ((Number.isFinite(num) && num < 0.5) || (telemetry?.etaHours !== undefined && telemetry.etaHours < 3)) {
			isCritical = true;
			accent = EU_CHART_RED;
		} else {
			accent = EU_CHART_AMBER;
		}
	} else if (w.unlimited) {
		primary = "∞";
		accent = EU_MINT;
		gaugePct = 100;
	} else if (w.used !== undefined) {
		const rem = Math.max(0, Math.min(100, w.remaining ?? 100 - w.used));
		const shown = showUsed ? Math.max(0, w.used) : rem;
		primary = `${Math.round(shown)}%`;
		gaugePct = rem;
		if (rem <= 10) {
			isCritical = true;
			accent = EU_CHART_RED;
		} else if (rem >= 50) {
			accent = EU_MINT;
		} else {
			accent = EU_CHART_AMBER;
		}
	} else if (w.balance !== undefined) {
		primary = w.balanceText ?? w.balance.toLocaleString("en-US");
		accent = EU_CHART_AMBER;
	} else {
		primary = clip(w.display ?? "—", 9);
		accent = EU_BLUE;
	}

	// Unified MAGI Amber architectural chrome across all non-critical quota cards;
	// --eu-mint (#5ee39b) is reserved strictly for nominal KPI value & data curve!
	const border = isCritical ? EU_ALERT : EU_BORDER;
	const bg = isCritical ? EU_ALERT_BG : EU_SURFACE;
	const headBg = isCritical ? "#240505" : EU_SURFACE_2;
	const headAccent = isCritical ? EU_ALERT : EU_ACCENT;

	let eta = telemetry?.etaText;
	if (!eta) {
		const rst = resetText(w?.resetsAt);
		if (rst) eta = `RST ${rst}`;
		else if (!w && entry.user) eta = clip(entry.user, 13);
		else if (w?.display) eta = clip(w.display, 15);
		else eta = "NOMINAL";
	}

	const decMatch = primary.match(/^([^.]*)(\.\d+)(.*)$/);
	const primarySize = primary.length <= 4 ? 33 : primary.length <= 6 ? 31 : 24;
	const primarySvg = decMatch
		? `${esc(decMatch[1])}<tspan font-size="${Math.round(primarySize * 0.72)}">${esc(decMatch[2])}</tspan>${esc(decMatch[3])}`
		: esc(primary);

	let inner = "";
	// Full-width .eu-panel-head strip (unified MAGI Amber chrome)
	inner += `<rect x="0" y="2" width="144" height="23" fill="${headBg}"/>`;
	inner += `<line x1="0" y1="25" x2="144" y2="25" stroke="${border}" stroke-width="1"/>`;
	inner += `<text x="2" y="19" fill="${headAccent}" font-family="${FONT_TELOP}" font-size="14.5" font-weight="700" letter-spacing="0.5">${esc(title)}</text>`;
	inner += `<text x="142" y="18" fill="${headAccent}" font-family="${FONT_MONO}" font-size="9.5" font-weight="700" text-anchor="end">${esc(tag)}</text>`;

	// Authentic .eu-kpi-val in tall DIN Condensed (x=2..142)
	inner += `<text x="2" y="55" fill="${isCritical ? EU_CHART_RED : accent}" font-family="${FONT_TELOP}" font-size="${primarySize}" font-weight="700" letter-spacing="0.4">${primarySvg}</text>`;
	if (w && w.used !== undefined) {
		const peer = entry.provider === "antigravity"
			? (entry.windows ?? []).find((x) => x !== w && x.used !== undefined)
			: undefined;
		if (peer && peer.used !== undefined) {
			const peerRem = Math.max(0, Math.min(100, peer.remaining ?? 100 - peer.used));
			const peerVal = Math.round(showUsed ? Math.max(0, peer.used) : peerRem);
			inner += `<text x="142" y="53" fill="${EU_MUTED}" font-family="${FONT_MONO}" font-size="10.5" font-weight="700" text-anchor="end">${esc(shortTag(peer))} ${peerVal}%</text>`;
		} else {
			inner += evaKanji(142, 53, showUsed ? "使用" : "残量", 13.5, EU_MUTED, "end");
		}
	} else if (!w) {
		const todayWin = (entry.windows ?? []).find((x) => /今日|today/i.test(x.name) && x.display);
		if (todayWin?.display) {
			inner += `<text x="142" y="53" fill="${EU_MUTED}" font-family="${FONT_MONO}" font-size="10.5" font-weight="700" text-anchor="end">-${esc(clip(todayWin.display, 6))}</text>`;
		}
	}

	if (gaugePct !== undefined) {
		inner += evaGaugeBar(gaugePct, isCritical);
	}

	inner += evaChartBox(telemetry?.curve ?? [], telemetry?.curveKind ?? "percent", accent);

	// Full-width .eu-panel footer strip (x=0..144)
	inner += `<rect x="0" y="115" width="144" height="27" fill="${isCritical ? EU_ALERT : headBg}"/>`;
	inner += `<line x1="0" y1="115" x2="144" y2="115" stroke="${border}" stroke-width="1"/>`;
	inner += `<text x="72" y="133" fill="${EU_INK}" font-family="${FONT_MONO}" font-size="11" font-weight="700" letter-spacing="0.2" text-anchor="middle">${esc(clip(eta, 20))}</text>`;

	return toDataUrl(euPanelShell(border, bg, inner), 144, 144, stale);
}

export const _FONT_TELOP = FONT_TELOP;
