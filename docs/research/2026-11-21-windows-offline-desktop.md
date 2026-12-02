# 运气通一期 Windows 离线桌面部署评估

2026-11-21，北京时间。仓库基线为 `fa634d01c6ddc7795b96a7a8daf4fcaf0c63535c`。目标是每间中医科诊室独立安装、断网使用，在既有工作站旁显示运气通。桌面安装、真实 Windows 窗口交互和临床使用均待验证。

## 一期选型

**建议采用 Tauri 2 + Rust 窗口宿主，保留 React + Vite 工作台，将现有 TypeScript 计算服务及其 Node 运行时一同交付。** 医生从一个快捷方式启动。Rust 管理窗口、Windows 停靠和计算子进程的生命周期。Fastify、既有领域包和历法适配器继续生成业务结果。Vite 在构建机生成静态文件，诊室机无需安装开发环境。Svelte 与 React 同属界面层，Vite 可以为两者构建。当前项目已经完成的交互和测试使复用 React 的收益更大。[工作台约定](../agents/workbench.md) · [Tauri 的 Vite 接入](https://v2.tauri.app/start/frontend/vite/) · [Vite 官方说明](https://vite.dev/guide/) · [Tauri 的 Node 子进程方案](https://v2.tauri.app/learn/sidecar-nodejs/)

| 选择 | 对本项目的影响 | 适用条件 |
| --- | --- | --- |
| Tauri 2 + React/Vite + 自带本地服务 | 复用界面、API 和规则。新增工作集中在 Windows 窗口、服务打包、进程通信和离线安装。 | 一期首选。院方能离线部署和维护 WebView2，并允许程序启动随包的子进程。[Tauri 子进程分发](https://v2.tauri.app/develop/sidecar/) |
| Electron + React/Vite + 既有服务 | Electron 自带 Chromium 与 Node，可在主进程或 utility process 中承载服务，省去单独交付 WebView2 和 Node 运行时的步骤。仍需实现 Win32 停靠，随应用更新 Chromium 与 Node。 | 若院方不能部署 WebView2，或团队更熟悉 Electron 且愿意维护其运行时，可改选。安装体积、冷启动和整组进程内存均以院方样机实测为准。[Electron 进程模型](https://www.electronjs.org/docs/latest/tutorial/process-model) |
| Tauri 2 + Svelte/Vite，或进一步将计算移植 Rust | 前者需重做路由、查询、答卷生命周期、焦点与动效并重验。后者还需验证历法、两级时间边界、教学版本、契约错误语义和全量对照，同时涉及现有 TypeScript Domain 所有权。 | 适合有独立换栈目标、或测出只有换栈才能解决的瓶颈时立项。诊室离线本身不要求这两项迁移。[工作台约定](../agents/workbench.md) · [规则与时间](../agents/rules-and-time.md) |

本次重建 Contracts、Client 与 Workbench 后，Vite 生产目录共 19,184,621 字节（18.30 MiB），其中两份本地 WOFF2 共 18,695,156 字节，占 97.4%。JS 产物约 394.12 kB（gzip 120.65 kB）。继续保留完整本地字库时，仅靠更换前端框架能缩减的静态资源有限。这组数据只统计 Web 产物，安装包、进程内存与启动速度需独立测量。[工作台与字体要求](../agents/workbench.md)

## 复用到哪一层

- **界面**已有“当下运气 / 先天对照 / 体质量表”以及年度和指定时点下钻，字体、图标随包。出生输入、答卷和结果保留在会话内。设计已定义 400px 宽的展开态与胶囊态，当前用浏览器模拟宿主。[设计与窗口约定](../design/README.md) · [工作台约定](../agents/workbench.md)
- **计算**通过 Service 的时间归一化、版本化 Domain 与本地 `tyme4ts` 适配器完成。桌面宿主无需请求在线历法。系统时钟仅提供 epoch，继续由原服务生成固定 UTC+08 的 `YunQiCalendarTime`，界面使用返回的 `localTime`。对“当下”结果，断网机器的系统时钟准确性也要核实。[服务入口](../../packages/yunqi-service/src/server.ts) · [历法适配器](../../packages/calendar-adapters/tyme4ts/src/provider.ts) · [规则与时间](../agents/rules-and-time.md)
- **交付缺口**在运行时。当前 `vite.config.ts` 只在开发服务器上代理两个 API 前缀，Vite 构建出的页面仍会向 API 发请求。单独将 `dist` 塞进 Tauri，只能启动界面。建议从 `AppProviders` 注入桌面 client 和 QueryClient，界面继续使用 `@yunqi/client` 与 `@yunqi/contracts` 的公共接口。[开发代理](../../apps/yunqi-workbench/vite.config.ts) · [启动说明](../../README.md) · [Provider 注入点](../../apps/yunqi-workbench/src/providers/AppProviders.tsx) · [客户端传输及错误模型](../../packages/yunqi-client/src/yunqi-api.ts)

## 桌面进程怎样通信

**建议先验证免监听端口的路径。** WebView2 加载随包的 React 页面。移动到桌面入口的传输适配器调用限定的 Tauri 命令，Rust 经子进程的标准输入输出发送结构化请求。本机 Node 子进程启动一次，复用 Service 公开的 `buildApp`、原 TypeBox 校验、路由和序列化，可验证使用 Fastify 的 `inject` 把请求送入路由，按原状态码和正文返回。这样院内程序之间通过进程通信完成查询，网卡状态与端口占用都不参与计算。[Service 公共入口](../../packages/yunqi-service/src/index.ts) · [Service 装配](../../packages/yunqi-service/src/app.ts) · [Fastify injection 的官方用途与行为](https://fastify.dev/docs/latest/Guides/Testing/) · [Tauri capabilities](https://v2.tauri.app/security/capabilities/)

上述免端口接法是待验证的桌面设计。Fastify 将 `inject` 作为模拟 HTTP 请求的能力介绍，真实套接字上的限流、断连和超时行为不能沿用其测试结论。工程样机应通过实际打包的子进程重放契约中的 8 个业务端点，保留 `YunQiApiError` 的状态与响应体，并验证并发响应匹配、消息大小限制、超时、进程意外退出和宿主退出后的回收。Rust 只接受白名单中的业务操作与窗口动作。标准输出专供协议，诊断与协议分开，日志省略出生输入和答案。打包时核对 Node、生产依赖及 Swagger UI 静态文件能否在干净机器上装载。[1.3.0 冻结契约](../contracts/YQ-API-CONTRACT-1.3.0.md) · [服务注册的资源与插件](../../packages/yunqi-service/src/plugins/openapi.ts) · [Tauri 子进程机制](https://v2.tauri.app/develop/sidecar/)

**若院方允许本机回环，另一条低改动路径是由同一本地服务提供页面与 API。** 宿主启动服务并取得系统实际分配的端口，WebView2 从该实例打开工作台。保留现有相对路径 `fetch`，只监听 `127.0.0.1`，提供静态文件与 BrowserRouter 的页面回退，并限制来源与请求只来自本次应用会话。动态端口本身不能识别调用者。若使用 Tauri 自带的页面来源再直连另一端口，将产生跨源请求，当前 Service 没有默认 CORS，届时需按实际来源设计预检与原生权限范围。避免同时维护两套桌面传输。[生产部署与同源要求](../../README.md) · [监听配置](../../packages/yunqi-service/src/server-config.ts) · [路由入口](../../apps/yunqi-workbench/src/main.tsx) · [Tauri capabilities](https://v2.tauri.app/security/capabilities/)

**断网时可能先被客户端暂停。** 现有 QueryProvider 沿用 TanStack Query 的默认 `online` 网络策略。本次在已安装的 5.101.2 上以 `onlineManager.setOnline(false)` 做库级模拟，默认设置下查询和提交的处理函数均执行 0 次，查询与提交都进入暂停状态。对桌面 QueryClient 的 `queries` 和 `mutations` 分别设定 `networkMode: 'always'` 后，两类函数各执行 1 次。建议将此设置限于本地桌面传输，并在断网冷启动、运行中拔线两种条件下重测当下查询和量表提交。进程不可用时应及时报告错误。[工作台 QueryProvider](../../apps/yunqi-workbench/src/providers/QueryProvider.tsx) · [TanStack 网络模式](https://tanstack.com/query/latest/docs/framework/react/guides/network-mode)

## Windows 宿主与离线安装

**默认停靠需要实现 Win32 AppBar。** 展开时向 Shell 登记并协商右侧 400 逻辑像素的工作区，让最大化工作站让出空间，设置中的悬浮覆盖单独处理。收起时释放占位，以 424×88 的透明无边框窗口容纳 400×64 胶囊。窗口按显示器记忆位置，退出时撤销占位。现有 `PanelShell` 提供两个同步 `void` 钩子，当前 App 未接入。桌面实现要在 Rust 完成调整后确认，再让前端进入对应动效状态。首轮带上 125%/150% 缩放、多屏拔插、任务栏变动、工作站最小宽度和焦点恢复。[已确认的窗口规范](../design/README.md) · [PanelShell](../../apps/yunqi-workbench/src/components/layout/PanelShell.tsx) · [微软 AppBar 生命周期](https://learn.microsoft.com/en-us/windows/win32/shell/application-desktop-toolbars)

**诊室屏幕的有效高度可能先达到限制。** 工作台面板最小高度为 640 CSS 像素。以 1366×768 的物理屏幕、Windows 125% 缩放、WebView 100% 为例，全屏高度约 614 逻辑像素，扣除任务栏后更少。应实测底部操作按钮是否可达，并检查右侧预留 400 后最大化的诊室工作站还能否使用。如果窗口低于设计最小高度，先验证短屏布局或调整目标镜像与部署范围。[面板样式](../../apps/yunqi-workbench/src/styles/panel-shell.css) · [尺寸令牌](../../apps/yunqi-workbench/src/styles/tokens.css)

**建议向信息科交付带 WebView2 完整离线安装器的签名安装包。** 依据院内分发习惯选择 MSI 或 NSIS EXE，Tauri 配置 `webviewInstallMode.type = offlineInstaller`。默认 `downloadBootstrapper` 与 `embedBootstrapper` 都需要联网。即使一台 Win11 已有 WebView2，也要检查最低可用版本并覆盖干净或受管 Win10 镜像。完全隔离时要随院内介质维护 Evergreen 安全更新。若必须锁死浏览器内核版本，改用 `fixedRuntime` 并由项目随补丁换包。在每份构建清单记录宿主、WebView2、Node、业务契约、核心和教学规则版本以及 SHA-256，保留上一版签名安装包并验证离线回退。[Tauri Windows 安装选项](https://v2.tauri.app/distribute/windows-installer/) · [微软 WebView2 离线分发](https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/distribution) · [Windows 签名](https://v2.tauri.app/distribute/sign/windows/)

**样机按真实镜像选。** 先向信息科取得最低配置 Win10 和一台主流 Win11 的具体版本、CPU 架构、分辨率/缩放、运行账户、允许的签名和子进程策略。普通 Win10 Home/Pro 22H2 常规支持已于 2025-10-14 结束，LTSC 或已加入 ESU 的机器按各自维护安排判断。按实际机器挑选运行时与安装包架构，在断网且无 Node、pnpm、Rust 的标准账户环境测试医生的启动动作。[微软 Win10 生命周期](https://learn.microsoft.com/en-us/lifecycle/products/windows-10-home-and-pro) · [Enterprise LTSC 2021](https://learn.microsoft.com/en-us/lifecycle/products/windows-10-enterprise-ltsc-2021) · [商业 ESU](https://learn.microsoft.com/en-us/windows/whats-new/extended-security-updates)

## 建议的首轮验证

| 先做什么 | 通过条件 |
| --- | --- |
| 做一个工程样机 | 干净断网镜像可离线安装，一次点击能看到当下结果并提交指定时点。实际记录安装包大小、点击至首条结果耗时和宿主、WebView2、Node 合计内存。 |
| 对照业务与会话 | 用相同输入和同一时钟，对照桌面与现有 API 的成功及错误响应。覆盖大寒前/当刻/后、六步边界、时刻不详的出生对照、量表计分。切换系统显示时区后 `localTime` 一致。用合成答卷测试切换、收起、结束并销毁，以及重启后无旧数据。日志、浏览器存储、请求 URL 均查不到出生信息或答卷。[核心规则表](../../rules/PHASE1_IMPLEMENTATION_RULES_V1_1.md) · [当前契约](../contracts/YQ-API-CONTRACT-1.3.0.md) · [会话保留实现](../../apps/yunqi-workbench/src/app/RetainedSession.tsx) |
| 核验原生行为与运维 | 真实 Win10/11 上覆盖默认停靠与悬浮、展开与收起、双击重复启动、休眠唤醒、子进程故障、退出、升级和回退。检查后台没有遗留进程或桌面占位，观察应用和运行时实际对外连接与院内策略。 |
| 决定是否进入诊室试点 | 先请医生用合成案例验证学习、计算与只读展示。真实工作流按项目的正式专家冻结与临床验收流程单独推进。出生信息、体感答卷继续仅用作本次会话，输出边界限于理论与教学。[医疗与阶段范围](../agents/clinical-scope.md) · [临床验证状态](../clinical-validation/phase3-e/README.md) |

本次在上述提交完成 `pnpm build:contract-source`。随后运行 `pnpm --filter @yunqi/service exec vitest run tests/stage-facts-contract.test.ts tests/learning-constitution.test.ts --maxWorkers=1`，2 个测试文件共 96 项通过，覆盖 Node 内的阶段事实契约、学习和量表服务。另完成上述 TanStack 库级断网模拟。Windows 安装包、桌面 IPC、AppBar 占位、断网 WebView2、诊室实机性能和专家/临床验收均未执行。
