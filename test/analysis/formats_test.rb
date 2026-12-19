# frozen_string_literal: true

require_relative "../test_helper"
require_relative "../../lib/herb/analysis/partial_index"
require_relative "../../lib/herb/analysis/render_graph/builder"

require "tmpdir"

module Analysis
  class FormatsTest < Minitest::Spec
    def write(root, relative)
      path = File.join(root, relative)

      FileUtils.mkdir_p(File.dirname(path))
      File.write(path, "<div></div>\n")

      path
    end

    test "reads the format out of a filename" do
      assert_equal "html", Herb::Analysis::PartialResolution.format_of("app/views/posts/_row.html.erb")
      assert_equal "turbo_stream", Herb::Analysis::PartialResolution.format_of("app/views/posts/_row.turbo_stream.erb")
      assert_equal "html", Herb::Analysis::PartialResolution.format_of("app/views/posts/_row.html.herb")
      assert_nil Herb::Analysis::PartialResolution.format_of("app/views/posts/_row.erb")
      assert_nil Herb::Analysis::PartialResolution.format_of("app/views/posts/_row.herb")
      assert_equal "html", Herb::Analysis::PartialResolution.format_of("app/views/posts/_row.en.html.erb")
    end

    test "reads the variant out of a filename" do
      assert_equal "mobile", Herb::Analysis::PartialResolution.variant_of("app/views/posts/_row.html+mobile.erb")
      assert_equal "tablet", Herb::Analysis::PartialResolution.variant_of("app/views/posts/_row.html+tablet.herb")
      assert_nil Herb::Analysis::PartialResolution.variant_of("app/views/posts/_row.html.erb")
      assert_nil Herb::Analysis::PartialResolution.variant_of("app/views/posts/_row.erb")
    end

    test "a variant keeps the format of its base template" do
      assert_equal "html", Herb::Analysis::PartialResolution.format_of("app/views/posts/_row.html+mobile.erb")
      assert_equal "turbo_stream", Herb::Analysis::PartialResolution.format_of("app/views/posts/_row.turbo_stream+mobile.erb")
    end

    test "the plain template is preferred over a variant" do
      Dir.mktmpdir do |dir|
        views = File.join(dir, "app", "views")

        caller_file = write(views, "posts/index.html.erb")
        variant = write(views, "posts/_row.html+mobile.erb")
        plain = write(views, "posts/_row.html.erb")

        index = Herb::Analysis::PartialIndex.new([views], [caller_file, variant, plain])
        resolved = index.resolve("posts/row", caller_file)

        assert_equal [plain, variant], resolved
      end
    end

    test "a caller reaches the partial matching its own format" do
      Dir.mktmpdir do |dir|
        views = File.join(dir, "app", "views")

        html_caller = write(views, "posts/index.html.erb")
        turbo_caller = write(views, "posts/index.turbo_stream.erb")
        html_partial = write(views, "posts/_row.html.erb")
        turbo_partial = write(views, "posts/_row.turbo_stream.erb")

        index = Herb::Analysis::PartialIndex.new([views], [html_caller, turbo_caller, html_partial, turbo_partial])

        assert_equal html_partial, index.resolve("posts/row", html_caller).first
        assert_equal turbo_partial, index.resolve("posts/row", turbo_caller).first
      end
    end

    test "a formatless partial serves any caller" do
      Dir.mktmpdir do |dir|
        views = File.join(dir, "app", "views")

        turbo_caller = write(views, "posts/index.turbo_stream.erb")
        partial = write(views, "posts/_row.erb")

        index = Herb::Analysis::PartialIndex.new([views], [turbo_caller, partial])

        assert_equal partial, index.resolve("posts/row", turbo_caller).first
      end
    end

    test "a formatless partial loses to an exact format match" do
      Dir.mktmpdir do |dir|
        views = File.join(dir, "app", "views")

        turbo_caller = write(views, "posts/index.turbo_stream.erb")
        formatless = write(views, "posts/_row.erb")
        turbo_partial = write(views, "posts/_row.turbo_stream.erb")

        index = Herb::Analysis::PartialIndex.new([views], [turbo_caller, formatless, turbo_partial])

        assert_equal turbo_partial, index.resolve("posts/row", turbo_caller).first
      end
    end

    test "a variant caller keeps its own format" do
      Dir.mktmpdir do |dir|
        views = File.join(dir, "app", "views")

        caller_file = write(views, "posts/index.html+phone.erb")
        json_variant = write(views, "posts/_row.json+phone.erb")
        html_partial = write(views, "posts/_row.html.erb")

        index = Herb::Analysis::PartialIndex.new([views], [caller_file, json_variant, html_partial])

        assert_equal html_partial, index.resolve("posts/row", caller_file).first
      end
    end

    test "a variant caller still reaches its matching variant" do
      Dir.mktmpdir do |dir|
        views = File.join(dir, "app", "views")

        caller_file = write(views, "posts/index.html+phone.erb")
        variant = write(views, "posts/_row.html+phone.erb")
        plain = write(views, "posts/_row.html.erb")

        index = Herb::Analysis::PartialIndex.new([views], [caller_file, variant, plain])

        assert_equal variant, index.resolve("posts/row", caller_file).first
      end
    end

    test "reads a locale only filename as formatless" do
      assert_nil Herb::Analysis::PartialResolution.format_of("app/views/layouts/application.en.erb")
      assert_nil Herb::Analysis::PartialResolution.format_of("app/views/posts/_row.md.erb")
      assert_equal "html", Herb::Analysis::PartialResolution.format_of("app/views/layouts/application.en.html.erb")
      assert_equal "js", Herb::Analysis::PartialResolution.format_of("app/views/posts/_row.js.erb")
    end

    test "reads a locale out of a formatless filename" do
      refute Herb::Analysis::PartialResolution.has_locale?("app/views/posts/_row.erb")
      assert Herb::Analysis::PartialResolution.has_locale?("app/views/posts/_row.en.erb")
      refute Herb::Analysis::PartialResolution.has_locale?("app/views/posts/_row.html.erb")
      assert Herb::Analysis::PartialResolution.has_locale?("app/views/posts/_row.en.html.erb")
      refute Herb::Analysis::PartialResolution.has_locale?("app/views/posts/_row.html+phone.erb")
      assert Herb::Analysis::PartialResolution.has_locale?("app/views/posts/_row.en.html+phone.erb")
    end

    test "a localised formatless partial loses to the bare one" do
      Dir.mktmpdir do |dir|
        views = File.join(dir, "app", "views")

        caller_file = write(views, "posts/index.html.erb")
        localised = write(views, "posts/_row.en.erb")
        bare = write(views, "posts/_row.erb")

        index = Herb::Analysis::PartialIndex.new([views], [caller_file, localised, bare])

        assert_equal bare, index.resolve("posts/row", caller_file).first
      end
    end

    test "a locale only layout still contributes its yields" do
      Dir.mktmpdir do |dir|
        views = File.join(dir, "app", "views")

        layout = write(views, "layouts/application.en.erb")
        File.write(layout, "<html><body><%= yield %></body></html>")
        entry = write(views, "posts/index.html.erb")
        File.write(entry, "<p>hello</p>")

        index = Herb::Analysis::PartialIndex.build(dir)
        graph = Herb::Analysis::RenderGraph::Builder.new(index, resolve_layouts: true).build(index.templates)

        assert_equal [layout], graph.callers_of(entry).map(&:caller)
      end
    end

    test "a formatless caller still reaches its matching variant" do
      Dir.mktmpdir do |dir|
        views = File.join(dir, "app", "views")

        caller_file = write(views, "posts/index+phone.erb")
        variant = write(views, "posts/_row.html+phone.erb")
        plain = write(views, "posts/_row.html.erb")

        index = Herb::Analysis::PartialIndex.new([views], [caller_file, variant, plain])

        assert_equal variant, index.resolve("posts/row", caller_file).first
      end
    end

    test "resolves the same partial as the other implementations" do
      Dir.mktmpdir do |dir|
        views = File.join(dir, "app", "views")
        engine = File.join(dir, "engine", "views")

        files = [
          write(views, "posts/_row.html.erb"),
          write(views, "posts/_row.erb"),
          write(views, "posts/_row.turbo_stream.erb"),
          write(views, "posts/_row.html+phone.erb"),
          write(views, "posts/_row.turbo_stream+phone.erb"),
          write(views, "posts/_row.en.html.erb"),
          write(views, "posts/_row.json+phone.erb"),
          write(engine, "posts/_row.html.erb"),
          write(engine, "posts/_row.html+phone.erb")
        ]

        callers = [
          write(views, "posts/index.html.erb"),
          write(views, "posts/index.turbo_stream.erb"),
          write(views, "posts/index.erb"),
          write(views, "posts/index.html+phone.erb"),
          write(views, "posts/index+phone.erb"),
          write(views, "posts/index.turbo_stream+phone.erb"),
          write(engine, "posts/index.html.erb")
        ]

        index = Herb::Analysis::PartialIndex.new([views, engine], files + callers)

        actual = callers.map do |caller_file|
          resolved = index.resolve("posts/row", caller_file).first

          [caller_file.delete_prefix("#{dir}/"), resolved&.delete_prefix("#{dir}/") || "<unresolved>"]
        end

        expected = [
          ["app/views/posts/index.html.erb", "app/views/posts/_row.html.erb"],
          ["app/views/posts/index.turbo_stream.erb", "app/views/posts/_row.turbo_stream.erb"],
          ["app/views/posts/index.erb", "app/views/posts/_row.html.erb"],
          ["app/views/posts/index.html+phone.erb", "app/views/posts/_row.html+phone.erb"],
          ["app/views/posts/index+phone.erb", "app/views/posts/_row.html+phone.erb"],
          ["app/views/posts/index.turbo_stream+phone.erb", "app/views/posts/_row.turbo_stream+phone.erb"],
          ["engine/views/posts/index.html.erb", "app/views/posts/_row.html.erb"]
        ]

        assert_equal expected, actual
      end
    end

    test "extension precedence still decides when no format matches" do
      Dir.mktmpdir do |dir|
        views = File.join(dir, "app", "views")

        turbo_caller = write(views, "posts/index.turbo_stream.erb")
        html_partial = write(views, "posts/_row.html.erb")

        index = Herb::Analysis::PartialIndex.new([views], [turbo_caller, html_partial])

        assert_equal html_partial, index.resolve("posts/row", turbo_caller).first
      end
    end
  end
end
