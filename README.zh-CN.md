<p align="center">
  <img src="docs/assets/magpie-quota-sd-banner.png" alt="Quota for magpie (eva-custom) Banner" width="100%" />
</p>

<h1 align="center">Quota for magpie (<code>eva-custom</code>)</h1>

<p align="center">
  基于 <a href="https://usemagpie.ai">magpie</a> 的 EVA HUD 风格 Stream Deck / OpenDeck 插件：实时显示 AI 订阅配额、24 小时消耗曲线与双门控 AGY Gemini 专属配额。
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-f08724.svg" alt="License: MIT" /></a>
  <a href="https://github.com/comicchang/magpie-quota-sd/actions/workflows/build.yml"><img src="https://github.com/comicchang/magpie-quota-sd/actions/workflows/build.yml/badge.svg?branch=eva-custom" alt="CI Status" /></a>
  <img src="https://img.shields.io/badge/Stream%20Deck%20SDK-v3-38bdf8.svg" alt="Stream Deck SDK v3" />
  <img src="https://img.shields.io/badge/Node.js-24-5ee39b.svg" alt="Node.js 24" />
  <img src="https://img.shields.io/badge/Upstream-gcnwm%2Fmagpie--quota--sd-64748b.svg" alt="Upstream Fork" />
</p>

<p align="center">
  <a href="README.md">English</a> | <b>简体中文</b>
  &nbsp;·&nbsp;
  <a href="#架构总览">架构总览</a>
  &nbsp;·&nbsp;
  <a href="#快速开始">快速开始</a>
  &nbsp;·&nbsp;
  <a href="#使用说明">使用说明</a>
  &nbsp;·&nbsp;
  <a href="#目录结构">目录结构</a>
  &nbsp;·&nbsp;
  <a href="#许可与致谢">许可与致谢</a>
</p>

## 简介

**Quota for magpie（`eva-custom`）** 是上游 [`gcnwm/magpie-quota-sd`](https://github.com/gcnwm/magpie-quota-sd)（MIT，© Zois Li）的定制分支，在保留上游单请求快照广播与帧去重能力的基础上，新增 1995 年 **EVA HUD** 高对比度卡片主题、**24 小时消耗火花线与纯倒计时 ETA**，以及严格双门控的 **AGY Gemini 专属配额采集器**。

所有配额默认通过你本地或内网自建的 [magpie](https://usemagpie.ai) 网关读取缓存值（`GET /v1/magpie/quotas?kept=1`），不会主动向模型供应商发起额外请求。可选的 `agy usage --json` CLI 采集仅在**同时满足**「存在活跃 Antigravity 会话」且「macOS 明确处于解锁状态」时执行（失败默认闭合）。

<a id="架构总览"></a>
## 架构总览

<p align="center">
  <img src="docs/assets/architecture-overview.svg" alt="magpie-quota-sd eva-custom 架构总览图" width="100%" />
</p>

## 核心特性

| 能力 | 说明 | 对应源码 |
| --- | --- | --- |
| **单请求快照广播** | 将错峰槽位定时器合并为单次网关请求，并向所有活跃按键/旋钮即时广播快照。 | [src/actions/usage.ts](src/actions/usage.ts) |
| **EVA HUD 矢量渲染** | 144×144 base64 SVG 卡片，统一 MAGI Amber 边框、DIN Condensed KPI 大字、10 段能量条、低额红警（`≤10%`）及陈旧帧降亮（`opacity=".55"`）。 | [src/render.ts](src/render.ts) |
| **24h 曲线与纯倒计时** | 结合 `/v1/magpie/quotas/history?days=7` 与 `/v1/magpie/usage?period=today` 回退曲线，复位倒计时严格仅显示时长（`XhYYm`、`XdXh`、`Xm`）。 | [src/quota.ts](src/quota.ts) |
| **双门控 AGY 采集器** | 只读调用官方 `agy usage --json`，要求活跃 Herdr/本地 AGY 进程 + macOS 解锁双门控，最小冷却 5 分钟，仅解析 Gemini（排除 `3p-*` Claude/GPT 桶）。 | [src/agy.ts](src/agy.ts) |
| **帧去重与失败重试** | 跳过未变化的 `setImage` / `setFeedback` IPC 推送，推送失败自动在下一次绘制重试。 | [src/actions/usage.ts](src/actions/usage.ts) |
| **脱敏与 CI 门禁** | `test/hygiene.test.ts` 在本地与 CI 中自动拦截个人路径、私网 IP 及白名单外二进制入库。 | [test/hygiene.test.ts](test/hygiene.test.ts) |

<a id="目录结构"></a>
## 目录结构

| 路径 | 职责 |
| --- | --- |
| `src/plugin.ts` | Stream Deck SDK v3 入口与全局设置注册 |
| `src/quota.ts` | magpie 网关请求、缓存、窗口排序与火花线/ETA 遥测构造 |
| `src/agy.ts` | 双门控 Gemini 专属 `agy usage --json` 采集器及 24h 本地历史缓存 |
| `src/render.ts` | EVA HUD SVG 渲染器（正常/警戒/待机/加载/离线状态） |
| `src/actions/usage.ts` | 多槽位调度、快照广播、桌面端 GUI 唤起及帧去重 |
| `dev.s2m.magpie-quota-sd.sdPlugin/` | 插件清单、图标、旋钮布局及属性检查器 UI |
| `test/` | Node 测试运行器（`run.mjs`）、动作测试、AGY 测试及卫生门禁测试 |
| `scripts/deploy_remote.sh` | 脱敏后的 macOS OpenDeck 远程部署脚本（无 `DEPLOY_HOST`/`$1` 时默认中止） |
| `docs/assets/` | 矢量架构图（`architecture-overview.svg`）与展示横幅 |
| `.github/` | CI 工作流（`build.yml`）、PR/Issue 模板与 `CODEOWNERS` |

<a id="快速开始"></a>
## 快速开始

### 环境要求

- Node.js 24+ 与 `pnpm` 12+
- Stream Deck 7.1+（macOS 13+ / Windows 10+）或 OpenDeck
- 正在运行的 [magpie](https://usemagpie.ai) 网关（默认 `http://127.0.0.1:3425`）

### 构建与离线验证

```sh
pnpm install --frozen-lockfile
pnpm run typecheck
pnpm test
pnpm run build
```

也可通过 `Makefile` 一键执行：

```sh
make check          # 执行 typecheck + test + build
make validate       # 校验 Stream Deck 插件清单
make pack           # 打包至 dist/dev.s2m.magpie-quota-sd.streamDeckPlugin
```

### 链接至 Stream Deck

```sh
pnpm run sd:link
```

### 远程 OpenDeck 部署（可选，macOS）

`scripts/deploy_remote.sh` 在未显式传入目标 SSH 主机时直接报错退出：

```sh
DEPLOY_HOST=<your-ssh-host> scripts/deploy_remote.sh
# 或：
scripts/deploy_remote.sh <your-ssh-host> [remote-home]
```

支持环境变量覆盖：`REMOTE_HOME`、`REMOTE_PLUGIN_DIR`、`REMOTE_LOG_FILE`、`REMOTE_LAUNCH_AGENT`、`WAIT_SECONDS`。

<a id="使用说明"></a>
## 使用说明

将 **Quota for magpie → Usage** 拖放到按键或旋钮，在属性检查器中设置：

| 设置项 | 说明 |
| --- | --- |
| **Account** | 要显示的账号、订阅计划或 API Key（留空则自动选第一个有读数的账号）；前缀 `antigravity|` 用于 AGY 待机/Gemini 槽位。 |
| **Window** | 最紧窗口优先（auto）、`5 hours`、`7 days / weekly`、`Balance` 或账号自有窗口。 |
| **Show** | 显示剩余比例（`remaining`）或已用比例（`used`）。 |
| **Every (s)** | 轮询间隔（秒，最小 `15`，默认 `60`）。 |
| **Gateway** | magpie 网关地址（默认 `http://127.0.0.1:3425`，全局共享）。 |
| **Gateway key** | 远程网关访问密钥（仅保存在本机 Stream Deck 设置中）。 |

| 操作 | 按键（`eva-custom`） | 旋钮 |
| --- | --- | --- |
| 短按 / 轻触 | 打开 magpie 桌面端 GUI（或回退打开网关 URL） | 切换下一个窗口 |
| 长按（≥600ms）/ 按下旋钮 | 强制向供应商重新拉取实时读数 | 强制向供应商重新拉取实时读数 |
| 旋转 | — | 切换显示窗口 |

## 文档与治理

- [CHANGELOG.md](CHANGELOG.md) — 版本与分支变更记录
- [ROADMAP.md](ROADMAP.md) — 已完成、进行中与规划路线图
- [CONTRIBUTING.md](CONTRIBUTING.md) — 分支策略、本地校验与卫生规范
- [SECURITY.md](SECURITY.md) — 数据边界、门控安全与漏洞上报方式
- [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) — 社区行为准则
- [NOTICE](NOTICE) — 上游与第三方开源组件归属声明

## 隐私说明

插件仅与用户配置的 magpie 网关通信（以及在双门控通过时调用本机官方 `agy usage --json` CLI），不收集任何遥测或统计信息。网关密钥仅存储在本地 Stream Deck / OpenDeck 设置中。

<a id="许可与致谢"></a>
## 许可与致谢

- 本项目基于 [MIT License](LICENSE) 分发。
- 上游项目：[`gcnwm/magpie-quota-sd`](https://github.com/gcnwm/magpie-quota-sd) — Copyright (c) 2026 Zois Li（MIT）。
- 定制增强维护于 `eva-custom` 分支。
- 内置属性检查器组件 `sdpi-components` v4.0.1（MIT，© Corsair Memory Inc.）包含 Lit（BSD-3-Clause，© Google LLC），详见 [NOTICE](NOTICE) 与构建生成的 `dev.s2m.magpie-quota-sd.sdPlugin/bin/THIRD_PARTY_NOTICES.txt`。

<details>
<summary>⚡ EVA 同步率彩蛋 · 键帽配色释义</summary>

- **绿色 HUD（同步良好）**：剩余额度充裕，LCL 浓度稳定，请继续放心烧 Token。
- **琥珀警戒（同步率下降）**：5h/7d 窗口逼近阈值，建议切流或错峰。
- **暴走归零（活动限界）**：额度耗尽或网关失联，键帽转入暗态节流，等待下一次重置窗口恢复同步。

</details>
