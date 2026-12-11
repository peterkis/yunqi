# Workbench约束

修改 `apps/yunqi-workbench` 的源码、运行时依赖、路由或展示前读取本页；
时间和医疗约束分别见[规则与时间](rules-and-time.md)、[医疗与阶段范围](clinical-scope.md)。

## 依赖和导入

运行时白名单仅有 `@tanstack/react-query`、`@yunqi/client`、`@yunqi/contracts`、
`react`、`react-dom`、`react-router-dom`、`lenis` 和 `lucide-react`。Lucide 图标按需导入并随应用本地打包。Router 精确锁定 7.18.1，Lenis 精确锁定 1.3.27，仅用于工作台滚轮动效。
白名单同时覆盖dependencies、optionalDependencies、peerDependencies；devDependencies只放开发/测试工具，
不得通过把运行时包列入devDependencies绕过源码检查。

所有静态import、动态import和require均受约束。禁止Service、Domain、calendar adapter、
内部生成OpenAPI、Axios或其他未批准router；DTO从Contracts公共入口导入。
相对路径解析后须仍在Workbench内；禁止../、Windows ..\逃逸、绝对本地路径和file:导入。
Contracts/Client公共包入口是允许边界，不允许改为内部文件路径。

## 职责所有权

| 层 | 职责 |
| --- | --- |
| AppProviders | 组合Error Boundary、Theme、Query、YunQi Client Provider |
| QueryProvider | 拥有QueryClient |
| YunQiClientProvider | 创建/注入YunQiClient和transport |
| feature query/hook | 使用注入client与Client query options获取数据 |
| AppRoutes/Router/PanelShell | URL匹配、页面、分段/下钻导航、重定向、历史恢复 |
| presentation mapper | 纯DTO转换；不依赖React Router、TanStack Query或Client |
| component/Page | 接收状态和展示模型，呈现与局部交互；冻结DTO在presentation mapper转换 |

Router、Page、Navigation不直接调用client，数据获取继续通过feature query/hook。
component职责按路径判定：`src/components/**`、`src/app/**`、
`src/features/**/components/**`、`src/features/**/pages/**`，不因扩展名改变。
component禁止runtime import/re-export Client，禁止fetch/Axios/client调用、拼接业务API路径和执行领域计算。
optional chaining、方法引用、bracket access、解构也不能取得client方法能力。
纯type-only client import/re-export不产生运行时能力；混合type/runtime re-export仍按runtime拒绝。

## Web 平台兼容策略

Windows 桌面最低 WebView2 147（147.0.0.0），完整离线包的载荷版本可高于下限；
0.2.4 随包提供 158.0.4370.45。依据 [Microsoft Edge 147 平台发行说明](https://learn.microsoft.com/en-us/microsoft-edge/web-platform/release-notes/147)，
桌面可评估 border-shape、元素级 View Transitions 等 147 正式发布的能力。它们目前不是既有刘海几何或导航的必要依赖。
新增特性先核对 WebView2 147 支持及浏览器工作台的兼容需求，保留能力检测和降级路径；
不因桌面下限提高而移除浏览器工作台回退，也不以 CSS 取代 HWND 裁剪和跨应用鼠标穿透。
参阅 [Modern Web Guidance](https://github.com/GoogleChrome/modern-web-guidance)，仅在有收益时局部采用现代能力。
平台下限改变时同步安装器、发布说明和院内更新清单；真实 WebView2 147 仍需验收。

## 界面设计

当前界面视觉与交互唯一依据为[设计规范与原型](../design/README.md)：
固定宽400px的门诊侧栏面板，分段导航“当下运气 / 先天对照 / 体质量表”。原文阅读使用下钻页，量表结果仍在体质量表分段内。标题栏收起后在当前显示器顶部中央显示纯黑刘海。
窗口的静默、速览几何及恢复行为见[独立侧栏窗口](../design/README.md#独立侧栏窗口)。浏览器验收轮廓、主题与交互，Windows 验收物理顶边与点击穿透。
重构前页面的布局、样式、组件形态和浏览器截图均为demo，不再作为设计参考或验收基线；新增或修改界面不得沿用demo样式。

- 常规面板与小程序使用[通用设计令牌](../design/design-system/tokens.json)的浅深双主题。桌面贴顶刘海使用[独立视觉规范](../design/notch/README.md)与[刘海令牌](../design/notch/tokens.json)。两个作用域各自维护颜色、字体和内部尺寸，组件通过 CSS 变量取值。
- 按[工作台离线字体](../design/README.md#工作台离线字体)使用 YunQi 常用黑体/宋体，其他字形按需读取随包的完整思源字库。保留 OFL 许可。仅预载常用黑体，所有字体和图标均从本地加载。
  `pnpm test:workbench-governance` 拒绝index.html与CSS中的远程资源，浏览器验收拒绝离开自有origin的请求。
- 常规工作台遵循[五档字号阶梯](../design/type-scale.md)（40/30/24 首眼、20、15、14、12），每屏不超过五级、首眼只一个。桌面刘海使用其专项字号。
- 动效遵守[本地 M1 约定](../design/design-system/1-layout.md#动效2026-11-19-本地授权-m1)：复用 motion tokens、`useMotionLevel` 三档；默认终态可见，WAAPI 守卫，不等待动画事件。
  宿主同步钩子只定接口；收起先退出再缩窗，展开先放大再入场。量表确认态在三档动效下均停留 140ms。
  当下/先天/量表由 `RetainedSession` 常驻；隐藏时不自动刷新、不重播装饰动画、不抢焦点。
  出生录入表单只在缺少缓存时读取初始日期，并保留提交前的显式校时；后续挂载、聚焦、重连和分钟自动刷新由共享时钟统一负责，收起、隐藏或失焦期间不得由表单另起自动查询。
- [统一约束](../design/design-system/2-constraints.md)中的视觉、交互、文案、医疗安全和可访问性条目均为硬约束。
- 2026-12-08已授权[主动复制体质测评结果](../plans/2026-12-08-constitution-result-copy.md)：仅写入剪贴板供医生手动粘贴，完整保留兼夹与倾向。HIS患者信息、自动写入病历仍未授权，见[设计目录说明](../design/README.md#超出当前授权的原型元素)。
- `PanelShell` 承载全部视图。只有内容区滚动，标题栏固定。页脚从退场开始逐步释放底部空间，有固定操作的页面由操作区贴底。面板最小高度640px。
- 年度三栏的岁运用“水运太过”式单值，400px下面板各栏值保持单行。
- 出生页在无对照结果时直接呈现页内录入表单，提交后显示对照结果，侧栏抽屉复用同一表单并保留底层快照。「修改」回填已提交资料，切到出生年份模式并全选公历年；「补全生日」保留原录入方式，聚焦首个未填的月或日。结果页的测评入口在 PanelShell 操作区，按关联答卷显示开始、继续或查看结果。
  独立与出生对照发起的量表共用作答操作栏，题目下方左侧为“上一题”，右侧为“结束并销毁”，销毁须在同行确认。末题反馈结束后自动提交完整答卷并进入结果页，失败可重试。
  量表结果页顶部显示工作台分段导航，窗口标题为“体质测评结果”。底部固定操作区左侧为“核对作答”，右侧为“结束并销毁”。逐题更正通过“核对作答”进入。每个视图最多一个主按钮。
  指定时点的“开始分析”继续为所在视图唯一主操作。
- 浏览器矩阵与逐状态字号、布局、焦点、可访问性检查见[浏览器验收说明](../../tests/browser/README.md#ui-refactor-migration)。

## 组件

- `DateField` 是年/月/日数字输入；调用方必须提供 `label`，同时用于可见legend与整体可访问名称；各段有可访问名称。出生录入使用独立的 BirthEntryForm 以保留部分精度。
  满位跳格、空段退格返回、支持粘贴 `YYYY-MM-DD`；对外只输出规范字符串或空值。
  仅校验整数位数和年1900–2100、月1–12、日1–31，不判断月份天数，日期有效性由API校验。
  输入高度使用 `--input-height`；外部清空不完整草稿时由会话重建控件。出生时刻保留统一令牌样式的 `type="time"`。
- `SegmentedControl` 用于性别、出生年份录入方式与月日历法的局部选择，不依赖路由；
  使用按钮、radiogroup/radio、aria-checked和单Tab入口，方向键切换，Home/End选择首尾。
  默认高度为 `--segment-height`，compact为与现有分段一致的30px。路由导航继续使用 `SegmentedNav`。
- 量表选性别进入第一题后收为“男性版/女性版 · 更换”。已有答案时，在进度行下方显示浮动确认胶囊，提示将清空的题数。取消与 Esc 恢复“更换”焦点，点外收起并执行所点操作。打开时暂停原有的自动推进。确认后清空并聚焦性别选择，零作答直接返回选择。

## 当前导航和状态

| 路径 | 导航与返回 | 行为 |
| --- | --- | --- |
| / | replace到/yunqi/current | 默认入口 |
| /yunqi/current | 分段：当下运气 | 当前规则状态 |
| /yunqi/current/classics | 下钻：原文与释义；返回/yunqi/current | 同一教学复合查询，按全年/当下阶段阅读原文、释义与出处 |
| /yunqi/birth | 分段：先天对照 | 年龄／年份可查看年度对照，月日可选公历／农历，仅交界日可补录时刻；仅会话内存 |
| /yunqi/birth/classics | 下钻：原文与释义；返回/yunqi/birth | 仅使用本页内存中的出生响应，全年/出生阶段原文；直接打开无资料时不查询 |
| /yunqi/constitution | 分段：体质量表 | 现行标准量表，完整作答后评分，与当前时气并列 |
| /yunqi/year | 下钻：年度详情；返回/yunqi/current | 当下API成功后replace到其运气年；不可用时保留空态，允许手动选年 |
| /yunqi/year/:year | 下钻：年度详情；返回/yunqi/current | URL驱动指定运气年分析 |
| /yunqi/calculate | 下钻：指定时点；返回来源年度页，独立入口返回/yunqi/current | 日期、时刻分段录入。快捷锚点按需读取服务端当下快照，仅点击开始分析或提交表单后查询指定时点 |
| /yunqi/inquiry | 下钻：问诊规划；返回/yunqi/current | 只读规划入口，零业务查询；不放入分段导航 |
| 其他路径 | 下钻：页面未找到；返回/yunqi/current | 不发业务查询 |

导航模型及直接访问时的备用返回目标由 `src/app/routes.ts` 定义；直接打开下钻页也能返回，不依赖浏览器历史。
首次进入分段按任务设置焦点。回访分段恢复本次阅读位置、Tab 显隐状态和操作焦点，正在作答时恢复题目数字键；相同滚动值不能因 Tab 突然显示而遮住先前可见的正文。窗口变高或内容变短后，以实际滚动位置核对两倍 Tab 高度的顶部保护区，区内保持显示；向上滚动和键盘聚焦仍显示 Tab。导航提交复用已测量的导航尺寸，不为恢复位置同步读取 Tab 布局。保存阅读位置时只测量可见地标，折叠项可使用其摘要。先天录入回访按字段恢复焦点。同一年度区域内改年份保留控件焦点。
先天原文的每条历史访问在本次会话内保留自己的摘句、阅读范围和返回入口；浏览器前进/后退不得使用另一条访问的最后选择。清空或实际替换出生资料后，这些阅读选择一并失效，不写 URL、history payload 或浏览器存储。
收起状态只在 `PanelShell` 的页面内存中，展开恢复收起按钮焦点；不写URL或浏览器存储。
刘海两态只接收当前视图已加载的ViewModel：当下/量表使用当前快照，出生使用本次响应的current快照，
年度/指定时点使用所选年度摘要；空闲、无结果或已隐藏的结果不补查、不借用其他路由的缓存。

年份是URL导航状态，阶段选择是页面局部状态；年度入口与子路径共用下钻标题。
当前范围1900–2100，列表、校验和提示使用
[共享年份范围](../../apps/yunqi-workbench/src/lib/yunqi-year-range.ts)。
问诊规划入口可访问不代表问诊业务上线。不得自动新增问诊子路由。
年度页的“更多”文字链接可进入指定时点和问诊规划；问诊规划只读，不放入分段导航。

2026-11-16新增两个独立入口及当前教学复合查询已获用户授权，见[实施计划](../plans/2026-11-16-clinician-feedback.md)。
组件不导入DTO或计分规则；时间、解释和结果经纯presentation投影。出生与答案只保留会话态，
mutation gcTime为0，不写URL/浏览器存储；改输入立即隐藏旧结果，切换性别清空不再适用的答案。
第二轮允许在出生对照内按需组合现有量表，详见[同页测评计划](../plans/2026-11-16-clinician-feedback-continuation.md)。
2026-11-23 起，出生对照成功后，从顶部量表标签或测评主按钮进入同一关联答卷，保留本次 birth response 的 current 快照；多个出生候选共用一份答卷。
有答案时清空或替换先确认受影响的题数。提交相同资料保留关联答卷，实际替换成功后再清理。取消修改保留原答卷，旧异步评分不能恢复到新会话。

## 展示和交互

以下为与视觉无关的展示语义，重构后继续有效。
直接显示API localTime，界面及读屏提示省略默认时区，不从epoch或浏览器时区重建时间。
共享天光优先使用当前路由的有效时钟快照，尚无数据时才回退已有快照；缓存写入先后不决定时钟归属。出生原文页只复用已有参考时钟，不启动查询或轮询。
岁运主要展示“五行运＋太过/不及”，五音作为补充；API事实与解释不可由UI重新计算。
方向“客生主”与传统描述“客生主，相得”是两个展示项，不能互相替代。
年度视图不冒用当前态；指定时点采用中性所选阶段语义。

当下页阶段副标题直接消费1.3.0 DTO的气边界节气、运边界标签和余日；余日为0时只截取end.localTime的HH:mm。
段内硬边进度只格式化API elapsedRatio，不计算时间差，不在非测试源码维护包含两个以上六气边界节气的数组。
主客运标签使用DTO traditionalLabel，说明只拼接host/guest五行及direction；按教学规则1.3，相生与客胜主（顺）用相合色，主胜客（逆）用相违色，同五行两种太少标签均用中性色。
“相违”只是颜色语气，不是风险等级；标签只描述运气结构，不推导吉凶、疾病或治疗结论。
出生对照“所处运”继续使用comparisons中的客运对照，不替换为当步主客运关系。

指定时点编辑后立即隐藏旧结果；出生修改抽屉保留原结果并暂时禁止与其交互。提交中限制重复激活，错误使用固定脱敏提示。
指定时点须通过实际控件核对分段输入、日历或时钟选择、留空秒位、首次无效字段焦点，以及快捷填入和手动编辑的先后顺序。

机械约束已有 `pnpm test:workbench-governance` 和 `pnpm test:time-governance`。
新增语法绕过需扩展原AST/绑定分析与正反变异用例，不另建正则式替代品。
