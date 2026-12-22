import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import streamDeck, {
	action,
	type DialAction,
	type DialDownEvent,
	type DialRotateEvent,
	type DidReceiveSettingsEvent,
	type KeyAction,
	type KeyDownEvent,
	type KeyUpEvent,
	type SendToPluginEvent,
	SingletonAction,
	type TouchTapEvent,
	type WillAppearEvent,
	type WillDisappearEvent,
} from "@elgato/streamdeck";
import type { JsonValue } from "@elgato/utils";
import { AGY_MIN_POLL_MS, readAgyQuota } from "../agy";
import {
	accountId,
	accountLabel,
	BALANCE,
	buildTelemetry,
	DEFAULT_GATEWAY,
	type Gateway,
	hasReading,
	type HistoryEntry,
	type QuotaEntry,
	readHistory,
	readQuotas,
	readTodayUsage,
	type UsageBucket,
	viewIndex,
	viewName,
	views,
} from "../quota";
import { renderEntry, renderLoading, renderMessage, renderStandby, type Surface } from "../render";

type Settings = { account?: string; window?: string; show?: "remaining" | "used"; interval?: string | number; reserved?: boolean; label?: string };
export type GlobalSettings = { gateway?: string; key?: string };

type Slot = {
	action: KeyAction<Settings> | DialAction<Settings>;
	surface: Surface;
	settings: Settings;
	cycle: number;
	fetchedAt: number;
	pressedAt?: number;
	data?: QuotaEntry[];
	history?: HistoryEntry[];
	todayUsage?: UsageBucket[];
	error?: string;
	lastImage?: string;
};

const HOLD_MS = 600;
const TICK_MS = 15_000;
const CACHE_JITTER_MS = 1_000;

const intervalMs = (s: Settings) => Math.max(15, Number(s.interval) || 60) * 1000;
const isAgySlot = (s: Settings) => s.account?.toLowerCase().startsWith("antigravity") ?? false;

@action({ UUID: "dev.s2m.magpie-quota-sd.usage" })
export class UsageAction extends SingletonAction<Settings> {
	#slots = new Map<string, Slot>();
	#gateway: Gateway = { url: DEFAULT_GATEWAY };
	#lastError?: string;
	#timer?: NodeJS.Timeout;

	setGateway(g: GlobalSettings) {
		const next: Gateway = { url: g.gateway?.trim() || DEFAULT_GATEWAY, key: g.key?.trim() || undefined };
		if (next.url === this.#gateway.url && next.key === this.#gateway.key) return;
		this.#gateway = next;
		this.#lastError = undefined;
		const first = this.#slots.keys().next().value;
		if (first !== undefined) void this.#refresh(first);
	}

	override async onWillAppear(ev: WillAppearEvent<Settings>) {
		const a = ev.action;
		if (!a.isKey() && !a.isDial()) return;
		this.#slots.set(a.id, { action: a, surface: a.isDial() ? "dial" : "key", settings: ev.payload.settings, cycle: 0, fetchedAt: 0 });
		this.#timer ??= setInterval(() => this.#tick(), TICK_MS);
		await this.#refresh(a.id);
	}

	override onWillDisappear(ev: WillDisappearEvent<Settings>) {
		this.#slots.delete(ev.action.id);
		if (this.#slots.size === 0 && this.#timer) {
			clearInterval(this.#timer);
			this.#timer = undefined;
		}
	}

	override async onDidReceiveSettings(ev: DidReceiveSettingsEvent<Settings>) {
		const slot = this.#slots.get(ev.action.id);
		if (!slot) return;
		const accountChanged = slot.settings.account !== ev.payload.settings.account;
		slot.settings = ev.payload.settings;
		slot.cycle = 0;
		await this.#draw(slot);
		if (accountChanged) await streamDeck.ui.sendToPropertyInspector({ event: "getWindows", items: this.#windowItems(slot) });
	}

	override onKeyDown(ev: KeyDownEvent<Settings>) {
		const slot = this.#slots.get(ev.action.id);
		if (slot) slot.pressedAt = Date.now();
	}

	override async onKeyUp(ev: KeyUpEvent<Settings>) {
		const slot = this.#slots.get(ev.action.id);
		if (!slot) return;
		if (Date.now() - (slot.pressedAt ?? Date.now()) >= HOLD_MS) await this.#readLive(slot);
		else this.#openMagpieGui();
	}

	#openMagpieGui() {
		if (process.platform === "darwin") {
			const appPath = "/Applications/magpie.app";
			if (existsSync(appPath)) {
				execFile("open", ["-a", appPath], (err) => {
					if (err) streamDeck.logger.warn(`open magpie.app failed: ${err.message}`);
				});
				return;
			}
			execFile("open", [this.#gateway.url || DEFAULT_GATEWAY], () => {});
			return;
		}
		void streamDeck.system.openUrl(this.#gateway.url || DEFAULT_GATEWAY);
	}

	override async onDialRotate(ev: DialRotateEvent<Settings>) {
		const slot = this.#slots.get(ev.action.id);
		if (slot) await this.#step(slot, Math.sign(ev.payload.ticks));
	}

	override async onDialDown(ev: DialDownEvent<Settings>) {
		const slot = this.#slots.get(ev.action.id);
		if (slot) await this.#readLive(slot);
	}

	override async onTouchTap(ev: TouchTapEvent<Settings>) {
		const slot = this.#slots.get(ev.action.id);
		if (!slot) return;
		if (ev.payload.hold) await this.#readLive(slot);
		else await this.#step(slot, 1);
	}

	override async onSendToPlugin(ev: SendToPluginEvent<JsonValue, Settings>) {
		const p = ev.payload;
		if (!(p instanceof Object) || !("event" in p)) return;
		const slot = this.#slots.get(ev.action.id);
		if (p.event === "getAccounts") {
			const r = await readQuotas(this.#gateway, { maxAgeMs: 5_000 });
			const items = [
				{ value: "", label: "First account with a reading" },
				...(r.data ?? []).map((e) => ({ value: accountId(e), label: accountLabel(e) })),
			];
			await streamDeck.ui.sendToPropertyInspector({ event: "getAccounts", items });
		} else if (p.event === "getWindows" && slot) {
			slot.settings = await ev.action.getSettings();
			await streamDeck.ui.sendToPropertyInspector({ event: "getWindows", items: this.#windowItems(slot) });
		}
	}

	#windowItems(slot: Slot) {
		const entry = this.#pick(slot);
		const own = (entry ? views(entry) : []).filter((w) => !!w).map((w) => ({ value: viewName(w), label: w.aside ? `${w.name} (aside)` : w.name }));
		return [
			{ value: "", label: "Tightest first (auto)" },
			{ value: "5h", label: "5 hours" },
			{ value: "7d", label: "7 days / weekly" },
			{ value: BALANCE, label: entry?.balance ? `Balance (${entry.balance})` : "Balance" },
			...(own.length ? [{ label: entry?.name ?? "This account", children: own }] : []),
		];
	}

	#tick() {
		const now = Date.now();
		let dueId: string | undefined;
		let dueInterval = Infinity;
		for (const [id, slot] of this.#slots) {
			const ms = intervalMs(slot.settings);
			if (now - slot.fetchedAt >= ms && ms < dueInterval) {
				dueId = id;
				dueInterval = ms;
			}
		}
		if (dueId !== undefined) {
			void this.#refresh(dueId);
			return;
		}
		for (const slot of this.#slots.values()) void this.#draw(slot);
	}

	async #applySnapshot(
		r: Awaited<ReturnType<typeof readQuotas>>,
		h?: HistoryEntry[],
		u?: UsageBucket[],
	) {
		if (r.error && r.error !== this.#lastError) streamDeck.logger.warn(`Reading ${this.#gateway.url} failed: ${r.error}`);
		this.#lastError = r.error;
		const fetchedAt = r.at || Date.now();
		const active = [...this.#slots.values()];
		for (const slot of active) {
			slot.data = r.data;
			if (h !== undefined) slot.history = h;
			if (u !== undefined) slot.todayUsage = u;
			slot.error = r.error;
			slot.fetchedAt = fetchedAt;
		}
		await Promise.all(active.map((slot) => this.#draw(slot)));
	}

	async #refresh(id: string, live = false) {
		const slot = this.#slots.get(id);
		if (!slot) return;
		const gw = this.#gateway;
		const maxAgeMs = Math.max(0, intervalMs(slot.settings) - CACHE_JITTER_MS);
		const wantsAgy = [...this.#slots.values()].some((s) => isAgySlot(s.settings));
		const agyLive = live && isAgySlot(slot.settings);
		const [r, h, u, agy] = await Promise.all([
			readQuotas(gw, { live, maxAgeMs }),
			readHistory(gw, Math.max(60_000, maxAgeMs)),
			readTodayUsage(gw, Math.max(60_000, maxAgeMs)),
			wantsAgy ? readAgyQuota({ live: agyLive, minPollMs: AGY_MIN_POLL_MS }) : Promise.resolve(undefined),
		]);
		if (gw !== this.#gateway) return;

		let mergedData = r.data;
		if (agy?.entry) {
			const base = mergedData ? [...mergedData] : [];
			if (!base.some((e) => e.provider === "antigravity")) {
				const agyEntry = agy.gated ? { ...agy.entry, readError: agy.gated } : agy.entry;
				base.push(agyEntry);
			}
			mergedData = base;
		}
		let mergedHistory = h.data;
		if (agy?.history) {
			const baseH = mergedHistory ? [...mergedHistory] : [];
			if (!baseH.some((x) => x.provider === "antigravity")) {
				baseH.push(agy.history);
			}
			mergedHistory = baseH;
		}
		await this.#applySnapshot({ ...r, data: mergedData }, mergedHistory, u.data);
	}

	async #step(slot: Slot, by: number) {
		if (!by) return;
		slot.cycle += by;
		await this.#draw(slot);
	}

	async #readLive(slot: Slot) {
		await this.#show(slot, renderLoading(slot.surface));
		await this.#refresh(slot.action.id, true);
		const entry = this.#pick(slot);
		const failure = slot.error ?? entry?.readError ?? entry?.error ?? (entry ? undefined : "account not found");
		if (!failure) return;
		streamDeck.logger.warn(`Reading ${entry ? `${entry.provider} (${entry.user ?? ""})` : "magpie"} again failed: ${failure}`);
		await slot.action.showAlert();
	}

	#pick(slot: Slot): QuotaEntry | undefined {
		const all = slot.data ?? [];
		if (slot.settings.account) {
			const exact = all.find((e) => accountId(e) === slot.settings.account);
			if (exact) return exact;
			// Match by provider prefix if account is e.g. "antigravity|" or "a6api|"
			if (slot.settings.account.endsWith("|")) {
				const prov = slot.settings.account.slice(0, -1);
				return all.find((e) => e.provider === prov && !e.error) ?? all.find((e) => e.provider === prov);
			}
			return undefined;
		}
		return all.find((e) => !e.error && (e.windows ?? []).some(hasReading)) ?? all.find((e) => !e.error) ?? all[0];
	}

	async #show(slot: Slot, image: string) {
		if (image === slot.lastImage) return;
		try {
			if (slot.action.isDial()) await slot.action.setFeedback({ "full-canvas": image });
			else await slot.action.setImage(image);
			slot.lastImage = image;
		} catch (err) {
			slot.lastImage = undefined;
			throw err;
		}
	}

	async #draw(slot: Slot) {
		const { surface } = slot;
		if (!slot.data) {
			if (!slot.error) return this.#show(slot, renderLoading(surface));
			return this.#show(slot, renderMessage(surface, "magpie", slot.error === "magpie off" ? "Not running" : slot.error));
		}
		const entry = this.#pick(slot);
		if (!entry) {
			if (slot.settings.reserved || isAgySlot(slot.settings)) {
				return this.#show(slot, renderStandby(surface, slot.settings.label || "AGY"));
			}
			return this.#show(slot, renderMessage(surface, "magpie", slot.settings.account ? "Account not found" : "No accounts"));
		}
		if (entry.error && !(entry.windows?.length) && !entry.balance) {
			return this.#show(slot, renderMessage(surface, slot.settings.label || entry.name, entry.error));
		}

		const list = views(entry);
		const index = (((viewIndex(list, slot.settings.window) + slot.cycle) % list.length) + list.length) % list.length;
		const win = list[index];
		const telemetry = buildTelemetry(entry, win, slot.history, slot.todayUsage);
		await this.#show(
			slot,
			renderEntry(surface, { entry, window: win, showUsed: slot.settings.show === "used", stale: !!slot.error || !!entry.readError, telemetry }),
		);
	}
}
