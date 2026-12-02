# PR #34：跨出生资料的历史恢复与后台完成

- 日期：2026-12-01（北京时间）。
- 基线：`92641a9eae1cf0835421298e8d5c6f1e25b3f24d`，`feat/workbench-interactions`。
- 工作区：`D:/Projects/YunQi-workbench-interactions`；开始时干净。
- 产品源码仅修改 `BirthComparisonPage.tsx` 和 `app/routes.ts`。不改变规则、API、出生资料存储边界或问诊业务范围。

## 确认的缺陷及修复

| 路径 | 原因 | 修复后行为 |
| --- | --- | --- |
| 清空/替换 A，打开 B 摘句，再 Back 到 A 的原文 key | 未命中历史记录时回退到跨访问保留的最新 anchor，并把它登记为旧 key 的选择 | 摘句和返回入口由显式打开动作消费一次；未知 POP 使用默认阅读范围；B 的有效历史仍独立恢复 |
| 替换请求未完成时 Back 到旧原文，随后新响应到达 | 只清空 map 不会重建相同 history key 下的阅读组件，其局部 scope 仍为旧值 | 清空或实际成功替换递增内存会话版本，阅读组件按会话版本与 history key 重建 |
| 出生请求在隐藏标签页完成，首次回访透明 | 成功回调无条件设置 reveal；隐藏清理仅依赖 visible/reading，无法消费稍后到达的结果 | 回调读取最新已提交的可见性，后台完成直接保留终态 |
| 修改抽屉提交后离开，后台替换成功再回访 | 关闭抽屉也读取提交时的可见性，留下延后的 leaving 状态 | 后台关闭不排队播放离场，隐藏时清理旧 leaving |
| 年度详情进入问诊规划再页内返回 | 来源年度覆盖逻辑错误包含 inquiry | 问诊固定返回 `/yunqi/current`；calculate 仍返回来源年度 |

相同资料提交、取消修改和替换失败不会失效原阅读会话。阅读选择仍只保留在页面内存；没有把出生资料或摘句写入 URL、history payload 或浏览器存储。

## 先失败，再修复

1. `pnpm --filter @yunqi/workbench exec vitest run src/features/yunqi/birth/components/BirthClassicsHistory.test.tsx --maxWorkers=1`：原有 5 项通过；新增 clear/replace 两项失败，旧 key 错误选中全年。修复后与导航文件合跑 12/12 通过。
2. `pnpm exec playwright test tests/browser/birth-cross-session.flows.spec.mjs --project=flows-chromium --workers=1`：初始 3/3 失败；clear/replace 回到 A key 却聚焦 B 的“岁水不及”；后台结果前三个采样帧 opacity=0。原始证据 `.artifacts/browser/2026-12-01T12-08-34-635Z-3bf7c1e7`。
3. 同一浏览器文件 `--grep 'replacement result'`：1/1 失败，同时捕获后台结果透明和编辑抽屉重新挂载。证据 `.artifacts/browser/2026-12-01T12-12-30-773Z-a5713c79`。
4. `BirthAsyncCompletion.test.tsx`：会话版本修复前 1/1 失败，同一 key 在新响应到达后仍选中全年；修复后 1/1 通过，含新旧 key 的 Back/Forward。
5. 问诊路由回归：直接入口和默认年度入口通过，`year/2024 → inquiry → 返回` 失败；修复后 AppRoutes、PanelNavigation、router-guard 共 61/61 通过。

第一轮三档浏览器回归为 12/12 通过，六个后台用例共采样 72 帧，均 opacity=1 且无关闭抽屉重新出现。该轮早于会话版本修复，目录 `.artifacts/browser/2026-12-01T12-13-42-234Z-ac748864`；最终验证见下节，不能用早期轮次替代最终源码结论。

## 完整验证中的原始失败

默认并发 `pnpm test` 的 Workbench 阶段出现长流程 5 秒超时及连带失败；其余文件完成后，RetainedSession worker 持续未结束。确认 PID 7464 的父进程与工作区归属后，仅终止该 worker，原 runner 汇总为 12 failed、882 passed、1 worker error，整条命令退出 1。日志 `.artifacts/pr34-cross-session/test.log` 与进程归属 `.artifacts/pr34-cross-session/stalled-owned-worker.json` 保留。

没有改变断言、默认超时或覆盖率阈值。RetainedSession 首例单 worker 为 1 PASS、5 SKIP，整文件单 worker 6/6 PASS、自然退出（最慢单例 1.776s）。当前证据未把默认并发异常定位为产品根因。后续完整门禁使用本地 Vitest 支持的 `VITEST_MAX_WORKERS=1`，结果单独记录。

## 最终验证

### 完整源码门禁

最终源码使用 `VITEST_MAX_WORKERS=1` 完整运行，未修改任何测试断言、超时、测试配置或覆盖率阈值。

| 命令 | 退出码 | 耗时 | 结果 |
| --- | --- | --- | --- |
| `pnpm test` | 0 | 422.55s | 全部通过；domain 283、calendar 37、client 11、service 286、workbench 896 项；Workbench 为 98/98 文件 |
| `pnpm typecheck` | 0 | 16.46s | 全部通过 |
| `pnpm test:coverage` | 0 | 423.93s | 全部通过，四个要求覆盖率的包均满足现有阈值 |

| 包 | Statements | Branches | Functions | Lines |
| --- | --- | --- | --- | --- |
| domain | 95.51% | 93.60% | 100% | 97.18% |
| client | 100% | 100% | 100% | 100% |
| service | 96.72% | 87.09% | 100% | 97.68% |
| workbench | 91.73% | 88.93% | 93.27% | 94.01% |

原始日志及命令退出码：`.artifacts/pr34-cross-session/serial/{test.log,typecheck.log,coverage.log,gates.json,summary.json}`。

### 最终浏览器回归

在最终源码上选择 6 个相关流程文件：`birth-cross-session`、`birth-classics-history`、`birth-assessment`、`outgoing-action`、`theme-reversal`、`retained-visual`。三个项目为 `flows-chromium`、`flows-reduced-chromium`、`flows-off-chromium`，`--workers=1`。

- Chromium 156.0.8078.4，真实本地 Fastify + tyme4ts，Vite 同源代理，400 × 640。
- 81 项列表实际结果：**71 PASS、10 SKIP、0 FAIL、0 flaky**，退出码 0，317.32s。
- 10 项 SKIP 均为原有主题圆形反转中间帧测试在 reduced/off 下的条件跳过；标准动效的对应 5 项通过。
- 新增 12 项全通过，覆盖两种失效操作与两种后台完成路径 × 三档动效；六组后台回访共 72/72 帧 opacity=1、reveal=false，且无编辑抽屉重新挂载。
- 同时复验同资料历史恢复、清空/替换的 40px 命中区、返回原文时底部操作区、主题快速反转、隐藏会话裁剪、真实关联答卷和草稿保留。
- `environment.json` 的 `cleanupPassed=true`、`cleanupErrors=[]`；`results.json` 的 `errors=[]`。

证据：`.artifacts/pr34-cross-session/browser-final/{results.json,environment.json}`，命令和退出码 `.artifacts/pr34-cross-session/browser-final-gate.json`。这是所选 81 项流程回归，不是本仓库全量浏览器矩阵。

### Windows 原生生产构建

Tauri CLI 2.12.6 使用本任务的隔离 Cargo 缓存进行 Release 构建，Rust 编译成功（57.73s）。第一次外层脚本在编译、复制产物完成后写源码哈希时，因 .NET 对相对路径使用进程 cwd 而退出 1。已把哈希输入改为解析后的绝对路径，用独立补录步骤生成 `build.json`，补录退出 0；保留原始 `build.log` 和 `metadata-recovery.json`。没有重编译或覆盖这份 Release。补录核对 Release EXE 与成功 Cargo 产物 SHA-256 相同，且最终源码/测试 6 文件均匹配完整门禁前的哈希。

首轮 `runs/candidate` 的资产守卫与真实窗口验证通过，历史 6 项、返回路由 6 项通过；9 项异步路径等待延迟钩子超时，整轮退出 1，不把这 9 项计为通过。已从本机 Tauri 2.12.7 源码确认公开 core 被冻结，内部 invoke 也不可写，原钩子赋值未生效。修正验证脚本，从 Windows 正常 IPC 的 fetch 边界保持真实 Rust 响应，校验钩子安装、请求命中、真实 status=200 和交付前 pending 状态；不修改产品源码或响应内容。首轮 JSON、截图和退出证据保留。

第二轮 `runs/candidate-fetch` 仍保留为失败轮：12 项通过，9 项异步失败。真实 UI 请求实际命中了 fetch；问题是 gate 的观测代码把 `reply.data.candidates` 当作 DTO，正确层级应为 `reply.data.data.candidates`。在标记 arrived 前抛错导致 Tauri 改走 fallback。已归档该轮脚本，把原始响应保存与 hold 放在最小返回路径，DTO 派生移到 Node 侧。独立 `ui-hold-probe` 使用同一 gate，从真实确认按钮提交，验证恰好 1 次请求、HTTP/Rust 均 200、交付前 delivered=false 且“正在对照”按钮禁用，释放后显示真实结果；探针退出 0。

第三轮 `runs/candidate-envelope` 的真实异步 gate 已建立，但 6 个后台路径被“保持同一个焦点 DOM 节点”的断言阻断，3 个同键替换路径被标题集合断言阻断。检查生产代码确认：`AppRoutes` 在出生结果成功后会切换/重建当前可见的 `BirthAssessmentSession`，该组件挂载时明确聚焦自己的 H2；这不属于隐藏出生结果夺焦。标题集合则误包含了独立的“对照时的当下原文”折叠区。该轮仍记 12 PASS、9 FAIL 并保留；修正原生验证断言为出生页仍隐藏时焦点不得进入该隐藏 session/出生结果/编辑器，且精确比较 `.birth-reading-candidate` 的出生标题。未据此修改产品行为。

控制小轮 `runs/candidate-controls` 为 3/3 PASS、退出 0（14.05s）：full 的首次/替换后台完成，以及同键原文替换。真实响应保持期间先采样导航焦点连续 12 帧稳定，释放后记录可见量表的合法 H2 聚焦；两组回访共 24/24 帧 opacity=1，无编辑器重开；同键范围、精确出生标题和新旧 key 的 Back/Forward 通过。此小轮不替代下面的完整三档验收。

最终完整轮 `runs/candidate-final`：**21/21 PASS、0 FAIL，退出码 0**。外层 runner 49.54s，场景记录从 2026-12-01 21:18:25 至 21:19:13（北京时间）。WebView2 **158.0.4370.45**，原生窗口实际内容区 **400 × 640**，DPR=1，document.hidden=false；三个实际 `data-motion` 值分别为 full/reduced/off，均与请求一致。

| 场景 | 通过数 | 关键断言 |
| --- | --- | --- |
| 清空/替换后回访旧历史 | 6/6 | 保留旧 key，回默认出生阶段，不借用 B 摘句；Forward 恢复 B 的全年和标题焦点；旧入口页内返回聚焦全部原文 |
| 首次/替换结果在后台完成 | 6/6 | 六组真实 Rust 响应均命中一次、status=200、交付前仍 pending；回访 72/72 帧 opacity=1，无编辑器重开，焦点不在隐藏出生内容 |
| 旧原文仍挂载时替换完成 | 3/3 | 每组 12 帧 key 均不变，第二个采样帧恢复出生阶段；出生标题精确为“太阴之政·丑未之纪·三之气”；新旧 key Back/Forward 独立恢复 |
| 问诊与指定时点页内返回 | 6/6 | inquiry 返回 current；calculate 仍返回来源年度 2024 |

全部 9 个异步场景只延迟真实 IPC 响应的交付，保持原始 Response 与数据不变。后台场景另有交付前 72 帧导航焦点稳定控制；交付后的可见测评 H2 聚焦与既有挂载行为一致。`pageErrors=[]`、`failures=[]`。本轮拥有的程序正常关闭，`forcedTermination=false`、`testExitCode=0`，后续复核无遗留本轮 WebView2/YunQi 进程。

开始任何场景前，运行中的主 JS/CSS 字节均已与当前生产 dist 通过 SHA-256 比对：

| 生产资源 | 运行中与 dist 相同的 SHA-256 |
| --- | --- |
| `assets/index-MHFkogOs.js` | `6c535bd9e437d209337820b3d1fbf88f3dc9731f099974501c73e8689a9633c6` |
| `assets/index-Bj3zDyme.css` | `6d34363dba81691e37c028854caf9b9bdce231b9b7ba009496f10838545cf330` |

最终原生证据：`.artifacts/pr34-cross-session-native/runs/candidate-final/{summary.json,native-results.json,native.log,cleanup.json,post-cleanup.json}`，并保留逐项截图与实际使用的验证脚本。构建证据 `.artifacts/pr34-cross-session-native/build.json`；原始失败和控制探针分别保留在各自独立目录。

### 提交范围核对

产品源码与回归测试 6 文件在完整门禁前后的 SHA-256 均一致；后续仅补写本证据文档。最终源码经独立只读审查未发现阻塞问题。本次提交只包含两处产品源文件、四处测试文件、浏览器测试说明和本记录。
