# frozen_string_literal: true
# typed: true

module Herb
  class Linter
    class Offense < Herb::Diagnostic
      ORIGIN = "Herb Linter" #: String

      attr_reader :rule #: String
      attr_reader :source #: String?

      #: (String, String, String, String, String, Location) -> void
      def initialize(rule, code, source, message, severity, location)
        @rule = rule
        @source = source

        super(
          template: "",
          message: message,
          severity: severity.to_sym,
          kind: :offense,
          origin: ORIGIN,
          phase: :lint,
          code: code,
          location: location
        )
      end

      #: (Hash[String, untyped]) -> Offense
      def self.from(hash)
        location_hash = hash["location"]

        location = Herb::Location.from(
          location_hash["start"]["line"],
          location_hash["start"]["column"],
          location_hash["end"]["line"],
          location_hash["end"]["column"]
        )

        new(
          hash["rule"],
          hash["code"],
          hash["source"],
          hash["message"],
          hash["severity"],
          location
        )
      end

      #: () -> Hash[Symbol, untyped]
      def to_h
        super.merge(rule: rule, source: source)
      end

      alias to_hash to_h

      #: () -> String
      def inspect
        %(#<Herb::Linter::Offense rule=#{rule.inspect} severity=#{severity.inspect} message=#{message.inspect}>)
      end
    end
  end
end
