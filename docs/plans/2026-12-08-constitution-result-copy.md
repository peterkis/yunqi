# 体质测评结果复制：研究与实施

## 目标与基线

2026-12-08 用户授权在完成体质量表后的结果页增加复制按钮，供医生手动粘贴到电子病历；要求完整保留兼夹体质及倾向，提示与当下运气六气五运环一致，并提供点击反馈和嵌入示例。

基于 PR #38 `codex/constitution-gender-cards` 的 `6c3c6d570c10a9689f747b41bb581265d4346ff3`，在独立分支 `codex/constitution-result-copy` 实施。

## 研究与文案决定

《中医病历书写基本规范》（国中医药医政发〔2010〕29号）第三、六条要求客观准确、采用医学术语；第十条区分疾病诊断和证候诊断，第十四条规定门诊四诊等记录内容。规范没有指定体质量表复制句式。下述模板是据此制定的产品表达，不宣称为国家强制病历模板。

当前量表采用现行推荐性国家标准 GB/T 46939-2025，2026-04-01实施。仓库已核对正式版附录A：题库27个不同问题，男女每次各回答26个问题，九个分量表合计29个计分条目，详见[实现基线](../../rules/CONSTITUTION-GBT46939-2025.md)。本次不变更题库、阈值或评分。

默认复制单段纯文本：

```text
中医体质测评（GB/T 46939-2025）提示：气虚质、阳虚质（兼夹）；有痰湿质倾向。
```

- 完整使用体质名称，保留所有达标项及所有倾向，不把界面中的“倾向 · N项”当复制内容。
- 多项达到“是”时并列并标注“兼夹”；排序沿用既有展示，不根据最大分数推断主要体质或主证。同分不删减。
- 平和质“基本是”保留为“基本是平和质”，可同时保留偏颇倾向；没有明确类型时写“未达明确体质类型判定条件”，不自动归为平和质。
- 前缀说明量表属性与依据。默认不附九项分数、性别、题数和工程版本，保持门诊记录简洁；原页面继续提供逐项转化分供核对。
- 不生成舌脉、症状、病名、证型、医师已确认或治疗建议，不合并先天/当下运气。现有结果没有测评完成时间字段，不将点击时间冒充测评时间。
- 医生可粘贴到本院病历模板的“体质辨识/测评”字段或相应客观记录区域；由医生结合四诊审核，不自动写入诊断字段。

### 来源

1. [《中医病历书写基本规范》全文（东南大学公开）](https://xxgk.seu.edu.cn/2023/0304/c13462a435974/page.htm)。
2. [GB/T 46939-2025 官方登记](https://openstd.samr.gov.cn/bzgk/std/newGbInfo?hcno=827D6D266BA52A2983F93638DA871028)。
3. [市场监管总局正式发布说明](https://www.samr.gov.cn/xw/sj/art/2026/art_bbc0d96fbbb741a2a66d2f4f7a44fd82.html)。
4. [Shoelace Copy Button](https://shoelace.style/components/copy-button)：借鉴复制/成功/失败状态及tooltip反馈模式，使用项目既有React与Lucide实现，不增加运行时依赖。

## 实施顺序

1. 在纯 presentation mapper 增加 `recordText`，直接投影API判定；以独立字面预期覆盖平和、基本平和、单项、多项、同分、倾向及无明确类型。
2. 将双环tooltip外观提取为共享CSS表面，保留环段定位和交互；复制按钮复用该表面与项目motion tokens。
3. 剪贴板优先使用浏览器写入能力；兼容路径核实实际复制返回值并恢复焦点/选区。失败展示手动复制文本。结果只在当前会话保留，不写日志、URL或浏览器存储。
4. 将按钮接入结果卡“判定标准”旁，兼容键盘、减少动态、关闭动效和强制颜色。新结果、会话隐藏、销毁/卸载时清理旧反馈。
5. 运行相关单测、治理、类型和构建检查；通过真实26题作答验证浏览器剪贴板、失败路径与双环提示回归。Windows原生验收结果单独报告。

## 授权边界

本次授权覆盖医生主动点击复制本次体质测评文本。它不建立HIS/EMR连接或患者身份关联，不自动粘贴/提交病历，不改变现有评分规则。旧文档的“复制仍未授权”限制由本次明确请求在该范围内替代，其他医疗与数据边界继续生效。

## 嵌入代码

实际接入点是 `apps/yunqi-workbench/src/features/constitution/components/ConstitutionResults.tsx`。`mapAssessment()` 在 presentation 层生成 `recordText`，组件只消费 ViewModel。下面示例可放在同目录：

```tsx
import { CopyButton } from '../../../components/design/CopyButton';
import { useSessionVisible } from '../../../components/layout/SessionVisibility';
import type { ConstitutionAssessmentViewModel } from '../presentation/map-constitution';

export function AssessmentCopy({ assessment }: {
  readonly assessment: ConstitutionAssessmentViewModel;
}) {
  const active = useSessionVisible();
  return (
    <CopyButton
      value={assessment.recordText}
      label="复制体质测评结果"
      successLabel="已复制，可粘贴到病历"
      errorLabel="未能复制，请手动复制"
      active={active}
    />
  );
}
```

`CopyButton` 的必填属性只有 `value`；`label` 默认“复制”，`successLabel` 默认“已复制”，`errorLabel` 默认“未能复制，请手动复制”，`active` 默认 `true`。空文本/非活动会话禁用；待复制期间保留键盘焦点并阻止重复写入。成功反馈停留1800ms，文本变更、会话隐藏或卸载会清除旧反馈。已发出的浏览器原生写入不能撤销；取消只抑制后续兼容写入和过期反馈。

入口 `src/main.tsx` 已引入 `styles/design-tooltip.css` 与 `styles/components/copy-button.css`，沿用全局 `tokens.css` 和 Button 样式。脱离本项目嵌入时需要同时提供这些样式及令牌，不是只有一个 TSX 就能复现整个主题。

浏览器原生写入失败/不可用时尝试选择复制；两条路径均失败则保留“未能复制”状态，并在结果标题下提供可选择的原文。按钮不会读出剪贴板现有内容，也不自动清除医生的剪贴板。

## 验收记录

工程检查、覆盖率、同轮24项浏览器回归、截图、审查修复及验证范围见[体质测评结果复制验收](../superpowers/verification/2026-12-08-constitution-result-copy.md)。
