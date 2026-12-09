# 体质测评结果复制验收

## 基线与范围

2026-12-08，基于 PR #38 的 `6c3c6d570c10a9689f747b41bb581265d4346ff3`，在 `codex/constitution-result-copy` 实施。初始实现提交为 `a20d2d0`，最终候选包含其后的动效修正和浏览器测试补充。实际受验源码及配置的 SHA-256 见 [source-manifest.json](evidence/2026-12-08-constitution-copy/source-manifest.json)，浏览器结果中的源码散列已逐项核对一致。

研究依据、文案规则、授权范围和嵌入示例见[研究与实施说明](../../plans/2026-12-08-constitution-result-copy.md)。本次仅增加医生主动复制体质测评结果的能力，未修改评分、题库或 API 契约。

## 最终工程检查

环境：Linux、Node v24.22.3、pnpm 10.32.1。通过 Corepack 使用仓库锁定的 pnpm；三个根命令按顺序运行，设置 `VITEST_MAX_WORKERS=2`。覆盖率脚本继续使用既有 `--maxWorkers=1`。浏览器结束后才重建，避免改写其运行中的共享产物。

| 命令 | 结果 |
| --- | --- |
| `corepack pnpm test` | PASS，退出码0；Workbench 127个文件、1177项测试。包含工程构建、Domain、adapter、Client、Service、工作台、契约/时间/项目指引等根脚本规定的检查。 |
| `corepack pnpm typecheck` | PASS，退出码0；各包生产与测试类型检查。 |
| `corepack pnpm test:coverage` | PASS，退出码0；原有阈值及排除项未修改。Workbench本轮仍为127个文件、1177项测试，不与上一轮累加为唯一样本。 |
| 定向 Playwright 同轮回归 | PASS，24/24，0失败、0跳过、0 flaky。新复制12项，受共享样式影响的既有双环12项。 |

Workbench覆盖率：

| 指标 | 实测 | 既有门槛 |
| --- | ---: | ---: |
| 语句 | 93.14% | 90% |
| 分支 | 89.72% | 85% |
| 函数 | 94.76% | 90% |
| 行 | 95.40% | 90% |

`CopyButton.tsx`语句/行覆盖率100%，分支93.54%；`clipboard.ts`语句/行覆盖率100%，分支94.11%。构建保留既有大于500kB chunk提示；测试存在jsdom伪元素`getComputedStyle`未实现提示，未影响退出状态。命令及摘要见 [quality-summary.json](evidence/2026-12-08-constitution-copy/quality-summary.json)。大体积本机日志、trace与录像保留于被忽略的 `.artifacts/`，不作为可移植报告链接。

## 同轮浏览器证据

最终运行目录为 `.artifacts/browser/2026-12-08T09-52-37-999Z-76676aea`。实际引擎 Chromium 158.0.8127.0，显式路径 `/tmp/chromium`，`workers=1`（仓库默认2）。使用仓库runner、真实本地Fastify与tyme4ts、同源Vite代理；结束时 `cleanupPassed=true`、`cleanupErrors=[]`。

```bash
YUNQI_BROWSER_EXECUTABLE=/tmp/chromium corepack pnpm exec playwright test \
  tests/browser/constitution-copy.flows.spec.mjs \
  tests/browser/current-atmosphere.flows.spec.mjs \
  --grep 'constitution copy|golden reference states|two-line dial tooltip|ring hover stays on the approach|forced colors retains' \
  --workers=1
```

- 最终24项来自一次运行，耗时199.36秒。完整精简摘要见 [browser-summary.json](evidence/2026-12-08-constitution-copy/browser-summary.json)，环境见 [environment.json](evidence/2026-12-08-constitution-copy/environment.json)。
- 两份合成答卷均通过真实26次作答提交；一份为平和质，另一份为气虚/阳虚75分并列、血瘀50分，含阴虚/痰湿/气郁三项倾向。测试重复覆盖主题及动效，不代表24例临床样本。
- 新流程覆盖400×640浅/深主题，标准/精简/关闭三档；核对复制提示和真实双环提示的背景、文字、圆角、阴影、字号、行高一致。
- 覆盖hover可达、Tab、Enter、Space、Escape、会话隐藏与销毁后的反馈/控件清理，以及axe WCAG 2.1 A/AA自动规则。
- 标准反馈180ms；精简120ms且关键帧无位移或缩放；关闭档无动画。通过真实设置手选标准后启用系统reduce，仍保留full与180ms；按压按钮只有一次0.98缩放，内部图标无额外transform。
- 唯一平和/关闭档案例使用真实剪贴板：异步写入后向独立textarea原生粘贴；随后写入不同sentinel、隐藏异步API，调用真实选择复制，再次原生粘贴。其他案例捕获各自页面的写入边界，避免系统剪贴板竞争。
- 故障注入令两条复制路径同时失败，核对不会显示成功，完整原文可通过Tab选中并全选，且支持键盘重试。
- 既有双环回归涵盖提示渐显、长文本两行宽度、鼠标经过提示通道和强制颜色焦点。

混合答卷的独立预期为：

```text
中医体质测评（GB/T 46939-2025）提示：气虚质、阳虚质、血瘀质（兼夹）；有阴虚质、痰湿质、气郁质倾向。
```

已目视检查最终截图：[浅色复制成功](evidence/2026-12-08-constitution-copy/copy-success-light-off.png)、[深色复制成功](evidence/2026-12-08-constitution-copy/copy-success-dark-off.png)、[手动复制](evidence/2026-12-08-constitution-copy/copy-manual-off.png)。失败区域正文完整可读，标签、说明、文本框和底部操作均可见。

## 迭代失败与审查

- Mapper首先记录缺少`recordText`的RED，随后增加实现与边界用例，最终12项文案测试通过；包括同分、多项、仅倾向、基本平和、空判定及其他量表标识。
- 初次局部测试遇到Contracts产物未构建，按依赖顺序构建后解决。默认主机pnpm安装命令因非TTY保护退出，改用Corepack的仓库锁定版本；未更改依赖清单或锁文件。
- 组件测试初版遇到假定时器与user-event配合超时，调整交互测试的定时器使用，另保留1800ms反馈期限的独立假定时器测试。时间治理初次拒绝测试里的动态全局能力访问，改成静态`vi.stubGlobal`；检查器未放宽。
- Playwright内置Chromium下载返回403；本次使用仓库外临时安装的Chromium 158执行相同runner，未新增应用依赖，也未禁用浏览器Web安全。
- 首轮浏览器6 PASS / 6 FAIL均源于测试误写最小36px；项目规范为32px，修正断言，未改变产品尺寸。原目录 `2026-12-08T09-42-32-921Z-b611e70b`保留。中间分轮通过不合并为最终结果；上面的24项是最后一次完整定向运行。
- 独立Spec审查0项确认发现。Standards审查发现按压缩放叠加，以及无条件系统reduce覆盖手选full；两项均修复，静态复核剩余0项，并由最终浏览器断言覆盖。

## 验证范围

本次执行的是相关浏览器流程子集，完整浏览器矩阵和Windows桌面/WebView2实机验收在本轮未运行。真实粘贴目标为独立测试文本框，不是特定医院电子病历系统。自动可访问性规则通过不等同完整WCAG或临床验收；合成答卷只验证软件行为。远端CI结论需以最终PR head的实际运行状态为准。
