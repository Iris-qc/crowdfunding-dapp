const fs = require("node:fs");
const path = require("node:path");

const font = "'Microsoft YaHei','Noto Sans CJK SC',sans-serif";
const escape = text => String(text).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const text = (x, y, message, size = 15, ink = "#26394f", anchor = "start") =>
  `<text x="${x}" y="${y}" font-size="${size}" fill="${ink}" text-anchor="${anchor}">${escape(message)}</text>`;
const line = (x1, y1, x2, y2, stroke, width = 1) => `<path d="M ${x1} ${y1} L ${x2} ${y2}" stroke="${stroke}" stroke-width="${width}" fill="none"/>`;
const svg = (width, height, content) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="${font}">
<rect width="100%" height="100%" fill="#fff"/>${content}</svg>\n`;

function parameters(groups) {
  const selected = groups.filter(group => ["balanced", "low", "biased"].includes(group.id));
  const width = 1180, height = 530, top = 104, side = 344, bottom = 380, chartWidth = 288;
  const models = selected[0].parameters;
  const colors = ["#64768b", "#007971", "#2354ba", "#8e49a6", "#b55716", "#8a3c50", "#343c49"];
  let marks = text(35, 45, "治理参数的误批与合理通过权衡", 30) + text(35, 75, "三个独立情景 · 同场景参数共享选票 · 每个情景 3,000 条合成样本", 17);
  selected.forEach((group, index) => {
    const left = 82 + index * (side + 22);
    const largest = Math.max(...group.parameters.map(row => row.unreasonableApproval));
    const step = largest < .01 ? .001 : largest < .1 ? .01 : .1;
    const xMax = Math.max(step, Math.ceil(largest / step) * step);
    const x = rate => left + chartWidth * rate / xMax;
    const y = rate => bottom - (bottom - top - 35) * rate;
    marks += text(left, top, group.name, 19);
    for (let tick = 0; tick <= 4; tick++) {
      marks += line(left, y(tick / 4), left + chartWidth, y(tick / 4), "#e0e6ed");
      marks += text(left - 8, y(tick / 4) + 5, tick * 25 + "%", 12, "#42576d", "end");
      marks += text(x(xMax * tick / 4), bottom + 20, (100 * xMax * tick / 4).toFixed(xMax < .01 ? 3 : 1) + "%", 12, "#42576d", "middle");
    }
    marks += line(left, top + 35, left, bottom, "#8293a8") + line(left, bottom, left + chartWidth, bottom, "#8293a8");
    group.parameters.forEach((row, i) => {
      const px = x(row.unreasonableApproval), py = y(row.reasonableApproval);
      marks += `<circle cx="${px}" cy="${py}" r="${i === 2 ? 7 : 5}" fill="${colors[i]}" stroke="#fff" stroke-width="1.5"><title>${escape(row.title)}</title></circle>`;
    });
    marks += text(left + chartWidth / 2, bottom + 45, "不合理申请通过率", 14, "#42576d", "middle");
  });
  marks += `<g transform="translate(24,265) rotate(-90)">${text(0, 0, "合理申请通过率", 14, "#42576d", "middle")}</g>`;
  models.forEach((model, i) => {
    const x = 42 + (i % 4) * 280, y = 467 + Math.floor(i / 4) * 28;
    marks += `<circle cx="${x}" cy="${y - 5}" r="5" fill="${colors[i]}"/>${text(x + 12, y, model.title, 14)}`;
  });
  return svg(width, height, marks);
}

function costs(history) {
  const width = 920, height = 520;
  const left = 100, right = 830, top = 120, bottom = 410, maxRatio = 4;
  const colors = ["#626d81", "#007971", "#2354ba"];
  const rates = history.mechanisms;
  const floor = Math.floor(Math.min(...rates.map(row => row.FN)) / 1000) * 1000;
  const ceiling = Math.ceil(Math.max(...rates.map(row => row.FN + maxRatio * row.FP)) / 1000) * 1000;
  const x = ratio => left + (right - left) * ratio / maxRatio;
  const y = cost => bottom - (bottom - top) * (cost - floor) / (ceiling - floor);
  let marks = text(36, 48, "V2 原始样本的单位错误成本比较", 28) + text(36, 78, "54,000 条合成样本 · L/CFN = FN + r × FP · 曲线交点允许并列", 16);
  for (let tick = 0; tick <= 4; tick++) {
    const cost = floor + (ceiling - floor) * tick / 4;
    marks += line(left, y(cost), right, y(cost), "#e0e6ed");
    marks += text(left - 12, y(cost) + 5, Math.round(cost).toLocaleString("en-US"), 13, "#42576d", "end");
    marks += text(x(tick), bottom + 22, tick, 13, "#42576d", "middle");
  }
  marks += line(left, top, left, bottom, "#8293a8") + line(left, bottom, right, bottom, "#8293a8");
  for (const [i, row] of rates.entries()) {
    marks += line(left, y(row.FN), right, y(row.FN + maxRatio * row.FP), colors[i], 3);
    marks += line(105 + i * 230, 493, 127 + i * 230, 493, colors[i], 3) + text(137 + i * 230, 498, row.title, 15);
  }
  marks += text((left + right) / 2, 460, "r = 错误批准单位成本 / 错误拒绝单位成本", 16, "#42576d", "middle");
  return svg(width, height, marks);
}

module.exports = function figures(out, historical, voting) {
  fs.writeFileSync(path.join(out, "parameter-tradeoffs.svg"), parameters(voting.groups));
  fs.writeFileSync(path.join(out, "historical-costs.svg"), costs(historical));
};
