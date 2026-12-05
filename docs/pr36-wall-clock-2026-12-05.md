# 2026-12-05 桌面微关怀实钟验收

**23 时自然提醒验收通过。** 在 Windows 11 专业版（版本 10.0.26300，96 DPI）上，以 Windows PowerShell 5.1 运行 `desktop/verify-window-geometry.ps1 -Phase NotchCare -UseWallClock`。普通 Release 使用 `tauri/custom-protocol` 构建，独立应用标识用于隔离配置。宿主 PID 为 24880，报告时钟来源为 `system`，调度启用边界为北京时间 22 时。

| 事件 | 北京时间 UTC+08 |
| --- | --- |
| 首次准备 | 23:00:01.1824631 |
| 重新读取宿主快照 | 23:00:05.2489038 |
| 首个 GDI 区域读回 | 23:00:05.2881423 |
| 宿主自然领取 | 23:02:09.327 |
| 验收脚本退出，退出码 0 | 23:02:26.204 |

两次准备和首帧均使用 `2026-12-05T23`，计划截止时间均为 23:08:05。两份宿主快照均报告当日 23 时尚未领取。采样取得 7,056 条区域读数，宽度从 202 到 386 个物理像素。GDI 精确比对和二次确认对应同一终态（epoch 6、sequence 21）。真实鼠标悬停超过 7 秒，移出后两侧命中区域收回，面板恢复。

另用受控时间重放 13:01:59.900 首次准备、15:01:55.000 再次准备的反例。第二次准备记录 `NOT_RUN` 和 15 时的观测，验收目标仍为 13 时，截止仍为 13:08:05，终态观察器启动次数为 0。

| 本地原始凭据 | SHA-256 |
| --- | --- |
| 隔离配置的普通 Release 程序 | `1c181fb0dfba0fe022410ceb22de754545ba6164992daff39eacd1777fc6cd20` |
| `care-wall-clock-plan.json` | `5a3c9b37ef90f25f4450a6cc16d868eb7889ed3959befa0995944bfde8c86f7f` |
| `care-terminal-geometry.json` | `3fe1eb991fdc745bdebac947b57e71095b000481dc2914aeafd81541109bfc75` |
| `geometry.log` | `622558cbba2bb212575692c7ce5bbbf0230e6b51fed5f5e1fd2f7dfd122fcd81` |
