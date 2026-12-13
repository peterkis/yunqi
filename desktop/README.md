# 运气通 Windows 离线侧栏样机

适用于 Windows 10/11 x64。安装程序使用当前 Windows 用户目录，随包提供 WebView2 完整离线安装器、内嵌 Rust 规则引擎与 React 工作台。院内试用的安装包和 SHA-256 在交付目录内。安装介质应按院内软件管理流程分发。

## 诊室试机

1. 将安装包复制到电脑本地，双击安装。从开始菜单启动“运气通”。
2. 按住“运气通”标题或旁边的空白处，将窗口拖到要使用的位置后松手。程序记住位置，医生站可继续使用整个工作区。拖到靠近工作区顶部的位置松手，鼠标连续离开达到 350 ms 的判定阈值后窗口收成窄边，移到窄边即可展开。拖动标题离开顶部后恢复自由摆放。
3. 点亮图钉后窗口持续置顶，贴顶隐藏暂时关闭。再点一次恢复置顶前的状态：原先自由摆放的窗口继续浮动，原先贴顶的窗口恢复自动隐藏。如果置顶期间拖动标题换了位置，取消置顶后留在新位置；只调整高度或主题仍可恢复原先的停靠。托盘可直接切换“允许贴顶自动隐藏”。点击标题栏收起按钮，侧栏会移到当前显示器物理顶边中央，成为纯黑刘海。将鼠标移到刘海可向下速览，移开收拢，单击展开后的黑色区域即可返回刚才的页面，右下角的「展开 ↗」提示这个操作。
4. 断网后，用合成日期试“当下运气”“指定时点”“先天对照”。如需测试量表，提交一份合成答卷，再选“结束并销毁答卷”。回到先天对照可以清空本次资料。切换页面和收起保留当前会话，退出程序结束会话。检查低分辨率和高缩放下的底部按钮、拖动位置和顶部感应条。
5. 记录 Windows 版本、缩放、安装或使用失败的步骤和画面。提交试用反馈时使用合成资料。

计算由同一 Tauri 进程中的 yunqi-core 及 tyme4rs 提供。工作台通过 Tauri IPC 调用 10 个业务操作，系统时钟为“当下”提供时间。拖动展开窗口底边可调高，或聚焦底边后按上下方向键。高度基准为 680，默认 1020 个逻辑像素；小屏按实际可用空间显示。浮窗的首选高度、显示器和位置、贴顶设置与图钉偏好保存在该用户的应用配置目录。医疗输出维持规则学习与教学展示范围。

## 离线字体

从 0.2.3 起，工作台的黑体和宋体优先使用本地常用字库。两份字体合计 708,960 字节，覆盖 1,119 个常用码点。遇到范围外的字，WebView2 按需读取随包的完整黑体或宋体；离线即可显示原字库支持的生僻字。字体文件及维护要求见[离线字体规范](../docs/design/README.md#工作台离线字体)。安装包校验值与实测结果见[Windows 0.2.3 发布记录](../docs/windows-0.2.3-fonts.md)。

## 贴顶和内存

展开的侧栏在切换到其他应用、且鼠标已离开侧栏后沿用同一套 10 秒低内存等待。鼠标移回或窗口重新激活时恢复普通内存目标。光标位置未知时不因失焦降低内存目标。低内存请求由 WebView2 尽力执行，工作集的下降幅度取决于运行环境。速览或刘海变形期间保持普通内存目标。

桌面首导航直接打开本地 `/yunqi/current`。应用的 JSON 命令和事件通过 Tauri 的 WebView 消息通道传送。命令仍由原有 Rust 处理程序接收，使用原有权限检查、消息完整性校验、请求大小和频率限制。引入二进制命令或升级 Tauri 时须重新核对消息封装及大响应回调，执行 `node --test desktop/desktop-ipc.test.mjs` 并做发布版实测。

侧栏收成贴顶感应条、原生窗口最小化，或刘海进入静默终态并持续 10 秒后，宿主会请求 WebView2 降低工作集。刘海开始速览或返回面板时恢复普通内存目标，继续使用原页面、草稿及其摘要。短时收拢会在下一次展开时取消等待。贴顶感应条模式会暂停当下教学和出生参考日期的分钟轮询，返回后按缓存时间补取。0.2.2 的感应条与最小化实测见 [WebView2 内存对照](../docs/webview-memory-2026-11-27.md)。

托盘的「时辰微关怀」默认开启。可见的静默刘海在固定北京时间每个时辰开始后的第 2–8 分钟内，等待键鼠空闲 3 秒再横向显示一次轻语。关闭开关会收回正在显示的提示，重新开启后从下一时辰开始。[刘海交互规范](../docs/design/notch/README.md#时辰微关怀)

## 构建与验证

构建机需 x64 Windows、MSVC C++ 工具链、Windows SDK、Rust、Node 及根项目锁定的 pnpm。首次获取构建依赖需要联网。默认构建会从微软获取 WebView2 完整离线安装器，也可使用下文已核验的本地文件。用 PowerShell 7 在仓库根目录执行：

```powershell
./desktop/build.ps1
```

安装程序位于 `desktop/src-tauri/target/release/bundle/nsis`。CLI 版本由脚本指定，Rust 依赖见 `src-tauri/Cargo.lock`。发布目录只需分发安装程序和校验值。测试用的浏览器调试端口只在自动化验收进程环境中启用。

`verify-installed.cjs` 用于验证安装后的真实 WebView、10 个业务接口、断网事件后的出生对照与量表评分、收起和展开。验证机额外提供与仓库 Playwright 匹配的 `playwright-core`，以调试端点作为命令行参数。桌面程序正常启动无需这些测试工具。

在 Windows 验收机启用贴顶自动隐藏时，可执行 `node desktop/verify-installed.cjs <本机CDP端点> <本次启动的运气通进程PID>`。此模式需要 Python 3，会先展开该测试进程的窗口、核对原生尺寸，再验证工作台。测试完成后恢复光标。

微关怀的原生窗口验证使用 Windows PowerShell 5.1 的 `verify-window-geometry.ps1 -Phase NotchCare`，沿用隔离进程和本机调试端点。两种时钟模式均以 `YUNQI_TEST_EXE` 对应的唯一进程为目标，启动验收前先核对 PID。每条 WebView 窗口操作均在即将执行操作的同一调试页面重新读取 PID。实钟准入跳过后，恢复动作须先确认归属。确定性验收构建指定 Cargo 特性 `notch-care-verification`，将 `YUNQI_TEST_CARE_CLOCK` 指向本次证据目录中的 `care-clock.txt`，启动前写入上一时辰的 Unix 毫秒值。普通 Release 用 `-UseWallClock` 时，须由同一进程的只读 `notch_care_snapshot` 确认调度器实际启用边界早于目标北京时间奇数小时。例如程序在 12:59:59 创建，但调度器到 13:00:01 才启用，本次应为 `NOT_RUN`。启用证据未知、提醒关闭、调试端点属于另一进程时也为 `NOT_RUN`。

实际启用边界合格后，于该奇数小时的第 00–01 分钟内运行脚本。宿主快照须确认目标北京时间日期及时辰的领取状态。实钟模式要求该进程的时钟来源为 `system`，受控模式要求来源为 `file`，两种模式均在采样与二次确认时核对对应来源。

首次实钟预检通过时，`care-wall-clock-plan.json` 记录 `PREPARED`，固定本次验收的北京日期和时辰（`slotId`）、领取窗口及绝对截止时间。首帧前，若待操作的调试页面报告另一有效 PID，脚本将原计划记为 `NOT_RUN`，记录被拒的操作、目标与实测 PID，并跳过窗口恢复。交互准备完成后，脚本重新读取同一进程的宿主快照。若此时已进入其他时辰或日期，本次记为 `NOT_RUN`。记录保留原窗口（`preparedWindow`）和截止时间，同时列出复查所见的 `observedSlotId`。首次和复查快照分别由 `preparedHostSnapshot` 和 `hostSnapshot` 指向。另起一次验收可参考 `nextRunAt` 和 `nextEligibleAt`。

若上次验收退出时面板仍折叠，新一轮通过准入后会在当前调试页面重新核对 PID。脚本等待面板状态稳定，仅在折叠时通过刘海控件展开，每次按键前均再核对归属。面板展开、“当步运”可见且 PID 仍匹配后，就绪检查才通过。展开失败或缺少就绪区域时，脚本以非零状态退出。

观察器启动后，以首次 GDI 窗口区域读回完成的时刻最终判定。首帧必须早于原目标时辰第 02 分钟，恰好到达或晚于边界都记为 `NOT_RUN`。首次准备、复查和首帧时间分别记为 `preparedAt`、`recheckedAt` 和 `firstSampleAt`。原生采样与 WebView 观察器共用目标时辰第 08 分钟后 5 秒的绝对截止时间，首次准备后的耗时均计入同一预算。实际领取须早于第 08 分钟。[2026-12-05 23 时实钟验收记录](../docs/pr36-wall-clock-2026-12-05.md)

在准入窗口外启动、首帧迟到、宿主未确认就绪、来源不符或该时辰已经领取时，脚本输出 `NOT_RUN` 和下次可运行时间，并保留已取得的宿主快照。同一进程于 13:03 领取后，即使回拨到 12:59 并在 13:01 重跑，也等待下一时辰。

若实钟复查已取得快照，但本地写入、重命名或回读失败，计划记为 `FAIL`，保留首次准备凭据、失败路径 `failedSnapshotPath` 和原因，进程非零退出。

需要恢复面板时，先落盘采样决定及 `restoreStatus=PENDING`。恢复成功记为 `PASS`。确认端点属于其他 PID 时停止操作，恢复记为 `NOT_RUN`。已确认归属的面板恢复失败或恢复超时，采样决定仍为 `NOT_RUN`，另存 `restoreStatus=FAIL` 和 `restoreError`，进程非零退出。

原生采样记录每帧区域并核对高度、顶边和中心，原生截图只在宽度变化时留档。采样以宿主实际接受的新 `epoch` 终态 `commit` 结束。首次终态和二次确认均核对宿主在领取时记录的 `slotId` 与北京时间，必须对应计划日期及时辰，并落在第 2 分钟开始至第 8 分钟前。收到终态后，悬停、GDI 栅格比对和二次确认共用单独的 15 秒预算，单次快照与子进程各有超时。脚本按实际轮廓和 DPI 用独立的 25 份像素平移重建期望 GDI 区域，通过 `EqualRgn` 精确核对整块命中区域，再确认提示仍在显示且进程、`epoch/sequence`、领取时间与首次终态一致。当前轮廓在 150%、175%、200% 的实际区域宽度分别为 576、674、770 个物理像素。计划时窗、原始终态快照、二次确认和栅格结果记入 `care-terminal-geometry.json`。时窗回归入口为 `powershell -NoProfile -File desktop/notch-care-wall-clock.tests.ps1`，几何与终态协议回归入口为 `powershell -NoProfile -File desktop/notch-care-geometry.tests.ps1`，两者均进入 Windows CI。

首次 GDI 读取须取得简单或复杂区域及非空边界框，才能按读回时刻判定准入并写入 `firstSampleAt`。观察器启动失败、区域读取失败或边界为空时，记录 `FAIL`、`verificationFailedAt` 和 `verificationError`，保留已准备的时辰及截止时间，`firstSampleAt` 留空。采样决定先于资源清理落盘，此时 `cleanupStatus=PENDING`。采样器随后保存帧、释放图形资源并回收观察器。清理失败会保留 `cleanupStatus=FAIL` 及 `cleanupError`，并继续在当前 WebView 复核 PID 后尝试恢复。错误 PID 的恢复记为 `NOT_RUN`。采样、清理或已确认归属的恢复失败时，进程非零退出。

几何、安装后冒烟、浮动、置顶、托盘和更新界面验收共用按宿主 PID 独占的凭证。入口选定目标后先取得凭证，才读取页面、写计划或调整窗口。子进程核对父轮次并持有同一凭证，直至监听器解绑、窗口或光标恢复。该凭证位于 Windows 本地应用数据目录，切换工作树、证据目录或时钟模式仍使用同一把锁。同一宿主已有验收或仍有旧命令在结束时，竞争者立即非零退出。证据目录中的 `window-verification-admission-<轮次>.json` 单独记录拒绝原因。

每个几何阶段（含 Default、Upgrade 和 Legacy）在操作前从所选 WebView 读取宿主 PID。页面归属与本轮凭证一致后才进入该阶段。对缺少宿主 PID 快照的旧版本，工具会报告无法核验归属并退出。验收多个实例时，用 `YUNQI_TEST_EXE` 指定目标程序；托盘和置顶层级检查要求隔离桌面只有一个运气通实例。

每个 WebView 子命令先打开同一凭证，核对宿主和轮次，直至命令结束才关闭。主脚本在解绑、恢复及最终记录完成后释放凭证，Windows 在最后一个持有者关闭后才允许下一轮进入。页面的 `begin-run` 按取得凭证时签发的单调序号登记，能识别并拒绝迟到的旧轮首次登记。控件就绪后会再次核对 PID 与轮次，视口观察持续到尺寸核对完成。升级前的页面若仍有缺少解绑句柄的匿名监听器，验收会提示使用新的隔离测试页面。

收起请求即使应答超时，窗口也可能已经折叠。验收先保存采样结论与错误时间，再释放观察器和本轮资源，记录清理结果，最后在仍属本轮的原页面确认面板已展开。首次有效采样前的故障记为 `FAIL`；已有有效首帧时保留 `RUN` 和 `firstSampleAt`。二次准入跨过第 02 分钟记为 `NOT_RUN`。清理或已确认归属的恢复失败时，记录相应错误并非零退出。

### 真实输入与点击回执

涉及全局鼠标或键盘的验收使用为本次测试新建的 **Windows Sandbox**。将测试工具及程序放入该来宾，只在其中运行被测程序与测试窗。启动方应记录沙盒实例 ID，并从该实例的 `HKLM:\SYSTEM\CurrentControlSet\Control` 读取 `ContainerId`。两者是不同的标识。[Windows Sandbox CLI](https://learn.microsoft.com/en-us/windows/security/application-security/application-isolation/windows-sandbox/windows-sandbox-cli)

在该来宾的交互式 PowerShell 中，将 `YUNQI_TEST_INPUT_CONTAINER_ID` 设为本次记录的 `ContainerId`，再运行原验收命令。原生输入入口核对 Windows 提供的容器类型和 ID、虚拟机固件、本地 `WDAGUtilityAccount` 身份及当前线程是否在输入桌面。普通桌面、未选定的来宾或非活动桌面会被拒绝。取得宿主凭证后，入口在指定证据目录写 `physical-input-isolation.json`，记录准入状态、宿主 PID 和轮次。锁前拒绝单独写入 `physical-input-isolation-<唯一编号>.json`，并以非零状态报告 `NOT_RUN`。完成后用创建时记录的实例 ID 停止该沙盒。

点击前核对目标 HWND 和光标坐标，随后用一次 `SendInput` 发送带本次标记的按下、抬起。底窗从实际收到的两条窗口消息分别读取 HWND、标记、消息队列屏幕坐标、消息客户区坐标及输入来源。两条消息按序且与目标逐项匹配才通过。结果追加到 `physical-click-receipts.ndjson`。CI 使用输入替身覆盖误投、同窗坐标漂移、旧标记、缺失或重复事件和定向消息。真实穿透回执来自隔离来宾的系统输入队列。[SendInput](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-sendinput) · [Windows 消息来源](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-getcurrentinputmessagesource) · [本轮隔离窗口回执](../docs/pr36-sandbox-click-2026-12-06.json)

### 使用已核验的 WebView2 离线安装器

构建机已有 Microsoft Evergreen Standalone Installer **x64** 时，可直接制成完整离线包。请从可信分发记录取得该文件的 SHA-256。保留仓库锁定的其余构建依赖，使用 PowerShell 7 执行以下命令。示例摘要来自本机已验证的 0.2.1 完整安装包所含的微软文件。

```powershell
./desktop/build.ps1 -OfflineWebView2Installer 'D:\YunQiBuilds\MicrosoftEdgeWebView2RuntimeInstallerX64.exe' -OfflineWebView2Sha256 '45769D66809A9652050F8A91AB5329881B65CC4123FE7C733841DEEFBEF91BF6'
```

脚本检查文件摘要、微软有效签名以及 Edge 安装程序的文件标识，并再次核对打包副本的摘要。运行此完整包时，安装器在 WebView2 缺失或已装版本低于 147 时使用内嵌载荷；安装后再次读取版本，未达下限则中止。已满足下限则复用，不强制覆盖。禁止设置 Tauri 的 minimumWebview2Version（会触发在线更新路径）。当前完整包载荷为 158.0.4370.45，见[0.2.4 记录](../docs/windows-0.2.4-runtime.md)。`-UpgradeOnly` 用于已具备规定运行时的升级包，与上述两个本地载荷参数互斥。
