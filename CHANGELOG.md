# Changelog

## 0.2.3 — 2026-12-24

- 兼容性修复：`engines.dsh` 从 `>=0.2.1-rc.5 <0.4.0-0` 放宽到 `>=0.2.1-rc.5 <0.5.0-0`，允许 DSH 0.4.x。当前 0.4.0-alpha.1 上安装旧 0.2.2 时会被 `incompatible-version` 拒绝，0.2.3 可正常安装；运行时源码未改。
- 逐项核对 DSH 0.4.0-alpha.1 的实际源码：`systemPrompt.section()` / `getSectionOrder()` 签名未变（`DEPLOYMENT_PERSONA_SUFFIX` 仍为 10200、`TEAM_POLICY` 仍为 600）；`agent/pre-step` 仍返回 `{ kind: 'enter', messages }`，监听器使用 `{ prepend: true }` 对象选项符合 0.4 的 `EventOptions` 变更；`webServer.register({ kind: 'exact', path, handler, auth })`、`__ModuleLoader__.load`、`plugins.bundle.config`、`locale.register()` / `bind()` 均保持原用法。
- 隔离 Web profile 实测通过（DSH 0.4.0-alpha.1）：安装本地 `0.2.3` 后插件页出现“语言策略”且组件“运行中”；三个开关可读写并持久化到 `$DSH_HOME/dsh-language-policy/config.json`；未鉴权 config 路由返回 401；浏览器控制台无错误。临时验证插件调用真实 `ctx.systemPrompt.assemble({})`，得到 `policy:response-language-lead` order 1、`policy:response-language-team` order 601、`policy:response-language` order 10201 三处 `interpolate: false` 中文 section；运行中的 `agent/pre-step` 监听器（prepend）返回一条 `dsh-language-policy` user `notice`，带新 id 与 `<system-reminder>` 包裹。隔离 profile 没有模型凭据，未发真实模型请求。
- 冒烟测试扩到 89 项：版本范围断言改为接受 `0.4.0-alpha.1`、`0.4.0-rc.1`、`0.4.0`，拒绝 `0.5.0-0` / `0.5.0`。

## 0.2.2 — 2026-12-16

- 修复「每步提醒开着却只在会话开始时出现一次」：`RuntimeContextProjection.project()` 在整份 runtime-context 快照与上次保留值相同时不提交新消息（0.3.0-rc.2 的 `src/runtime-context.ts` 按 sections 深比较，0.2.1-rc.5 的 `lib/index.js` 按渲染文本比较，均如此；0.3.0-rc.2 实测 30 步与 154 步的会话都只有 1 条带提醒的 runtime-context），而插件原先用 `systemPrompt.context()` 注册的是固定文本，去重后后续步骤不再追加。改为在 `agent/pre-step` waterfall（`prepend: true`，`await next()` 之后）向 `decision.messages` 追加一条独立的 user 角色 `<system-reminder>` 通知；每条都有新的消息 id 和 `source: { kind: 'dsh-language-policy', form: 'notice', summary }`，不依赖快照去重更新。与上游 `dsh-latest-reminder` / `dsh-repeat-tool-reminder` 同一注册方式；`@deepseek-ai/dsh-agent-loop@0.2.1-rc.5` 已核对也带 `agent/pre-step`，0.2.x–0.3.x 均可用。
- 提醒文案更有针对性：`语言策略提醒（本步生效）：推理与回复一律使用简体中文。英文的工具输出、代码、日志和报错不改变语言策略。` 仍可通过 `reminderText` 行配置覆盖。
- 不再向 `systemPrompt.context()` 注册任何内容；`reminder` 开关现在控制 pre-step 通知是否追加，每步实时读取，切换即生效。旧会话历史里已存在的 runtime-context 快照不会被改写，前缀缓存不受影响；每步新增的提醒消息是追加在末尾的独立消息（约 50 token/步，随步数累积）。
- 冒烟测试扩到 85 项：覆盖 `agent/pre-step` 监听器注册与 `prepend`、首步/后续每步都产生不同 id 的提醒消息、消息形态（user 角色、system-reminder 包裹、notice 来源）、追加顺序、reject/abort 透传、实时开关、自定义/空白文案与闭合标签转义。隔离实例（DSH 0.3.0-rc.2）端到端 2 步会话实测写出 2 条 `dsh-language-policy` notice（每步 1 条）。

## 0.2.1 — 2026-12-12

- 兼容性修复：`engines.dsh` 由 `>=0.2.1-rc.5 <0.3.0-0` 放宽到 `>=0.2.1-rc.5 <0.4.0-0`。DSH 0.3.0-rc.1 上插件此前被判 `incompatible-version` 整包跳过（`dsh: skipping profile bundle "@xia-sc/dsh-language-policy"`），现在可正常激活。
- 运行时代码无改动：逐行核对 0.3.0-rc.1 的 `systemPrompt.section()` / `getSectionOrder()` / `context()`（只新增可选 `required`，`DEPLOYMENT_PERSONA_SUFFIX` 仍为 10200）、`webServer.register()` 与 `auth: 'required'`、Client 的 `__ModuleLoader__` 工厂形态、`plugins.bundle.config` 槽位，均与本插件用法一致；v0.2.3-alpha.2 → v0.3.0-rc.1 的升级指引没有一条命中本插件表面。
- `test/smoke.mjs` 新增版本范围断言：`0.3.0-rc.1` / `0.3.0` / `0.2.3-alpha.2` / `0.2.1-rc.5` 被接受，`0.4.0-rc.1` 被拒绝，并随附一个最小 SemVer 比较器（不引入依赖）。

## 0.2.0 — 2026-11-24

- 插件页配置：新增 `client.js`，以 `plugins.bundle.config`（key 为包名）注册表单，配置直接显示在组合包详情页的描述与组件列表之间，与 cc-studio 等插件同层；表单提供首段、团队段、每步提醒三个开关。Host 侧新增鉴权路由 `/dsh-language-policy/config`（GET/POST）与 `$DSH_HOME/dsh-language-policy/config.json`；三个 section 与每步提醒的 text 改为读实时状态，切换后下一步装配即生效，不重载插件。
- 冒烟测试扩到 65 项，覆盖 live 开关、状态持久化、行配置种子与 manifest 的 client 声明。
- 新增三处覆盖，形成首、中、尾加每步提醒的四层结构：`policy:response-language-lead`（persona 之后，order 1）、`policy:response-language-team`（`team:policy` 之后，order `TEAM_POLICY + 1`，回退 601）、`policy:response-language-check`（每步 runtime context，order 300）。
- 配置新增 `lead`、`team`、`reminder` 三个开关，以及 `leadText`、`teamText`、`reminderText` 三个文本覆盖；`test/smoke.mjs` 扩到 54 项断言。
- 实测缓存（DSH 0.2.3-alpha.2、commandcode/deepseek-v4.1-flash）：静态 section 变化只让每个活跃会话全前缀 miss 一次（当前会话 step 12 `inputTokens 174041 / cacheReadTokens 0`），之后 step 13 恢复命中（`inputTokens 1601 / cacheReadTokens 173952`）；每步 runtime context 追加在末尾，多步子会话 step 2/3 仍命中（`cacheReadTokens 23680 / 24320`）。
- 实测语言效果：对工具类任务的 reasoning 仍无改善——英文 user prompt 下子会话推理仍全英文，即便系统提示同时带三处中文策略和每步提醒。结论是位置与重复不是 reasoning 语言的瓶颈，后续需要 few-shot 或请求级手段，见 README「效果对照」。
- 兼容性验证：DSH desktop 0.2.3-alpha.2（desktop profile 已加载插件行；当前会话 `system/message` 共 24 个 section，末位 `policy:response-language` order 10201、state active，策略文本在场；`DEPLOYMENT_PERSONA_SUFFIX` 仍为 10200，`section()` / `getSectionOrder()` / `ctx.effect()` 签名未变）。v0.2.2-rc.1 → v0.2.3-alpha.1 的 75 条破坏项命中 2 条（章节化 `system/message`、Loader 条目校验），均不需要改运行时代码。见 README「兼容性」。
- 文档：README 的提示词落地检查脚本改为解析 0.2.2-rc.5 起的章节化 `system/message`（按 `source.sections` 的 `contentIndex` 取正文），旧写法取 `content[0]` 会误报「无策略段」。
- 兼容性验证：DSH desktop 0.2.2-rc.1（插件行 active、系统提示词含策略段、`DEPLOYMENT_PERSONA_SUFFIX` 仍为 10200、section API 未变），见 README「兼容性」；无运行时代码改动。

## 0.1.1 — 2026-11-04

- 发布链路改为 GitHub Actions + npm Trusted Publishing（OIDC），发布自动附带 provenance，不再使用长期 npm token。
- README 增加 npm version / license / publish 徽标。
- 无运行时代码变化。

## 0.1.0 — 2026-11-04

- 首个版本：Host-only bundle，通过 `ctx.systemPrompt.section()` 在系统提示词末尾（persona suffix 之后）注入简体中文语言策略。
- 全局 section，主 agent、Agent Teams teammate、subagent 均生效。
- 配置：`enabled`（关掉做 A/B 对照）、`text`（覆盖默认文本）。
- 附带静态冒烟测试（`test/smoke.mjs`）与 A/B 实验工具（`tools/`）。
