# frozen_string_literal: true

module VGHelper
  module CsvExport
    module_function

    def chart(primary:, secondary:, category_index:, brush_field:, range_signals:, source_field:)
      sources = { primary: primary, secondary: secondary }
      exports = sources.filter_map do |axis, source|
        next if source[:columns].nil?
        group = prepare_rows(axis, **source)
        group[:categoryIndex] = category_index if axis == :primary
        group
      end
      return Vega.lite if exports.empty?
      Chart.new.usermeta(vgHelperCsv: { exports: exports, brushField: brush_field, rangeSignals: range_signals,
                                       sourceField: source_field })
    end

    def prepare_rows(axis, df:, rows:, columns:, range_field:)
      option = axis == :primary ? "csv_columns" : "csv_columns2"
      raise ArgumentError, "#{option} requires df2 and y2_col" unless df
      unless columns.is_a?(Array) && !columns.empty? && columns.all? { |c| c.is_a?(String) || c.is_a?(Symbol) }
        raise ArgumentError, "#{option} must be a nonempty array of column names"
      end
      columns = columns.map(&:to_s)
      missing = columns - df.keys
      raise ArgumentError, "#{option}: unknown columns #{missing.inspect}" unless missing.empty?

      # Only observations get export cells. Read original vectors so chart
      # normalization (e.g. rounding a timestamp to midnight) cannot leak in.
      cells_field = "_vg_csv_#{axis}"
      cells_field += "_" while rows.first&.key?(cells_field)
      vectors = columns.map { |column| df[column].to_a }
      rows.each_with_index do |row, i|
        row[cells_field] = vectors.map do |vector|
          value = vector[i]
          value.to_s unless value.nil? || VGHelper.nan_value?(value)
        end
      end
      { axis: axis, columns: columns, cellsField: cells_field, rangeField: range_field }
    end

    # Let the vega gem supply its regular HTML and IRuby loaders. Wrap only
    # this chart's embed call so the actions can read its live Vega view.
    class Embed < Vega::Spec
      CSV_ACTIONS = File.read(File.join(__dir__, "assets", "csv-export.js"), encoding: "UTF-8").freeze

      private

      def generate_output
        html, render = super
        script = <<~JS
          const addCsvActions = #{CSV_ACTIONS};
          const draw = (vegaEmbed) => { #{render} };
          draw((element, ...args) => vegaEmbed(element, ...args).then(result => {
            addCsvActions(document.querySelector(element), result);
            return result;
          }));
        JS
        [html, script]
      end
    end

    class Chart < Vega::LiteChart
      def to_html(nonce: nil)
        Embed.new(spec.dup).to_html(nonce: nonce)
      end
      alias_method :to_s, :to_html

      def to_iruby
        Embed.new(spec.dup).to_iruby
      end
    end
  end
end
