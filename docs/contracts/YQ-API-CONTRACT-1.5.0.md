# YunQi API Contract 1.5.0

2026-11-29。相对 [1.4.0](YQ-API-CONTRACT-1.4.0.md)，时点计算结果 `YunQiCalculationDto` 增加可选数值 `yearElapsedRatio`。API 路径仍为 v1，OpenAPI 文档为 1.7.0，Service 为 2.5.0，Domain、Contracts 和 Client 为 1.5.0。运气规则与教学规则沿用原版本。

- 今年大寒交节至次年大寒交节构成该运气年的左闭右开区间。固定北京时间输入在此区间已度过的时长除以总时长，按现有进度精度四舍五入到三位小数，当前年内最大为 0.999。进度在实际交节瞬间归零。
- 当前查询、指定时点查询，以及当下和出生对照中带计算时点的 `facts` 都提供该值。纯年度查询没有输入时点，继续返回年度 DTO。
- 新客户端可读取旧响应，缺少此字段时展示静态进度轨道。精确比对 Contract ID、缓存 API 型别或用旧闭合 schema 验证新响应的消费方应升级。旧版本冻结投影保留在 registry 中。
