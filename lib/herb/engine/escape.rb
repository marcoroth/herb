# frozen_string_literal: true
# typed: false

require "json"

module Herb
  class Engine
    ESCAPE_TABLE = {
      "&" => "&amp;",
      "<" => "&lt;",
      ">" => "&gt;",
      '"' => "&quot;",
      "'" => "&#39;",
    }.freeze

    ATTRIBUTE_ESCAPE_TABLE = ESCAPE_TABLE.merge(
      "\n" => "&#10;",
      "\r" => "&#13;",
      "\t" => "&#9;"
    ).freeze

    module Escape
      def h(value)
        value.to_s.gsub(/[&<>"']/, ESCAPE_TABLE)
      end

      #: (untyped) -> String
      def escape_html_safe(value)
        string = value.to_s

        return string if html_safe?(value) || html_safe?(string)

        h(string)
      end

      #: (untyped) -> bool
      def html_safe?(value)
        value.respond_to?(:html_safe?) && value.html_safe? == true
      end

      #: (untyped) -> String
      def raw(value)
        string = value.to_s

        string.respond_to?(:html_safe) ? string.html_safe : string
      end

      def attr(value)
        value.to_s.gsub(/[&<>"'\n\r\t]/, ATTRIBUTE_ESCAPE_TABLE)
      end

      def js(value)
        value.to_s.gsub(/[\\'"`$<>&\n\r\t\f\b]/) do |char|
          case char
          when "\n" then "\\n"
          when "\r" then "\\r"
          when "\t" then "\\t"
          when "\f" then "\\f"
          when "\b" then "\\b"
          else
            "\\x#{char.ord.to_s(16).rjust(2, "0")}"
          end
        end
      end

      def css(value)
        value.to_s.gsub(/[^\w-]/) do |char|
          "\\#{char.ord.to_s(16).rjust(6, "0")}"
        end
      end

      def nested_attribute_value(value)
        value.is_a?(::String) || value.is_a?(::Symbol) ? value.to_s : value.to_json
      end
    end
  end
end
