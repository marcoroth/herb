# frozen_string_literal: true

require_relative "../test_helper"
require_relative "../../lib/herb/analysis/partial_index"
require_relative "../../lib/herb/analysis/render_graph/builder"

require "tmpdir"
require "fileutils"

class RenderGraphBuilderTest < Minitest::Spec
  def setup
    @project_path = Dir.mktmpdir("herb_render_graph_builder_test")
    @view_root = File.join(@project_path, "app", "views", "posts")
    FileUtils.mkdir_p(@view_root)
  end

  def teardown
    FileUtils.rm_rf(@project_path)
  end

  def write(name, content)
    path = File.join(@view_root, name)
    File.write(path, content)
    path
  end

  def builder
    Herb::Analysis::RenderGraph::Builder.new(Herb::Analysis::PartialIndex.build(@project_path))
  end

  def collect(file, source)
    sites = {}
    collected = builder.collect_call_sites(file, source, sites)

    [sites, collected]
  end

  test "records a call site of a variant template against the partial of the same variant" do
    write("_row.html.erb", "<tr></tr>")
    phone = write("_row.html+phone.erb", "<tr></tr>")
    entry = write("index.html+phone.erb", '<%= render "posts/row" %>')

    sites, = collect(entry, File.read(entry))

    assert_equal [phone], sites.keys
  end

  test "records the ancestors a partial is rendered under" do
    write("_row.html.erb", "<tr></tr>")
    entry = write("index.html.erb", '<table><tbody><%= render "posts/row" %></tbody></table>')

    sites, = collect(entry, File.read(entry))

    assert_equal ["table", "tbody"], sites.values.flatten.first.ancestors
  end

  test "records the locals a call site passes" do
    write("_row.html.erb", "<tr></tr>")
    entry = write("index.html.erb", '<%= render "posts/row", post: post, index: index %>')

    sites, = collect(entry, File.read(entry))

    assert_equal ["post", "index"], sites.values.flatten.first.locals
  end

  test "records call sites in postfix conditionals and ternaries" do
    row = write("_row.html.erb", "<tr></tr>")
    empty = write("_empty.html.erb", "<tr></tr>")
    entry = write("index.html.erb", <<~ERB)
      <%= render "posts/row", post: post if post %>
      <%= render "posts/empty" unless post %>
      <%= post ? render("posts/row", index: index) : (render "posts/empty", title: "None") %>
    ERB

    sites, collected = collect(entry, File.read(entry))

    assert_equal({ row => [["post"], ["index"]], empty => [[], ["title"]] }, sites.transform_values { |calls| calls.map(&:locals) })
    assert_equal 0, collected.unresolved
  end

  test "captures a static class attribute from an ancestor" do
    write("_row.html.erb", "<tr></tr>")
    entry = write("index.html.erb", '<table class="grid"><%= render "posts/row" %></table>')

    sites, = collect(entry, File.read(entry))

    assert_equal [{ "class" => "grid" }], sites.values.flatten.first.ancestor_attributes
  end

  test "captures a static encoding attribute from an ancestor" do
    write("_row.html.erb", "<p></p>")
    entry = write("index.html.erb", '<math><annotation-xml encoding="text/html" id="note"><%= render "posts/row" %></annotation-xml></math>')

    sites, = collect(entry, File.read(entry))

    assert_equal [{}, { "encoding" => "text/html" }], sites.values.flatten.first.ancestor_attributes
  end

  test "counts a render it cannot resolve to a partial" do
    entry = write("index.html.erb", '<%= render "posts/missing" %>')

    sites, collected = collect(entry, File.read(entry))

    assert_empty sites
    assert_equal 1, collected.unresolved
  end

  test "counts a dynamic render as unresolved" do
    entry = write("index.html.erb", "<%= render @post %>")

    _, collected = collect(entry, File.read(entry))

    assert_equal 1, collected.unresolved
  end

  test "marks a template containing html as a document root" do
    entry = write("index.html.erb", '<html><body><%= render "posts/row" %></body></html>')

    _, collected = collect(entry, File.read(entry))

    assert collected.document_root
  end

  test "does not mark a partial as a document root" do
    entry = write("_row.html.erb", '<tr><%= render "posts/cell" %></tr>')

    _, collected = collect(entry, File.read(entry))

    refute collected.document_root
  end

  test "records the root tags a template renders" do
    entry = write("_row.html.erb", "<tr></tr><td></td>")

    _, collected = collect(entry, File.read(entry))

    assert_equal ["tr", "td"], collected.roots.tags
  end

  test "separates root tags that sit behind a conditional" do
    entry = write("_row.html.erb", "<tr></tr><% if admin? %><td></td><% end %>")

    _, collected = collect(entry, File.read(entry))

    assert_equal ["tr"], collected.roots.tags
    assert_equal ["td"], collected.roots.conditional_tags
  end

  test "skips a template that renders nothing" do
    entry = write("index.html.erb", "<div>static</div>")

    sites, collected = collect(entry, File.read(entry))

    assert_empty sites
    assert_equal 0, collected.unresolved
  end

  test "builds a graph over every template" do
    write("_row.html.erb", "<tr></tr>")
    write("index.html.erb", '<html><table><%= render "posts/row" %></table></html>')

    index = Herb::Analysis::PartialIndex.build(@project_path)
    graph = Herb::Analysis::RenderGraph::Builder.new(index).build(index.templates)

    assert_equal 1, graph.size
    assert_equal :always, graph.context_of(File.join(@view_root, "_row.html.erb")).ancestor_verdict([], "table")
  end

  def write_layout(name, content)
    path = File.join(@project_path, "app", "views", "layouts", name)
    FileUtils.mkdir_p(File.dirname(path))
    File.write(path, content)
    path
  end

  def graph_for(resolve_layouts: true)
    index = Herb::Analysis::PartialIndex.build(@project_path)

    Herb::Analysis::RenderGraph::Builder.new(index, resolve_layouts: resolve_layouts).build(index.templates)
  end

  test "prefixes a partial context with the ancestors from its layout" do
    write_layout("application.html.erb", "<html><body><main><%= yield %></main></body></html>")
    write("index.html.erb", '<table><%= render "posts/row" %></table>')
    row = write("_row.html.erb", "<tr></tr>")

    assert_equal [["html", "body", "main", "table"]], graph_for.context_of(row).chains.map(&:tags)
  end

  test "resolves the context once a layout supplies the document root" do
    write_layout("application.html.erb", "<html><body><%= yield %></body></html>")
    write("index.html.erb", '<table><%= render "posts/row" %></table>')
    row = write("_row.html.erb", "<tr></tr>")

    context = graph_for.context_of(row)

    assert context.resolved
    assert_equal :never, context.ancestor_verdict([], "form")
  end

  test "leaves the context unresolved when layouts are not resolved" do
    write_layout("application.html.erb", "<html><body><%= yield %></body></html>")
    write("index.html.erb", '<table><%= render "posts/row" %></table>')
    row = write("_row.html.erb", "<tr></tr>")

    context = graph_for(resolve_layouts: false).context_of(row)

    refute context.resolved
    assert_equal :unknown, context.ancestor_verdict([], "form")
  end

  test "prefers a directory layout over the application layout" do
    write_layout("application.html.erb", "<html><body><%= yield %></body></html>")
    write_layout("posts.html.erb", "<html><section><%= yield %></section></html>")
    write("index.html.erb", '<%= render "posts/row" %>')
    row = write("_row.html.erb", "<tr></tr>")

    assert_equal ["html", "section"], graph_for.context_of(row).chains.first.tags
  end

  test "a layout without a yield contributes no call sites" do
    write_layout("application.html.erb", "<html><body><%= yield %></body></html>")
    write_layout("posts.html.erb", "<html><section></section></html>")
    entry = write("index.html.erb", "<p>hello</p>")

    assert_empty graph_for.callers_of(entry)
  end

  test "a layout of another format does not block the fallback" do
    layout = write_layout("application.html.erb", "<html><body><%= yield %></body></html>")
    write_layout("posts.turbo_stream.erb", "<turbo-stream></turbo-stream>")
    entry = write("index.html.erb", "<p>hello</p>")

    assert_equal layout, graph_for.callers_of(entry).first.caller
  end

  test "a layout matching the caller format wins its name" do
    write_layout("application.html.erb", "<html><body><%= yield %></body></html>")
    turbo = write_layout("posts.turbo_stream.erb", "<turbo-stream><%= yield %></turbo-stream>")
    entry = write("index.turbo_stream.erb", "<p>hello</p>")

    assert_equal turbo, graph_for.callers_of(entry).first.caller
  end

  test "records the layout as the caller" do
    write_layout("application.html.erb", "<html><body><%= yield %></body></html>")
    entry = write("index.html.erb", "<p>hello</p>")

    call_site = graph_for.callers_of(entry).first

    assert_equal "layout", call_site.via
    assert_equal File.join(@project_path, "app", "views", "layouts", "application.html.erb"), call_site.caller
  end

  test "does not give a layout a layout of its own" do
    layout = write_layout("application.html.erb", "<html><body><%= yield %></body></html>")

    assert_empty graph_for.callers_of(layout)
  end

  test "does not give a partial a layout" do
    write_layout("application.html.erb", "<html><body><%= yield %></body></html>")
    row = write("_row.html.erb", "<tr></tr>")

    assert_empty graph_for.callers_of(row)
  end

  test "ignores a yield that names a content area" do
    write_layout("application.html.erb", "<html><body><%= yield :sidebar %></body></html>")
    entry = write("index.html.erb", "<p>hello</p>")

    assert_empty graph_for.callers_of(entry)
  end

  test "records a template it could not read as skipped" do
    index = Herb::Analysis::PartialIndex.build(@project_path)
    graph = Herb::Analysis::RenderGraph::Builder.new(index).build([File.join(@view_root, "missing.html.erb")])

    assert_equal 1, graph.skipped_file_count
    refute graph.complete?
  end
end
