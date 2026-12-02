# PR #34：0ea 基线的交互与布局修复证据

## 当前结论与验收边界

固定基线为 `0ea5484c91a934b8d5ad05b4b2869718468b5197`。截至本报告收口点，包含五项 P2、布局精度、原生 disclosure 与关闭正文裁剪的 **candidate-04 已构建并完成原生功能验收：新增矩阵 31 / 31 PASS，既有清空 / 替换确认 14 / 14 PASS，严格原生布局 9 / 9 PASS**。不同构建、不同轮次的结果在下文分开记录，失败记录没有被后续通过覆盖。

**展开长文在模拟低算力条件下有有限收益，普通页面未建立一致收益。** candidate-04 的两个独立正式 workload 都完成预先固定的六对：普通页面 perf03 的 4× enter 启动在五对中更慢，三场景首 rAF 配对差均为正；展开长文 deep01 的 4× theme 启动配对差为 −4.80ms（−5.39%），首 rAF 为 −6.75ms（−6.65%），均有 5/6 对更低。deep 的 1× 启动仅 3/6 对更低，不能称全场景加速；两个 workload 的样本没有混池。完整 gates 第二轮 wrapper exit 1：`pnpm test` 在 OpenAPI lint 进程退出时失败，完整 typecheck / coverage 及后续五项独立检查均 exit 0，原退出失败保留。首轮完整浏览器已结束 **FAIL：851 pass / 58 skip / 4 fail**。M1-e 20× click timeout、replace / Back 0ms 与 80ms 时间断言，以及 off 档导航首 URL 帧 selectedYear 为空均保留原失败。前三项随后以原断言、原时限、单 worker、0 retry 独立复验，**3 / 3 PASS**；该结果不确定首轮失败的根因，也不覆盖完整矩阵 FAIL。导航只修测试的 DOM 观察边界后，三档定向 **3 / 3 PASS**；新的无过滤完整单 worker 矩阵 `browser-full-single-final-04` 已完成 **855 pass / 58 skip / 0 fail / 0 flaky**，exit 0、无重试；当前源与该轮及 candidate-04 构建一致。预提交源码与证据独立复核未发现新增阻塞缺陷；commit / push 及推送后最新 head 的独立审查 / CI 在本报告快照之后执行。

| 当前对象 | 已确认结果 | 证据与尚待补齐 |
| --- | --- | --- |
| candidate-04 原生取消 / 快速重开 | **15 / 15 PASS**；PID 27288 exit 0，83.35s | `runs/birth-final-candidate-04-dom-ack-02/`；九次 full 取消实际 110.1–171.4ms，383ms 控制 388.8ms，reduced 108.5ms、off 107.8ms；键盘 26.1ms；重开 27.5 / 606.1ms。 |
| candidate-04 原生导航 | **4 / 4 PASS** | `runs/navigation-final-candidate-04/`；首次真实 DOM commit、ready、固定入口与改名后的身份 / scroll 均通过。 |
| candidate-04 触摸 / 实际 scroll / 反转 / 采样 | **12 / 12 PASS** | `runs/touch-final-candidate-04-build-02/`；首次错误 provenance 调用另留失败账本。 |
| candidate-04 既有确认回归 | **14 / 14 PASS** | `runs/confirmation-final-candidate-04/`；与新增 31 项分列。 |
| candidate-04 严格原生布局 | **9 / 9 PASS**；PID 22848 exit 0，53.27s | `runs/layout-candidate04-native-01/`；400×640，full / reduced / off，11 次 assets / viewport guard 均通过。 |
| 浏览器布局 | candidate-04 **12 / 12 PASS** | 最后完整轮 `browser-full-single-final-04/` 中 `outgoing-layout.flows.spec.mjs` 三档共12项全部expected；既有 candidate-03 定向轮 `browser-layout-paired-06/` 单独保留。 |
| Playwright 实际 discovery | **913 tests / 41 files**，exit 0 | `browser-discovery-final-01.log`、`browser-discovery-final-01.exit.txt`；233 flows × 3 + 28 capability + 168 visual + 18 notch。这是发现数量，不是通过数量。 |
| candidate-04 普通负载正式性能 / 输入协议 | **PASS**；PID 6552 exit 0，426.25s | `perf/runs/transition-thin-ab-03/`；completeSixPairProtocol=true、problems=[]；性能数值见下文，未证明一致的 4× 加速。 |
| 展开长文深滚动的正式六对 | **PASS**；PID25320 exit0，264.27s | `perf/deep/runs/deep-expanded-ab-01/`；12新进程 / profiles、72嵌套观察、36/36配对准备几何一致；4×收益限定于该负载。 |
| 最终完整 gates | **原 wrapper FAIL；类型 / 覆盖率 PASS** | `quality-gates-final-02/`：test 的 Redocly 退出崩溃保留；types0、coverage0、sourceUnchanged=true；`quality-gates-continuation-03/` 五项独立复验全部 exit 0。 |
| candidate-04 首轮完整浏览器 | **FAIL：851 pass / 58 skip / 4 fail**，共913项 | `browser-full-final-01/`；PID28628 exit1 / 2825.95s，Playwright46.9m；默认2 workers、0 retries，359 sources及4 assets不变。 |
| 三项浏览器原断言独立复验 | **3 / 3 PASS**，0 skip / flaky；PID 31792 exit 0，38.02s | `browser-failures-isolated-02/`；1 worker / 0 retry；源 359 项与完整首轮一致、4 assets 不变，cleanupPassed=true。完整首轮 FAIL 保留。 |
| 导航 DOM 边界三档定向 | **3 / 3 PASS**，1 worker / 0 retry | `browser-navigation-dom-03/`；仅测试观察边界改动；PID 24188 exit 0 / 8.70s，cleanupPassed=true，原 off 失败保留。 |
| 新的完整单 worker 浏览器矩阵 | **PASS：855 pass / 58 skip / 0 fail / 0 flaky**，exit 0 | `browser-full-single-final-04/`；`pnpm exec playwright test --workers=1`，无 filter，913 项、0 retries；source / assets unchanged，cleanupPassed=true。 |
| 预提交复核 / 提交后验收 | 源码与证据独立复核通过；源与构建绑定通过 | 两名只读审查者分别检查生产 diff / 测试 oracle，以及原始性能 / 输入 / gates；推送后审查和 CI 以最终交付中固定的最新 head 为准，本报告不提前标绿。 |

五组最终原生 `cleanup.json` 均为 test 0 / cleanup 0、host 自然退出、remaining / errors 为空。Birth DOM-ack 轮的归属 WebView PID 7184、navigation 轮的 PID 20156 由 runner 终止；其他三组无强制子进程。报告据此记为清理通过，不称所有进程树自然退出。五组均核对实际 400×640、WebView2 `158.0.4370.45` 和 candidate-04 EXE / assets。

## 范围、证据目录与构建身份

用户目标固定为：取消后立即释放 modal 与焦点；99 月 Esc 后快速重开恢复完整表单会话；真实同域 REPLACE 提交时结束旧主题画面；固定操作区测评入口返回及改名后恢复同一身份；触摸或实际滚动及时结束旧画面；降低副本离屏正文布局成本，同时保留可见文字、尺寸、滚动、控件、canvas、嵌套 reader 与展开中 details 的画面。

产品改动限于交互、表单临时状态、焦点及短时视觉副本；API、Domain、计算规则和持久化未改。本报告中的产品路径以仓库根为起点；未写 `.artifacts/` 前缀的运行、日志与构建路径均相对于 **`.artifacts/pr34-dec02-fixes-0ea/`（下称 E）**。大体积二进制、trace、截图与原始数据保留在 ignored artifacts，不随报告提交。原始失败不改写。收口前的 670 行报告原文已保存为 `report-before-consolidation-01.md`（51,645 bytes；SHA-256 `0bd26ea5af6e13ee217acf86cfbe0e73d12e97cb25548fc2d9a8d04c05ab681f`）。

| 身份 | 记录 |
| --- | --- |
| 工作环境 | Windows 设备 `69fdbf06-b775-42d1-8494-d00fe03f634a`；`D:\Projects\YunQi-workbench-interactions`；`feat/workbench-interactions`；开始时 HEAD / 远端均为固定 0ea，工作树干净。 |
| 基线绑定 | `baseline-provenance.json` 将 `.artifacts/pr34-motion-fixes-fed8` 的实际 EXE / assets 绑定到 0ea；不能把旧 build 记录本身的较早 head 字段当作本轮基线提交。 |
| 基线 EXE / build SHA-256 | EXE `2d5a7847544f4ccf5bb958f1ec71bc00153792c4ed1df52370a47aafc529c4e4`；build `109f9e4778e08d2031d79889442d178c64c02487b1d81cbd1af27259bd3d3562`。 |
| 基线主 JS | `index-B1iZAk1-.js`；`b681e47e54f4a544e71373cb7f4dc63d3c7d3f59a45b4c73f3deac8c33c86e30`。 |
| candidate-01 | `candidate-01/build.json`；frontend / native exit 0，321 sources；EXE `02b6f14550bc52b5f3ef0ab5d7e321121bc4f80e92091988d741be0fbaa5babc`。用于早期非配对诊断。 |
| candidate-02 | `candidate-02/build.json`；frontend / native exit 0，322 sources；EXE `fb9b233647bda0d2cfdeecbc57e8af5181b7ddcde688d90cd35ad6bd7fa78bc8`；主 JS `index-ONV_Qj-9.js`，SHA `f5f1eeb313cccb89670f48230e9c38b61e320e52107ab556603faf16abfee445`。 |
| candidate-03 | `candidate-03/build.json`；frontend / native exit 0，325 sources；PID 24352 exit 0，122.82s，01:50:29 UTC 完成。EXE `ea0df5bc1de76be4fac5f856137a0fefed7853d18cf62e2149adea8592dc568c`；build SHA `a255f03617a0ba6be1a7d5aa574dc259f59fa530971434bdc8919b3f6f57c8e0`。 |
| candidate-03 主 JS | `index-Y9dTLcQC.js`；`3c30c192bcbe1eb6bd6915305e9efa7f64ac4c5c079a12b7ae3e4e5962ec2b06`。 |
| candidate-04 | `candidate-04/build.json`；构建前定向类型检查及 frontend / native build 均 exit 0，326 sources；PID 19428 exit 0，85.96s，03:04:33 UTC 完成。EXE `f8d2f961612303234930643a4d626ac5d8978922388834aa6232ee220fae6095`；build SHA `c42ac5307151ec2872f89f5cf705fa60722be6f1094074912a84545c28bc6ab6`。 |
| candidate-04 主 JS | `index-d3M0Uy1h.js`；`4376967becbb5f9807f09f41c13ba69d79f9aae818202a2b9bf900d40537979d`。 |
| 上述构建共有主 CSS | `index-moG99p4u.css`；`fad9c63a27269e65e95e15c015c132a1a1c79a6382d5f150fe3219e88747fad0`。 |

各候选是未提交工作树的冻结构建，不是新的 commit。原生 harness 核验实际 EXE、加载的 JS / CSS 与 build 记录，场景前的正常启动不能代替身份校验。原始用户复现仍为 `.artifacts/pr34-independent-0ea5484-e1734a/runs/cancel/native-results.json` 与 `.artifacts/review-0ea5484-standards-20261202a/reopen.json`。

## 根因、修复与保留的语义

| 项目 | 根因与更改 | 关键约束 / 实现位置 |
| --- | --- | --- |
| 取消后输入被吞 | 旧取消分支等 280ms 退出完成才关闭 modal。接受确认或取消时现在立即关闭、inert / aria-hidden、恢复 opener；晚到销毁不再回焦。页面用“已作决定”解除取消后的提交阻塞。 | 已确认清空 / 替换仍在当次决定同步提交一次；视觉退出保留、后续新提交可用。`BirthImpactDialog.tsx`、`BirthComparisonPage.tsx`；无新增确认 CSS。 |
| 快速重开 | 同一抽屉反向重开保留了旧 feedback、dateChanged、modeConversion、排队 Enter / 聚焦。`BirthEntryForm.tsx` 只在 `[variant, closing]` 会话边界统一重置；关闭先取消异步意图。 | 不因 draft 或 sheet 对象变化清除正在输入的反馈；保留抽屉动画实例及真实 draft / preview / request 所有权。回归包含迟到预览不重放旧 Enter 与有效提交，不仅检查错误文字。 |
| 同域 REPLACE | 旧 location commit 仅在 POP 清理 outgoing。现在每个 location-key 提交结束前一 playing owner，同时保留正在准备本次提交的新 owner。 | `PanelNavigation.tsx`；浏览器固定 2024 与真实 Rust 当前 2026 分开。实际 DOM 提交是 oracle，URL 变化本身不代表 React 已提交年页。 |
| 固定入口回焦 | actions 是 main 的兄弟，旧 focus 跟踪与查找只覆盖 main。现在记录 content / actions scope，在对应区域恢复；尚未挂载时观察所属壳，遇到新输入 / 导航取消等待。 | 测评按钮稳定键 `data-return-focus="birth-assessment-entry"`，文案变为“继续作答”仍同一身份；header / footer / nav 不覆盖阅读锚点。 |
| 触摸与 resize | 中断集合漏 touchmove 和 theme 内实际 scroll。加入 passive capture 监听；resize 也沿既有 dismiss 入口结束已失效的旧画面。 | 不用 touchstart / pointerdown 提前删除反转边界；只取消旧画面，live 进入继续。`outgoing-view-transition.ts`，没有为此新增布局读取或副本。 |
| 离屏布局 | 副本挂载和恢复 scroll 引发布局。`outgoing-layout.ts` 在安全 grid / flex / item / flow-root 边界锁定精确占位，跳过离屏后代，并避免向已跳过区块写 nested scroll。 | 64px 余量、可见 fixed / sticky 后代、margin collapse 等使用保守回退；live 不变。所有读取成本仍计入总性能，不能仅由被跳过节点数推导收益。 |
| 分数像素 | CSSOM 的 `199.984375 → 199.984 → 199.96875`、`500.953125 → 500.953 → 500.9375` 造成 −1/64px 漂移。安全无缩放坐标使用 DOMRect 精确 used size。 | `outgoing-geometry.ts`；box sizing / ancestor transform 不可证明安全时回退。没有放宽几何阈值。 |
| 展开中原生 details | `document.getAnimations()` 漏 UA `::details-content`，旧副本把真实 35% 开展状态直接变成完成态。新增 used-paint 捕获与安全几何检查。 | `outgoing-native-disclosure.ts`；保留闭合中仍可见的正文，不把 open=false 等同于不可见。 |
| 关闭正文裁剪 | 首轮正式性能没有收益，后续诊断发现副本仍含约 923–932 个节点，仅 83 个后代被 containment 覆盖。新增 `outgoing-closed-disclosures.ts`，挂载前省略已证实终态隐藏正文的后代。 | 保留 summary、正文根、live 草稿和后续 mapping；能力不支持、关闭但仍可见 / 在动画中的 details 保留完整副本。7 个新增用例的 RED / GREEN 分轮见附录。两个正式独立负载均已有结果：普通页面未建立一致4×收益；展开长文4×有有限收益，1×未建立一致启动改善，详见性能节。 |

Birth 文件位于 `apps/yunqi-workbench/src/features/yunqi/birth/components/`，其余 helper 位于 `apps/yunqi-workbench/src/lib/`；导航位于 `apps/yunqi-workbench/src/app/`。专项诊断分别为 `birth/diagnosis.md`、`navigation/diagnosis.md`、`touch/diagnosis.md`。

## 原生与浏览器证据如何解释

### 功能矩阵与真实输入

candidate-03 已完成新增原生 31 / 31 与既有确认 14 / 14：`runs/birth-final-candidate-03/`、`runs/touch-final-candidate-03/`、`runs/navigation-final-candidate-03-dom-04/`、`runs/confirmation-final-candidate-03/`。runtime 为 WebView2 `158.0.4370.45`，实际 400×640、DPR 1、visible。四组 test / cleanup 均 0，host 与其 WebView 自然退出，remaining / errors 为空。这是该冻结构建的证据；当前 candidate-04 的重绑结果单独列在首页。

同一 DOM-commit 导航协议的 `runs/navigation-baseline-dom-04/` 仍 RED：full year 三项旧画面检查、full / off focus 各两项，共 7 assertions；candidate-03 四场景 failures / errors 均空。首次 URL 观测失败没有被抹掉，见附录。该协议没有将“数据 ready”替代首次 DOM commit：candidate full commit 时 selected 已为 2026、内容尚 null，旧 host 已消失；ready 之后仍消失。

Birth setup 的 locator/fill 属 CDP，关键点击与键盘由 Win32 `mouse_event` / `keybd_event` 注入，且检查 PID 所有权、foreground、WindowFromPoint / GetAncestor。真实 Tauri 请求仅观察，不替换响应。主线程 rAF / DOM 时间不能冒充桌面合成帧或物理硬件输入。

candidate-04 首轮 13 PASS / 2 FAIL 均在实际 DOM gap 的下界预条件失败：164ms 注入实际 164.4621ms、DOM 155.9ms；600ms 注入 601.3242ms、DOM 597.7ms。旧同步驱动按 OS 注入时间安排第二次输入，而两个事件的分发延迟不同。前者 trace 已显示及时释放、正确主题 / 焦点 / 业务，后者重开状态正确，但有效提交步骤未执行，首轮仍 FAIL。修正后由首个可信 DOM 事件 binding 回执 → Python stdin，收到回执后等待原 gap 并复查单调截止时间。原所有 timing / modal / focus / business 断言及 HWND 检查不变，无 retry；完整重跑 15 / 15 PASS。备份、精确 SHA、诊断见 `birth/native-dom-ack-04-diagnosis.md`、`birth/native-dom-ack-04-sha256.json`。

### 严格画面 oracle 与实际修复

浏览器 paired06 的 12 / 12 包含 deep main 400×640 / 1366×900、嵌套原文 reader、真实展开中 details，分别覆盖 full / reduced / off。full 在同次运行比较能力回退与优化两条路径的完整正文 PNG，并保留 source→copy 的六帧文字 Range 行盒、读取宽高、scroll、控件、已有 canvas 位图及真实 disclosure paint 检查；closed shadow 保留。reduced / off 真实交互后确认没有副本且状态正确。

首次 live→copy PNG 直接比较的失败不能归咎于这次优化：冻结 0ea 和两次候选的三张 live-before PNG 分别逐字节相同，三张 outgoing PNG 也分别相同。独立几何却抓到了真实回归：400px 的 45 行在旧候选六帧全 −0.015625px，DOMRect 修正后六帧全恢复 0；1366px 与 reader 始终为 0。`navigation/layout-capture-comparison.json` 保留 archive / entry / SHA，原 pixel FAIL 未改记 PASS。新的同次回退 / 优化 oracle 由 `navigation/outgoing-layout-oracle-change.json` 记录，不允许用阈值消除差异。

candidate-03 严格原生 `runs/layout-candidate03-native-02/` 为 **9 / 9 PASS**：400×640 下 deep main、nested reader、部分展开 details × 三档；1366 宽屏仅属于浏览器范围。full PNG 零差、六帧 source / copy、scroll / state / disclosure 等断言通过，source / assets guard 无变化。test 0 / cleanup 0，host 自然退出，但 runner 终止了已验证归属 WebView PID 14216，最终 remaining / errors 为空，不能称整个进程树自然退出。

原 native01 的 8 PASS / 1 FAIL 是五个孤立 1LSB 像素；fallback-vs-fallback 控制没有重现那五个像素，但证实程序滚动后 800ms marker 动画尚在不同进度。修正仅在 deep-main 滚动后调用既有 `waitForAnimations` 并增加精确 paint 起点预条件；不改产品、阈值、timeout、retry、其他 oracle。该 native03 准备版本 SHA 为 `195f9571cff78303dc991aea2132da1b02780791a41c71f5eab6d71614c4d946`，由 `harness-oracle-fixes-03/` 与 `layout-native/bindings/post-scroll-paint-01/source-lock.json` 保留。**当前 candidate-04 canonical** 是 `3d11e73ffac897776881f46fc313e5180b3a1bea749c3f4102057fbf9bae8248`，绑定文件为 `layout-native/bindings/closed-body-controls-01/source-lock.json`（SHA `ddc2c1853f61881c824d44ef9c17a4641fc405ee1cf08f8f5492538006c88224`）。它保留关闭正文 / 控件检查；原生仅替换两条 import，helpers 除换行外精确一致。candidate-04 严格原生9/9使用这一绑定，未误用旧195f版本。

## 性能：两个独立正式负载、范围限定与保留的负结果

### candidate-04 正式 perf03：协议通过，普通负载没有一致的 4× 收益

证据为 `perf/runs/transition-thin-ab-03/summary.json`、`summary.md`、`manifest.json`、`trials.json` 与 `final-frozen.json`。PID 6552 exit 0，426.25s；六个独立 fresh-process / profile 配对、12 个 timing profiles、216 个嵌套观察，再加 baseline / candidate 各一个 input profile，共 14 个不同 profiles。奇数 AB、偶数 BA；completeSixPairProtocol=true，protocolStatus / inputStatus 均 PASS，problems=[]。

表中每格为 **baseline → candidate 的六对中位数（配对差中位数）**，单位 ms。每个进程对的值先取同 rate / action 三次重复的中位数；配对差不是两组中位数直接相减。playingMs 是 click→playing 启动延迟，firstRAFMs 是 click→首 rAF；播放 rAF P95 只描述播放期间帧间隔。最后一列分别列 playing / firstRAF 的“更低 / 相同 / 更高”对数。

| CPU / 动作 | playingMs | firstRAFMs | 播放 rAF P95 | 更低/同/更高：playing；firstRAF |
| --- | ---: | ---: | ---: | --- |
| 1× enter | 16.00 → 15.65（−0.20） | 17.15 → 17.00（−0.25） | 17.00 → 16.90（−0.10） | 5/0/1；5/0/1 |
| 1× return | 15.05 → 15.15（+0.10） | 16.10 → 16.15（+0.00） | 16.90 → 17.00（+0.05） | 2/1/3；2/1/3 |
| 1× theme | 9.65 → 9.05（−0.60） | 10.65 → 10.00（−0.95） | 17.00 → 17.00（0.00） | 5/0/1；6/0/0 |
| 4× enter | 79.55 → 80.50（+3.70） | 86.25 → 89.25（+4.35） | 16.80 → 16.80（0.00） | 1/0/5；1/0/5 |
| 4× return | 83.60 → 84.85（−1.45） | 91.40 → 94.50（+2.20） | 16.85 → 16.85（−0.05） | 4/0/2；2/0/4 |
| 4× theme | 53.55 → 54.95（−0.05） | 60.55 → 60.00（+1.30） | 16.90 → 16.90（−0.05） | 3/0/3；2/0/4 |

4× enter 的 playing / firstRAF 只有 1/6 对更低；return 分别 4/6、2/6，theme 分别 3/6、2/6。三项 firstRAF 的配对差均为正。1× 有小幅混合变化；不能把协议 PASS、约 17ms 的播放 P95 或单进程裁剪诊断当作整体加速结论。thin 的 preparation / clone / scroll 分项成本仍为 **NOT_RUN**，不填 0，也不与 heavy 诊断混池。

216 个边界记录全部 AVAILABLE。实际 timestamp uncovered prefix 为 0–7.13ms，suffix 为 16.90–26.80ms，timestamp overlap fraction 为 0.93218–0.97157；signed first offset 保留负值。它们比较 rAF frame timestamp 与 performance.now 观察标记，仅说明时间戳跨度；callback wall-clock coverage 未记录、compositor presentation 未测量，不能把缺失证据当作 0。

#### 连续动画、长帧与自动降档

两边各九条链在独立 input profile 内执行，均 PASS。以下是活动区间（phase=playing 或 spring）的外部 rAF 统计：只保留相邻帧两端都活跃、且中间没有已记录 inactive 状态的原始帧对；本轮各为一个 segment。整段 2100ms 观察包含 idle，另行保存，未冒充活动区间。表中统计按“mean / P95 / max / >50ms数÷有效间隔数”列出，前三项单位 ms。

| CPU / 注入工作 / 重复编号 | baseline 活动统计 | candidate 活动统计 | 两边最终档位 |
| --- | --- | --- | --- |
| 1× / 0ms / 0 | 18.65 / 33.20 / 67.00 / 1/42 | 18.14 / 17.40 / 66.70 / 1/45 | full |
| 1× / 0ms / 1 | 16.67 / 17.00 / 17.00 / 0/46 | 16.67 / 17.10 / 17.20 / 0/46 | full |
| 1× / 0ms / 2 | 17.04 / 17.10 / 33.20 / 0/46 | 16.32 / 16.90 / 17.00 / 0/48 | full |
| 4× / 0ms / 0 | 21.97 / 16.90 / 216.60 / 2/44 | 22.35 / 17.00 / 233.10 / 2/44 | reduced |
| 4× / 0ms / 1 | 21.86 / 33.40 / 199.90 / 2/45 | 22.35 / 17.00 / 233.40 / 2/44 | reduced |
| 4× / 0ms / 2 | 23.48 / 16.90 / 266.80 / 2/44 | 23.11 / 16.90 / 250.00 / 2/44 | reduced |
| 1× / 28ms / 0 | 31.55 / 33.70 / 83.20 / 1/28 | 31.54 / 49.90 / 66.60 / 1/28 | reduced |
| 1× / 28ms / 1 | 31.54 / 49.90 / 66.70 / 1/28 | 31.03 / 50.50 / 66.70 / 2/29 | reduced |
| 1× / 28ms / 2 | 30.95 / 33.50 / 66.80 / 1/28 | 31.03 / 33.90 / 66.60 / 1/29 | reduced |

18 条链各写 cache 一次，全部发生在已观察的 participants 结束后：两边 1× 无 burn 的三条为 full，4× 三条及 1×/28ms burn 三条均为 frame-in-flight / reduced。4× 活动链仍有 baseline 199.90–266.80ms、candidate 233.10–250.00ms 的最大间隔；每条两个 >50ms 间隔。外部 rAF 不重构产品内部 LoAF+rAF 合并样本，不以这些统计单独证明内部 auto oracle。

#### Win32 输入：真实窗口与同目标 focusin 清除

两边各八组、共 16 组均 PASS。全部第二 pointerdown 可信且处于 playing / host 存在；同目标 focusin 的 window capture / bubble 保留相同 eventId，证实其正常清除旧 host，之后可信 click 命中 `/yunqi/calculate`，最终路由也正确。16 组均以该 focusin 证据通过，没有把“click 到达时旧 host 已被焦点行为移除”误判为丢点。

| CPU / 请求间隔 | baseline 实际 down 间隔 ms | candidate 实际 down 间隔 ms |
| --- | ---: | ---: |
| 1× / 0ms | 14.90 | 14.10 |
| 1× / 12ms | 14.50 | 14.40 |
| 1× / 40ms | 41.30 | 41.80 |
| 1× / 160ms | 165.20 | 162.20 |
| 4× / 0ms | 111.00 | 92.90 |
| 4× / 12ms | 86.10 | 91.20 |
| 4× / 40ms | 97.20 | 85.60 |
| 4× / 160ms | 161.90 | 162.70 |

0 / 12ms 请求在 4× 下实际为 85.60–111.00ms 等输入窗口，不能声称实际 0 / 12ms 命中。输入 profile 内的链与输入组是嵌套功能重复，不增加独立 A/B 样本量。

#### 冻结、运行位置与清理

manifest 绑定 0ea 基线与 candidate-04 的 EXE / build / assets，candidate build 含 326 个 source hashes；另绑定十个 harness / runner 文件。14 个 postFrozen 和 finalFrozen 均 PASS；14 组 test / cleanup 均 0、host 自然退出、remaining / errors 为空。仅 baseline input 的归属 WebView PID 23216 由 runner 终止；其余无强制后代。原始目录如下，每组包含 native result、launch、cleanup 与日志：

| 配对 | baseline | candidate |
| --- | --- | --- |
| 01 | `runs/perf-transition-thin-ab-03-pair-01-baseline/` | `runs/perf-transition-thin-ab-03-pair-01-candidate/` |
| 02 | `runs/perf-transition-thin-ab-03-pair-02-baseline/` | `runs/perf-transition-thin-ab-03-pair-02-candidate/` |
| 03 | `runs/perf-transition-thin-ab-03-pair-03-baseline/` | `runs/perf-transition-thin-ab-03-pair-03-candidate/` |
| 04 | `runs/perf-transition-thin-ab-03-pair-04-baseline/` | `runs/perf-transition-thin-ab-03-pair-04-candidate/` |
| 05 | `runs/perf-transition-thin-ab-03-pair-05-baseline/` | `runs/perf-transition-thin-ab-03-pair-05-candidate/` |
| 06 | `runs/perf-transition-thin-ab-03-pair-06-baseline/` | `runs/perf-transition-thin-ab-03-pair-06-candidate/` |

两个输入目录为 `runs/perf-transition-thin-ab-03-inputs-baseline/` 与 `runs/perf-transition-thin-ab-03-inputs-candidate/`。正式协议只支持这台 Windows、WebView2 158.0.4370.45、DPR1 与当前 workload；4× 是模拟限速，rAF 不是桌面合成帧。随后完成的展开长文实验独立记录，不能改变本轮不佳的普通负载结果。

### 展开长文 deep01：4× 有限收益，普通页面负结果保持

`perf/deep/runs/deep-expanded-ab-01/summary.json`、`summary.md`、`manifest.json`、`trials.json` 与 `final-frozen.json` 记录 **PASS**，completeSixPairProtocol=true、problems=[]；PID25320 exit0，264.27s。该 workload 在运行前固定六个独立新进程 / profile 对，奇数AB、偶数BA；12个不同profiles，每个1× / 4×各三次theme，共72个嵌套观察。本轮没有新增输入测试（inputStatus=NOT_RUN），普通负载的输入证据另列，不能合并成额外独立配对。

准备实际打开 `current-all-stages`，将 main 放到真实最大滚动的52%，深度>200，客户端400×640。每次click之前等待字体、CSS与原生slot动画自然结束、无Lenis、四次相同几何观察、document age≥1800ms；准备阶段CDP动画观察在计时前移除。36/36同rate / repeat的配对snapshot精确一致：mainTop844、mainMax1624、mainHeight596、mainScrollHeight2220，已展开details为1个；原始source矩形、控件与动画观察仍在summary/native result中。原普通页面的默认关闭正文范围约519px，此处是新的展开长文负载，未重写原场景。

下表仍以三个嵌套重复构成进程中位数，再对六对统计；百分比为各配对变化百分比的中位数，不由两组中位数直接相除推导。单位ms，“更低/同/更高”保留全部六对。

| CPU | 指标 | baseline中位数 | candidate中位数 | 配对差中位数 | 配对变化中位数 | 更低/同/更高 |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| 1× | playingMs | 13.45 | 13.20 | −0.05 | −0.39% | 3/0/3 |
| 1× | firstRAFMs | 14.85 | 14.40 | −0.15 | −1.03% | 3/0/3 |
| 1× | dispatchMs | 13.50 | 13.20 | −0.10 | −0.76% | 3/0/3 |
| 1× | playbackRafP95Ms | 17.25 | 17.15 | −0.10 | −0.58% | 5/1/0 |
| 4× | playingMs | 90.65 | 84.95 | −4.80 | −5.39% | 5/0/1 |
| 4× | firstRAFMs | 100.45 | 94.55 | −6.75 | −6.65% | 5/0/1 |
| 4× | dispatchMs | 90.80 | 85.00 | −4.90 | −5.49% | 5/0/1 |
| 4× | playbackRafP95Ms | 17.25 | 17.00 | −0.24 | −1.37% | 5/0/1 |

4× theme的启动、首rAF与dispatch均为5/6对降低，支持**本机、模拟4×CPU、已展开长文深滚动theme场景的有限收益**；1×对应启动指标均3/6降低，没有一致改善。普通负载4× enter更慢与return/theme混合结果完整保留。不能称全场景加速、统计显著性或所有低算力设备的普遍收益。preparation / clone / scroll分项成本仍NOT_RUN；主线程rAF不是合成呈现帧，边界prefix/suffix继续独立记录。

12个postFrozen及finalFrozen均PASS，candidate-04仍为同一EXE/build/326 source hashes；12组test / cleanup均0、host自然退出、remaining/errors为空。仅pair01 baseline归属WebView PID27316由runner终止，其他无强制后代。正式普通负载summary的SHA `75a4f69ac3623a0248a89d749e7ce857a5b135de1ad52c1254e66e73d0884217` 被deep manifest固定引用，两个workload样本没有混池。原生原始目录：

| 配对 | baseline | candidate |
| --- | --- | --- |
| 01 | `runs/deep-perf-deep-expanded-ab-01-pair-01-baseline/` | `runs/deep-perf-deep-expanded-ab-01-pair-01-candidate/` |
| 02 | `runs/deep-perf-deep-expanded-ab-01-pair-02-baseline/` | `runs/deep-perf-deep-expanded-ab-01-pair-02-candidate/` |
| 03 | `runs/deep-perf-deep-expanded-ab-01-pair-03-baseline/` | `runs/deep-perf-deep-expanded-ab-01-pair-03-candidate/` |
| 04 | `runs/deep-perf-deep-expanded-ab-01-pair-04-baseline/` | `runs/deep-perf-deep-expanded-ab-01-pair-04-candidate/` |
| 05 | `runs/deep-perf-deep-expanded-ab-01-pair-05-baseline/` | `runs/deep-perf-deep-expanded-ab-01-pair-05-candidate/` |
| 06 | `runs/deep-perf-deep-expanded-ab-01-pair-06-baseline/` | `runs/deep-perf-deep-expanded-ab-01-pair-06-candidate/` |

### candidate-03 正式 perf02：timing 完整，整体协议失败，4× 未改善

`perf/runs/transition-thin-ab-02/{manifest.json,trials.json,summary.json,summary.md,final-frozen.json,orchestrator-failure.json}` 与 `perf/transition-thin-ab-02-command.exit.txt` 保留原结果。PID 27100 exit 1，376.41s。六个独立新进程 / profile 对，奇数 AB、偶数 BA，共 12 timing profiles、216 嵌套动作观察（每 profile 18），timing 场景均 PASS；第 13 个 baseline input profile 有 8 个新 click-phase 断言 FAIL，candidate input 未启动。因此不能把整个协议称为通过，也不能把 216 个动作当作 216 个独立实验。

下表的 `playingMs` 是 **click 到实际进入 playing 的启动延迟**，不是约 400ms 动画时长，也不是播放 rAF P95。每个进程对内取三次重复的中位数，再统计六对；配对差中位数不等于两组中位数直接相减。

| CPU | 动作 | baseline 中位数 ms | candidate-03 中位数 ms | 配对差中位数 ms |
| --- | --- | ---: | ---: | ---: |
| 1× | enter | 16.00 | 15.60 | −0.40 |
| 1× | return | 15.05 | 15.40 | +0.35 |
| 1× | theme | 9.25 | 8.80 | −0.45 |
| 4× | enter | 78.80 | 81.10 | +1.90 |
| 4× | return | 84.70 | 85.50 | +2.05 |
| 4× | theme | 52.85 | 53.10 | +1.75 |

4× 首 rAF 延迟也没有改善：enter 86.80→90.15ms、return 91.60→92.90ms、theme 59.30→59.45ms；播放 rAF P95 约 16.87–16.95ms 不能掩盖启动成本。1× 是小幅混合变化，不能推导普遍收益。数据来自单台 Windows、模拟 4× CPU 与主线程 rAF，不是桌面合成 FPS；thin 正式数据不包含 preparation 分项耗时，不能与 heavy 诊断合并。

原始 timing 目录完整保留：

| 配对 | baseline | candidate |
| --- | --- | --- |
| 01 | `runs/perf-transition-thin-ab-02-pair-01-baseline/` | `runs/perf-transition-thin-ab-02-pair-01-candidate/` |
| 02 | `runs/perf-transition-thin-ab-02-pair-02-baseline/` | `runs/perf-transition-thin-ab-02-pair-02-candidate/` |
| 03 | `runs/perf-transition-thin-ab-02-pair-03-baseline/` | `runs/perf-transition-thin-ab-02-pair-03-candidate/` |
| 04 | `runs/perf-transition-thin-ab-02-pair-04-baseline/` | `runs/perf-transition-thin-ab-02-pair-04-candidate/` |
| 05 | `runs/perf-transition-thin-ab-02-pair-05-baseline/` | `runs/perf-transition-thin-ab-02-pair-05-candidate/` |
| 06 | `runs/perf-transition-thin-ab-02-pair-06-baseline/` | `runs/perf-transition-thin-ab-02-pair-06-candidate/` |

输入负结果在 `runs/perf-transition-thin-ab-02-inputs-baseline/`。13 个 postFrozen 与 finalFrozen 均 PASS；各 cleanup 均 0，remaining / errors 为空。host 均自然退出，pair01 baseline 的 WebView PID 10752 与 input baseline 的 PID 26944 由 runner 确认归属后终止。原 summary 将 input test exit 1 误归入 cleanup 错误分支；原文保留，此处按独立 cleanup 记录说明，不把测试失败改为通过。

八次第二可信 pointerdown 都在 playing 且存在旧 host，click 都命中正确控件且最终路由正确；focusin 可能在 down 与 click 之间合法终止旧画面，旧 document capture trace 不足以区分这条路径。后续 artifact 用 window capture / bubble、事件 ID 和目标身份记录同一次 focusin，允许证实“down 时 playing，click 前由该 focusin 正常清除”，不再要求每个 click 自身仍 playing；仍要求可信 click / 目标 / 路由及原 0 / 12 / 40 / 160ms、1× / 4× 边界。`perf/input-capture-order-fix-01/diagnosis.md`、before / after SHA 与 originals 保留 71 个旧证据文件及原协议；旧缺失 trace 无法据新规则补判通过。原 8 FAIL 不改写；完整新协议已在 perf03 的两个独立 input profiles 通过。

### 关闭正文诊断：支持一个假设，不替代正式六对

`runs/layout-phases-candidate03-01/native-results.json`（PID 19744 exit 0，10.77s）记录九个动作：实际复制约 923–932 个节点，仅 83 个后代被 containment 覆盖。之后 `runs/closed-body-prune-diag-01/native-results.json`（PID 24248 exit 0，41.67s）使用一个 owned process / profile、12 个 fresh documents、六对交替顺序的 4× theme 动作，mainTop = max = 519；sourceChecks 325 文件未变，errors / failures 为空。

| 诊断项 | 不裁剪中位数 | 裁剪中位数 | 配对差中位数 | 限定解释 |
| --- | ---: | ---: | ---: | --- |
| 副本元素 | 924 | 224 | −700 | 所有六对一致；仅为这个 current 场景。 |
| copyScroll | 24.95ms | 20.30ms | −5.20ms | 六对中五对降低。 |
| dispatch | 72.10ms | 64.60ms | −8.65ms | 六对中四对降低。 |
| liveCommitFlush | 18.20ms | 18.55ms | +0.60ms | 没有据此宣称 live 布局成本下降。 |

两条诊断路径都在 theme commit 后、副本挂载前强制 flush live 布局以分离成本；裁剪发生在 clone / capture 后，不能证明 clone 生成成本减少。六对是同进程内的嵌套动作，**不是六个独立产品实验**。诊断本身有额外 instrumentation，不能并入正式 thin 数据。最小产品 helper 的 7 个新增测试已完成 RED / GREEN，candidate-04 已构建。普通负载perf03已完成且无一致4×净收益；展开长文deep01另行独立完成，实测4×有有限收益。两种正式结果均保留，不把本诊断的降低幅度外推为正式效果。

## 完整质量门禁：第二轮结束，完整 test 的退出失败保留

### quality-gates-final-02 当前已完成的命令

本轮保留原完整 pnpm 命令，仅本机 `VITEST_MAX_WORKERS=1`；`quality-gates-final-02/commands.json` 绑定 464 个本轮检查源文件，结束时 sourceUnchanged=true。PID 27656 exit 1，950.62s，03:41:04 UTC 完成：`pnpm test` 失败，完整 `pnpm typecheck` 与 `pnpm test:coverage` 分别 exit 0，不将 wrapper 改称 PASS。

| 命令 / 阶段 | 已确认状态 |
| --- | --- |
| `pnpm test` | exit **−1073740791**；03:25:17–03:32:52 UTC。真实测试断言均通过后，Service OpenAPI lint 输出 valid / 3 warnings，随后触发 `UV_HANDLE_CLOSING` 原生断言并异常退出（子进程 status 3221226505）；原完整命令仍 FAIL。 |
| 该命令已完成的测试 | root Node 25；Domain 283/15 files；calendar 37/3；Client 11/2；Service 286/18；Workbench **1002/111**；governance 319 pass / 1 skip（Windows symlink 权限）；contract55；time12；Domain purity46 files；timezone / production smoke 均通过。 |
| 原 `&&` 链尾部 | `openapi:check` 与 project guidance 在原命令内 **NOT_RUN**。按 `docs/agents/verification.md` 另行运行 lint/check/guidance，并保留本次完整命令 FAIL；后续分项复验独立记录。 |
| `pnpm typecheck` | **exit 0**；03:32:52–03:33:14 UTC；完整命令通过，证据为 `quality-gates-final-02/typecheck.log`。 |
| `pnpm test:coverage` | **exit 0**；03:33:14–03:41:04 UTC。Workbench 111 files / 1002 tests 全 PASS；statement 92.94%、branch 89.79%、function 94.78%、line 94.98%，满足既有门槛。`quality-gates-final-02/coverage.log`。 |
| `quality-gates-continuation-03/` 分项复验 | **五项均 exit 0**，03:42:09 UTC 完成；`commands.json` 分别绑定 lint、check、project-guidance、contracts:check、schema:validate 原命令与独立日志，不覆盖原完整 test 的异常退出。 |

原异常在 `quality-gates-final-02/test.log`，与普通测试 assertion fail 分开。当地 Node 24.18、CI Node22 的差异已经确认，但尚未证明是该退出崩溃的根因；不改依赖、断言或跳过 OpenAPI 检查来绕过它。

### quality-gates-01 原始失败与最小夹具修正

原完整命令保存在 `quality-gates-01/commands.json`，日志为同目录 `test.log`、`typecheck.log`、`coverage.log`、`resources-01.json`。PID 26580 exit 1，690.62s。根 runner 分别继续记录三条命令，各 pnpm 脚本自身的 `&&` 链未变。

| 原完整命令 | 实际结果 | 失败与后续 |
| --- | --- | --- |
| `pnpm test` | exit 1；Workbench 110 files = 107 pass / 3 fail；984 tests = 975 pass / 9 fail；76.98s | 6 项旧 mock 缺新导出、3 项原 5000ms 超时；Workbench 后治理 / timezone / smoke 等步骤未执行。 |
| `pnpm typecheck` | exit 1 | `BirthEditReopen.test.tsx` 九处不受支持的 ByRoleOptions `exact: true`。早期 production tsconfig exit 0 不能代替 test tsconfig。 |
| `pnpm test:coverage` | exit 1；110 files = 109 pass / 1 fail；984 tests = 978 pass / 6 fail；442.81s | 既有 coverage 脚本已 `--maxWorkers=1`；三项普通 test 超时在此通过，六个 mock 错误仍重现。 |

六项确定性错误均为 `MotionProvider.in-flight.test.tsx` 的假 owner mock 缺 `skipActiveOutgoingViewTransition`（栈指向 `PanelNavigation.tsx:219`）：连续第二次 transition、spring 迟到首帧 LoAF true / false、navigation / wheel / segment 与 spring 重叠三项。只补 `vi.fn()`，未改产品来规避。九处 ByRole `exact` 被移除；锁定 @testing-library/dom 10.4.1 的字符串 accessible name 本身使用精确相等，未用 `as any` 或改匹配语义。

三项超时分布在两个文件：`BirthAsyncCompletion.test.tsx:51` 的同 history key replacement；`BirthComparisonSession.test.tsx:172` 的取消保护已完成测评 / 未改资料复用；同文件 `:199` 的编辑后旧分数不复活。定向单 worker、原 5000ms 时限分别 1974 / 720 / 611ms 通过；这是并发对照，不据此断言资源是唯一根因。

`quality-targeted-02-unit.log`、`quality-targeted-02-types.log`、`quality-targeted-02-result.json` 记录 **56 / 56 PASS**（Motion in-flight 36、Session 16、Reopen 3、Async 1）及 test:typecheck exit 0；Vitest 25.99s，PID 2140 exit 0 / 28.01s。锁定 Vitest 4.1.10 的 resolver 明确读取 `VITEST_MAX_WORKERS`，后续原完整命令可以仅用本机 env=1 控制并发，不改 config / scripts / timeout / retry。夹具修复后的完整重跑已进入上述 final02；test 的后续 OpenAPI 进程失败、typecheck 与 coverage 通过分别记录，定向通过不覆盖首轮三条完整命令的 FAIL。

## 附录 A：单测、类型与构建分轮账本

各 log 的同名 `.exit.txt` 保存原退出码；下表不合并不同运行。部分失败 wrapper 尾部有 `vitest not found`，但前文真实断言 / 统计证明 Vitest 已运行，不能改称 NOT_RUN。

| 运行 | 原始结果 | 主要证据 / 解释 |
| --- | --- | --- |
| Birth RED | 16 pass / 6 fail，22 项，exit 1，7.53s | `birth/unit-red.log`；五个取消仍 open、20ms invalid 残留；600ms 控制通过。 |
| Birth GREEN1 | **62 pass / 1 fail，63 项**，exit 1，43.35s | `birth/unit-green-1.log`；重复同值 `fireEvent.change` 没触发 React change，新增对照的输入问题；原 FAIL 保留。 |
| Birth GREEN2 | **3 / 3**，exit 0，6.13s | `birth/unit-green-2.log`；只跑键盘输入修正后的 Reopen，不能拼成一次 63 项全绿。 |
| Navigation RED1 / RED2 | RED1 exit 1：2 真 REPLACE + 3 jsdom focus setup；RED2 17 pass / 5 fail，22 项，11.14s | `navigation/unit-red.log`、`navigation/unit-red-02.log`；修正测试 seam 后才命中真实 focus 症状。 |
| Navigation GREEN | 29 / 29，10.17s | `navigation/unit-green-01.log`。 |
| Touch RED / GREEN | RED 10 pass / 7 fail，17 项，3.64s；GREEN 27 / 27，5.43s | `touch/unit-red-01.log`、`touch/unit-green-01.log`；包括 touch / scroll、慢尾帧采样与零时间戳边界。 |
| Layout RED / GREEN1 | RED 5 pass / 2 fail，7 项，1.98s；GREEN 19 / 19，4.05s | `layout-unit-red.log`、`layout-unit-green-01.log`；跳过后代及避免隐藏区 scroll 写入。 |
| Fractional RED / GREEN | RED 9 pass / 1 fail，10 项，1.97s；GREEN 22 / 22，4.17s | `layout-fractional-red-02.log`、`layout-fractional-green-02.log`；`fractional-layout-diagnostic.json` 保留五个实际 Chromium 尺寸对照。 |
| Resize RED / GREEN | RED 2 fail，9.29s；GREEN 17 / 17，5.97s | `resize/unit-red-01.log`、`resize/unit-green-01.log`。 |
| Native disclosure RED / GREEN | RED 2 pass / 9 fail，11 项，1.96s；GREEN 33 / 33，三文件 6.36s | `native-disclosure-unit-red-01.log`、`native-disclosure-unit-green-01.log`。 |
| Disclosure types01 | **FAIL，3 类型错误**；PID 30900 exit 1，8.48s | `native-disclosure-types-01.log`；Map union / undefined 与两处 callable mock；因此当时后续 build NOT_RUN。 |
| Disclosure types02 / frontend04 | 均 exit 0 | `native-disclosure-types-02.log`、`frontend-native-disclosure-04.log`；只修类型标注；生产 tsc / Vite / CSS 检查通过，原 500kB warning 保留。 |
| Closed prune RED | 16 pass / 2 fail，18 项，4.76s；PID 27908 exit 1 | `closed-prune-red-01.log`；新 7 用例中的关闭后代与嵌套映射检查命中真实缺口。 |
| Closed prune GREEN01 尝试 | **Vitest NOT_RUN**；PID 31892 失败 | artifact patch 的 `git apply --check` 缺 new-file metadata；该尝试没有改产品。仅修 patch metadata 后另跑 GREEN02；`closed-disclosure-prune-draft/patch-metadata-fix-01/` 保存 originals / before-sha256，`result.json` 明确修正后 check exit0、productionNotApplied=true、testsNotRun=true。 |
| Closed prune GREEN02 | 40 / 40，三文件 5.67s；PID 23852 exit 0 | `closed-prune-green-02.log`；native 18、layout 10、visual 12；保留 jsdom pseudo-element warning。 |

以下是原分轮的定向命令，均从仓库根执行；本报告不把定向 suite 数量作为全套测试数量。完整命令和 native runner 参数保存在对应 command / run 记录中。

```text
# Birth RED / GREEN1 / GREEN2（分别执行，不合并结果）
pnpm --filter @yunqi/workbench exec vitest run src/features/yunqi/birth/components/BirthImpactDialog.test.tsx src/features/yunqi/birth/components/BirthEditReopen.test.tsx --maxWorkers=1
pnpm.cmd --filter @yunqi/workbench exec vitest run src/features/yunqi/birth/components/BirthImpactDialog.test.tsx src/features/yunqi/birth/components/BirthEditReopen.test.tsx src/features/yunqi/birth/components/BirthImpactInterruption.test.tsx src/features/yunqi/birth/components/BirthEditSheet.test.tsx src/features/yunqi/birth/components/BirthEntryForm.test.tsx src/features/yunqi/birth/components/BirthComparisonPage.test.tsx --maxWorkers=1
pnpm.cmd --filter @yunqi/workbench exec vitest run src/features/yunqi/birth/components/BirthEditReopen.test.tsx --maxWorkers=1
# Navigation RED1 / RED2 使用第一条；GREEN 使用第二条
pnpm --filter @yunqi/workbench exec vitest run src/app/PanelNavigation.theme-history.test.tsx src/app/PanelNavigation.actions.test.tsx src/app/PanelNavigation.test.tsx --maxWorkers=1
pnpm.cmd --filter @yunqi/workbench exec vitest run src/app/PanelNavigation.theme-history.test.tsx src/app/PanelNavigation.actions.test.tsx src/app/PanelNavigation.test.tsx src/app/PanelBrowserRouter.transition-lifetime.test.tsx --maxWorkers=1
# Touch RED / GREEN
pnpm --filter @yunqi/workbench exec vitest run src/lib/outgoing-view-transition.touch-scroll.test.ts src/providers/ThemeProvider.playback-input.test.tsx --maxWorkers=1
pnpm --filter @yunqi/workbench exec vitest run src/lib/outgoing-view-transition.touch-scroll.test.ts src/lib/outgoing-view-transition.test.ts src/providers/ThemeProvider.playback-input.test.tsx --maxWorkers=1
```

## 附录 B：浏览器失败、oracle 修正与独立通过

新增四文件为 `birth-cancel-reopen.flows.spec.mjs`、`navigation-commit-focus.flows.spec.mjs`、`theme-touch-scroll.flows.spec.mjs`、`outgoing-layout.flows.spec.mjs`；均在 `tests/browser/`。最终发现数量来自实际 `--list`，不是按新增用例推算。

| 原轮次 / 路径 | 真实结果 | 解释与后续边界 |
| --- | --- | --- |
| `browser-new-01/` | exit 1，**24 pass / 2 skip / 1 fail**，0 retries | full cancel 160ms 实际 307.4ms，原 `<280` 拒绝该输入。Frame.click 返回约 140.019ms、执行 click 约 81.315ms，再 wait160 实际 173.695ms；不是已证明的产品漏点。 |
| `birth/browser-new-01-input-diagnosis.md` | 输入调度修正 | 预取坐标，以 capture cancel 时间 + gap deadline 安排可信 mouse，回调复查 `now>=targetAt`；原上下界不变。原 trace 在 `browser-new-01/results/birth-cancel-reopen.flows--9f3e1-ted-theme-click-after-160ms-flows-chromium/trace.zip`。 |
| `browser-layout-birth-02/` | exit 1，**23 pass / 4 fail** | Birth 15/15；layout reduced/off 8 pass，full 三个 PNG + 一个动画前置失败。浏览器“20ms”重开实际 229.6ms，不能冒充准确 20ms；后续原生独立测量覆盖更短窗口。 |
| `browser-layout-fractional-03/` | exit 1，**3 fail / 0 pass** | 几何已恢复，原严格 PNG 仍 FAIL；不能因几何通过更改该轮状态。 |
| `layout-control/runs/baseline-01/` | 冻结 0ea，原 4 用例 **FAIL** | 实际 response.body SHA 通过；确定 live / copy 的原合成差异在 0ea 已有。 |
| `layout-control/runs/disclosure-inventory-01/` | 原动画前置假设无效 | native pseudo 在动，`document.getAnimations()` 却遗漏 UA SLOT；原 hold 不能表示真实暂停。`navigation/disclosure-inventory-extracted.json` 保存诊断。 |
| `layout-control/runs/disclosure-timeline-01/` | 真实 UA 动画控制诊断通过 | 六帧真实部分展开 paint / PNG 固定；`navigation/disclosure-timeline-extracted.json`。后续生产 helper 仍需独立 RED / GREEN。 |
| `browser-layout-paired-04/` | **2 pass / 2 fail** | 两个 deep main 完整 PNG / wheel / reversal 通过；reader 两路径 source scroll 差 1px；details 产品副本从 opacity .35 / height 830.891 变 1 / 1105.78，是真回归并据此修复。 |
| `browser-layout-paired-05/` | **1 pass / 3 fail** | details 通过；Escape 提前停 Lenis，使 wheel 后两路径 source 分别 904/892、858/862、186/167；不是同一起点。 |
| `harness-oracle-fixes-02/` | 仅准备修正 | 去除 Escape，等待自然 Lenis 完成 + 四帧相同位置；无终点 scroll 写入、阈值 / timeout / retry 改动。旧 spec SHA `9b81817e4f89e4ce774093829485bd0886a20d8403acd40d71d443560fd6096e` 保留。 |
| `browser-layout-paired-06/` | **12 / 12 PASS**，56.106s；PID 30828 exit 0 / 58.26s | `browser-layout-paired-06-command.json` 的 source / asset guard 均无变化，worker1 / retries0；该轮 canonical SHA `85a2d6f4d2fbc64c85ce3638777648e7272aabf10de5c7bb72abafb7bcb107a2`，不能错误绑定到后来的 195f native 准备版本。 |

### browser-full-final-01：完整矩阵 FAIL 与四项原始失败

完整913项矩阵已结束 **FAIL：851 pass / 58 skip / 4 fail，flaky=0**。PID28628 exit1 / 2825.95s；`results.json`的Playwright duration为2812.954s（46.9m）。`browser-full-final-01-command.json`记录原命令`pnpm test:browser`、仓库默认2 workers、retries=0，开始于2026-12-02T03:53:22.4893909Z、结束于04:40:27.3598289Z；359个source hashes、4个assets均unchanged=true。四项原始失败分别如下，不用单测、原生或后续窄范围复验覆盖本轮状态。

其中，`motion.flows.spec.mjs:294` 的 M1-e 20× CPU 场景，第一轮 `getByRole('link', { name: '先天对照', exact: true }).click()` 超过原 `actionTimeout=10000ms`。error-context显示目标已定位、可见/enabled/stable并完成scrollIntoView，停在 performing click action；后续降档断言尚未执行。

| trace事件 | 时间戳（ms） / 已确认边界 |
| --- | --- |
| click开始 | 494455.204 |
| performing click | 496285.364 |
| click timeout | 504820.330；原10s动作时限失败保留。 |
| finally恢复1× CPU | 507824.974 → 525524.502，约17.70s。 |
| 首个birth页面快照 | 525497.804，在timeout之后；该快照不能证明动作在时限内完成。 |

`20x-cpu-tab-observations=[]`，主采样附件未生成。该轮Chromium为156.0.8078.4，pageErrors / consoleMessages / externalRequests均为空；这些空记录不替代尚未运行的采样/降档断言。**根因尚未确认**，当前证据不能直接归为环境，也不能因timeout后的页面已出现而补判通过。

原始证据：`browser-full-final-01/results/motion.flows-M1-e-environm-3ad01-ngrade-environment-related--flows-chromium/error-context.md`、同目录`trace.zip`。矩阵已结束；该项随后在 `browser-failures-isolated-02/` 以原断言、原时限、单 worker、0 retry 独立通过，详见下节。没有放宽 timeout 或增加 retry；原始超时及未执行断言的边界仍保留。

#### replace / Back 的两项原始失败

`birth-confirmation-interruption.flows.spec.mjs:88` 的replace/Back 0ms和80ms用例，均在第125行最后的 `expect(trace.poppedAt - trace.clickedAt).toBeLessThan(280)` 失败：

| 请求delay | clickedAt（ms） | poppedAt（ms） | 实测间隔 | 原结果 |
| --- | ---: | ---: | ---: | --- |
| 0ms | 4723.5 | 5055.199999928474 | 331.70ms | FAIL，要求<280ms。 |
| 80ms | 4526 | 4874.300000071526 | 348.30ms | FAIL，要求<280ms。 |

两项在这条断言之前均已完成并通过：Back返回constitution、替换响应200、男性量表未选且已答进度消失、Forward返回birth并显示`1991-06-01`摘要，以及comparison请求总数为2。点击附件记录trusted=true、effectiveMotion=full、确认窗280×140、按钮高40；pageErrors / consoleMessages / externalRequests均为空。前面的业务通过不改变末尾时间断言的FAIL；原生14/14 PASS继续只适用于其独立Win32/WebView2矩阵。

原测试第97–105行已在真实click listener内排队 `setTimeout(() => history.back(), delay)`；`poppedAt`来自普通window popstate监听，产品capture阶段的recordVisit先执行。当前trace没有timer实际触发时间或最早POP事件时间，因此不能独立区分timer调度、history事件分发和先行监听耗时，**原因仍未知，不直接归为环境或产品问题**。这两项与 M1-e 随后在 `browser-failures-isolated-02/` 以原断言、原时限、单 worker、0 retry 独立通过，详见下节；这不确定首轮超时的根因，也不将原始两项 FAIL 改判。

原始证据目录如下，各自保留`error-context.md`与`trace.zip`：

- `browser-full-final-01/results/birth-confirmation-interru-9f328-ives-browser-Back-after-0ms-flows-chromium/`
- `browser-full-final-01/results/birth-confirmation-interru-a66f2-ves-browser-Back-after-80ms-flows-chromium/`

#### off档导航：首个URL帧的selectedYear为空

第四项原始 FAIL 来自 `flows-off-chromium` 的 `navigation-commit-focus.flows.spec.mjs:91`：`frames.find(...)` 选取首个 path 为 `/yunqi/year/2024` 的帧，`selectedYear` 为空字符串，原 `expect(...).toBe('2024')` 失败。已提取的六帧记录确认：首 URL 帧为 index 1，受控 `selectedYear='2024'` 的首次真实 DOM 帧为 index 2（live 仍 null），ready 的 live='甲辰' 在 index 5；六帧均 oldPictureConnected=false、outgoingCount=0。证据为 `navigation/browser-dom-commit-oracle-01/original-automatic-year-replace-first-paint.json`，说明原选择条件把 URL 变化当成 DOM commit。原 FAIL 仍保留，后续只修测试观察边界并重新验证。

原始目录为 `browser-full-final-01/results/navigation-commit-focus.fl-f2100-e-the-resolved-route-paints-flows-off-chromium/`，保留 `error-context.md` 和 `trace.zip`。后续三档定向已通过；完整单 worker 新轮另行取得 **855 pass / 58 skip / 0 fail**。两轮窄范围通过均不等同于整轮通过，也没有改判首轮 FAIL。

### browser-failures-isolated-02：原断言独立复验 3 / 3 PASS

`browser-failures-isolated-02-command.json` 记录原断言、原时限下的独立命令，1 worker / 0 retry，04:42:54.4291180–04:43:31.6791418 UTC，command 37.250s。PID 31792 exit 0 / 38.02s；`browser-failures-isolated-02/results.json` 为 **3 expected / 0 unexpected / 0 skipped / 0 flaky**，Playwright 36.309s、errors=[]。

```text
pnpm exec playwright test tests/browser/birth-confirmation-interruption.flows.spec.mjs tests/browser/motion.flows.spec.mjs --project=flows-chromium --grep "birth replace confirmation survives browser Back after (0|80)ms|20x CPU tab transitions" --workers=1
```

| 独立用例 | 已读回的原断言结果 / 观察 |
| --- | --- |
| replace / Back 0ms | PASS；clickedAt 3761.7999999523163、poppedAt 3870.600000023842，实测 **108.8000000715ms**，满足原 <280ms。 |
| replace / Back 80ms | PASS；clickedAt 3048.7999999523163、poppedAt 3227.899999976158，实测 **179.1000000238ms**，满足原 <280ms。 |
| M1-e 20× CPU | PASS，case 26.407s；先天对照与当下运气两次 tab 均记录 reduced / frame-in-flight。独立附件含 65 个 rAF 间隔，mean **264.09ms**、max **4566.5ms**、38 个 >50ms；仅适用于这次极端 20× 观察，不与正式 4× 性能数据混池。 |

两项 Back 均 full / trusted=true、确认窗 280×140、按钮高 40。三项 Chromium 均 156.0.8078.4，pageErrors / consoleMessages / externalRequests=[]；`environment.json` 的 cleanupPassed=true、cleanupErrors=[]。命令绑定的 359 个 source hashes 与 full01 完全一致，结束时 sourceUnchanged=true；4 assets 亦无变化。本轮证明相同源与资源在上述独立安排下满足原断言，**不能据此证明首轮四项 FAIL 均为环境问题或把首轮完整矩阵改为 PASS**。第四项导航不在本命令内；其后续观察边界修正与三档验证在下节单列，不能拼成本轮四项通过或首轮完整矩阵通过。

### browser-navigation-dom-03：只修观察边界，三档 3 / 3 PASS

Root 对 `navigation-commit-focus.flows.spec.mjs` 的 test-only 更改，以真实 selectedYear marker 选择首次已提交 DOM 帧，并独立断言其 path；旧 host、outgoingCount、ready 等严格断言不变。产品 candidate-04 未改。原源与修正源，以及 before / after JSON 均保存在 `navigation/browser-dom-marker-root-01/`：

| 绑定 | SHA-256 / 结果 |
| --- | --- |
| before.mjs / before.json | `e483e820cc345fb0aeb45592b4d6e607a13ddb3e5a6621d4f8e62add63a6fe58` |
| after.mjs / after.json | `dd3921ac6b18ca1cd23273d4c76b0c3876202ea2e640a66f327286556687a84d`；node --check 与 git diff --check 均 exit 0。 |

`browser-navigation-dom-03-command.json` 记录三档定向原命令（automatic year replace；1 worker / 0 retry），04:51:35.4440740–04:51:43.4804513 UTC。PID 24188 exit 0 / 8.70s；`browser-navigation-dom-03/results.json` 为 **3 expected / 0 unexpected / 0 skipped / 0 flaky**，Playwright 7.158s、errors=[]；359 sources / 4 assets 在本轮内 unchanged=true，`environment.json` 的 cleanupPassed=true、cleanupErrors=[]。

新的完整轮 `browser-full-single-final-04` 使用 `pnpm exec playwright test --workers=1`，913 项无 filter，保持 candidate-04 已构建产物身份；现已完整结束 **PASS：855 pass / 58 skip / 0 fail / 0 flaky**。本节与上一节分别记录测试观察边界修正后验证、原断言独立复验，不能把两轮合并成首轮完整矩阵 PASS。

## 附录 C：原生与驱动失败账本

表内目录均保留 `native-results.json`、launch / cleanup 及原日志；“观察边界错误”或“准备错误”不将原 FAIL 改写成 PASS。

| 原轮次 / 路径 | 原结果及诊断 |
| --- | --- |
| `runs/birth-baseline-red-01/` | 2 FAIL；cancel 105.5ms 的第二 click 命中 DIALOG；重开 16.5ms 的 05 仍 invalid；cleanup 0。 |
| `runs/birth-candidate-02/` | **14 FAIL / 0 PASS**，第 15 项未到。前 13 项把 capture microtask 当作 React 之后，实际闭合/主题输入已有正确记录；第 14 项未滚到 submit，严格 HWND hit-test 中止。原脚本 SHA `93e5c2ddc38579770a7348992925757751deb88534205761c9078445b999f3f3` 与 `birth/native-candidate-02-harness-diagnosis.md` 保留。 |
| `runs/birth-baseline-red-02/` | 修正观察后仍 2 FAIL：105.8ms DIALOG、17.5ms 重开 invalid05；证明 oracle 修正未消除原 bug。 |
| `runs/birth-candidate-02-harness-02/` | 15/15 PASS；九次 full 105.8–166.4ms、控制385.4/reduced101.7/off102.2、键盘25.4、重开20.9/601.8ms；真实新日期提交和单次请求通过。 |
| `runs/navigation-baseline-red-01/` | 4 场景整体 FAIL；三 bug 场景 RED，off year 控制通过；真实 Rust 年份为 2026，未混用浏览器固定 2024。 |
| `runs/navigation-candidate-02/` | 0 cases；可选 provenance 路径 undefined 初始化错误。 |
| `runs/navigation-candidate-02-rebound/` | 4 场景整体 FAIL，两项 full scroll 在折叠未完时记 768、返回719；实际 focus identity 正确。 |
| `runs/navigation-baseline-stable-tab-02/` / `runs/navigation-candidate-stable-tab-02/` | baseline 三 bug 场景 / 5 assertions FAIL；candidate focus / relabel / scroll 通过，但 off year 的首 URL 帧 selected 一项 FAIL。 |
| `runs/navigation-baseline-ready-03/` / `runs/navigation-candidate-ready-03/` | baseline 三 bug 场景 / 6 assertions FAIL；candidate-02 4/4 PASS。baseline cleanup0，host自然退出、归属 WebView21616被runner终止；candidate整树自然退出。 |
| `runs/navigation-final-candidate-03/` | **2 assertions FAIL**：URL 年页560.5ms但尚无年页DOM；year请求570.1ms、ready596.8ms已无旧host。原 URL oracle FAIL 保留。 |
| `runs/navigation-baseline-dom-04/` / `runs/navigation-final-candidate-03-dom-04/` | 同一 DOM oracle 下 baseline 7 assertions RED，candidate 4/4 PASS；PID25312 exit0/27.60s；两边 cleanup0、无剩余。 |
| `runs/touch-baseline-red-01/` | FAIL；live已滚189px，旧host仍19帧；这是host生命周期证据，不夸称每帧像素遮挡。 |
| `runs/touch-candidate-02/` | 0 cases；错误可选 provenance schema 的 undefined.toLowerCase 初始化失败。 |
| `runs/touch-candidate-02-bound/` | 12/12 PASS：8 scroll + 2 reverse + 2 sampling；staleFrames0、deviation0。 |
| `runs/confirmation-regression-candidate-02/` | 既有14/14 PASS；重用 `.artifacts/pr34-motion-fixes-fed8/native-confirmation.mjs`，实际Win32确认及声明的history back，真实Rust响应未改。 |
| `runs/layout-candidate03-native-01/` | **8 PASS / 1 FAIL**；PID15644 exit1/49.41s；跨路径首live PNG五个孤立1LSB像素。 |
| `runs/layout-fallback-self-control-01/` | **FAIL**；PID16832 exit1/14.71s；首source/copy marker处于不同800ms进度；同一held-copy/live重复、after-wheel/reversal均零差。未重现native01原五个背景像素，不把marker认定为那五点的全部根因。 |
| `harness-oracle-fixes-03/` → `runs/layout-candidate03-native-02/` | 仅修post-scroll真实动画等待与精确paint前置；后轮9/9 PASS；原两轮FAIL均保留。 |
| `runs/birth-final-candidate-04/` | **13 PASS / 2 FAIL**，PID3488 exit1/86.08s；DOM155.9ms、597.7ms未达原下界，不能将未执行的后续业务断言补判PASS。完整诊断在正文。 |
| `runs/birth-final-candidate-04-dom-ack-02/` | DOM回执调度后全15 PASS，PID27288 exit0/83.35s；原harness SHA `6fa3b99d229848c28b01b325525c97c7579a77ab69666c1a425189225fa837dc`，修正版 `1e55e26c33f9e331ef89f4c2d7cf0dcf3b88e7c6ff7db8a3dbdf638f6996e1a5`。 |
| `runs/touch-final-candidate-04/` | **测试矩阵 NOT_RUN，0 cases**；首次调用误将candidate provenance传入baseline-only schema，nativeExecutableSHA256 undefined；原初始化FAIL保留。 |
| `runs/touch-final-candidate-04-build-02/` | 正确省略legacy provenance，仍验证build / runtime assets；12/12 PASS，没有取消身份核验。 |

## 附录 D：早期性能、协议与环境记录

| 记录 | 原状态与解释 |
| --- | --- |
| `runs/layout-baseline-01/` | 早期布局诊断，不作为正式独立产品配对。 |
| `runs/layout-candidate-diagnostic-01/` | test1 / cleanup0，**0有效样本**；addInitScript 时 observe(null documentElement)；partialRecorder仅1click无playing，不能算有效样本或产品FAIL。 |
| `runs/layout-candidate-diagnostic-02/` | candidate-01，18有效样本，test0 / cleanup0；非配对且4×波动大；host自然退出，归属WebView28104由runner终止，无剩余。 |
| `runs/layout-baseline-diagnostic-02/` | exit1，16样本；4×末段未达原播放帧数`>5`断言；不能与候选18样本拼成完整配对。 |
| `perf/ablation/runs/probe-baseline-01/summary.md` | 同0ea的heavy / thin探针对照，2新进程对 / 4 profiles / 72嵌套观察，全部PASS，P95中位数16.8–17.1ms。没有重现历史200–395ms慢帧，不能断言探针是根因或存在产品收益。 |
| `perf/transition-thin-ab-01-preflight-failure.json` | **NOT_RUN，baseline/candidate原生进程均0**；PID31468 exit1/7.89s。默认baseline路径解析越过D盘根，Resolve-Path在manifest/native trial前失败；后轮改用显式baseline参数和新label。 |
| `perf/runs/transition-thin-ab-02/` | 12 timing profiles通过，但baseline input的8 click-phase断言导致整体FAIL；13个freeze/cleanup和最终freeze独立通过，详见正文。 |
| 远端断线 | pending调用等终态再核对落盘，不重复未完成side effect；没有应用断言或性能样本，归为环境中断，不算产品FAIL。 |

## 最终接力复核（提交前快照）

两个独立正式性能 workload、最终45项原生功能与9项原生布局均已按实际构建收取。接力会话没有改动已验收产品源码，重新核对了最后完整浏览器轮、构建绑定及原生结果，并由两名独立审查者分别核对生产差异 / 测试 oracle 与性能 / 输入 / 门禁原始证据。未确认新的阻塞缺陷。

完整浏览器新轮 `browser-full-single-final-04` 为 **855 PASS / 58 SKIP / 0 FAIL / 0 flaky**，总计913项，单 worker、0 retry、无 filter；命令 exit 0。命令记录时间为北京时间 2026-12-02 12:53:05 至 13:59:32，Playwright duration 3,980.028 秒。`environment.json` 的 cleanupPassed=true、cleanupErrors=[]。首轮 851/58/4 的 FAIL、后续三项独立复验与 DOM 观察边界修正均保留原状，不能倒推首轮全绿。

接力复核时，candidate-04 的326个源文件哈希、最后完整浏览器的359个源文件哈希、最终 gates 的464个源文件哈希全部与当前工作树一致。candidate-04 build SHA-256 为 `c42ac5307151ec2872f89f5cf705fa60722be6f1094074912a84545c28bc6ab6`；最后完整浏览器命令账本 SHA-256 为 `179b55da0952eab6de8efc7b2ec8c6b8a2098323ae0256d59dd8908d9d3c1c90`。后续仅收口本文与接力证据，不用 HEAD 单独冒充已验收产物。

Workbench 单测为111 files / **1002 tests PASS**；完整 typecheck 和 coverage 均 exit 0。Workbench 覆盖率：statement 92.94%、branch 89.79%、function 94.78%、line 94.98%。完整 test 的 Windows Redocly `UV_HANDLE_CLOSING` 非零退出保留，之后五项独立检查通过；continuation 账本未单独保存 source snapshot，不补造当时 freeze。推送后的远端门禁须绑定实际最新 head 再查询。

性能结论保持不变：展开长文4×启动配对中位差 −4.80ms，首 rAF −6.75ms；普通页进入4×分别 +3.70ms、+4.35ms，均5/6对更慢。因此这是一项有明确场景边界的小幅优化，不是所有页面的普遍加速。候选连续链在4×下仍有233.1–250.0ms的最大相邻 rAF 间隔，不能据P95声称稳定60fps；自动降档均在观测动画参与者结束后生效。

候选的8/8组Win32原生连续点击在第二pointerdown时均为trusted / playing / host存在，最终进入正确页。请求间隔0/12/40/160ms不等于实际事件间隔：1×实测14.1/14.4/41.8/162.2ms，4×实测92.9/91.2/85.6/162.7ms；不声称已覆盖4×实际0或12ms输入。触摸验收仍为CDP模拟，未使用实体触摸屏。

本快照随修复提交；推送完成后再对PR最新提交执行全分支的标准与需求双轴独立审查，并查询该head的CI。最终提交SHA、远端状态与审查结论在交付回复中固定，本文不预先宣称尚未发生的远端结果。
