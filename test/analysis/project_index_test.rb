# frozen_string_literal: true

require_relative "../test_helper"
require_relative "../../lib/herb/analysis/project_index"

require "tmpdir"
require "fileutils"

class ProjectIndexTest < Minitest::Spec
  def setup
    @project_path = Dir.mktmpdir("herb_project_index_test")
    @view_root = File.join(@project_path, "app", "views", "posts")
    FileUtils.mkdir_p(@view_root)
  end

  def teardown
    FileUtils.rm_rf(@project_path)
  end

  def write(name, content)
    path = File.join(@view_root, name)
    FileUtils.mkdir_p(File.dirname(path))
    File.write(path, content)
    path
  end

  def write_layout(content, name: "application")
    path = File.join(@project_path, "app", "views", "layouts", "#{name}.html.erb")
    FileUtils.mkdir_p(File.dirname(path))
    File.write(path, content)
    path
  end

  def indexed
    project = Herb::Analysis::ProjectIndex.new(@project_path)
    project.index_all
    project
  end

  def reindexed
    Herb::Analysis::ProjectIndex.new(@project_path).tap(&:index_all)
  end

  test "indexes partials and call sites" do
    write("index.html.erb", '<table><%= render "posts/row", post: post %></table>')
    row = write("_row.html.erb", "<tr></tr>")

    project = indexed

    assert_equal 1, project.partials.size
    assert_equal 1, project.graph.size
    assert_equal :always, project.graph.context_of(row).ancestor_verdict([], "table")
  end

  test "re-analyzes only the changed template" do
    entry = write("index.html.erb", '<html><body><table><%= render "posts/row", post: post %></table></body></html>')
    row = write("_row.html.erb", "<tr></tr>")

    project = indexed
    File.write(entry, '<html><body><form><%= render "posts/row", post: post %></form></body></html>')

    assert project.handle_change(entry)
    assert_equal :never, project.graph.context_of(row).ancestor_verdict([], "table")
    assert_equal :always, project.graph.context_of(row).ancestor_verdict([], "form")
  end

  test "reports a change when only the root tags of a template changed" do
    entry = write("index.html.erb", "<div><%= yield :aside %></div>")
    project = indexed

    assert project.handle_change(entry, "<section><%= yield :aside %></section>")
    refute project.handle_change(entry, '<section class="wide"><%= yield :aside %></section>')
    assert project.remove(entry)
    refute project.remove(entry)
  end

  test "refreshes the root tags of a changed template" do
    row = write("_row.html.erb", "<tr></tr>")
    project = indexed

    assert_equal ["tr"], project.graph.roots_of(row).tags

    project.handle_change(row, "<% content_for :aside do %><tr></tr><% end %><section></section>")

    assert_equal ["section"], project.graph.roots_of(row).tags
  end

  {
    "moves into a detached block" => ["<html></html>", "<% content_for :aside do %><html></html><% end %>", :never, :always],
    "is removed" => ["<html></html>", "<p></p>", :never, :always],
    "is added" => ["<p></p>", "<html></html>", :always, :never],
  }.each do |change, (before, after, verdict_before, verdict_after)|
    test "lands in the same state as a full reindex when the document root #{change}" do
      write("index.html.erb", '<div><%= render "posts/row" %></div>')
      row = write("_row.html.erb", before)

      project = indexed

      assert_equal verdict_before, project.graph.context_of(row).ancestor_verdict([], "div")

      File.write(row, after)
      project.handle_change(row)

      assert_equal verdict_after, project.graph.context_of(row).ancestor_verdict([], "div")
      assert_equal reindexed.graph.to_h, project.graph.to_h
    end
  end

  test "reports a change when only the document root changed" do
    before = "<html></html><%= yield %>"
    after = "<span></span><%= yield %>"
    entry = write("index.html.erb", before)
    project = indexed

    refute project.handle_change(entry, before)
    assert project.handle_change(entry, after)
    refute project.handle_change(entry, after)
    assert project.handle_change(entry, before)
  end

  test "lands in the same state as a full reindex after a change" do
    entry = write("index.html.erb", '<table><%= render "posts/row", post: post %></table>')
    write("_row.html.erb", "<tr></tr>")

    project = indexed
    File.write(entry, '<form><%= render "posts/row", post: post %></form>')
    project.handle_change(entry)

    assert_equal reindexed.graph.to_h, project.graph.to_h
  end

  test "keeps the layout call sites of an unchanged layout" do
    layout = write_layout("<body><%= yield %></body>")
    index = write("index.html.erb", "<p></p>")
    project = indexed

    refute project.handle_change(layout)
    assert_equal [layout], project.graph.callers_of(index).map(&:caller)
    assert_equal reindexed.graph.to_h, project.graph.to_h
  end

  {
    "ancestors" => "<body><main><%= yield %></main></body>",
    "ancestor attributes" => '<body class="wide"><%= yield %></body>',
    "location" => "<body>\n  <%= yield %>\n</body>",
    "opaque wrapper" => "<body><%= content_tag wrapper do %><%= yield %><% end %></body>",
    "detached block" => "<body><% content_for :main do %><%= yield %><% end %></body>",
    "number of yields" => "<body><%= yield %><main><%= yield %></main></body>",
    "last yield" => "<body></body>",
  }.each do |change, after|
    test "lands in the same state as a full reindex when the #{change} of a layout changed" do
      layout = write_layout("<body><%= yield %></body>")
      index = write("index.html.erb", "<p></p>")
      project = indexed

      project.graph.context_of(index)
      File.write(layout, after)

      assert project.handle_change(layout)
      refute project.handle_change(layout)

      expected = reindexed.graph

      assert_equal expected.to_h, project.graph.to_h
      assert_equal expected.context_of(index).chains.map(&:tags), project.graph.context_of(index).chains.map(&:tags)
    end
  end

  test "keeps the layout call sites when the partials rendered by the layout changed" do
    layout = write_layout('<body><%= render "posts/row" %><%= yield %></body>')
    index = write("index.html.erb", "<p></p>")
    row = write("_row.html.erb", "<tr></tr>")
    project = indexed

    File.write(layout, "<body><%= yield %></body>")

    assert project.handle_change(layout)
    assert_equal [layout], project.graph.callers_of(index).map(&:caller)
    assert_empty project.graph.callers_of(row)
    assert_equal reindexed.graph.to_h, project.graph.to_h
  end

  test "restores the layout call sites when a layout yields again" do
    layout = write_layout("<body><%= yield %></body>")
    index = write("index.html.erb", "<p></p>")
    project = indexed

    assert project.handle_change(layout, "<body></body>")
    assert_empty project.graph.callers_of(index)

    assert project.handle_change(layout)
    refute project.handle_change(layout)
    assert_equal [layout], project.graph.callers_of(index).map(&:caller)
    assert_equal reindexed.graph.to_h, project.graph.to_h
  end

  test "adds layout call sites only to the views using the layout that starts to yield" do
    application = write_layout("<body><%= yield %></body>")
    posts = write_layout("<body></body>", name: "posts")
    index = write("index.html.erb", "<p></p>")
    home = write("../home/index.html.erb", "<p></p>").then { |path| File.expand_path(path) }
    project = indexed

    assert_empty project.graph.callers_of(index)

    File.write(posts, "<main><%= yield %></main>")

    assert project.handle_change(posts)
    assert_equal [posts], project.graph.callers_of(index).map(&:caller)
    assert_equal [application], project.graph.callers_of(home).map(&:caller)
    assert_equal reindexed.graph.to_h, project.graph.to_h
  end

  test "moves views to a more specific layout added after the initial index" do
    write_layout("<body><%= yield %></body>")
    index = write("index.html.erb", "<p></p>")
    project = indexed
    posts = write_layout("<main><%= yield %></main>", name: "posts")

    assert project.handle_change(posts)
    assert_equal [posts], project.graph.callers_of(index).map(&:caller)
    assert_equal reindexed.graph.to_h, project.graph.to_h
  end

  test "adds the layout call sites of a view added after the initial index" do
    layout = write_layout("<body><%= yield %></body>")
    project = indexed
    index = write("index.html.erb", "<p></p>")

    assert project.handle_change(index)
    refute project.handle_change(index)
    assert_equal [layout], project.graph.callers_of(index).map(&:caller)
    assert_equal reindexed.graph.to_h, project.graph.to_h
  end

  test "restores the layout call sites of a view that was deleted and created again" do
    write_layout("<body><%= yield %></body>")
    index = write("index.html.erb", "<p></p>")
    project = indexed

    assert project.remove(index)
    assert project.handle_change(index)
    assert_equal reindexed.graph.to_h, project.graph.to_h
  end

  test "adds the unsaved yield of a layout to a view added after the initial index" do
    layout = write_layout("<body></body>")
    project = indexed
    index = write("index.html.erb", "<p></p>")

    project.handle_change(layout, "<main><%= yield %></main>")

    assert project.handle_change(index)
    assert_equal [["main"]], project.graph.callers_of(index).map(&:ancestors)
  end

  test "detaches views from their layout when a more specific layout without a yield is added" do
    write_layout("<body><%= yield %></body>")
    index = write("index.html.erb", "<p></p>")
    project = indexed
    posts = write_layout("<main></main>", name: "posts")

    assert project.handle_change(posts)
    refute project.handle_change(posts)
    assert_empty project.graph.callers_of(index)
    assert_equal reindexed.graph.to_h, project.graph.to_h
  end

  test "reports no change when an added layout is not used by any view" do
    write_layout("<body><%= yield %></body>")
    write("index.html.erb", "<p></p>")
    project = indexed

    refute project.handle_change(write_layout("<body></body>", name: "comments"))
    assert_equal reindexed.graph.to_h, project.graph.to_h
  end

  test "moves views to the next matching layout when their layout is deleted" do
    application = write_layout("<body><%= yield %></body>")
    posts = write_layout("<main><%= yield %></main>", name: "posts")
    index = write("index.html.erb", "<p></p>")
    project = indexed

    File.delete(posts)

    assert project.remove(posts)
    refute project.remove(posts)
    assert_equal [application], project.graph.callers_of(index).map(&:caller)
    assert_equal reindexed.graph.to_h, project.graph.to_h
  end

  test "reports no change and keeps the contexts for an unchanged template that renders partials" do
    write("show.html.erb", '<table><%= render "posts/row" %></table>')
    entry = write("index.html.erb", '<table><%= render "posts/row" %></table><%= render "posts/missing" %>')
    row = write("_row.html.erb", "<tr></tr>")
    project = indexed
    context = project.graph.context_of(row)

    refute project.handle_change(entry)
    assert_same context, project.graph.context_of(row)
    assert_equal reindexed.graph.to_h, project.graph.to_h
  end

  test "does not restore the layout call sites of a deleted view" do
    layout = write_layout("<body><%= yield %></body>")
    index = write("index.html.erb", "<p></p>")
    show = write("show.html.erb", "<p></p>")
    project = indexed

    project.handle_change(layout, "<body></body>")
    File.delete(index)
    project.remove(index)
    project.handle_change(layout)

    assert_empty project.graph.callers_of(index)
    assert_equal [layout], project.graph.callers_of(show).map(&:caller)
    assert_equal reindexed.graph.to_h, project.graph.to_h
  end

  test "forgets the layout call sites of a deleted layout" do
    layout = write_layout("<body><%= yield %></body>")
    index = write("index.html.erb", "<p></p>")
    project = indexed

    assert project.remove(layout)
    assert_empty project.graph.callers_of(index)
  end

  test "accepts source for a template that has not been written to disk" do
    entry = write("index.html.erb", '<table><%= render "posts/row", post: post %></table>')
    row = write("_row.html.erb", "<tr></tr>")

    project = indexed
    project.handle_change(entry, '<form><%= render "posts/row", post: post %></form>')

    assert_equal :always, project.graph.context_of(row).ancestor_verdict([], "form")
  end

  test "picks up a partial added after the initial index" do
    entry = write("index.html.erb", '<table><%= render "posts/row", post: post %></table>')

    project = indexed

    assert_equal :unknown, project.graph.context_of(File.join(@view_root, "_row.html.erb")).ancestor_verdict([], "table")

    row = write("_row.html.erb", "<tr></tr>")
    project.handle_change(row)
    project.handle_change(entry)

    assert_equal :always, project.graph.context_of(row).ancestor_verdict([], "table")
    assert_equal reindexed.graph.to_h, project.graph.to_h
  end

  test "forgets a partial that was deleted" do
    write("index.html.erb", '<table><%= render "posts/row", post: post %></table>')
    row = write("_row.html.erb", "<tr></tr>")

    project = indexed

    assert project.remove(row)
    assert_equal 0, project.partials.size
  end

  test "forgets the call sites of a deleted template" do
    entry = write("index.html.erb", '<table><%= render "posts/row", post: post %></table>')
    row = write("_row.html.erb", "<tr></tr>")

    project = indexed

    assert project.remove(entry)
    assert_empty project.graph.callers_of(row)
  end

  test "forgets the document root and the root tags of a deleted template" do
    write("index.html.erb", "<h1></h1>")
    print = write("print.html.erb", "<html><%= yield :title %></html>")

    project = indexed

    File.delete(print)

    assert project.remove(print)
    assert_equal reindexed.graph.to_h, project.graph.to_h
    refute project.remove(print)
  end

  test "reports no change for a file that is not a template" do
    write("index.html.erb", "<table></table>")

    project = indexed

    refute project.handle_change(File.join(@project_path, "README.md"))
  end

  test "tracks strict locals declared by a partial" do
    write("index.html.erb", '<%= render "posts/row", post: post %>')
    write("_row.html.erb", "<%# locals: (post:) %>\n<tr></tr>")

    declaration = indexed.partials.lookup("posts/row", nil)

    assert declaration.has_declaration
    assert_equal ["post"], declaration.required_locals
    refute declaration.accepts?("author")
  end

  test "exposes the view root it resolved" do
    write("index.html.erb", "<div></div>")

    assert_equal [File.join(@project_path, "app", "views")], indexed.view_roots.map(&:to_s)
  end
end
