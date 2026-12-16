# frozen_string_literal: true

require_relative "../test_helper"
require_relative "../snapshot_utils"
require_relative "../../lib/herb/engine"

require "tmpdir"
require "fileutils"

module Engine
  class RenderNodesTest < Minitest::Spec
    include SnapshotUtils

    def setup
      @project_path = Dir.mktmpdir("herb_render_test")
      @view_root = File.join(@project_path, "app", "views")
      FileUtils.mkdir_p(File.join(@view_root, "posts"))
      FileUtils.mkdir_p(File.join(@view_root, "shared"))

      File.write(File.join(@view_root, "shared", "_header.html.erb"), "<header>Header</header>")
      File.write(File.join(@view_root, "shared", "_footer.html.erb"), "<footer>Footer</footer>")
      File.write(File.join(@view_root, "posts", "_card.html.erb"), "<div>Card</div>")
    end

    def teardown
      FileUtils.rm_rf(@project_path)
    end

    def compile(template, **)
      Herb::Engine.new(
        template,
        filename: "app/views/posts/show.html.erb",
        project_path: @project_path,
        **
      )
    end

    def render_diagnostics(template, **_options)
      result = Herb.parse(template, render_nodes: true)

      validator = Herb::Engine::Validators::RenderValidator.new

      validator.inherit_context(
        Herb::Visitor::Context.new(
          file_path: "app/views/posts/show.html.erb",
          project_path: @project_path
        )
      )

      result.value.accept(validator)

      validator.diagnostics
    end

    def flat_project_diagnostics(partial)
      root = Dir.mktmpdir("herb_render_flat")

      begin
        FileUtils.mkdir_p(File.join(root, "posts"))
        File.write(File.join(root, "posts", "_card.html.erb"), "<div>Card</div>")

        result = Herb.parse(%(<%= render "#{partial}" %>), render_nodes: true)
        validator = Herb::Engine::Validators::RenderValidator.new

        validator.inherit_context(
          Herb::Visitor::Context.new(
            file_path: "posts/show.html.erb",
            project_path: Pathname.new(root)
          )
        )

        result.value.accept(validator)

        validator.diagnostics
      ensure
        FileUtils.rm_rf(root)
      end
    end

    test "resolves a partial in a project that does not keep templates in app/views" do
      assert_empty flat_project_diagnostics("posts/card")
    end

    test "still reports a missing partial in a project that does not keep templates in app/views" do
      diagnostics = flat_project_diagnostics("posts/nope")

      assert_equal 1, diagnostics.size

      assert_equal %(Partial 'posts/nope' could not be resolved.
     Looked in:
       - posts/_nope.html.erb
       - posts/_nope.html.herb
       - posts/_nope.erb
       - posts/_nope.herb
       - posts/_nope.turbo_stream.erb
       - posts/_nope.turbo_stream.herb
     Did you mean: 'posts/card'?
), diagnostics.first.message
    end

    test "no diagnostics for existing partial" do
      diagnostics = render_diagnostics('<%= render "shared/header" %>')

      assert_empty diagnostics
    end

    test "no diagnostics for existing relative partial" do
      diagnostics = render_diagnostics('<%= render "card" %>')

      assert_empty diagnostics
    end

    test "warns when partial cannot be resolved" do
      diagnostics = render_diagnostics('<%= render "nonexistent/missing" %>')

      assert_equal 1, diagnostics.length
      assert_equal :error, diagnostics.first.severity

      assert_equal %(Partial 'nonexistent/missing' could not be resolved.
     Looked in:
       - app/views/nonexistent/_missing.html.erb
       - app/views/nonexistent/_missing.html.herb
       - app/views/nonexistent/_missing.erb
       - app/views/nonexistent/_missing.herb
       - app/views/nonexistent/_missing.turbo_stream.erb
       - app/views/nonexistent/_missing.turbo_stream.herb
), diagnostics.first.message
      assert_equal "RenderUnresolved", diagnostics.first.code
    end

    test "warns for dynamic render calls" do
      diagnostics = render_diagnostics("<%= render @product %>")

      assert_equal 1, diagnostics.length
      assert_equal :warning, diagnostics.first.severity

      assert_equal %(Dynamic render call cannot be statically resolved), diagnostics.first.message
      assert_equal "RenderDynamic", diagnostics.first.code
    end

    test "warns for a render call with an interpolated partial string" do
      diagnostics = render_diagnostics('<%= render "posts/#{kind}", post: post %>')

      assert_equal 1, diagnostics.length
      assert_equal :warning, diagnostics.first.severity
      assert_equal "RenderDynamic", diagnostics.first.code
    end

    test "warns for a render call with an interpolated partial keyword" do
      diagnostics = render_diagnostics('<%= render partial: "posts/#{kind}", locals: { post: post } %>')

      assert_equal 1, diagnostics.length
      assert_equal :warning, diagnostics.first.severity
      assert_equal "RenderDynamic", diagnostics.first.code
    end

    test "warns for a render call interpolating an instance variable without braces" do
      diagnostics = render_diagnostics('<%= render "posts/#@kind", post: post %>')

      assert_equal 1, diagnostics.length
      assert_equal :warning, diagnostics.first.severity
      assert_equal "RenderDynamic", diagnostics.first.code
    end

    test "warns for an interpolated partial string after a single quoted adjacent literal" do
      diagnostics = render_diagnostics(%q(<%= render 'posts/' "#{kind}", post: post %>))

      assert_equal 1, diagnostics.length
      assert_equal :warning, diagnostics.first.severity
      assert_equal "RenderDynamic", diagnostics.first.code
    end

    test "resolves a single quoted partial string as a literal path" do
      diagnostics = render_diagnostics("<%= render 'posts/\#{kind}' %>")

      assert_equal 1, diagnostics.length
      assert_equal :error, diagnostics.first.severity
      assert_equal "RenderUnresolved", diagnostics.first.code
    end

    test "no diagnostics for adjacent partial string literals that resolve" do
      diagnostics = render_diagnostics('<%= render "posts/" "card" %>')

      assert_empty diagnostics
    end

    test "no diagnostics for keyword partial that exists" do
      diagnostics = render_diagnostics('<%= render partial: "shared/header" %>')

      assert_empty diagnostics
    end

    test "warns for keyword partial that does not exist" do
      diagnostics = render_diagnostics('<%= render partial: "missing/partial" %>')

      assert_equal 1, diagnostics.length

      assert_equal %(Partial 'missing/partial' could not be resolved.
     Looked in:
       - app/views/missing/_partial.html.erb
       - app/views/missing/_partial.html.herb
       - app/views/missing/_partial.erb
       - app/views/missing/_partial.herb
       - app/views/missing/_partial.turbo_stream.erb
       - app/views/missing/_partial.turbo_stream.herb
), diagnostics.first.message
    end

    test "render validator is not run during normal compilation" do
      engine = Herb::Engine.new(
        '<%= render "nonexistent" %>',
        filename: "app/views/posts/show.html.erb",
        project_path: @project_path
      )

      refute_nil engine.src
    end

    test "no validation when filename is not provided" do
      result = Herb.parse('<%= render "nonexistent" %>', render_nodes: true)

      validator = Herb::Engine::Validators::RenderValidator.new

      validator.inherit_context(Herb::Visitor::Context.new(project_path: @project_path))

      result.value.accept(validator)

      assert_empty validator.diagnostics
    end

    test "compiled output is identical with or without framework" do
      template = '<%= render "shared/header" %>'

      without = Herb::Engine.new(template)
      with = compile(template)

      assert_equal without.src, with.src
    end

    test "no crash for render with file keyword" do
      diagnostics = render_diagnostics('<%= render file: "shared/header" %>')

      assert_kind_of Array, diagnostics
    end

    test "no crash for render with inline keyword" do
      diagnostics = render_diagnostics('<%= render inline: "<p>Hello</p>" %>')

      assert_kind_of Array, diagnostics
    end

    test "no crash for render with plain keyword" do
      diagnostics = render_diagnostics('<%= render plain: "Hello" %>')

      assert_kind_of Array, diagnostics
    end

    test "no crash for render with collection keyword" do
      diagnostics = render_diagnostics('<%= render partial: "shared/header", collection: @items %>')

      assert_empty diagnostics
    end

    test "no crash for render with layout keyword and block" do
      diagnostics = render_diagnostics('<%= render layout: "shared/header" do %>Content<% end %>')

      assert_kind_of Array, diagnostics
    end

    class ListingResolver
      Resolved = Herb::Analysis::PartialResolver::Resolved

      attr_reader :asked

      def initialize(known)
        @known = known
        @asked = []
      end

      def resolve(name, from: nil, format: nil)
        @asked << [:resolve, name, from.to_s, format]

        @known.include?(name) ? Resolved.new(path: Pathname.new("/elsewhere/_#{File.basename(name)}.html.erb"), identifier: "elsewhere/_#{File.basename(name)}.html.erb") : nil
      end

      def candidates(name, from: nil)
        @asked << [:candidates, name, from.to_s]

        [Pathname.new("/elsewhere/#{name}")]
      end

      def similar(name, from: nil, limit: 3)
        @asked << [:similar, name, from.to_s]

        @known.first(limit)
      end

      def identifier_for(path)
        path.to_s.delete_prefix("/")
      end
    end

    def diagnostics_with(resolver, template)
      result = Herb.parse(template, render_nodes: true)
      validator = Herb::Engine::Validators::RenderValidator.new

      validator.inherit_context(Herb::Visitor::Context.new(file_path: "app/views/posts/show.html.erb", project_path: @project_path, resolver: resolver))
      result.value.accept(validator)

      validator.diagnostics
    end

    test "a resolver from the context answers whether a partial exists" do
      resolver = ListingResolver.new(["engine/widget"])

      assert_empty diagnostics_with(resolver, '<%= render "engine/widget" %>')
      assert_equal [[:resolve, "engine/widget", "app/views/posts/show.html.erb", nil]], resolver.asked
    end

    test "a resolver from the context supplies the places looked and the suggestions" do
      diagnostics = diagnostics_with(ListingResolver.new(["engine/widget"]), '<%= render "engine/gadget" %>')

      assert_equal 1, diagnostics.length
      assert_equal "RenderUnresolved", diagnostics.first.code
      assert_equal "Partial 'engine/gadget' could not be resolved.\n     Looked in:\n       - elsewhere/engine/gadget\n     Did you mean: 'engine/widget'?\n", diagnostics.first.message
    end
  end
end
