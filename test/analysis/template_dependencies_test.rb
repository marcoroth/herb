# frozen_string_literal: true

require_relative "../test_helper"
require_relative "../../lib/herb/analysis/template_dependencies"

require "tmpdir"
require "fileutils"

class TemplateDependenciesTest < Minitest::Spec
  def setup
    @project_path = Dir.mktmpdir("herb_deps_test")
    @view_root = File.join(@project_path, "app", "views")
    @helpers_dir = File.join(@project_path, "app", "helpers")
    FileUtils.mkdir_p(File.join(@view_root, "posts"))
    FileUtils.mkdir_p(File.join(@view_root, "shared"))
    FileUtils.mkdir_p(@helpers_dir)
  end

  def teardown
    FileUtils.rm_rf(@project_path)
  end

  def analyzer
    Herb::Analysis::TemplateDependencies.new(@project_path)
  end

  def write_template(path, content)
    full_path = File.join(@view_root, path)
    FileUtils.mkdir_p(File.dirname(full_path))
    File.write(full_path, content)
    full_path
  end

  def write_helper(path, content)
    full_path = File.join(@helpers_dir, path)
    File.write(full_path, content)
    full_path
  end

  test "traces state through a rename into a partial" do
    entry = write_template("posts/show.html.erb", '<%= render "posts/byline", author: @post.user %>')
    write_template("posts/_byline.html.erb", "<span><%= author.name %></span>")

    flow = analyzer.state_flow(entry, "@post")

    assert_equal ["@post"], flow.names
    assert_equal 1, flow.children.size
    assert_equal ["author"], flow.children.first.names
    assert_equal({ "author" => "@post.user" }, flow.children.first.via)
  end

  test "traces state through two renames" do
    entry = write_template("posts/show.html.erb", '<%= render "posts/byline", author: @post.user %>')
    write_template("posts/_byline.html.erb", '<%= render "posts/avatar", user: author %>')
    write_template("posts/_avatar.html.erb", "<span><%= user.name %></span>")

    flow = analyzer.state_flow(entry, "@post")
    avatar = flow.children.first.children.first

    assert_equal ["user"], avatar.names

    assert_equal(["user.name"], avatar.nodes.map { |node| node[:expression] })
  end

  test "reports the nodes each template renders from the state" do
    entry = write_template("posts/show.html.erb", "<h1><%= @post.title %></h1>")

    flow = analyzer.state_flow(entry, "@post")

    assert_equal(["@post.title"], flow.nodes.map { |node| node[:expression] })
  end

  test "branches when state flows into two partials" do
    entry = write_template("posts/show.html.erb", '<%= render "posts/byline", author: @post.user %><%= render "posts/body", text: @post.body %>')
    write_template("posts/_byline.html.erb", "<span><%= author %></span>")
    write_template("posts/_body.html.erb", "<p><%= text %></p>")

    flow = analyzer.state_flow(entry, "@post")

    assert_equal ["author", "text"], flow.children.map { |child| child.names.first }.sort
  end

  test "carries the item name into a collection render" do
    entry = write_template("posts/show.html.erb", '<%= render partial: "posts/comment", collection: @post.comments %>')
    write_template("posts/_comment.html.erb", "<li><%= comment %></li>")

    flow = analyzer.state_flow(entry, "@post")

    assert_equal ["comment"], flow.children.first.names
  end

  test "does not trace state the template never reads" do
    entry = write_template("posts/show.html.erb", "<h1><%= @post.title %></h1>")

    assert_nil analyzer.state_flow(entry, "@user")
  end

  test "stops instead of looping when partials render each other" do
    entry = write_template("posts/show.html.erb", '<%= render "posts/a", value: @post %>')
    write_template("posts/_a.html.erb", '<%= render "posts/b", value: value %>')
    write_template("posts/_b.html.erb", '<%= render "posts/a", value: value %>')

    flow = analyzer.state_flow(entry, "@post")

    assert_equal ["value"], flow.children.first.names
  end

  test "traces state into a partial named relative to the rendering template" do
    entry = write_template("posts/show.html.erb", '<%= render "header", post: @post %>')
    write_template("posts/_header.html.erb", "<h1><%= post.title %></h1>")

    assert_equal ["posts/_header.html.erb", "posts/show.html.erb"], analyzer.affected_templates(entry, "@post").map { |p| p.delete_prefix("#{@view_root}/") }.sort
  end

  test "traces state into a partial in the application directory" do
    entry = write_template("posts/show.html.erb", '<%= render "flash", post: @post %>')
    write_template("application/_flash.html.erb", "<p><%= post %></p>")

    assert_equal ["application/_flash.html.erb", "posts/show.html.erb"], analyzer.affected_templates(entry, "@post").map { |p| p.delete_prefix("#{@view_root}/") }.sort
  end

  test "traces state in a project that does not keep templates in app/views" do
    flat_root = Dir.mktmpdir("herb_deps_flat")

    begin
      FileUtils.mkdir_p(File.join(flat_root, "posts"))

      entry = File.join(flat_root, "posts", "show.html.erb")
      File.write(entry, '<%= @post.title %><%= render "posts/header", post: @post %>')
      File.write(File.join(flat_root, "posts", "_header.html.erb"), "<h1><%= post.name %></h1>")

      a = Herb::Analysis::TemplateDependencies.new(flat_root)

      assert_equal(["@post"], a.analyze(entry).instance_variables)

      affected = a.affected_templates(entry, "@post")

      assert_equal ["posts/_header.html.erb", "posts/show.html.erb"], affected.map { |p| p.delete_prefix("#{flat_root}/") }.sort
    ensure
      FileUtils.rm_rf(flat_root)
    end
  end

  test "detects instance variables" do
    path = write_template("posts/show.html.erb", "<h1><%= @post.title %></h1><p><%= @user.name %></p>")

    result = analyzer.analyze(path)

    assert_equal ["@post", "@user"], result.instance_variables
  end

  test "detects constants with method calls" do
    path = write_template("posts/show.html.erb", "<%= Current.user %><%= Post.count %>")

    result = analyzer.analyze(path)

    assert_equal ["Current.user", "Post.count"], result.constants
  end

  test "detects strict locals" do
    path = write_template("posts/_card.html.erb", "<%# locals: (title:, body:) %>\n<h1><%= title %></h1>")

    result = analyzer.analyze(path)

    assert_equal ["body", "title"], result.locals_declared
  end

  test "detects locals passed to render calls" do
    write_template("shared/_header.html.erb", "<h1>Header</h1>")
    path = write_template("posts/show.html.erb", '<%= render "shared/header", title: @post.title %>')

    result = analyzer.analyze(path)

    assert_equal "@post.title", result.locals_received["title"]
  end

  test "detects known ActionView helpers" do
    path = write_template("posts/show.html.erb", '<%= link_to "Home", "/" %>')

    result = analyzer.analyze(path)

    assert_equal ["link_to"], result.helper_calls
  end

  test "detects custom helpers after scanning" do
    write_helper("application_helper.rb", <<~RUBY)
      module ApplicationHelper
        def markdown(text)
          text
        end
      end
    RUBY

    path = write_template("posts/show.html.erb", "<%= markdown(@post.body) %>")

    a = analyzer
    a.scan_helpers!
    result = a.analyze(path)

    assert_equal ["markdown"], result.helper_calls

    assert_equal [], result.unknown_calls
  end

  test "flags unknown method calls" do
    path = write_template("posts/show.html.erb", "<%= current_user.name %>")

    result = analyzer.analyze(path)

    assert_equal ["current_user"], result.unknown_calls
  end

  test "does not flag declared locals as unknown" do
    path = write_template("posts/_card.html.erb", "<%# locals: (title:) %>\n<%= title %>")

    result = analyzer.analyze(path)

    assert_empty result.unknown_calls

    assert_equal ["title"], result.locals_declared
  end

  test "detects instance variables in conditionals" do
    path = write_template("posts/show.html.erb", "<% if @admin %><p>Admin</p><% end %>")

    result = analyzer.analyze(path)

    assert_equal ["@admin"], result.instance_variables
  end

  test "detects constants in conditionals" do
    path = write_template("posts/show.html.erb", "<% if Current.user %><p>Logged in</p><% end %>")

    result = analyzer.analyze(path)

    assert_equal ["Current.user"], result.constants
  end

  test "tracks instance variables from render local values" do
    write_template("shared/_header.html.erb", "<h1>Header</h1>")
    path = write_template("posts/show.html.erb", '<%= render "shared/header", user: @current_user %>')

    result = analyzer.analyze(path)

    assert_equal ["@current_user"], result.instance_variables
    assert_equal "@current_user", result.locals_received["user"]
  end

  test "detects collection expression dependencies" do
    write_template("posts/_post.html.erb", "<div>Post</div>")
    path = write_template("posts/index.html.erb", '<%= render partial: "posts/post", collection: @posts %>')

    result = analyzer.analyze(path)

    assert_equal ["@posts"], result.instance_variables
  end

  test "instance variables are deduplicated" do
    path = write_template("posts/show.html.erb", "<%= @post.title %><%= @post.body %><%= @post.author %>")

    result = analyzer.analyze(path)

    assert_equal(1, result.instance_variables.count { |v| v == "@post" })
  end

  test "tracks render calls with partials and locals" do
    write_template("shared/_header.html.erb", "<h1>Header</h1>")
    path = write_template("posts/show.html.erb", '<%= render "shared/header", title: @post.title, user: @user %>')

    result = analyzer.analyze(path)

    assert_equal 1, result.render_calls.size
    assert_equal "shared/header", result.render_calls.first[:partial]
    assert_equal "@post.title", result.render_calls.first[:locals]["title"]
    assert_equal "@user", result.render_calls.first[:locals]["user"]
  end

  test "does not flag template-defined locals as unknown" do
    path = write_template("posts/show.html.erb", "<% title = @post.title %>\n<%= title %>")

    result = analyzer.analyze(path)

    assert_equal [], result.unknown_calls

    assert_equal ["@post"], result.instance_variables
  end

  test "does not flag block parameters as unknown" do
    path = write_template("posts/index.html.erb", "<% @posts.each do |post| %>\n<%= post.name %>\n<% end %>")

    result = analyzer.analyze(path)

    assert_equal [], result.unknown_calls

    assert_equal ["@posts"], result.instance_variables
  end

  test "does not flag nested block parameters as unknown" do
    path = write_template("posts/index.html.erb", "<% @posts.each_with_index do |post, index| %>\n<%= post.name %><%= index %>\n<% end %>")

    result = analyzer.analyze(path)

    assert_equal [], result.unknown_calls
  end

  test "detects instance variables inside string interpolation" do
    path = write_template("posts/show.html.erb", '<%= "Hello #{@user.name}" %>')

    result = analyzer.analyze(path)

    assert_equal ["@user"], result.instance_variables
  end

  test "conditional assignment registers as local" do
    path = write_template("posts/show.html.erb", "<% title ||= \"Default\" %>\n<%= title %>")

    result = analyzer.analyze(path)

    assert_equal [], result.unknown_calls
  end

  test "operator assignment registers as local" do
    path = write_template("posts/show.html.erb", "<% count += 1 %>\n<%= count %>")

    result = analyzer.analyze(path)

    assert_equal [], result.unknown_calls
  end

  test "multiple assignment registers all locals" do
    path = write_template("posts/show.html.erb", "<% a, b = [1, 2] %>\n<%= a %><%= b %>")

    result = analyzer.analyze(path)

    assert_equal [], result.unknown_calls
  end

  test "detects multiple instance variables in ternary" do
    path = write_template("posts/show.html.erb", '<%= @admin ? @post.title : "Hidden" %>')

    result = analyzer.analyze(path)

    assert_equal ["@admin", "@post"], result.instance_variables
  end

  test "block parameters are scoped and not treated as template-wide locals" do
    path = write_template("posts/index.html.erb",
                          "<%= user %>\n<% @users.each do |user| %>\n<%= user %>\n<% end %>\n<%= user %>")

    result = analyzer.analyze(path)

    assert_equal ["user"], result.unknown_calls

    assert_equal ["@users"], result.instance_variables
  end

  test "affected_templates traces state through render graph" do
    entry = write_template("posts/show.html.erb", '<%= @post.title %><%= render "posts/header", post: @post %>')
    write_template("posts/_header.html.erb", "<h1><%= post.name %></h1>")

    a = analyzer
    affected = a.affected_templates(entry, "@post")

    assert_equal ["posts/_header.html.erb", "posts/show.html.erb"], affected.map { |p| p.delete_prefix("#{@view_root}/") }.sort
  end

  test "affected_templates does not include unrelated templates" do
    entry = write_template("posts/show.html.erb", '<%= @post.title %><%= render "posts/header", post: @post %>')
    write_template("posts/_header.html.erb", "<h1><%= post.name %></h1>")
    write_template("pages/about.html.erb", "<h1>About</h1>")

    a = analyzer
    affected = a.affected_templates(entry, "@post")

    assert_equal ["posts/_header.html.erb", "posts/show.html.erb"], affected.map { |p| p.delete_prefix("#{@view_root}/") }.sort
  end

  test "affected_templates traces through nested renders" do
    entry = write_template("posts/show.html.erb", '<%= render "posts/header", post: @post %>')
    write_template("posts/_header.html.erb", '<%= render "posts/title", title: post.title %>')
    write_template("posts/_title.html.erb", "<h1><%= title %></h1>")

    a = analyzer
    affected = a.affected_templates(entry, "@post")

    assert_equal ["posts/_header.html.erb", "posts/_title.html.erb", "posts/show.html.erb"], affected.map { |p| p.delete_prefix("#{@view_root}/") }.sort
  end

  test "affected_templates handles constants" do
    entry = write_template("posts/index.html.erb", "<%= Post.count %>")

    a = analyzer
    affected = a.affected_templates(entry, "Post.count")

    assert_equal ["posts/index.html.erb"], affected.map { |p| p.delete_prefix("#{@view_root}/") }.sort
  end

  test "dependency_index maps state to affected nodes" do
    path = write_template("posts/show.html.erb", "<div><h1><%= @post.title %></h1><p><%= @post.body %></p></div>")

    a = analyzer
    index = a.dependency_index(path)

    assert index.key?("@post")
    assert_equal 2, index["@post"].size
    assert_equal :text_content, index["@post"][0][:type]
    assert_equal :text_content, index["@post"][1][:type]
  end

  test "dependency_index includes attribute nodes" do
    path = write_template("posts/show.html.erb", '<div class="<%= @active ? "on" : "off" %>">Content</div>')

    a = analyzer
    index = a.dependency_index(path)

    assert index.key?("@active")
    attr_node = index["@active"].find { |n| n[:type] == :attribute_value }
    assert attr_node
    assert_equal "class", attr_node[:attribute]
  end

  test "traces state into a partial rendered inside an each block" do
    write_template("posts/_card.html.erb", "<div><%= card.title %></div>")
    entry = write_template("posts/index.html.erb", %(<% @posts.each do |post| %><%= render "posts/card", card: post %><% end %>))

    affected = analyzer.affected_templates(entry, "@posts")

    assert_equal ["posts/_card.html.erb", "posts/index.html.erb"], affected.map { |p| p.delete_prefix("#{@view_root}/") }.sort
  end

  test "names the local an each block's partial received the state as" do
    write_template("posts/_card.html.erb", "<div><%= card.title %></div>")
    entry = write_template("posts/index.html.erb", %(<% @posts.each do |post| %><%= render "posts/card", card: post %><% end %>))

    flow = analyzer.state_flow(entry, "@posts")
    child = flow.children.find { |node| File.basename(node.file) == "_card.html.erb" }

    assert child

    assert_equal ["card"], child.names.to_a
  end

  test "does not trace a block parameter used after its block closed" do
    write_template("posts/_card.html.erb", "<div><%= card.title %></div>")
    entry = write_template("posts/index.html.erb", %(<% @posts.each do |post| %><% end %><%= render "posts/card", card: post %>))

    affected = analyzer.affected_templates(entry, "@posts")

    assert_equal ["posts/index.html.erb"], affected.map { |p| p.delete_prefix("#{@view_root}/") }.sort
  end

  test "does not trace state through a block that runs once" do
    write_template("posts/_field.html.erb", "<div><%= card %></div>")
    entry = write_template("posts/index.html.erb", %(<% form_with model: @post do |f| %><%= render "posts/field", card: f %><% end %>))

    affected = analyzer.affected_templates(entry, "@post")

    assert_equal ["posts/index.html.erb"], affected.map { |p| p.delete_prefix("#{@view_root}/") }.sort
  end

  test "affected_nodes tells a loop apart from a block that runs once" do
    loop_path = write_template("posts/index.html.erb", "<ul><% @items.each do |i| %><li><%= i %></li><% end %></ul>")
    form_path = write_template("posts/form.html.erb", "<% form_with model: @post do |f| %><%= f.label %><% end %>")

    assert_equal :iteration, analyzer.affected_nodes(loop_path, "@items").first[:type]
    assert_equal :expression, analyzer.affected_nodes(form_path, "@post").first[:type]
  end

  test "affected_nodes follows state into a local assigned from it" do
    path = write_template("posts/index.html.erb", "<% total = @items.size %><p><%= total %></p>")

    expressions = analyzer.affected_nodes(path, "@items").map { |node| node[:expression] }

    assert_equal ["total = @items.size", "total"], expressions
  end

  test "affected_nodes follows state through a chain of assignments" do
    path = write_template("posts/index.html.erb", "<% a = @items.size %><% b = a * 2 %><p><%= b %></p>")

    expressions = analyzer.affected_nodes(path, "@items").map { |node| node[:expression] }

    assert_equal ["a = @items.size", "b = a * 2", "b"], expressions
  end

  test "affected_nodes leaves a local assigned from something else" do
    path = write_template("posts/index.html.erb", "<% other = 5 %><p><%= other %></p>")

    assert_empty analyzer.affected_nodes(path, "@items")
  end

  test "affected_nodes does not take a comparison for an assignment" do
    path = write_template("posts/index.html.erb", "<% if @items == other %><p><%= other %></p><% end %>")

    expressions = analyzer.affected_nodes(path, "@items").map { |node| node[:expression] }

    assert_equal ["if @items == other"], expressions
  end

  test "affected_nodes stops a local assigned inside a block at the end of it" do
    path = write_template("posts/index.html.erb", "<% @rows.each do |r| %><% inner = r.x %><%= inner %><% end %><%= inner %>")

    expressions = analyzer.affected_nodes(path, "@rows").map { |node| node[:expression] }

    assert_equal ["@rows.each do |r|", "inner = r.x", "inner"], expressions
  end

  test "dependency_index reports what a partial's declared locals reach" do
    path = write_template("posts/_card.html.erb", "<%# locals: (query:, page: 1) %>\n<p><%= query %></p><span><%= page %></span>")

    index = analyzer.dependency_index(path)

    assert_equal ["page", "query"], index.keys.sort
  end

  test "affected_nodes follows state through a block parameter" do
    path = write_template("posts/index.html.erb", "<ul><% @items.each do |item| %><li><%= item.name %></li><% end %></ul>")

    nodes = analyzer.affected_nodes(path, "@items")
    expressions = nodes.map { |node| node[:expression] }

    assert_equal ["@items.each do |item|", "item.name"], expressions
  end

  test "affected_nodes follows state through every parameter a block binds" do
    path = write_template("posts/index.html.erb", "<ul><% @rows.each_with_index do |row, i| %><li><%= i %>: <%= row.title %></li><% end %></ul>")

    expressions = analyzer.affected_nodes(path, "@rows").map { |node| node[:expression] }

    assert_equal ["@rows.each_with_index do |row, i|", "i", "row.title"], expressions
  end

  test "affected_nodes leaves an expression a block parameter does not reach" do
    path = write_template("posts/index.html.erb", "<div><% @items.each do |item| %><%= other %><% end %></div>")

    expressions = analyzer.affected_nodes(path, "@items").map { |node| node[:expression] }

    assert_equal ["@items.each do |item|"], expressions
  end

  test "affected_nodes stops a block parameter at the end of its block" do
    path = write_template("posts/index.html.erb", "<div><% @items.each do |item| %><%= item.name %><% end %><%= item %></div>")

    nodes = analyzer.affected_nodes(path, "@items")

    assert_equal(1, nodes.count { |node| node[:expression] == "item.name" })
    assert_equal(0, nodes.count { |node| node[:expression] == "item" })
  end

  test "affected_nodes does not confuse a state name with a longer one" do
    path = write_template("posts/show.html.erb", "<div><%= @post.title %></div><div><%= @posts.count %></div>")

    expressions = analyzer.affected_nodes(path, "@post").map { |node| node[:expression] }

    assert_equal ["@post.title"], expressions
  end

  test "dependency_index marks if-blocks containing state as conditional" do
    path = write_template("posts/show.html.erb", "<div><% if @admin %><%= @post.name %><% end %></div>")

    a = analyzer
    index = a.dependency_index(path)

    assert index.key?("@post")
    types = index["@post"].map { |n| n[:type] }

    assert_equal [:conditional, :text_content], types

    assert index.key?("@admin")
    assert_equal :conditional, index["@admin"].first[:type]
  end

  test "affected_templates returns empty when state not used in entry point" do
    entry = write_template("posts/show.html.erb", "<%= @title %>")

    a = analyzer
    affected = a.affected_templates(entry, "@post")

    assert_empty affected
  end

  test "affected_nodes reaches into the body of a render block" do
    path = write_template("posts/show.html.erb", '<%= render "card" do %><b><%= @post.name %></b><% end %>')

    nodes = analyzer.affected_nodes(path, "@post").map { |node| [node[:node_path], node[:type], node[:expression]] }

    assert_equal [[[0, 0, 0], :text_content, "@post.name"]], nodes
  end

  test "affected_nodes reaches into a render block inside a when branch" do
    path = write_template("posts/show.html.erb", '<% case @view %><% when 1 %><%= render "card" do %><b><%= @post.name %></b><% end %><% end %>')

    nodes = analyzer.affected_nodes(path, "@post").map { |node| [node[:node_path], node[:type], node[:expression]] }

    assert_equal [[[0], :conditional, "case @view"], [[0, 0, 0, 0], :text_content, "@post.name"]], nodes
  end

  test "affected_nodes reaches into a render block inside an in branch" do
    path = write_template("posts/show.html.erb", '<% case @view %><% in 1 %><%= render "card" do %><b><%= @post.name %></b><% end %><% end %>')

    nodes = analyzer.affected_nodes(path, "@post").map { |node| [node[:node_path], node[:type], node[:expression]] }

    assert_equal [[[0], :conditional, "case @view"], [[0, 0, 0, 0, 0], :text_content, "@post.name"]], nodes
  end

  test "affected_nodes reports the guard of an in branch" do
    path = write_template("posts/show.html.erb", "<% case @view %><% in Integer if @enabled %>yes<% end %>")

    nodes = analyzer.affected_nodes(path, "@enabled", conditions_only: true).map { |node| [node[:node_path], node[:type], node[:expression]] }

    assert_equal [[[0, 0], :expression, "in Integer if @enabled"]], nodes
  end

  test "affected_nodes follows a pattern variable of an in branch to the case subject" do
    path = write_template("posts/show.html.erb", "<% case @post %><% in {name:} %><%= name %><% in [title, *rest] %><%= title %><%= rest %><% end %><%= name %>")

    nodes = analyzer.affected_nodes(path, "@post").map { |node| [node[:node_path], node[:type], node[:expression]] }

    assert_equal [
      [[0], :conditional, "case @post"],
      [[0, 0, 0], :text_content, "name"],
      [[0, 1, 0], :text_content, "title"],
      [[0, 1, 1], :text_content, "rest"],
      [[1], :text_content, "name"]
    ], nodes
  end

  test "affected_nodes keeps the pattern variables of a nested case apart" do
    path = write_template("posts/show.html.erb", "<% case @post %><% in {name:} %><% case @user %><% in {email:} %><%= email %><% end %><%= name %><% end %>")

    nodes = ["@post", "@user"].map { |state|
      analyzer.affected_nodes(path, state, conditions_only: true).map { |node| [node[:node_path], node[:expression]] }
    }

    assert_equal [
      [[[0], "case @post"], [[0, 0, 1], "name"]],
      [[[0, 0, 0], "case @user"], [[0, 0, 0, 0, 0], "email"]]
    ], nodes
  end

  test "affected_nodes follows the variables of a pattern that pins a local" do
    path = write_template("posts/show.html.erb", "<% kind = :list %><% case @post %><% in {name:, kind: ^kind} %><%= name %><% end %>")

    nodes = analyzer.affected_nodes(path, "@post", conditions_only: true).map { |node| [node[:node_path], node[:type], node[:expression]] }

    assert_equal [[[1], :conditional, "case @post"], [[1, 0, 0], :text_content, "name"]], nodes
  end

  test "affected_nodes reports a pinned expression of an in branch" do
    path = write_template("posts/show.html.erb", "<% case @view %><% in ^(@current) %>yes<% end %>")

    nodes = analyzer.affected_nodes(path, "@current", conditions_only: true).map { |node| [node[:node_path], node[:type], node[:expression]] }

    assert_equal [[[0, 0], :expression, "in ^(@current)"]], nodes
  end

  test "affected_nodes reports a guard that reads a pattern variable, but not the pattern alone" do
    path = write_template("posts/show.html.erb", "<% case @post %><% in {tags:} if tags.any? %>a<% in {tags:} unless tags.none? %>b<% in {tags:} %>c<% end %>")

    nodes = analyzer.affected_nodes(path, "@post", conditions_only: true).map { |node| [node[:node_path], node[:type], node[:expression]] }

    assert_equal [
      [[0], :conditional, "case @post"],
      [[0, 0], :expression, "in {tags:} if tags.any?"],
      [[0, 1], :expression, "in {tags:} unless tags.none?"]
    ], nodes
  end

  test "affected_nodes doesn't mistake a pattern key for the local it shares a name with" do
    path = write_template("posts/_show.html.erb", "<%# locals: (name:) %><% case @post %><% in {name: String} %>yes<% end %><%= name %>")

    nodes = analyzer.affected_nodes(path, "name", conditions_only: true).map { |node| [node[:node_path], node[:type], node[:expression]] }

    assert_equal [[[0], :expression, "locals: (name:)"], [[2], :text_content, "name"]], nodes
  end

  test "affected_nodes follows every kind of block parameter of a render block" do
    path = write_template("posts/show.html.erb", '<%= render "card", post: @post do |first, second = nil, *rest, title:, size: 1, **options| %><%= first %><%= second %><%= rest %><%= title %><%= size %><%= options %><% end %>')

    nodes = analyzer.affected_nodes(path, "@post").map { |node| node[:expression] }

    assert_equal ["first", "second", "rest", "title", "size", "options"], nodes.drop(1)
  end

  test "affected_nodes leaves a local out of the body that rebinds its name" do
    [
      '<%= render "card" do |title| %><%= title %><% end %>',
      "<%= tag.div do |title| %><%= title %><% end %>",
      "<% @rows.each do |title| %><%= title %><% end %>",
      "<% for title in @rows %><%= title %><% end %>",
      '<%= render "card" do |row; title| %><%= title %><% end %>',
      '<% if @row %><%= tag.div do |title| %><p id="<%= title %>"></p><% end %><% end %>'
    ].each do |template|
      path = write_template("posts/_show.html.erb", "<%# locals: (title:) %>#{template}<%= title %>")

      nodes = analyzer.affected_nodes(path, "title").map { |node| [node[:node_path], node[:expression]] }

      assert_equal [[[0], "locals: (title:)"], [[2], "title"]], nodes, template
    end
  end

  test "affected_nodes marks a local that is rebound from itself" do
    path = write_template("posts/_show.html.erb", "<%# locals: (item:) %><% item.children.each do |item| %><%= item %><% end %><%= item %>")

    nodes = analyzer.affected_nodes(path, "item").map { |node| [node[:node_path], node[:expression], node[:rebound]] }

    assert_equal [
      [[0], "locals: (item:)", nil],
      [[1], "item.children.each do |item|", nil],
      [[1, 0], "item", true],
      [[2], "item", nil]
    ], nodes
  end

  test "affected_nodes follows the variable of a for loop to its collection" do
    path = write_template("posts/index.html.erb", "<% for post in @posts %><%= post.title %><% end %>")

    nodes = analyzer.affected_nodes(path, "@posts").map { |node| node[:expression] }

    assert_equal ["for post in @posts", "post.title"], nodes
  end

  test "affected_nodes keeps the variables of a pattern after the case" do
    template = "<% case @row %><% in {title:} %><%= title %><% end %><%= title %>"
    path = write_template("posts/_show.html.erb", "<%# locals: (title:) %>#{template}")

    nodes = ["@row", "title"].map { |state| analyzer.affected_nodes(path, state).map { |node| [node[:node_path], node[:expression]] } }

    assert_equal [
      [[[1], "case @row"], [[1, 0, 0], "title"], [[2], "title"]],
      [[[0], "locals: (title:)"]]
    ], nodes
  end

  test "affected_nodes joins what the branches of a case leave behind" do
    template = "<% case @row %><% in {title:} %>a<% else %><%= title %><% end %><%= title %>"
    path = write_template("posts/_show.html.erb", "<%# locals: (title:) %>#{template}")

    nodes = analyzer.affected_nodes(path, "title").map { |node| [node[:node_path], node[:expression], node[:rebound]] }

    assert_equal [[[0], "locals: (title:)", nil], [[1], "case @row", nil], [[1], "title", true], [[2], "title", true]], nodes
  end

  test "affected_nodes follows an assignment out of the markup or branch that holds it" do
    [
      "<div><% name = @post.name %></div>",
      "<% if @admin %><% name = @post.name %><% end %>",
      "<% case @view %><% when 1 %><% name = @post.name %><% else %>none<% end %>"
    ].each do |template|
      path = write_template("posts/show.html.erb", "#{template}<%= name %>")

      node = analyzer.affected_nodes(path, "@post").last

      assert_equal [[1], "name"], [node[:node_path], node[:expression]], template
    end
  end

  test "affected_nodes follows an assignment out of a block when the local exists outside it" do
    [
      "<% name = nil %><%= tag.div do %><% name = @post.name %><% end %>",
      "<%# locals: (name:) %><% @rows.each do |row| %><% name = @post.name %><% end %>"
    ].each do |template|
      path = write_template("posts/_show.html.erb", "#{template}<%= name %>")

      node = analyzer.affected_nodes(path, "@post").last

      assert_equal [[2], "name"], [node[:node_path], node[:expression]], template
    end
  end

  test "affected_nodes keeps an outer local that only a block inside the tag rebinds" do
    [
      "<% case @row %><% in {items:} if items.any? { |title| title } %><%= title %><% end %>",
      "<% for item in @rows.select { |title| title } %><%= title %><% end %>"
    ].each do |template|
      path = write_template("posts/_show.html.erb", "<%# locals: (title:) %>#{template}")

      nodes = analyzer.affected_nodes(path, "title", conditions_only: true).map { |node| node[:expression] }

      assert_equal ["locals: (title:)", "title"], nodes, template
    end
  end

  test "affected_nodes doesn't take a guard on a pattern variable for a read of the outer local" do
    path = write_template("posts/_show.html.erb", "<%# locals: (title:) %><% case @row %><% in {title:} if title.present? %>yes<% end %>")

    nodes = analyzer.affected_nodes(path, "title", conditions_only: true).map { |node| node[:expression] }

    assert_equal ["locals: (title:)"], nodes
  end

  test "affected_nodes reads every branch of a conditional collection or case subject" do
    states = ["@enabled", "@left", "@right"]

    [
      "<% for item in @enabled ? @left : @right %><%= item %><% end %>",
      "<% case @enabled ? @left : @right %><% in {item:} %><%= item %><% end %>"
    ].each do |template|
      path = write_template("posts/index.html.erb", template)

      counts = states.map { |state| analyzer.affected_nodes(path, state, conditions_only: true).size }

      assert_equal [2, 2, 2], counts, template
    end
  end

  test "affected_nodes carries the variables of a pattern that failed into the branches after it" do
    states = ["@row", "title"]

    [
      ["<% in {title:} if false %>a<% in Hash %><%= title %>", [0, 1, 0]],
      ["<% in {title:, size: Integer} %>a<% in Hash %><%= title %>", [0, 1, 0]],
      ["<% in {title:} if false %>a<% else %><%= title %>", [0]]
    ].each do |branches, node_path|
      path = write_template("posts/_show.html.erb", "<% case @row %>#{branches}<% end %>")

      nodes = states.map { |state|
        analyzer.affected_nodes(path, state, conditions_only: true).map { |node| [node[:node_path], node[:expression], node[:rebound]] }
      }

      assert_equal [
        [[[0], "case @row", nil], [node_path, "title", nil]],
        [[node_path, "title", true]]
      ], nodes, branches
    end
  end

  test "affected_nodes keeps an assignment in a branch out of the branches after it" do
    path = write_template("posts/show.html.erb", "<% case @row %><% in Hash %><% name = @post.name %><% in Array %><%= name %><% end %>")

    nodes = analyzer.affected_nodes(path, "@post", conditions_only: true).map { |node| node[:expression] }

    assert_equal ["name = @post.name"], nodes
  end

  test "nodes_in uses a source given after the same document was read without one" do
    source = "<% case @data %><% in {items:} %><%= items %><% end %>"
    document = Herb.parse(source).value
    shared = analyzer

    counts = [nil, source, nil].map { |given| shared.nodes_in(document, "@data", conditions_only: true, source: given).size }

    assert_equal [1, 2, 1], counts
  end
end
