# YunQi API Contract 1.6.0

2026-12-05。相对 [1.5.0](YQ-API-CONTRACT-1.5.0.md)，`POST /api/v1/constitution/assess` 的成功响应移除 `ConstitutionAssessmentDto.boundaryNote`。评分结果、判定和摘要沿用原有字段，核心规则、教学规则和量表计分版本继续适用。

API 路径为 v1，OpenAPI 文档为 1.8.0。字段移除影响读取该提示的消费方，Contracts、Client 和 Domain 升至 2.0.0，Service 升至 3.0.0。使用旧版闭合 schema 的消费方应同步升级类型与验证规则。

当前冻结投影由 registry 登记。历史契约文件、原始差分基准和黄金摘要各自保留。差分只在验证原始响应后投影新版字段，对照评估响应时剔除历史的 `boundaryNote`。
