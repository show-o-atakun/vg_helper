function addCsvActions(element, { view, spec, embedOptions }) {
  const menu = element.querySelector(".vega-actions");
  if (!menu) return;

  const { exports, brushField, rangeSignals, sourceField } = spec.usermeta.vgHelperCsv;

  function csvCell(value) {
    const text = value == null ? "" : String(value);
    return /[",\r\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
  }

  function contents({ axis, cellsField, rangeField, categoryIndex, columns }) {
    const range = rangeSignals && rangeSignals.map(name => view.signal(name));
    const visible = categoryIndex && view.signal("vg_category_visible");
    const selection = view.signal("brush")[brushField];
    const temporal = brushField === "_x_date_str";
    const labels = selection && !temporal ? new Set(selection) : null;
    const lines = [columns.map(csvCell).join(",")];

    for (const row of spec.data.values) {
      if (row[sourceField] !== (axis === "primary" ? "main" : "bar") || !Array.isArray(row[cellsField])) continue;
      if (visible && !visible[row[categoryIndex]]) continue;
      const x = row[rangeField];
      if (x == null || (range && (x < range[0] || x > range[1]))) continue;
      if (labels && !labels.has(row[brushField])) continue;
      if (selection && temporal) {
        const instant = new Date(row[brushField]).getTime();
        if (!(instant >= selection[0] && instant <= selection[1])) continue;
      }
      lines.push(row[cellsField].map(csvCell).join(","));
    }
    return new Blob(["\uFEFF", lines.join("\r\n"), "\r\n"], { type: "text/csv;charset=utf-8" });
  }

  for (const group of exports) {
    const secondary = group.axis === "secondary";
    const link = document.createElement("a");
    link.textContent = secondary ? "Save secondary data as CSV" : "Save data as CSV";
    link.download = (embedOptions.downloadFileName || "chart") + (secondary ? "-secondary.csv" : ".csv");
    link.href = "#";
    link.addEventListener("click", () => {
      const url = URL.createObjectURL(contents(group));
      link.href = url;
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
    menu.appendChild(link);
  }
}
