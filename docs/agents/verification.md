# 验证与交付

修改代码、测试、CI或证据时读取本页；具体命令以
[package.json](../../package.json)和[CI](../../.github/workflows/ci.yml)为准。

## 工作顺序

先读适用文档、核对领域规则与实际差异，说明计划，再编辑、验证和报告。
执行前记录HEAD、工作区及已有资料；用明确文件范围保留无关未提交/未跟踪工作。
用户要求先计划、只读、停止、不得push等边界优先。授权持久有效；已有授权足够时继续执行。

## 按变化选择检查

| 变化 | 入口 |
| --- | --- |
| 指引、复盘和索引 | pnpm test:project-guidance |
| 固定时间或前端展示 | pnpm test:time-governance |
| 规则/Domain/adapter | pnpm test:rule-consistency |
| Workbench依赖和能力边界、本地资源（禁远程字体/图标/样式/脚本） | pnpm test:workbench-governance |
| UI视觉与交互（按[设计规范](../design/README.md)） | pnpm test:workbench-governance；pnpm test:browser；Workbench单测与覆盖率 |
| API/DTO/依赖/冻结投影 | pnpm contracts:check；pnpm test:contract-governance；pnpm schema:validate |
| 完整代码变更 | pnpm test；pnpm typecheck；pnpm test:coverage |
| 真实页面流程与视觉 | pnpm test:browser；详见下节 |

格式和导入/API等机械约束使用既有检查器。修复绕过时在原检查器加正反/变异用例，
保留局部遮蔽等合法写法；不能只追加文字规则或从测试中删掉难例。
测试和审查应从公开边界复现真实行为，不能只断言实现自己的常量或分类总数。
文档/索引变更不必无故重建完整业务；源文件哈希及相关检查需足以界定本轮结论。

## 浏览器与资源

按[动效分层验收](../motion-acceptance.md)执行。1×、2×、4× 浏览器流程和 1× 真机 60 FPS 预算必过。6× 单列重点验证，10×、20× 仅在独立诊断运行，院内终端完成最终验收。

使用[浏览器验收说明](../../tests/browser/README.md)和仓库runner，成功路径连接真实Service与adapter。
构建和浏览器启动按依赖串行，避免共享dist/依赖预打包在验收时被另一构建改写。
先完成构建；`pnpm exec playwright test`只适用于产物已经更新的情况。
本机资源受限可显式使用 `pnpm exec playwright test --workers=1`，报告并发与默认配置的差异。

服务、HTTP和WS均绑定本任务拥有的环境。Vite middleware的port:0、hmr:false及ws:false
不能凭名字推导监听行为，按锁定版本实际核对。当前runner将WS复用拥有的随机HTTP listener。
故障注入在目标状态ready后安装；查找控件前确认真实可见/可编辑状态。

遇资源错误或进程原生退出，先记录URL、控件状态、请求/Console、trace、主机资源与自有进程，
再用最小验证区分产品、测试环境、oracle和主机问题；未知根因保持未知。
先清理本任务已证明拥有的端口/进程，不能按node/chrome名称或同项目路径批量终止。
连续同类资源失败时停止增加压力；不能放宽断言、增加重试或合并不同轮结果制造全绿。

<a id="ui重构期间的门禁"></a>

## UI验收门禁

当前UI按[设计规范](../design/README.md)验收：

- 远端：main分支保护要求固定名 `quality-gates`（strict、对管理员生效），2026-11-17经GitHub API查询确认。
  保留job名、步骤和Action SHA；任何门禁都不能为了UI变更而删除或降级。该查询是历史证据，远端状态以实时复核为准。
- 时间治理、契约漂移/冻结、schema校验、Service/Domain/Client测试与类型检查继续生效。
  HIS接入、自动写入病历等若获授权，须走新契约；2026-12-08授权的主动复制量表结果仅写本地剪贴板，不增加API契约。
- 覆盖率：Workbench阈值保持行/语句/函数90、分支85；组件、mapper和hook同样计入，
  不得用exclude或降阈值绕开。CSS不计入覆盖率，视觉约束由浏览器验收和治理检查承担。
- 本地资源：治理检查拒绝index.html与CSS中的远程资源引用；浏览器验收拒绝任何离开自有origin的请求。
- [离线字库](../design/README.md#工作台离线字体)：运行 `pnpm --filter @yunqi/workbench exec vitest run src/styles/fonts.test.ts`。构建后用 `pnpm exec playwright test tests/browser/design-foundations.flows.spec.mjs` 检查常用文字仅请求两份小字库，加入生僻字后两种完整字库按需加载，并核对实际绘制字形。桌面字体变更还应在包内程序核对当下、先天、量表的文字、换行与字号。
- 浏览器验收覆盖 400×860 浅/深、400×640 最小面板、静默/速览刘海及 1366×900 工作站。两种主题下验证纯黑收起态、默认悬停的中间帧、精简与关闭档的切换、整块单击恢复与键盘回焦。Windows 上核对当前显示器的物理顶边、居中、透明耳角及静默态外侧空白的点击穿透和面板恢复。悬停回归须同时检查 HWND 边界与 WebView2 视口在移入、移出全程稳定。涉及闪烁时，用桌面合成画面取样核对轮廓中心和宽度。
  收起时检查html/body/主题根/视口透明（含DEV底色），展开时检查三个分段的浅深主题，左缘与相邻背景平滑衔接，内容安全边距为16px。
  覆盖七画板状态及年度、指定时点、问诊规划、未找到下钻页，按同一变更同步更新flows/visual。
  常规面板状态检查五档字号，桌面刘海依[专项规范](../design/notch/README.md)检查环外干支、微环与五行点的字形中线、无边框展开提示和关系胶囊、年份等宽数字与键盘焦点。面板状态检查图标/选项/主按钮尺寸、每视图至多一个主按钮及2px焦点环；
  保留axe WCAG 2.1 A/AA扫描与外部请求拒绝。覆盖表、数量及复现入口以[浏览器验收说明](../../tests/browser/README.md)为准。
- `tests/browser-fixtures.test.mjs` 随根 `pnpm test` 运行，验证面板直接子元素选择与完整测量重试；
  合成几何不代表真实CSS验收。C1/C5焦点环和面板布局保留原期望值的重试断言，不用固定等待替代。
  沙箱无法启动Chromium时，`pnpm test:browser` 记录NOT_RUN及原因，仍改写用例并执行`node --check`与`playwright test --list`。

## 证据和报告

记录命令、退出码、输入、基线、dirty源哈希、构建/runner摘要、实际视口/浏览器、结果和清理。
HEAD只证明检出身份，不能单独证明旧dist来自该SHA。
截图证明已查看的状态；axe通过只证明已执行规则，不能宣称完整WCAG或临床验收。
同一轮总数、唯一样本数、循环断言数、故障注入、随机性质测试和专家案例分别说明。

保留初始RED、环境失败、方案失败、SKIP、NOT_RUN和最后结果。探针断言PASS、端口关闭、
进程自然退出是不同条件；聚合命令非零不能因子步骤通过改记为总体PASS。
Windows Redocly `UV_HANDLE_CLOSING`可在保留原失败后单独复查lint/check，不能抹去原非零退出。

提交前核对报告链接实际存在、关键证据未被.gitignore遗漏；旧Temp-only记录不能当作可移植仓库证据。
证据按新目录追加，原始Word、规格包、旧规则/冻结文件及历史记录保持原样。
后续卡片的证据默认只提交诊断摘要，大体积诊断文件与录屏放 `.artifacts/`（已在 `.gitignore` 中忽略）；仓库内既有 `*-diagnostics.json` 保留不动。
只在有新变化、失败或未解决问题时扩大/重复验证。

## Git与远端

提交信息用feat/fix/refactor/test/docs等前缀及可选scope。按用户授权提交明确allowlist，
先核对差异和被忽略证据，再核对本地、tracking与实时远端身份。
PR审查和CI绑定最终head；历史PASS、旧merge或本地解析workflow不代表当前远端通过。
工作流保持固定名quality-gates与完整SHA锁定的Action。
清理先证明归属、合并和保存状态；登记删除、分支删除及目录删除分别报告。
若自动审批拒绝清理，说明被拒动作和理由并保留现场，不换工具/外壳绕过。
