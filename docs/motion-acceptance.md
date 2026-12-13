# 运气通动效分层验收

2026-12-13 起采用本项目的分层标准。CPU 倍率相对于当前主机，不能用相同倍率推断两台机器的绝对算力。保留[最初评审](plans/2026-11-18-motion-flows/reviews/M1-review.md)和[原 M1-e 任务卡](plans/2026-11-18-motion-flows/cards/M1-e-polish.md)作为历史依据。20× 的运行结果单独报告。

| 环境 | 检查目标 | 验收方式 |
| --- | --- | --- |
| 1× | 无降速下的操作、实际性能、60 FPS | 浏览器流程和真实 Windows 桌面帧预算均必过 |
| 2× | 日常多任务下的操作 | 浏览器必过 |
| 4× | 中低性能诊室电脑的模拟负载 | 浏览器必过 |
| 6× | 较慢环境下的操作与自动降档 | 重点单列，不用固定档位判定机器性能 |
| 10× | 极端负载下是否仍能交互 | 独立诊断，保留失败和超时 |
| 20× | 自动降档压力观察 | 独立非阻塞诊断，保留 reduced 与 frame-in-flight 的预期 |
| 院内终端 | 同时运行 HIS、本机与远程会话真实体验 | 最终现场验收 |

## 自动化与证据

首次执行先完成 `pnpm build` 并确保本机有项目锁定的 Chromium。以下命令复用已构建的工作区依赖，串行测量。每次使用独立的本地服务、浏览器上下文和证据目录。

| 命令 | 结果用途 |
| --- | --- |
| `pnpm test:motion:required` | 仅运行 1×、2×、4× 三档。三者也在 `pnpm test:browser` 与 `pnpm test:browser:flows` 内运行 |
| `pnpm test:motion:focus` | 仅运行 6× |
| `pnpm test:motion:diagnostics` | 运行 10×、20×。仅复查 20× 可执行 `pnpm exec playwright test -c playwright.motion-diagnostics.config.mjs --project=motion-cpu-20x` |
| `pnpm test:motion:device <workbench.json> <候选exe>` | 对实际桌面运行记录执行 1× 帧预算硬检查 |
| `pnpm test:motion:acceptance <workbench.json> <候选exe>` | 串行执行必过的三档浏览器流程和真机帧预算。任一失败或证据缺失都不能通过 |

每档先正常加载首页，处于自动模式，空闲探测结果固定为 full，清空动中测缓存。先按可访问名称找到两个链接，不悬停或预取目标页。设置倍率后执行真实点击、检查两次路由与焦点、年龄框可编辑、动画收敛、档位与原因一致。允许结果为 full / default 或 reduced / frame-in-flight。倍率本身不决定档位。检查结束时恢复 1×，将浏览器版本、倍率、停止阶段、已完成的操作、rAF、长动画帧及降档结果写进 Playwright 附件。超时只保留已取得的证据。

普通 [Playwright 配置](../playwright.config.mjs)不收集 6×、10×、20×。[独立配置](../playwright.motion-diagnostics.config.mjs)只收集这三个倍率。CI 的 `quality-gates` 保留原有固定检查，`motion-observations` 独立运行并保存报告。诊断命令遇到故障仍返回非零，CI 记录真实结果且不阻塞正常检查。2× 及以上不强制 60 FPS。

自动降档逻辑由 [MotionProvider 可控播放测试](../apps/yunqi-workbench/src/providers/MotionProvider.in-flight.test.tsx)和[帧间隔边界测试](../apps/yunqi-workbench/src/lib/motion-diagnostics.test.ts)在常规单测中强制验证。输入包括平均间隔刚好和超过 24 ms、超过 50 ms 的帧占比边界、rAF 与 LoAF 重复报告、只有长帧证据、无证据、取消和手动选择。自动判定只在真实动效生命周期结束后生效。这里的降档阈值与 60 FPS 验收预算分别使用。

## 1× 真机验收

在目标 Windows 前台按[桌面基准说明](../native/verification/windows-benchmark.md)采集未经降速的 `workbench`。同一候选程序至少启动 5 次，按原始样本分场景核对。缺少场景、窗口失焦、程序或采样器哈希不符、流程未完成均不能作为通过证据。

每个场景须同时满足按间隔计算的平均回调频率四舍五入至整数后至少为 60、P95 ≤ 18 ms、超过 25 ms 的间隔占比 ≤ 1%、没有超过 50 ms 的间隔。平均值取整允许 59.94 Hz 显示模式。命令按全部 18 项判定，输出每项的窗口数和间隔分布。退出 0 表示通过，1 表示存在未达标场景，2 表示输入证据无效。回调间隔是工程筛查，仍需在目标显示设备核对实际呈现与掉帧。无头浏览器通过不能代替这一步。

## 现场记录

用合成输入，保存程序 SHA-256、Windows 与 WebView2 版本、CPU、显示刷新率、缩放、电源与并行负载。逐项记录切页、首次展开、录入、作答、结果回看及刘海恢复的档位、原因、可操作耗时和实际掉帧。截图与日志不得包含患者资料。

| 环境 | 使用条件 | 证据与结论 |
| --- | --- | --- |
| 院内常用 Windows 终端 | 本机，HIS 同时运行 | NOT_RUN |
| 同一台 Windows 终端 | RDP，记录网络与显示条件 | NOT_RUN |
| Citrix 或云桌面 | 院内在用时记录桌面规格和负载 | NOT_RUN |

未完成的现场条件保持 NOT_RUN。现场记录与开发机、GitHub CI 的结果分别保存。
