# frozen_string_literal: true

require "vg_helper"
require "fileutils"

directory = ARGV.fetch(0)
FileUtils.mkdir_p(directory)
fixtures = []

[:draw_xdate, :draw_xnominal].each do |helper|
  df = Rover::DataFrame.new({
    "x" => ["2026-01-01", "2026-01-02", "2026-01-01", "2026-01-02"],
    "y" => [10, 20, 15, 25], "category" => [1, 1, 2, 2],
    "note" => [%q{A,"one"}, "A\ntwo", "測定", ""]
  })
  df2 = Rover::DataFrame.new({
    "x" => ["2026-01-01", "2026-01-02", "2026-01-01", "2026-01-02"],
    "y2" => [100, 200, 50, 75], "kind" => [3, 3, 4, 4]
  })
  [:bar, :line, :line_dot, :point].each do |secondary_mark|
    csv = secondary_mark == :point ? {csv_columns: %w[note x category], csv_columns2: %w[kind y2]} : {}
    chart = VGHelper.public_send(helper, df, "x", "y", "category",
      df2: df2, y2_col: "y2", y2_category_col: "kind",
      markkind: :bar, markkind2: secondary_mark, miny2: 0, maxy2: 400,
      categories: [1, 2], title: "測定結果 #{helper} #{secondary_mark}", **csv)
    name = "#{helper}_#{secondary_mark}"
    VGHelper.write_htmls(chart, File.join(directory, "#{name}.html"))
    fixtures << { name: name, csv: !csv.empty?, stacked_secondary: secondary_mark == :bar, spec: JSON.parse(chart.to_json) }
  end
end

# Exercise the bundled parser with thousands of distinct series as well as x labels.
series = 10_000.times.map { |i| "Series_#{i}" }
df = Rover::DataFrame.new({ "x" => ["2026-01-01"] * series.size, "y" => [1] * series.size, "series" => series })
chart = VGHelper.draw_xdate(df, "x", "y", "series", category_check: false)
File.write(File.join(directory, "many-series.json"), chart.to_json, encoding: "utf-8")


# Exercise the failure mode independently of the number of series.
labels = 10_000.times.map { |i| "Step_#{10_000 - i}" }
df = Rover::DataFrame.new({
  "x" => labels, "y" => labels.each_index.map { |i| i % 31 + 1 }, "category" => ["A"] * labels.length
})
chart = VGHelper.draw_xnominal(df, "x", "y", "category", initialxpoints: 300, title: "Large nominal dataset")
name = "large_nominal_order"
VGHelper.write_htmls(chart, File.join(directory, "#{name}.html"))
fixtures << {
  name: name, expected_domain: labels.last(300), slider_domain: labels.first(20),
  spec: JSON.parse(chart.to_json)
}

File.write(File.join(directory, "fixtures.json"), JSON.generate(fixtures), encoding: "utf-8")
