import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { _resetAgyCacheForTest, AGY_MIN_POLL_MS, isHerdrAgyTerminal, parseAgyUsageJson, readAgyQuota } from "../src/agy";
import { buildTelemetry, rankedWindows } from "../src/quota";
import { renderEntry } from "../src/render";

const SAMPLE_AGY_JSON = JSON.stringify({
	conversation_id: "",
	status: "SUCCESS",
	command: {
		name: "usage",
		data: {
			groups: [
				{
					name: "Gemini Models",
					buckets: [
						{
							id: "gemini-weekly",
							name: "Weekly Limit Remaining",
							window: "weekly",
							remaining_fraction: 0.1434628,
							reset_time: "2026-12-22T12:17:32Z",
						},
						{
							id: "gemini-5h",
							name: "Five Hour Limit Remaining",
							window: "5h",
							remaining_fraction: 0.6228346,
							reset_time: "2026-12-22T03:08:36Z",
						},
					],
				},
				{
					name: "Claude and GPT models",
					buckets: [
						{ id: "3p-weekly", name: "Weekly Limit Remaining", window: "weekly", remaining_fraction: 1 },
						{ id: "3p-5h", name: "Five Hour Limit Remaining", window: "5h", remaining_fraction: 1 },
					],
				},
			],
		},
	},
});

describe("AGY Gemini-only gated quota collector", () => {
	it("parses ONLY Gemini Models (5h + 7d) and strictly ignores Claude and GPT models", () => {
		const entry = parseAgyUsageJson(SAMPLE_AGY_JSON, "2026-12-22T03:05:00.000Z");
		assert.ok(entry);
		assert.equal(entry.provider, "antigravity");
		assert.equal(entry.name, "AGY");
		assert.equal(entry.plan, "Gemini");
		assert.equal(entry.windows?.length, 2);

		const w7d = entry.windows?.find((w) => w.name === "7d");
		const w5h = entry.windows?.find((w) => w.name === "5h");
		assert.ok(w7d && w5h);
		assert.equal(w7d.remaining, 14.3);
		assert.equal(w7d.used, 85.7);
		assert.equal(w5h.remaining, 62.3);
		assert.equal(w5h.used, 37.7);

		// Tightest window ranks first (7d 14.3% < 5h 62.3%)
		const ranked = rankedWindows(entry);
		assert.equal(ranked[0]?.name, "7d");
		assert.equal(ranked[1]?.name, "5h");

		// Render SVG displays both 7D primary KPI and 5H peer readout, pure countdown only (no timestamps / Claude / GPT)
		const telemetry = buildTelemetry(entry, ranked[0]);
		const svg = Buffer.from(
			renderEntry("key", { entry, window: ranked[0], showUsed: false, stale: false, telemetry }).replace(
				"data:image/svg+xml;base64,",
				"",
			),
			"base64",
		).toString("utf8");
		assert.match(svg, />AGY</);
		assert.match(svg, />7D</);
		assert.match(svg, />14%</);
		assert.match(svg, />5H 62%</);
		assert.match(svg, />RST (?:\d+d\d+h|\d+h\d{2}m|\d+m)</);
		assert.doesNotMatch(svg, /2026-|T\d{2}:\d{2}|claude|gpt/i);
	});

	it("identifies live Herdr Antigravity terminals accurately", () => {
		assert.equal(isHerdrAgyTerminal({ state: "live", status: { app: "antigravity" } }), true);
		assert.equal(isHerdrAgyTerminal({ state: "live", foreground: { name: "antigravity" } }), true);
		assert.equal(isHerdrAgyTerminal({ state: "live", foreground: { argv: ["/opt/homebrew/bin/agy"] } }), true);
		assert.equal(isHerdrAgyTerminal({ state: "exited", status: { app: "antigravity" } }), false);
		assert.equal(isHerdrAgyTerminal({ state: "live", status: { app: "omp" }, foreground: { name: "omp" } }), false);
	});

	it("enforces unlocked + live AGY agent dual gate and 5-minute low-frequency cooldown", async () => {
		_resetAgyCacheForTest();
		let now = Date.parse("2026-12-22T03:00:00.000Z");
		let agentLive = false;
		let unlocked = false;
		let lockChecks = 0;
		let cliCalls = 0;

		const deps = {
			now: () => now,
			historyPath: null,
			hasLiveAgyAgent: async () => agentLive,
			isMacUnlocked: async () => {
				lockChecks++;
				return unlocked;
			},
			runAgyUsageCli: async () => {
				cliCalls++;
				return { ok: true as const, stdout: SAMPLE_AGY_JSON };
			},
		};

		// 1) No AGY agent -> gated before even checking lock or running CLI
		const r1 = await readAgyQuota({ deps });
		assert.equal(r1.gated, "no_agent");
		assert.equal(r1.entry, undefined);
		assert.equal(lockChecks, 0);
		assert.equal(cliCalls, 0);

		// 2) AGY agent exists, but Mac is locked -> gated, CLI never called
		agentLive = true;
		const r2 = await readAgyQuota({ deps });
		assert.equal(r2.gated, "locked");
		assert.equal(r2.entry, undefined);
		assert.equal(lockChecks, 1);
		assert.equal(cliCalls, 0);

		// 3) Both unlocked AND AGY agent live -> calls CLI once and records history
		unlocked = true;
		const r3 = await readAgyQuota({ deps });
		assert.equal(r3.gated, undefined);
		assert.equal(r3.entry?.provider, "antigravity");
		assert.equal(r3.entry?.windows?.length, 2);
		assert.equal(cliCalls, 1);
		assert.equal(r3.history?.lines?.length, 2);

		// 4) 2 minutes later (< 5m cooldown) -> serves cache with ZERO extra CLI or lock calls
		now += 2 * 60_000;
		const r4 = await readAgyQuota({ deps });
		assert.equal(r4.entry?.windows?.length, 2);
		assert.equal(cliCalls, 1);
		assert.equal(lockChecks, 2);

		// 5) After 5m cooldown while Mac locked again -> keeps cached entry, NEVER invokes CLI
		now += AGY_MIN_POLL_MS;
		unlocked = false;
		const r5 = await readAgyQuota({ deps });
		assert.equal(r5.gated, "locked");
		assert.equal(r5.entry?.windows?.length, 2);
		assert.equal(cliCalls, 1);

		// 6) Unlocked after cooldown -> refreshes cleanly and appends 2nd history point
		unlocked = true;
		const r6 = await readAgyQuota({ deps });
		assert.equal(r6.gated, undefined);
		assert.equal(cliCalls, 2);
		assert.equal(r6.history?.lines?.[0]?.points?.length, 2);
	});
});
