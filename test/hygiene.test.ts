import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

function findRepoRoot(): string {
	let dir = process.cwd();
	for (let i = 0; i < 6; i++) {
		if (fs.existsSync(path.join(dir, "package.json")) && fs.existsSync(path.join(dir, ".git"))) {
			return dir;
		}
		const parent = path.dirname(dir);
		if (parent === dir) break;
		dir = parent;
	}
	throw new Error(`Unable to locate repository root from ${process.cwd()}`);
}

const REPO_ROOT = findRepoRoot();

const SCAN_DIRS = ["src", "scripts", "test", "docs", ".github"];
const ROOT_GOVERNANCE_FILES = [
	"AGENTS.md",
	"CHANGELOG.md",
	"CODE_OF_CONDUCT.md",
	"CONTRIBUTING.md",
	"ROADMAP.md",
	"SECURITY.md",
	"NOTICE",
	"Makefile",
];
const SCAN_EXTS = new Set([".ts", ".mts", ".js", ".mjs", ".cjs", ".sh", ".md", ".svg", ".yml", ".yaml", ".json", ".html"]);
const SPECIAL_TEXT_FILENAMES = new Set(["CODEOWNERS", "NOTICE", "Makefile"]);

const PERSONAL_TOKEN_A = ["oo", "xx"].join("");
const PERSONAL_TOKEN_B = ["mian", "yin"].join("");

const FORBIDDEN_PATTERNS: { label: string; re: RegExp }[] = [
	{ label: "macOS user home path", re: /\/Users\/[A-Za-z0-9_.-]+\// },
	{ label: "RFC1918 192.168.x.x address", re: /\b192\.168\.\d{1,3}\.\d{1,3}\b/ },
	{ label: "RFC1918 10.x.x.x address", re: /\b10\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/ },
	{ label: "personal handle", re: new RegExp(`\\b${PERSONAL_TOKEN_A}\\b`, "i") },
	{ label: "personal host token", re: new RegExp(PERSONAL_TOKEN_B, "i") },
];

const BINARY_EXTS = [
	"*.png",
	"*.jpg",
	"*.jpeg",
	"*.gif",
	"*.webp",
	"*.ico",
	"*.bmp",
	"*.pdf",
	"*.zip",
	"*.tar*",
	"*.tgz",
	"*.dylib",
	"*.so",
	"*.jar",
	"*.ipa",
	"*.apk",
	"*.bin",
	"*.pt",
	"*.onnx",
	"*.wasm",
];

const TRACKED_BINARY_ALLOWLIST = new Set([
	"dev.s2m.magpie-quota-sd.sdPlugin/imgs/plugin.png",
	"dev.s2m.magpie-quota-sd.sdPlugin/imgs/plugin@2x.png",
	"docs/assets/magpie-quota-sd-banner.png",
]);

function collectFiles(dirPath: string, out: string[]): void {
	if (!fs.existsSync(dirPath)) return;
	for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
		const full = path.join(dirPath, entry.name);
		if (entry.isDirectory()) {
			if (entry.name === "node_modules" || entry.name === ".git") continue;
			collectFiles(full, out);
		} else if (entry.isFile() && (SCAN_EXTS.has(path.extname(entry.name)) || SPECIAL_TEXT_FILENAMES.has(entry.name))) {
			out.push(full);
		}
	}
}

describe("Repository hygiene and sanitization guardrails", () => {
	it("contains zero personal paths, private LAN IPs, or personal identifiers", () => {
		const fileSet = new Set<string>();
		const collected: string[] = [];
		for (const rel of SCAN_DIRS) {
			collectFiles(path.join(REPO_ROOT, rel), collected);
		}
		for (const file of collected) fileSet.add(file);
		for (const entry of fs.readdirSync(REPO_ROOT, { withFileTypes: true })) {
			if (entry.isFile() && (/^README.*\.md$/i.test(entry.name) || ROOT_GOVERNANCE_FILES.includes(entry.name))) {
				fileSet.add(path.join(REPO_ROOT, entry.name));
			}
		}
		const files = Array.from(fileSet).sort();

		const violations: string[] = [];
		for (const file of files) {
			const rel = path.relative(REPO_ROOT, file);
			const lines = fs.readFileSync(file, "utf8").split(/\r?\n/);
			for (let i = 0; i < lines.length; i++) {
				const line = lines[i];
				for (const { label, re } of FORBIDDEN_PATTERNS) {
					if (re.test(line)) {
						violations.push(`${rel}:${i + 1} [${label}]`);
					}
				}
			}
		}

		assert.deepEqual(violations, [], `Sanitization violations found:\n${violations.join("\n")}`);
	});

	it("keeps tracked binaries strictly within the explicit allowlist", () => {
		const output = execFileSync("git", ["ls-files", "--", ...BINARY_EXTS], {
			cwd: REPO_ROOT,
			encoding: "utf8",
		});
		const tracked = output
			.split(/\r?\n/)
			.map((s) => s.trim())
			.filter(Boolean);
		const unexpected = tracked.filter((p) => !TRACKED_BINARY_ALLOWLIST.has(p)).sort();

		assert.deepEqual(unexpected, [], `Unexpected tracked binaries outside allowlist:\n${unexpected.join("\n")}`);
	});
});
