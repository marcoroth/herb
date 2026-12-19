# frozen_string_literal: true

LOAD_PATHS = [File.expand_path("../../../lib", __dir__), File.expand_path("../lib", __dir__)].freeze
$LOAD_PATH.unshift(*LOAD_PATHS)

require "fileutils"
require "maxitest/autorun"
require "open3"
require "rubocop/herb"
require "tmpdir"

Minitest::Spec::DSL.send(:alias_method, :test, :it)

module RuboCopHerbTestHelpers
  def setup
    super
    @directory = Dir.mktmpdir("rubocop-herb")
  end

  def teardown
    FileUtils.remove_entry(@directory)
    super
  end

  def run_rubocop(*args)
    command = [Gem.ruby, *LOAD_PATHS.map { |path| "-I#{path}" }, Gem.bin_path("rubocop", "rubocop"), "--cache", "false", *args]
    output, error, status = Open3.capture3(*command, chdir: @directory)

    [output, error, status.exitstatus]
  end

  def write_config(cops)
    write(".rubocop.yml", <<~YAML)
      plugins:
        - rubocop-herb
      AllCops:
        DisabledByDefault: true
        SuggestExtensions: false
      #{cops}
    YAML
  end

  def write(path, contents)
    File.write(File.join(@directory, path), contents)
  end

  def read(path)
    File.read(File.join(@directory, path))
  end
end
