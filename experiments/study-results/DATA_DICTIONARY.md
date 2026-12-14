# 本研究实验数据字典

执行 `npm run experiment:study` 重建全部 本研究数据、图表和前端汇总。脚本读取 初始模拟样本，原始记录保留在基线结果目录。

| 文件 | 单位、字段与生成方式 |
|---|---|
| historical-reanalysis.json | `samples` 数量，`source`、`sha256`、`seed` 输入溯源，`checkedScanSettings` 为已复算的 基线参数数。actualWeights 按名义结构×行为×真实最大权重列计数。groupsByMaximum 按右闭的最大权重基点区间汇总。 |
| voting-samples.csv | scenario 为情景 ID，seed 为 xorshift32 种子，trial 为从零开始的配对编号，reasonable 为 0/1 预设标签，amountUnits 是合成金额，yesBps、noBps 为赞反基点，ballot 从首位地址开始用 Y/N/- 记录选票。 |
| controlled-voting.json | 每组列明父场景、概率、20 地址实际权重、总体与分种子结果、阈值候选和判定完全相同的 sampleEquivalent。switches 保存 good、bad、goodAmount、badAmount 四个分歧指标。 |
| budget-samples.jsonl | 每行一个配对序列，id 对应动态条件组，seed 对应 LCG 种子，trial 从零计数，requests 为到达日、金额、表决长度和模拟批准标签。outcomes 是相同外生序列按两套规则得到的指标。 |
| dynamic-budget.json | 固定示例和事件日志、32 个受控组汇总，金额单位为合成预算单位，时间按天，reservationDays 为金额×天；paidOnlyDelay 按实付需求算，restrictedDelay 将未付需求观察到截止后除以潜在通过需求总数。 |
| historical-costs.svg、parameter-tradeoffs.svg | 数据驱动的矢量图，由 `study-figures.js` 生成，可插入课程报告或 PPT。参数图各面板横轴按本情景的数据自适应。 |

TP 为合理批准，FN 为合理拒绝，FP 为不合理批准，TN 为不合理拒绝。fpAmount 与 fnAmount 是对应合成申请金额之和。extraGood 与 extraBad 以同一 Q/S 且 A=0 为对照，表示第三门槛额外筛除的两类数量。costs.interval 保存成本比 r 下限和上限，区间数组的上端 null 指无上界。整个 interval 为 null 时，该规则没有最低成本区间。百分比小数在 JSON 中以 0 至 1 表示，Q/S/A 及权重使用基点，10000 基点等于 100%。
