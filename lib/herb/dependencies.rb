# frozen_string_literal: true

module Herb
  module Dependencies
    #: (*String gems) -> void
    def self.ensure_installed(*gems)
      missing = gems.reject do |name|
        require name
        true
      rescue LoadError
        false
      end

      return if missing.empty?

      refuse_bundle_replacement(missing) if bundled? && !@inline_gemfile

      @inline_gemfile = true

      install_inline(missing)
    end

    #: () -> bool
    def self.bundled?
      !!(defined?(Bundler) && Bundler.instance_variable_get(:@definition))
    end

    #: (Array[String]) -> void
    def self.install_inline(missing)
      require "bundler/inline"

      prism_version = installed_prism_version
      verbose = $VERBOSE
      $VERBOSE = nil

      begin
        gemfile(true, quiet: true) do # steep:ignore
          source "https://rubygems.org" # steep:ignore
          missing.each { |name| gem name }
          gem "prism", prism_version if prism_version
        end
      ensure
        $VERBOSE = verbose
      end
    end

    #: () -> String?
    def self.installed_prism_version
      specification = Gem::Specification.find_by_name("prism")

      specification.version.to_s unless specification.default_gem? # steep:ignore
    rescue LoadError
      nil
    end

    #: (Array[String]) -> void
    def self.refuse_bundle_replacement(missing)
      names = missing.map { |name| "`#{name}`" }.join(", ")
      additions = missing.map { |name| "`gem \"#{name}\"`" }.join(", ")

      raise LoadError, "Herb needs the #{names} #{missing.one? ? "gem" : "gems"}. Add #{additions} to the Gemfile."
    end

    private_class_method :install_inline, :installed_prism_version, :refuse_bundle_replacement
  end
end
