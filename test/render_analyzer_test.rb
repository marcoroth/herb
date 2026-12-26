# frozen_string_literal: true

require_relative "test_helper"
require_relative "../lib/herb/analysis/render_analyzer"
require "tmpdir"
require "fileutils"

class RenderAnalyzerTest < Minitest::Spec
  def create_project(files = {})
    directory = Dir.mktmpdir("herb-render-check-")

    files.each do |path, content|
      full_path = File.join(directory, path)
      FileUtils.mkdir_p(File.dirname(full_path))
      File.write(full_path, content)
    end

    @directories_to_clean ||= []
    @directories_to_clean << directory

    directory
  end

  def check(directory)
    analyzer = Herb::Analysis::RenderAnalyzer.new(directory)
    analyzer.analyze
  end

  def teardown
    @directories_to_clean&.each { |directory| FileUtils.rm_rf(directory) }
  end

  test "no issues when all render calls resolve" do
    directory = create_project(
      "app/views/pages/index.html.erb" => '<%= render "shared/header" %>',
      "app/views/shared/_header.html.erb" => "<h1>Header</h1>"
    )

    result = check(directory)

    assert_empty result.unresolved
    assert_empty result.unused
    refute result.issues?
  end

  test "detects unresolved render call" do
    directory = create_project(
      "app/views/pages/index.html.erb" => '<%= render "shared/missing" %>'
    )

    result = check(directory)

    assert_equal 1, result.unresolved.count
    assert_equal "shared/missing", result.unresolved.first[:partial]
  end

  test "static_branches takes a conditional over string literals" do
    analyzer = Herb::Analysis::RenderAnalyzer.new(create_project)

    assert_equal ["posts/a", "posts/b"], analyzer.send(:static_branches, 'flag ? "posts/a" : "posts/b"')
  end

  test "static_branches takes adjacent string literals" do
    analyzer = Herb::Analysis::RenderAnalyzer.new(create_project)

    assert_equal ["posts/a", "posts/b"], analyzer.send(:static_branches, 'flag ? "posts/" "a" : "posts/b"')
    assert_empty analyzer.send(:static_branches, 'flag ? "posts/" "#{slug}" : "posts/b"')
  end

  test "static_branches rejects a conditional with a nonliteral branch" do
    analyzer = Herb::Analysis::RenderAnalyzer.new(create_project)

    assert_empty analyzer.send(:static_branches, 'flag ? "posts/a" : (other ? "posts/b" : missing_name)')
    assert_empty analyzer.send(:static_branches, 'flag ? "posts/a" : fallback')
    assert_empty analyzer.send(:static_branches, 'flag ? "posts/#{slug}" : "posts/b"')
  end

  test "static_branches takes every branch of a nested conditional" do
    analyzer = Herb::Analysis::RenderAnalyzer.new(create_project)

    assert_equal ["posts/a", "posts/b", "posts/c"], analyzer.send(:static_branches, 'flag ? "posts/a" : (other ? "posts/b" : "posts/c")')
    assert_equal ["posts/a", "posts/b", "posts/c"], analyzer.send(:static_branches, 'flag ? "posts/a" : other ? "posts/b" : "posts/c"')
  end

  test "static_branches unwraps parentheses around the conditional" do
    analyzer = Herb::Analysis::RenderAnalyzer.new(create_project)

    assert_equal ["posts/a", "posts/b"], analyzer.send(:static_branches, '(flag ? "posts/a" : "posts/b")')
    assert_equal ["posts/a", "posts/b"], analyzer.send(:static_branches, '((flag ? "posts/a" : "posts/b"))')
  end

  test "resolves a conditional wrapped in parentheses" do
    directory = create_project(
      "app/views/posts/index.html.erb" => '<%= render partial: (flag ? "posts/a" : "posts/b") %>',
      "app/views/posts/_a.html.erb" => "<div></div>",
      "app/views/posts/_b.html.erb" => "<div></div>"
    )

    result = check(directory)

    assert_empty result.unresolved
    assert_empty result.unused
  end

  test "static_branches accepts a nonliteral condition" do
    analyzer = Herb::Analysis::RenderAnalyzer.new(create_project)

    assert_equal ["posts/a", "posts/b"], analyzer.send(:static_branches, 'post.featured? && current_user.admin? ? "posts/a" : "posts/b"')
  end

  test "static_branches counts a repeated literal as two branches" do
    analyzer = Herb::Analysis::RenderAnalyzer.new(create_project)

    assert_equal ["posts/row", "posts/row"], analyzer.send(:static_branches, 'flag ? "posts/row" : "posts/row"')
  end

  test "resolves a conditional that names the same partial on both sides" do
    directory = create_project(
      "app/views/posts/index.html.erb" => '<%= render partial: flag ? "posts/row" : "posts/row" %>',
      "app/views/posts/_row.html.erb" => "<tr></tr>"
    )

    result = check(directory)

    assert_empty result.unresolved
    assert_empty result.unused
  end

  test "resolves a nested conditional where every branch is a literal" do
    directory = create_project(
      "app/views/posts/index.html.erb" => '<%= render partial: flag ? "posts/a" : (other ? "posts/b" : "posts/c") %>',
      "app/views/posts/_a.html.erb" => "<div></div>",
      "app/views/posts/_b.html.erb" => "<div></div>",
      "app/views/posts/_c.html.erb" => "<div></div>"
    )

    result = check(directory)

    assert_empty result.unresolved
    assert_empty result.unused
  end

  test "reports a conditional render whose branch is not a literal" do
    directory = create_project(
      "app/views/posts/index.html.erb" => '<%= render partial: flag ? "posts/a" : missing_name %>',
      "app/views/posts/_a.html.erb" => "<div></div>"
    )

    result = check(directory)

    assert_equal 1, result.unresolved.size
    assert_equal 'flag ? "posts/a" : missing_name', result.unresolved.first[:partial]
  end

  test "detects unused partial" do
    directory = create_project(
      "app/views/pages/index.html.erb" => "<p>Hello</p>",
      "app/views/shared/_orphan.html.erb" => "<p>Orphan</p>"
    )

    result = check(directory)

    assert_equal 1, result.unused.count

    assert_equal ["shared/orphan"], result.unused.keys
  end

  test "partial rendered from another partial is reachable" do
    directory = create_project(
      "app/views/pages/index.html.erb" => '<%= render "shared/a" %>',
      "app/views/shared/_a.html.erb" => '<%= render "shared/b" %>',
      "app/views/shared/_b.html.erb" => "<p>Leaf</p>"
    )

    result = check(directory)

    assert_empty result.unresolved
    assert_empty result.unused
  end

  test "deep transitive chain is fully reachable" do
    directory = create_project(
      "app/views/pages/index.html.erb" => '<%= render "shared/a" %>',
      "app/views/shared/_a.html.erb" => '<%= render "shared/b" %>',
      "app/views/shared/_b.html.erb" => '<%= render "shared/c" %>',
      "app/views/shared/_c.html.erb" => '<%= render "shared/d" %>',
      "app/views/shared/_d.html.erb" => "<p>Deep leaf</p>"
    )

    result = check(directory)

    assert_empty result.unresolved
    assert_empty result.unused
  end

  test "unreachable chain is entirely unused" do
    directory = create_project(
      "app/views/pages/index.html.erb" => "<p>No renders</p>",
      "app/views/shared/_orphan.html.erb" => '<%= render "shared/orphan_child" %>',
      "app/views/shared/_orphan_child.html.erb" => "<p>Child</p>"
    )

    result = check(directory)

    assert_equal 2, result.unused.count

    assert_equal ["shared/orphan", "shared/orphan_child"], result.unused.keys
  end

  test "partial only rendered from unreachable partial is unused" do
    directory = create_project(
      "app/views/pages/index.html.erb" => '<%= render "shared/used" %>',
      "app/views/shared/_used.html.erb" => "<p>Used</p>",
      "app/views/shared/_unused_parent.html.erb" => '<%= render "shared/unused_child" %>',
      "app/views/shared/_unused_child.html.erb" => "<p>Child</p>"
    )

    result = check(directory)

    assert_equal 2, result.unused.count

    assert_equal ["shared/unused_child", "shared/unused_parent"], result.unused.keys
  end

  test "multiple entry points can reach different partials" do
    directory = create_project(
      "app/views/pages/index.html.erb" => '<%= render "shared/header" %>',
      "app/views/pages/about.html.erb" => '<%= render "shared/footer" %>',
      "app/views/shared/_header.html.erb" => "<h1>Header</h1>",
      "app/views/shared/_footer.html.erb" => "<footer>Footer</footer>"
    )

    result = check(directory)

    assert_empty result.unused
  end

  test "partial reachable from one entry point but not another is still used" do
    directory = create_project(
      "app/views/pages/index.html.erb" => '<%= render "shared/sidebar" %>',
      "app/views/pages/about.html.erb" => "<p>No sidebar here</p>",
      "app/views/shared/_sidebar.html.erb" => "<aside>Sidebar</aside>"
    )

    result = check(directory)

    assert_empty result.unused
  end

  test "resolves short partial name relative to calling file directory" do
    directory = create_project(
      "app/views/posts/index.html.erb" => '<%= render "card" %>',
      "app/views/posts/_card.html.erb" => "<div>Card</div>"
    )

    result = check(directory)

    assert_empty result.unresolved
    assert_empty result.unused
  end

  test "resolves application/ fallback for short partial names" do
    directory = create_project(
      "app/views/posts/index.html.erb" => '<%= render "toolbar" %>',
      "app/views/application/_toolbar.html.erb" => "<nav>Toolbar</nav>"
    )

    result = check(directory)

    assert_empty result.unresolved
    assert_empty result.unused
  end

  test "layout render with block is detected via regex fallback" do
    directory = create_project(
      "app/views/pages/index.html.erb" => '<%= render layout: "shared/wrapper" do %>Content<% end %>',
      "app/views/shared/_wrapper.html.erb" => "<div><%= yield %></div>"
    )

    result = check(directory)

    assert_empty result.unused
  end

  test "dynamic prefix marks matching partials as reachable" do
    directory = create_project(
      "app/views/pages/index.html.erb" => '<%= render "providers/#{provider_name}" %>',
      "app/views/providers/_youtube.html.erb" => "<div>YouTube</div>",
      "app/views/providers/_vimeo.html.erb" => "<div>Vimeo</div>"
    )

    result = check(directory)

    assert_empty result.unused
  end

  test "dynamic render does not report unresolved" do
    directory = create_project(
      "app/views/pages/index.html.erb" => '<%= render "providers/#{name}" %>'
    )

    result = check(directory)

    assert_empty result.unresolved
  end

  test "render call from Ruby controller marks partial as reachable" do
    directory = create_project(
      "app/views/pages/index.html.erb" => "<p>Page</p>",
      "app/views/shared/_from_controller.html.erb" => "<p>From controller</p>",
      "app/controllers/pages_controller.rb" => 'render partial: "shared/from_controller"'
    )

    result = check(directory)

    assert_equal [], result.unused.keys
  end

  test "dynamic render from Ruby controller marks prefix partials as reachable" do
    directory = create_project(
      "app/views/pages/index.html.erb" => "<p>Page</p>",
      "app/views/cards/_basic.html.erb" => "<div>Basic</div>",
      "app/views/cards/_premium.html.erb" => "<div>Premium</div>",
      "app/controllers/pages_controller.rb" => 'render partial: "cards/#{card_type}"'
    )

    result = check(directory)

    assert_equal [], result.unused.keys
  end

  test "render in non-output ERB tag is detected via regex fallback" do
    directory = create_project(
      "app/views/pages/index.html.erb" => '<% content = render("shared/widget") %><%= content %>',
      "app/views/shared/_widget.html.erb" => "<div>Widget</div>"
    )

    result = check(directory)

    assert_empty result.unused
  end

  test "circular render references do not cause infinite loop" do
    directory = create_project(
      "app/views/pages/index.html.erb" => '<%= render "shared/a" %>',
      "app/views/shared/_a.html.erb" => '<%= render "shared/b" %>',
      "app/views/shared/_b.html.erb" => '<%= render "shared/a" %>'
    )

    result = check(directory)

    assert_empty result.unresolved
    assert_empty result.unused
  end

  test "empty project has no issues" do
    directory = create_project(
      "app/views/pages/index.html.erb" => "<p>Hello</p>"
    )

    result = check(directory)

    assert_empty result.unresolved
    assert_empty result.unused
  end

  test "mixed resolved, unresolved, and unused" do
    directory = create_project(
      "app/views/pages/index.html.erb" => '<%= render "shared/header" %><%= render "shared/missing" %>',
      "app/views/shared/_header.html.erb" => "<h1>Header</h1>",
      "app/views/shared/_unused.html.erb" => "<p>Never used</p>"
    )

    result = check(directory)

    assert_equal 1, result.unresolved.count
    assert_equal "shared/missing", result.unresolved.first[:partial]
    assert_equal 1, result.unused.count

    assert_equal ["shared/unused"], result.unused.keys
  end

  test "resolves partials with various extensions" do
    directory = create_project(
      "app/views/pages/index.html.erb" => '<%= render "shared/a" %><%= render "shared/b" %>',
      "app/views/shared/_a.html.erb" => "<p>ERB</p>",
      "app/views/shared/_b.turbo_stream.erb" => "<turbo-stream>B</turbo-stream>"
    )

    result = check(directory)

    assert_empty result.unresolved
    assert_empty result.unused
  end

  test "result tracks render call counts" do
    directory = create_project(
      "app/views/pages/index.html.erb" => '<%= render "shared/a" %><%= render "shared/b" %>',
      "app/views/shared/_a.html.erb" => "<p>A</p>",
      "app/views/shared/_b.html.erb" => "<p>B</p>"
    )

    result = check(directory)

    assert_equal 2, result.render_calls.count
    assert_equal 2, result.partial_files.count
  end

  test "result issues? returns false when clean" do
    directory = create_project(
      "app/views/pages/index.html.erb" => '<%= render "shared/header" %>',
      "app/views/shared/_header.html.erb" => "<h1>Header</h1>"
    )

    result = check(directory)

    refute result.issues?
  end

  test "result issues? returns true with unresolved" do
    directory = create_project(
      "app/views/pages/index.html.erb" => '<%= render "shared/missing" %>'
    )

    result = check(directory)

    assert result.issues?
    assert_equal 1, result.unresolved.count
    assert_equal "shared/missing", result.unresolved.first[:partial]
    assert_empty result.unused
  end

  test "result issues? returns true with unused" do
    directory = create_project(
      "app/views/pages/index.html.erb" => "<p>Hello</p>",
      "app/views/shared/_orphan.html.erb" => "<p>Orphan</p>"
    )

    result = check(directory)

    assert result.issues?
    assert_empty result.unresolved
    assert_equal 1, result.unused.count

    assert_equal ["shared/orphan"], result.unused.keys
  end

  test "fully_resolvable? returns true when all partials resolve statically" do
    directory = create_project(
      "app/views/pages/index.html.erb" => '<%= render "shared/header" %>',
      "app/views/shared/_header.html.erb" => '<%= render "shared/logo" %>',
      "app/views/shared/_logo.html.erb" => "<img src='logo.png'>"
    )

    analyzer = Herb::Analysis::RenderAnalyzer.new(directory)

    assert analyzer.fully_resolvable?("app/views/pages/index.html.erb")
  end

  test "fully_resolvable? returns false when a partial is missing" do
    directory = create_project(
      "app/views/pages/index.html.erb" => '<%= render "shared/header" %>',
      "app/views/shared/_header.html.erb" => '<%= render "shared/missing" %>'
    )

    analyzer = Herb::Analysis::RenderAnalyzer.new(directory)

    refute analyzer.fully_resolvable?("app/views/pages/index.html.erb")
  end

  test "fully_resolvable? returns false with dynamic render" do
    directory = create_project(
      "app/views/pages/index.html.erb" => "<%= render @product %>"
    )

    analyzer = Herb::Analysis::RenderAnalyzer.new(directory)

    refute analyzer.fully_resolvable?("app/views/pages/index.html.erb")
  end

  test "fully_resolvable? returns false with interpolated partial path" do
    directory = create_project(
      "app/views/pages/index.html.erb" => '<%= render "cards/#{card_type}" %>'
    )

    analyzer = Herb::Analysis::RenderAnalyzer.new(directory)

    refute analyzer.fully_resolvable?("app/views/pages/index.html.erb")
  end

  test "fully_resolvable? returns true for file with no render calls" do
    directory = create_project(
      "app/views/pages/index.html.erb" => "<p>Hello</p>"
    )

    analyzer = Herb::Analysis::RenderAnalyzer.new(directory)

    assert analyzer.fully_resolvable?("app/views/pages/index.html.erb")
  end

  test "fully_resolvable? returns true for deeply nested chain that fully resolves" do
    directory = create_project(
      "app/views/pages/index.html.erb" => '<%= render "shared/a" %>',
      "app/views/shared/_a.html.erb" => '<%= render "shared/b" %>',
      "app/views/shared/_b.html.erb" => '<%= render "shared/c" %>',
      "app/views/shared/_c.html.erb" => '<%= render "shared/d" %>',
      "app/views/shared/_d.html.erb" => "<p>Leaf</p>"
    )

    analyzer = Herb::Analysis::RenderAnalyzer.new(directory)

    assert analyzer.fully_resolvable?("app/views/pages/index.html.erb")
  end

  test "fully_resolvable? returns false when deeply nested partial is missing" do
    directory = create_project(
      "app/views/pages/index.html.erb" => '<%= render "shared/a" %>',
      "app/views/shared/_a.html.erb" => '<%= render "shared/b" %>',
      "app/views/shared/_b.html.erb" => '<%= render "shared/c" %>',
      "app/views/shared/_c.html.erb" => '<%= render "shared/missing" %>'
    )

    analyzer = Herb::Analysis::RenderAnalyzer.new(directory)

    refute analyzer.fully_resolvable?("app/views/pages/index.html.erb")
  end
end
