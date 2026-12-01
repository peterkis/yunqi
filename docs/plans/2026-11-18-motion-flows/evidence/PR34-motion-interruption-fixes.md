# PR #34：业务确认、主题中断与动画准备成本

本轮针对 `fed8ff819439f56565cd44b53afb642da6c0bc45` 的五项独立审查发现继续修复。
工作分支为 `feat/workbench-interactions`，开始时工作树干净。
保留此前跨出生资料历史隔离、隐藏会话揭示、替换中的答卷保护和键盘焦点修复。
未改变规则、API、业务时间、持久化边界或帧率降档阈值。

## 根因与处理

| 发现 | 根因 | 本轮处理 |
| --- | --- | --- |
| 确认清空后立即后退仍能恢复资料 | 业务回调存入 280ms 视觉退出定时器；组件卸载取消该定时器 | 确认处理器同步锁定首次决定并执行业务回调，独立退出回调只清理画面。替换立即发起请求，成功后才清理旧答案；失败保留旧会话。 |
| 年份历史返回仍盖着上一年的主题图层 | 同区域 POP 先走提前返回，没有结束当前旧画面 | 历史 key 变化的 POP 提交在区域判断前结束旧转场。 |
| 主题图隐藏后仍因无关负载降档 | 输入只改 host 透明度，动画和采样寿命继续 | 取消已不可见的 picture 动画并完成其生命周期；仍可见的 live entrance 保留至真实结束。 |
| 首次交互同步准备所有样式 | 样式 WeakMap 只有转场创建时才填充 | full 档在 load、首帧之后请求空闲准备同一个缓存；早到交互、无 idle API、新增样式表仍按需准备。 |
| 出生抽屉逐帧重算整棵表单样式 | 可继承的动画进度自定义属性每帧变化 | 使用面板 transform 与独立遮罩 opacity；拖动只写这两项，释放时只采样一次起点。 |

抽屉仍保留 50ms 延迟、400ms easeOutCubic 入场和 600ms easeInOutCubic 退出。
300ms 的性能采样窗口不等于动画总时长。可见终态、拖动回弹、焦点和点击能力继续由功能检查验证。

确认清空的真实浏览器检查发现并保留了本轮中间版本的焦点回归：
资料已经立即清理，但仍开启的 modal 使新表单挂载时的聚焦无效。
确认分支改为先 `dialog.close()` 再执行业务回调；display/overlay 离散过渡保留不可交互、读屏不可见的原 DOM 退出像素。取消保留原有退出及回焦时序。旧视觉尾段用局部 id 与 confirmed 状态识别，既不挡后续新提交，也不能在旧退出结束时清除新确认框。确认后的卸载不再向旧 opener 回焦。最终检查与原失败分别记录。

## 定向 RED → GREEN

原始记录留在工作树的忽略目录，不覆盖独立审查的任何文件。

| 检查 | 原始失败 | 修复后定向结果 |
| --- | --- | --- |
| clear / replace 后立即 Back | `.artifacts/pr34-dialog-confirmation/red-01.log` 和 `red-02.log` 各 2 FAIL，exit 1 | 初步同步业务版本 2 PASS；保留视觉退出版本 32 PASS，3 文件，exit 0（`green-02.log`） |
| 原生 modal 的焦点所有权 | 浏览器 `browser-confirmation-focus` 1 FAIL，exit 1；新年输入 10 秒内始终 inactive | 后续最终结果单独记录 |
| POP 旧主题图层 / 隐藏尾段 | `.artifacts/pr34-theme-lifetime-red.log`：6 FAIL、4 PASS；`pr34-theme-empty-red.log`：2 FAIL | `pr34-theme-lifetime-related-green.log`：9 文件、134 PASS、exit 0 |
| 空闲预备缓存 | `.artifacts/pr34-motion-fixes-fed8/style-red.log`：2 FAIL、5 PASS、exit 1 | `style-green.log`：3 文件、20 PASS、exit 0 |
| 抽屉生命周期 | 同一组生命周期测试先在旧实现 5 PASS | `.artifacts/pr34-sheet-optimization/lifecycle-candidate.log`：5 PASS；实际样式几何另由浏览器检查 |

主题扩展单测首次运行另有 5 项 fixture 失败（129 PASS）：旧的整模块 mock 没有新增的
`skipActiveOutgoingViewTransition` 导出。只补全 mock 后 134 项通过，原日志
`pr34-theme-lifetime-related.log` 保留。

## 浏览器迭代记录

全部使用仓库 runner、真实本地 Fastify + tyme4ts、独占回环端口和 bundled Chromium。
动态检查不更新静态截图基线，不增加 retry，也不放宽原时长、几何或焦点断言。

- `browser-confirmation-focus`：1 FAIL，exit 1，暴露清空后的真实 modal 焦点问题。
- `browser-theme-sheet`：15 PASS、2 SKIP、1 FAIL，exit 1。抽屉四条路径 × 三档共 12 项全部通过；
  主题 wheel 和 reduced/off 年份返回通过。full 年份用例在 POP 前读取旧年时失败，
  因测试直接在 host 查询 closed shadow 内的内容。
- `browser-theme-oracle-fixed`：full 两项 PASS，exit 0。测试保存原 `attachShadow` 返回引用，
  不改变 shadow mode，并断言仍为 closed；保留旧年必须为“乙巳”的前置断言。
  随后将真实圆形暂停于 80ms，检查首个恢复“甲辰”的帧没有旧图层。
- wheel 用例在首个 post-input rAF 前检查已删除旧层并结算样本，再加入 12 × 28ms 的无关负载，
  断言终值不再改变。可见前缀本来已经慢的判定不会被测试强行改写。

以上报告及 cleanup 记录均在 `.artifacts/pr34-motion-fixes-fed8/`。
阶段性成功不替代最终全量门禁和实际生产产物验证。

焦点与后续意图补充单测先记录 `focus-ownership-red.log` 的 4 项失败。第一次 GREEN 尝试的
`focus-ownership-green-01.log` 另有 5 项失败：新增确认框的数值 key 与兄弟录入表单 key 冲突，
并出现 React duplicate-key 警告。确认框 key 改为 `impact-${id}` 后，
`focus-ownership-green-02.log` 为 3 文件、29 PASS、exit 0；不是忽略选择器或警告。

`browser-confirmation-fixed` 的 12 条中断路径全部通过，另 6 条焦点采样失败，整体 exit 1。
解码原附件确认仅 index 0（点击后 0–0.2ms）仍为 open；该 target listener 的 queueMicrotask
早于 React 委托 click 处理，不能作为业务提交后的帧。后续全部帧 closed，留存画面全部 inert、
aria-hidden、pointer-events:none。clear 的首个 rAF 已聚焦新年输入；replace 首个 B 帧
分别在 178.1 / 123 / 133.6ms 聚焦结果。仅将首样本调度改为 requestAnimationFrame，
其余断言和产品保持不变，原失败与 `focus-trace-microtask-diagnosis.{md,json}` 保留。
`browser-confirmation-focus-raf` 的三档清空 / 快速替换焦点共 6 项全部 PASS，exit 0（PID 29912，24.91s）。

## 生产产物与性能协议

不可变基线来自 `.artifacts/focus-replacement-imte3e/`。
其旧 build.json 的 HEAD 记录为父提交加工作树修改，不能单独作为 fed8ff8 的证明；
本轮同时核对 `.artifacts/pr34-motion-audit-cld7np/verified-commit.json` 的明确绑定：

- EXE SHA-256：`84796ff5c946dc7979c508db6e81e693520ff1ff799a8f2c9caf0fe1ebd2c9d0`。
- 主 JS：`index-Dwb8vP89.js`，SHA-256 `b307d553519422baa0d551ffaa3e3ade9a394acea91ffd303580d72a82bb8a18`。
- 主 CSS：`index-Bj3zDyme.css`，SHA-256 `6d34363dba81691e37c028854caf9b9bdce231b9b7ba009496f10838545cf330`。

候选产物使用隔离的 Cargo 构建缓存、锁定依赖与单独 release/dist 目录；本次复用已有缓存，不把它表述为全新冷构建。
运行时加载的 JS/CSS 必须与冻结 dist SHA-256 一致。原生检查实际改变 Windows 窗口到
400×640 WebView 视口，记录运行时和 DPI，不用仅修改 DevTools viewport 代替原生尺寸。

性能按 6 对交替 AB/BA 串行测量，两版各自使用新进程及新 profile。
首次主题点击在 fresh document、4× CPU 限速、相同加载后观察窗口下测量；
真实 idle 回调中发生样式复制的完整耗时与 replaceSync 解析耗时分开记录。
这不是原生进程冷启动测量，也没有手工填充 WeakMap 或伪造预热。
抽屉在 1× 和 4× 下各有 6 对，trace 使用点击后 90–390ms 窗口，
记录 UpdateLayoutTree、受影响元素、Paint 和 rAF P95，并比较终态几何。
原始 trace、失败轮次和清理结果保留。只结束本轮启动的进程。

空闲准备是尽力而为：回调执行中的同步工作不能被后来的输入抢占；
若 idle 到达时页面隐藏，本次预备跳过，前台首次操作仍有按需路径。
样式工作减少只说明主线程余量变化，不自动等同于更高帧率或所有场景更快。

## 独立复核发现的准备态边界

只读复核进一步发现：产品 `PanelBrowserRouter` 在跨区域 POP 中先创建新 slide，再通过
`update → flushSync` 提交路由。如果提交时无条件取消全局 active，取消的是尚在准备的新转场；
随后旧实现继续 mount，已停止的 finish 又不再清理它。新增真实产品路由的四个 Back/Forward
用例及一个 update 内嵌套替换用例均失败（`pop-ownership-red.log`：5 FAIL、8 PASS、exit 1）。
修复将历史清理限定为已经播放的旧转场，并防止 update 期间已停止的转场在返回后继续挂载。
`pop-ownership-green.log` 的最终定向结果为 10 文件、139 PASS、exit 0。
同区域旧主题仍被清理，跨区域新转场及同步嵌套取消均正确收尾。
最终源码另经只读复核，未发现其余阻塞项；真实 CSS 和 WebView2 行为仍由下节执行结果确认。

## 最终验证结果

### 根命令门禁

根命令按单 worker 串行运行，原始退出状态分别保存在
`.artifacts/pr34-motion-fixes-fed8/gates.json`、`gates-followup.json` 与 `gate-summary.json`。

| 命令 / 阶段 | 结果 | 时间 | 原始日志 |
| --- | --- | --- | --- |
| `pnpm test` | PASS，exit 0；其中 Workbench 为 105 文件、943 项 | 438.01s | `test.log` |
| 首次 `pnpm typecheck` | FAIL，exit 1；新增主题历史 fixture 返回类型不匹配 | 16.25s | `typecheck.log` |
| 修正 fixture 后 `pnpm typecheck` | PASS，exit 0 | 14.33s | `typecheck-followup.log` |
| `pnpm test:coverage` | PASS，exit 0；Workbench 105 文件、943 项再次通过 | 445.23s | `test-coverage-followup.log` |

首次 typecheck 的 TS2345 来自 `PanelNavigation.theme-history.test.tsx`：
`host` 与 `picture` 两处变量声明为 `HTMLElement`，但 mock 的实际
`document.createElement('div')` 和 `createOutgoingVisual` 返回契约都是 `HTMLDivElement`。
只将这两处 fixture 声明改为准确类型，没有宽泛 cast，也没有修改产品行为。
首次根测试早于这项纯类型修正；后续完整 typecheck 和 coverage 使用修正后的测试。
原失败日志保留，不改写成首次门禁全部通过。

Coverage 的包级最终百分比为：

| 包 | Statements | Branches | Functions | Lines |
| --- | ---: | ---: | ---: | ---: |
| domain | 95.51 | 93.60 | 100.00 | 97.18 |
| client | 100.00 | 100.00 | 100.00 | 100.00 |
| service | 96.72 | 87.09 | 100.00 | 97.68 |
| workbench | 92.55 | 89.31 | 94.47 | 94.60 |

### 第一轮完整浏览器：保留 exit 1

完整浏览器进程 PID 28724 自然结束，进程总耗时 4020.26s，**exit 1**。
`browser-full/results.json` 记录 37 文件、874 个用例：
**817 PASS、56 条件 SKIP、1 FAIL、0 flaky**；Playwright 记录的运行时为 4005.72s。
bundled Chromium 版本为 **156.0.8078.4**，继续使用真实本地 Fastify + tyme4ts 与
Vite 同源代理。`browser-full/environment.json` 为 `cleanupPassed: true`、`cleanupErrors: []`。
这些结果与 `browser-full.log` 均位于 `.artifacts/pr34-motion-fixes-fed8/`。

| 项目 | PASS | SKIP | FAIL |
| --- | ---: | ---: | ---: |
| flows-chromium | 219 | 0 | 1 |
| flows-reduced-chromium | 194 | 26 | 0 |
| flows-off-chromium | 194 | 26 | 0 |
| motion-capability-chromium | 24 | 4 | 0 |
| 六个 panel / workstation 视觉项目 | 各 28，共 168 | 0 | 0 |
| top-notch | 18 | 0 | 0 |

`before-browser-full.json` 与 `after-browser-full.json` 的 26 个记录文件 SHA-256 全部一致，
HEAD 未变；因此整轮完整浏览器使用同一份冻结的源码与测试。
以下旧断言只在进程退出、结果和 cleanup 固化之后才修改。

唯一失败为 `theme-reversal.flows.spec.mjs` 的
`reversing after another real keyboard focus keeps the exposed palette instead of reviving an old circle`。
真实 Tab 焦点中断后，旧断言仍要求 `[data-motion-outgoing]` 存在且 opacity 为 0；
本轮契约已改为取消不可见 picture 并立即移除其 host，故报 element(s) not found。
本次失败发生在该用例的后续像素、600ms 时长与完整半径检查之前；这些后续检查不能计为本轮通过。
修正只把该旧观察断言改为 host 数量 0 并添加解释，保留后续像素、时长和半径断言，
不修改产品代码。三档定向复验单独记录，不能与本轮拼成一次完整全绿运行。

完整运行中另外核实：

- `birth-cross-session.flows.spec.mjs` 三档共 36 项全部 PASS，保留跨资料历史、后台响应及替换焦点覆盖。
- `motion.flows.spec.mjs` 的 `records a first theme or history transition only after actual playback`
  在 full 项目 PASS，其余三个适用性不符的项目条件 SKIP，真实历史转场没有在播放结束前写入采样结果。
- `20x CPU tab transitions report the in-flight downgrade (environment-related)` 在 full 项目 PASS，
  `20x-cpu-motion-observation` 及两次 tab 观察附件实际记录 `level: reduced`、`stored: frame-in-flight`。
  这是 20× 限速的环境相关控制，使用既有 soft assertion；其余三个项目条件 SKIP。
  它不等于所有普通设备都必然出现同样降档，也不替代主题单测中的确定性慢帧控制。

### 主题反转定向复验：独立 exit 0

旧断言修正后，单 worker、零重试执行 `theme-reversal.flows.spec.mjs` 的 full / reduced / off
三档项目。PID 8348 自然结束，**5 PASS、10 原条件 SKIP、0 FAIL、0 flaky，exit 0**；
Playwright 运行时 15.67s，命令从 `2026-12-01T18:03:58.8958210Z` 到
`2026-12-01T18:04:15.4510384Z`。

五条 full 用例分别验证浅色反转、深色反转、连续反转、真实键盘焦点中断后重新反转，
以及最后一次圆形完成前持续采样。此前失败用例的像素一致、完整半径与 600ms 时长断言本次均已执行并通过。
reduced / off 的十项仍按原适用条件跳过，没有新增 skip、重试或放宽像素 / 时长 / 半径断言。
`browser-theme-reversal-followup/environment.json` 为 `cleanupPassed: true`、`cleanupErrors: []`。
命令、日志和结果分别保存在 `browser-theme-reversal-followup-command.json`、
`browser-theme-reversal-followup.log` 和 `browser-theme-reversal-followup/results.json`。

这是修正测试观察契约后的独立定向复验；没有重跑整套 874 项，
第一轮完整浏览器的 **817 / 56 / 1、exit 1** 保持原样。

### 候选生产产物

Windows 候选构建 exit 0；`.artifacts/pr34-motion-fixes-fed8/build.json` 记录冻结源码与产物。
本次复用 `.artifacts/verify-42-followup/native-cache` 的 Cargo 缓存，产物复制到本轮独立的
`release/` 与 `dist/`，没有覆盖不可变基线。候选的关键 SHA-256 为：

- EXE：`2d5a7847544f4ccf5bb958f1ec71bc00153792c4ed1df52370a47aafc529c4e4`。
- 主 JS：`index-B1iZAk1-.js`，`b681e47e54f4a544e71373cb7f4dc63d3c7d3f59a45b4c73f3deac8c33c86e30`。
- 主 CSS：`index-moG99p4u.css`，`fad9c63a27269e65e95e15c015c132a1a1c79a6382d5f150fe3219e88747fad0`。

以下两组原生回归均在场景开始前核对候选 EXE 以及实际运行时主 JS / CSS 与冻结 dist 一致，
`assetsVerifiedBeforeScenarios: true`。实际内核为 **WebView2 158.0.4370.45**，
通过 Windows 窗口尺寸调整得到 **400 × 640、DPR 1、document.hidden=false**；
不是仅改变 CDP 模拟视口。每组拥有独立宿主与 profile，真实本地 Rust 服务交付结果。

### 原生确认操作：14 项 PASS

`runs/confirmation-candidate-01/native-results.json` 为 `status: PASS`，14 项全部通过，
`failures: []`、`errors: []`。其中 12 项覆盖确认后 Back / Forward，另两项观察正常完成时的焦点。
原生回复没有挂起或替换；实际 Windows 确认点击与 POP 的时间差如下，设定的 POP 延迟与实测间隔分别记录：

| 动效 / 设定的 POP 延迟 | 确认清空 → POP | 确认替换 → POP |
| --- | ---: | ---: |
| full / 0ms | 42.9ms | 32.4ms |
| full / 80ms | 92.9ms | 100.5ms |
| full / 180ms | 194.5ms | 208.0ms |
| full / 400ms | 424.4ms | 426.4ms |
| reduced / 80ms | 111.4ms | 106.4ms |
| off / 80ms | 101.5ms | 93.1ms |

两条正常焦点路径各记录 46 帧。清空后的首个 rAF 在点击后 **14.0ms**，
已经聚焦新表单“年”输入；确认 dialog 仍留有退出像素，但 `open=false`、`inert=true`、
`aria-hidden=true`、`pointer-events:none`。替换的首帧 **5.5ms** 已释放 modal；
首个显示新资料的帧在 **30.4ms**，焦点已在新结果段落，退出画面仍存在。
这两项直接检查了真实原生 modal 释放与下一处焦点获得之间的顺序。

该组 `cleanup.json` 的 test / cleanup 退出码均为 0。宿主正常关闭（`forcedTermination=false`）；
创建时间与进程句柄核对归属后，仍存活的 WebView2 **PID 25520** 由包装器终止。
`remainingOwnedWebviews: []`、`errors: []`。因此本组不能描述为所有子进程均自然退出。

### 原生主题历史与隐藏后负载：1 + 6 项 PASS

`runs/theme-candidate-01/native-results.json` 为 `passed: true`，年份 1 项、wheel 6 项，
`failures: []`。年份路径先验证 closed shadow 副本为“乙巳”，再从 2025 返回 2024；
第一个观察到的“甲辰”结果帧位于 POP 后 **9.8ms**，路径为 `/yunqi/year/2024`，
`oldConnected=false`、`phase=null`。实际主题点击至 POP 为 **85.8ms**。
`theme-year-first-restored.png` 用于观察年度结果卡与主题旧图层；年份选择器保留原有字形退场，
本截图未新增实测或断言实际 select.value。

主题点击与 wheel 均为真实 Windows 输入，事件记录为 trusted。
年份返回沿用原审查的脚本 `history.back()` 路径；本轮没有执行可选 Alt+Left，
因此不把此结果扩展成 Windows 返回快捷键或鼠标侧键验证。

wheel 按 `[0, 28, 0, 28, 0, 28]` 执行 **3 对隐藏后负载控制**。
每次旧图层隐藏后才加入 12 个后缀 rAF 回调；压力项每个回调执行 28ms 无关工作。
这不是下节版本间的 6 对 AB/BA 性能对照。六次可见前缀均有 11–12 帧，
独立 rAF 观察的平均间隔为 **16.66–16.68ms**，没有大于 50ms 的间隔。
六次最终缓存与动效均为 **full**；缓存均在首个后缀回调前写入，届时旧 host 已移除：

| 对次 / 每帧额外工作 | 前缀平均间隔 | wheel → 缓存 full | wheel → 首个后缀回调 | 最终档位 |
| --- | ---: | ---: | ---: | --- |
| 1 / 0ms | 16.66ms | 0.9ms | 1.3ms | full |
| 1 / 28ms | 16.67ms | 0.4ms | 0.5ms | full |
| 2 / 0ms | 16.66ms | 0.5ms | 0.7ms | full |
| 2 / 28ms | 16.68ms | 0.5ms | 0.6ms | full |
| 3 / 0ms | 16.67ms | 0.5ms | 0.7ms | full |
| 3 / 28ms | 16.67ms | 0.4ms | 0.5ms | full |

这些时间戳与缓存记录证明本次无关后缀开始前已完成结算；它们不是应用内部完整 LoAF 采样记录，
也不是新的诊断阈值。可见慢负载仍会降档的控制见上文完整浏览器的 20× 用例和定向单测。
该主题组 test / cleanup 均 exit 0，宿主与确证归属的子进程自然结束，
`forcedOwnedWebviews: []`、`remainingOwnedWebviews: []`、`errors: []`。

### 性能首轮 AB01：失败保留

`runs/serial-ab-01/summary.json` 保持 `FAIL_OR_INCOMPLETE`、
`completeSixPairProtocol: false`。第一对 baseline 在等待
`handlerMs` / `secondRAFMs` 的条件时超过 15s，测试 exit 1；
该轮没有完成任何一对，其余 11 个 trial 未启动，不把未配对数据纳入后续统计。

旧记录器在 window bubble 阶段再次通过 `event.target.closest('button')` 判断点击种类。
源码检查表明，React 同步提交主题后可能用 Sun 替换 Moon，原 SVG path 已脱离按钮，
导致记录器漏填处理时间。AB01 没有保存超时瞬间的 live recorder，故该原因在这一轮属于源码推断，
不能声称 AB01 已直接观察到事件目标脱离。

记录器随后只改为私有 `WeakMap<Event, sample>`：capture 阶段固定本次原生 Event 的样本，
bubble 阶段按同一 Event 收尾，并增加两端连接状态和失败现场记录。
计时边界仍为 document capture → window bubble，首 rAF 仍独立记录；
没有改用更早的 microtask，也没有修改产品代码、原生构建或性能阈值。
修正前后脚本分别归档，实际 SHA-256 均与各轮 manifest 一致：

- AB01：`runs/serial-ab-01/native-perf-at-run.mjs`，
  `a0f105d4571ae306de39b85cf34ef210cf90e21b4b8508f3159b83968267aabc`。
- AB02：`native-perf-bf9728db.mjs`，
  `bf9728dbb8076d2286f5289674fe56918a2e0f258b6ab62c596312225da8623c`。

AB01 宿主自然关闭；确证归属后仍存活的 WebView2 **PID 20108** 由包装器回收，
`remainingOwnedWebviews: []`。旧 manifest、原脚本、失败结果和 cleanup 全部保留。

### 完整性能 AB02：六对交替协议完成

`runs/serial-ab-02/summary.json` 为 **PASS**、`completeSixPairProtocol: true`，
`problems: []`；PID 23912 **exit 0**，总耗时 **325.62s**。
12 个 trial 全部完成，主题 4×、抽屉 1×、抽屉 4× 各有完整 6 对。
`trials.json` 的实际顺序为 AB、BA、AB、BA、AB、BA，A 为不可变 fed8ff8 基线，
B 为上文冻结候选；每个 trial 使用新原生进程和新 profile，各场景再加载 fresh document。
没有将 AB01 的半轮拼入 AB02，也没有删去慢样本。

本轮在同机 Windows / **WebView2 158.0.4370.45** 执行，实际 Win32 尺寸为
**400 × 640、DPR 1**。全部 36 次场景前 guard 均通过：真实原生 bridge、前台可见、
full 动效及实际 JS / CSS / EXE 与冻结产物一致。A/B 点击采用投递到该原生 WebView2 的
**trusted CDP mouse**，没有 device metrics override；它与上文功能回归的 Windows 鼠标输入分别记录。
两版均等待字体与既有动画结束、通过 load 后至少 1800ms 的相同门槛，再核对产物并点击。
本次首次主题点击前的 document age 实际为 **5.85–6.10s**，因此这组数据衡量空闲准备完成后的
fresh-document 首次交互，不衡量进程冷启动或页面刚显示时立即点击。

AB02 的 **12 / 12 次主题点击**均直接记录到：capture 时 target 为连接中的 SVG path，
能够找到 button；bubble 时同一 target 已断开且找不到 button，但处理时间正常收尾。
这是修正记录器后本轮直接观察到的机制证据，不追溯填补 AB01 缺失的现场记录。

#### 首次主题点击与完整空闲准备

以下为六个样本的中位数；耗时单位为 ms，调用次数另列。“候选更低”按同一对未四舍五入的原始值比较。

| 指标 | fed8ff8 基线 | 候选 | 候选更低的对数 |
| --- | ---: | ---: | ---: |
| document capture → window bubble 处理耗时 | 127.95 | 71.90 | 6 / 6 |
| capture → 首个 rAF 回调 | 134.90 | 78.35 | 6 / 6 |
| 点击处理期间全部 `replaceSync` 耗时 | 21.15 | 0.10 | 6 / 6 |
| 点击处理期间原样式表复制解析调用数 | 2 | 0 | 6 / 6 |
| 点击前完整 idle 准备耗时 | 0 | 48.25 | 不作为交互延迟收益 |
| 其中 `replaceSync` 解析耗时 | 0 | 14.85 | 包含在上一行中 |

候选每次在一个真实 idle 回调中复制两份源样式表，完整回调耗时范围为
**44.60–51.70ms**，解析耗时范围为 **13.30–18.70ms**；
准备于 load 后 **419.0–453.6ms** 完成，中位 **443.05ms**。
完整回调包含源样式读取、序列化、复制和解析，不能只用解析耗时代表全部准备成本。
基线的 idle 准备为 0 表示这项工作仍在首次点击中完成，并不表示无需样式工作。
候选将这部分成本移到空闲阶段；同步 idle 回调执行时仍不能被新输入抢占。
未手工填充产品缓存、替换产品 WeakMap 或调用准备函数，原 idle 调度与 deadline 保持不变。

处理时间范围为基线 **108.60–130.20ms**、候选 **63.70–75.80ms**；
首 rAF 范围为基线 **121.50–138.20ms**、候选 **73.20–81.90ms**。
这六对支持本场景首次主题交互延迟下降；不将它推广为所有转场、早到交互或启动速度均提升。

#### 抽屉中段样式、绘制与帧间隔

trace 继续按原审查口径：同一主线程 pid / tid，取开始时间位于点击后
**90–390ms（含边界）**的完整 X 事件，累加其全部 duration。
下表每档各有六对；耗时单位为 ms，元素计数为各 UpdateLayoutTree 事件的
`elementCount` 累加值，并非去重后的 DOM 数。

| CPU 档位 / 指标 | fed8ff8 基线中位数 | 候选中位数 | 候选更低 / 相同 / 更高 |
| --- | ---: | ---: | ---: |
| 1× UpdateLayoutTree 累计耗时 | 32.164 | 3.484 | 6 / 0 / 0 |
| 1× 受影响元素累计计数 | 1352 | 63 | 6 / 0 / 0 |
| 1× UpdateLayoutTree 次数 | 19 | 19 | 0 / 6 / 0 |
| 1× Paint 累计耗时 | 6.862 | 8.673 | 0 / 0 / 6 |
| 1× Paint 次数 | 43 | 43 | 2 / 2 / 2 |
| 1× rAF 间隔 P95 | 17.00 | 17.15 | 2 / 1 / 3 |
| 4× UpdateLayoutTree 累计耗时 | 115.550 | 26.650 | 6 / 0 / 0 |
| 4× 受影响元素累计计数 | 1224 | 75.5 | 6 / 0 / 0 |
| 4× UpdateLayoutTree 次数 | 19.5 | 19.5 | 1 / 4 / 1 |
| 4× Paint 累计耗时 | 33.433 | 35.224 | 2 / 0 / 4 |
| 4× Paint 次数 | 47.5 | 49 | 0 / 2 / 4 |
| 4× rAF 间隔 P95 | 16.85 | 16.85 | 3 / 1 / 2 |

1× rAF P95 的六次范围为基线 **16.90–17.30ms**、候选 **16.80–17.20ms**。
4× 为基线 **16.80–33.11ms**、候选 **16.80–17.30ms**；
其中第三对基线为 **33.11ms**，候选为 **16.80ms**，该慢样本仍保留在范围、中位数和配对统计中。
没有依据这一处异常宣称持续帧率改善，也没有用它替换其余五对的结果。

两档 UpdateLayoutTree 时间与累计受影响元素均为六对全部下降；
Paint 在 1× 六对全部更高，4× 四对更高。rAF P95 的中位数与配对结果均未显示一致改善。
本轮结论限于抽屉中段主线程样式工作减少、首次主题点击等待缩短，
**不据此宣称 FPS 全面提升**。该 300ms 窗口不覆盖整段入场及退出，完整时序、拖动与焦点由前述功能回归验证。

#### 几何与清理

全部 **24 个抽屉样本**终态一致：`x=0`、`top=184.296875`、
`width=400`、`height=455.703125`、`bottom=640`；
遮罩 alpha 均为 **0.36**，`scrollTop=0`，焦点均为“年”，dialog 开启且动效保持 full。
基线使用 dialog 背景遮罩，候选使用独立遮罩元素，两种结构按相同可见结果检查。

12 个 trial 的 test exit 均为 0，12 个宿主均正常关闭，没有强制终止宿主。
第一对 baseline 的确证归属 WebView2 **PID 32436** 由包装器回收；
其余 trial 无强制回收子进程，全部 `remainingOwnedWebviews: []`。
因此本轮清理完整，但不能描述为所有子进程自然退出。
原始 trace、每个 trial 的 `native-results.json` / `cleanup.json`、
`manifest.json`、`trials.json` 和配对汇总均保留在 `runs/serial-ab-02/`。

本地门禁、浏览器、候选原生产物与完整六对性能验证已完成。
远端 `quality-gates` 和 `windows-desktop` 按推送后的实际提交 SHA 核对，
本报告中的本地结果不代替本轮远端 CI 状态。
