# Windows 0.2.4：贴顶刘海与 WebView2 兼容下限

基于 main 6db79a8（PR #33 合并），桌面兼容下限为 WebView2 147.0.0.0（按主版本 147）。
正式 Runtime 147.0.3912.50 于 2026-04-13 发布。现有 document.startViewTransition、CSS 容器查询、:has、color-mix、@starting-style、interpolate-size 与 details-content 等均早于 147（后者保留能力检测）；border-shape 与 element.startViewTransition 在 147 正式发布，是未来局部演进的允许边界，并非本次改写对象。
来源：[Edge 147 平台发行说明](https://learn.microsoft.com/en-us/microsoft-edge/web-platform/release-notes/147)。

完整离线载荷：Microsoft WebView2 Runtime 158.0.4370.45 x64，SHA-256 `45769d66809a9652050f8a91ab5329881b65cc4123fe7c733841deefbef91bf6`。
低于 147 或缺失时用内嵌载荷离线安装；已满足要求时复用；安装后仍不达下限则中止。
精简升级包只接受满足下限的已装运行时。禁止用 Tauri minimumWebview2Version 触发在线更新器。
不改变现有 SVG 刘海、Windows 原生窗口、业务算法和 Web 工作台兼容回退。

真实最低版本 147 的端到端验收尚未执行；构建机安装的是 158.0.4370.45。

## 2026-11-30 本地构建与验证

- 源码：main 6db79a8（PR #33）及本次安装策略、版本号和文档变更，未修改业务或刘海实现。
- 完整包：`desktop/src-tauri/target/release/bundle/nsis/运气通_0.2.4_x64-setup.exe`。
- 文件大小：318,392,166 B（303.64 MiB），SHA-256：`dd71c86abfa300478b26c93cb211552b05876db1fba49ade1093dc2b1b6d00a7`。
- 解压 NSIS 数据流核对：内嵌 Runtime 294,302,984 B，SHA-256 与上文微软载荷一致。内嵌应用版本为 0.2.4，SHA-256 为 `a05531069dd39b5981adebcbc8a77001892dfc7202b5bb9ff8ce35722362e128`。与新编译应用逐字节比较，只有 Tauri bundle type 标记由 UNK 变为 NSS（NSIS）。
- 依赖锁定安装、Contracts/Client/Workbench 生产构建、生产 CSS 检查及 Rust Release 编译通过。
- `desktop/test-webview2-policy.ps1`：使用真实 NSIS 比较和预安装逻辑、隔离的注册表与安装器替身，19 个边界用例全部通过；项目指导 15 个、更新服务 5 个测试通过。
- 未对真实 WebView2 147 终端进行端到端安装验收，未覆盖实际运行时更新失败的所有 Windows 环境；未覆盖安装当前机器、未构建本版精简升级包，未发布至院内更新服务。
