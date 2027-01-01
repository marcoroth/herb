# frozen_string_literal: true

module Herb
  module Dependencies
    REQUIREMENTS = { "cruise" => ">= 0.5.1" }.freeze #: Hash[String, String]

    #: (String) -> String?
    def self.requirement(name)
      REQUIREMENTS[name]
    end

    #: (*String gems) -> void
    def self.ensure_installed(*gems)
      missing = gems.reject { |name| available?(name) }

      return if missing.empty?

      refuse_bundle_replacement(missing) if bundled? && !@inline_gemfile

      @inline_gemfile = true

      require "bundler/inline"

      verbose = $VERBOSE
      $VERBOSE = nil

      begin
        gemfile(true, quiet: true) do # steep:ignore
          source "https://rubygems.org" # steep:ignore
          missing.each { |name| gem name, *Dependencies.requirement(name) } # steep:ignore
        end
      ensure
        $VERBOSE = verbose
      end
    end

    #: () -> bool
    def self.bundled?
      !!(defined?(Bundler) && Bundler.instance_variable_get(:@definition))
    end

    #: (String) -> bool
    def self.available?(name)
      version = requirement(name)

      gem name, version if version
      require name

      true
    rescue LoadError
      false
    end

    private_class_method :available?

    #: (Array[String]) -> void
    def self.refuse_bundle_replacement(missing)
      names = missing.map { |name| "`#{name}`" }.join(", ")
      additions = missing.map { |name| "`gem #{[name, *requirement(name)].map(&:inspect).join(", ")}`" }.join(", ")

      raise LoadError, "Herb needs the #{names} #{missing.one? ? "gem" : "gems"}. Add #{additions} to the Gemfile."
    end

    private_class_method :refuse_bundle_replacement
  end
end
