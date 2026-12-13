# frozen_string_literal: true

RSpec.describe "Selected-row CSV export" do
  [:draw_xdate, :draw_xnominal].each do |helper|
    context helper.to_s do
      let(:df) do
        Rover::DataFrame.new({
          "x" => ["2026-01-01 12:34:56", "2026-01-02 14:00:00"],
          "y" => [1, 2], "category" => [1, 2], "note" => ['a,"b"', "測定"]
        })
      end
      define_method(:draw) { |**options| VGHelper.public_send(helper, df, "x", "y", "category", **options) }

      it "retains original cells in the requested order across chart copies and renderers" do
        original = df.to_a
        chart = draw(csv_columns: [:note, :x, :category], df2: df, y2_col: "y", csv_columns2: ["y"],
                     horizontallines: [[1, "limit"]], verticallines: [["2026-01-02", "event"]]).width(720)
        spec = JSON.parse(chart.to_json)
        primary, secondary = spec.dig("usermeta", "vgHelperCsv", "exports")
        rows = spec.dig("data", "values")
        expect(primary["columns"]).to eq(%w[note x category])
        expect(rows.filter_map { |row| row[primary["cellsField"]] }).to eq([
          ['a,"b"', "2026-01-01 12:34:56", "1"], ["測定", "2026-01-02 14:00:00", "2"]
        ])
        expect(rows.filter_map { |row| row[secondary["cellsField"]] }).to eq([["1"], ["2"]])
        [chart.to_iruby.last, chart.to_html, VGHelper.to_html([chart, draw])].each do |html|
          expect(html).to include("Save data as CSV", "Save secondary data as CSV")
        end
        expect(df.to_a).to eq(original)
      end

      it "omits the CSV action by default and validates requested columns before rendering" do
        expect(draw.to_html).not_to include("vgHelperCsv", "addCsvActions")
        expect { draw(csv_columns: []) }.to raise_error(ArgumentError, /nonempty array/)
        expect { draw(csv_columns: [:absent]) }.to raise_error(ArgumentError, /csv_columns.*absent/)
        expect { draw(csv_columns2: [:y]) }.to raise_error(ArgumentError, /df2 and y2_col/)
      end
    end
  end
end
