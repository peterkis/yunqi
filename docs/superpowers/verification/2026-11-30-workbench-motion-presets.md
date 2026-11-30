# Windows 工作台五项动效验收

基线为本地功能分支 `feat/workbench-interactions` 的 `561a818`。使用合成资料及应用自己的计算服务。桌面走查使用独立配置的 Tauri Release 程序、WebView2 158.0.4370.45 和 400 × 640 CSS 像素视口。

| 操作 | 核验内容 |
| --- | --- |
| 第一个 Tab 跨至第三个并立即折返 | 左右边缘独立积分，记录各帧宽、高和轨道边界。按住、松手和改选期间链接文字与命中区稳定。首版截帧暴露了端部越界，最终版在绘制时按轨道两端缓冲，同时保留两条弹簧的速度。 |
| 从先天结果清空资料 | 确认框居中，280 × 140、圆角 12、遮罩终值 42%。入场 320ms，退场 280ms。初始焦点为取消，关闭保留资料，确认清空后核对录入字段为空。 |
| 修改出生资料 | 实际可拖动的把手为 52 × 6。542 × 191 中抽屉铺满宽度，展开顶边位于 y=55，高度 136。400 × 640 可滚动到提交按钮并提交修改。短拖回位，长拖关闭；触控取消仍保留草稿。标准档延迟 50ms，入场 400ms，退场 600ms。 |
| 在年度详情选择年份 | 字段 260 × 38，列表高 112、行高 26，完整显示四行。有一项“选择年份”与 1900–2100 年的 201 个年份。真实选项支持鼠标、键盘定位、取消；提交后检查 URL、显示值和回退。 |
| 滚动六气时间线和五运全表 | 各自只有当前阶段名称在滚动区域的 80% 高度处触发，11px 底色从左至右描绘 800ms。名称移出底边后复位。桌面当次数据中分别是“终之气”和“终运”。 |

标准、精简与关闭档分别验收。参考卡片中的光标轨迹由实际输入触发，年份选择持续保留。抽屉按参考画幅比例适配工作台高度，真实表单在面板内滚动。

最终 Windows Release 程序为 32,620,544 字节，SHA-256 为 `ee839a4f31eaff2f06f679b99ff51aac530bc434c7220eaa6c923b46dbd8ac55`。一次桌面往返采集了 63 帧。滑块静止时为 119 × 32px，移动过程中最大宽度 181.16px，最小高度 25.81px，轨道外溢最大值 0px，最终与选项的横向误差 0.33px。抽屉把手真实下拖 64px 时，面板位移为 63.9999px。原生程序走查五项均通过。

## 回归入口

- 基础工程使用 `pnpm test`、`pnpm typecheck` 和 `pnpm test:coverage`。初次并行运行遇到两项 5 秒超时和一次原文定位失败。保持原断言与时限，以 `VITEST_MAX_WORKERS=2` 重新执行根测试。OpenAPI 输出三项警告。
- 最终工作台 92 个文件、836 项单元测试通过。交付源码重新运行工作台覆盖率，语句 90.89%、分支 88.39%、函数 92.31%、行 93.29%，原有阈值全部通过。
- 交互用例见 `tests/browser/motion.flows.spec.mjs`、`birth-assessment.flows.spec.mjs`、`ux-walkthrough.flows.spec.mjs` 与 `stage-marker.flows.spec.mjs`。验收覆盖真实鼠标、键盘、触摸拖动、触控中断、滚动与视口缩放。
- Windows Chrome 的三档动效回归 30/30 通过，覆盖改选与回弹、抽屉和确认、下拉选年、双表高亮以及既有路由、测评流程。端点缓冲定稿后，五项动效和原生触控取消在 Windows 上复查 18/18 通过。阶段详情、年度录入与先天结果在浅色、深色、矮窗和工作站布局的截图与自动可访问性检查 12/12 通过。各轮包含重复用例。

## 参考

Tab 参数依据随任务提供的 `jelly_liquid_tabs_physics_motion_lab.html` 中的 Liquid 预设。其余四项取自 Shohei Ohtaki 的 Motion Prompt 示例。[Modal dialog #049](https://showheyohtaki.github.io/motion-prompt/api/v1/en/e/049.txt) · [Bottom sheet #051](https://showheyohtaki.github.io/motion-prompt/api/v1/en/e/051.txt) · [Dropdown #053](https://showheyohtaki.github.io/motion-prompt/api/v1/en/e/053.txt) · [Highlighter #080](https://showheyohtaki.github.io/motion-prompt/api/v1/en/e/080.txt)
