# PR #34 · 确认窗口尺寸与命中范围联合复验

日期：2026-12-01。基线提交：`c1063a6c258f8745caa068b82d68b82b42985a06`，树 `0d11bb3fb59b36ab8c1e011392a1c12965ab59ad`。此前五项审查修复及其生产、Windows、性能证据见 [0b32646 后续报告](PR34-0b-followup.md)。本记录补充完整 CI 后发现并修复的一处尺寸回归，不覆盖原始失败记录。

## 完整 CI 发现的问题

[CI run 46619507334](https://github.com/peterkis/yunqi/actions/runs/46619507334) 中，Windows job 通过；quality-gates 的构建、测试、类型检查、覆盖率、契约和原生验证均通过，浏览器验收为 **757 通过、54 跳过、3 失败**，耗时 39.3 分钟。

三处失败是同一个旧用例 `birth overlay motion keeps the modal centred and the edit sheet follows the handle` 在标准、精简、关闭三档的执行。其严格断言要求 400×640 视口中的窗口矩形为 `{x:60, y:250, width:280, height:140}`；实际得到 `{x:60, y:247.796875, width:280, height:144.390625}`。窗口仍居中，但被内容撑高了 4.390625px。

此前新增命中测试验证了 40px 按钮，却未同时锁定原来的 140px 确认窗口。现在同一组清空和替换用例同时验证这两个要求，避免各自通过却相互破坏。

## 原因与修改

真实高度预算为：上下 padding 30px、标题 22.390625px、两行正文 36px、两段 gap 共 16px、按钮 40px，合计 **144.390625px**。

生产代码只改变 `.birth-impact__window` 的 `gap`：从 `var(--space-2)`（8px）改为 `var(--space-1)`（4px）。字号、行高、padding、圆角、阴影及开合参数保持原样；窗口仍使用 `min-height:140px`，允许异常长内容按原规则扩展。普通两行文案的内容高度降为 136.390625px，操作区的自动上外距分配剩余空间，窗口恢复 140px。

| 检查项 | 修复前 | 修复后 |
| --- | --- | --- |
| 窗口矩形，400×640 | 60 / 247.796875 / 280 / 144.390625 | **60 / 250 / 280 / 140** |
| 主确认按钮高度 | 40px | **40px** |
| 中心上下 19px 命中 | 均命中 | **均命中** |
| 标题 / 正文字号 | 14px / 12px | 14px / 12px |
| 正文行高 | 18px | 18px |
| modal 开 / 关 | 320ms / 280ms | 320ms / 280ms |
| sheet 开 / 延迟 / 关 | 400ms / 50ms / 600ms | 400ms / 50ms / 600ms |

旧 overlay 测试及其严格尺寸、动效断言没有修改。已有清空/替换命中测试增加了准确的 280×140 居中窗口断言，仍通过鼠标下边缘点击验证真实清空或替换操作。

## 生产与 Windows 复验

- 修复前冻结生产产物：旧 overlay 三档 **3/3 RED**；新增尺寸检查的清空/替换三档 **6/6 RED**。这些失败均为窗口尺寸，原有 40px 命中和实际操作仍成功。
- 修复后冻结生产产物：三档旧 overlay 加清空/替换，共 **9/9 通过**，0 重试、0 flaky，24.0 秒；自有静态/API 服务清理成功。
- Windows WebView2 **158.0.4370.45**，实际 400×640 窗口：基线六项均复现 144.390625px；候选三档清空/替换 **6/6 通过**，全部为准确 280×140、40px 按钮、上下边缘命中。Windows 鼠标在按钮下边缘触发的 pointerdown、pointerup、click 均为 trusted，实际清空/替换完成。
- 两种确认窗口的实机截图已检查，正文、标题、关闭按钮及底部操作没有相互遮挡。测试使用隔离的桌面 profile，关闭自有窗口后退出。
- Linux 与 Windows 生产构建通过；窗口实际加载的主 JS/CSS 与冻结产物 SHA-256 逐字节一致。构建源码树是 `4938753e4038c56b76c543a75c84841ab48ebc4f`，之后只有本说明及 JSON 证据加入。

| 产物 | SHA-256 |
| --- | --- |
| `index-Cny2fa0F.js` | `c380975289d5062970358c565bfa517df5f353577ae35a652861b26a63ccc3f3` |
| `index-Bj3zDyme.css` | `6d34363dba81691e37c028854caf9b9bdce231b9b7ba009496f10838545cf330` |
| Windows Release EXE | `6d695a7f6038ee8c1000b2653783b09fc3f1baf08c6b0c3a5e9e5a5d40b6babb` |

JS 内容哈希与上一轮完全相同；本次生产变化仅是这一个确认窗口 gap。没有更改测试超时、重试、阈值、CI 配置、依赖或业务规则。

## 证据位置

Windows 原始记录追加于 `.artifacts/verify-c106-modal/`；其中 `baseline-edge.json`、`candidate-edge.json`、原生截图及 `candidate-desktop/build.json` 保留原始结果。Linux 的 RED/GREEN、布局诊断及首次 CI 原始失败节选同步至其 `linux-records/` 子目录。仓库内的 [联合复验摘要](PR34-confirmation-geometry.json) 记录关键数值。

首次失败 CI 保留在原 run 中。后续提交的完整 CI 以 PR 对应 head 的运行记录为准，不把尚未执行的检查记为通过。
