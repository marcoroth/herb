# frozen_string_literal: true

source "https://rubygems.org"

gemspec

gem "prism", github: "ruby/prism", tag: "v2.3.0"

gem "actionview", "~> 8.1", require: "action_view"
gem "benchmark"
gem "charm"
gem "cruise", "~> 0.4"
# TODO: Always install `css_inline` once it supports Ruby 4.1.
install_if -> { RUBY_VERSION < "4.1" } do
  gem "css_inline", "~> 0.21"
end
gem "digest", "~> 3.2"
gem "erubi"
# TODO: Drop `ffi` once it ships precompiled gems for Ruby 4.1.
gem "ffi", "~> 1.17", force_ruby_platform: true
gem "irb", "~> 1.18"
gem "lightningcss", "~> 1.33", ">= 1.33.0.4"
gem "lz_string"
gem "maxitest", "~> 6.0"
gem "minitest-difftastic", "~> 0.2"
gem "nokogiri", "~> 1.20"
gem "oxc", "~> 0.164.0"
gem "parallel", "~> 1.27"
gem "rake", "~> 13.4"
gem "rake-compiler", "~> 1.3"
gem "rake-cross-compiler", github: "marcoroth/rake-cross-compiler"
gem "rbs", "~> 4.2"
gem "rbs-inline", "~> 0.14"
gem "reactionview", github: "marcoroth/reactionview", branch: "herb-v0.11"
gem "reline", "~> 0.7"
gem "rolldown", "~> 1.6"
# TODO: Move `rubocop` and `rubocop-performance` back here from `gemfiles/rubocop.gemfile` once https://github.com/rubocop/rubocop-ast/pull/420 is released.
gem "sorbet"
gem "steep", "~> 2.1"
gem "turbo-rails", "~> 2.0", require: false
gem "webrick", "~> 1.9", require: false
gem "websocket", "~> 1.2"
gem "yerba", "~> 0.11"
