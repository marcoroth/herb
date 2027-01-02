# frozen_string_literal: true

require_relative "../test_helper"
require_relative "../snapshot_utils"
require_relative "../../lib/herb/engine"

module Engine
  class SecureCompilerTest < Minitest::Spec
    include SnapshotUtils

    def setup
      @compiler_options = {
        escape: false,
        bufvar: "_buf",
        escapefunc: "::Herb::Engine.h",
        visitors: Herb::Engine::Validators.all,
      }
    end

    def compile_template(template, options = {})
      engine_options = @compiler_options.merge(options)
      engine = Herb::Engine.new(template, engine_options)
      engine.src
    end

    def evaluate_template(template, context = {}, options = {})
      engine_options = @compiler_options.merge(options)
      engine = Herb::Engine.new(template, engine_options)

      _buf = +""
      context.each { |key, value| instance_variable_set("@#{key}", value) }

      eval(engine.src)
      _buf
    end

    test "basic html content" do
      template = "<div>Hello <%= @name %></div>"
      result = evaluate_template(template, name: "Alice")
      assert_equal "<div>Hello Alice</div>", result
    end

    test "multiple erb expressions" do
      template = "<h1><%= @title %></h1><p><%= @description %></p>"
      result = evaluate_template(template, title: "Test", description: "Content")
      assert_equal "<h1>Test</h1><p>Content</p>", result
    end

    test "attribute value escaping" do
      template = '<div class="<%= @css_class %>">Content</div>'
      result = evaluate_template(template, css_class: "user-input")
      assert_equal '<div class="user-input">Content</div>', result
    end

    test "attribute value xss prevention" do
      template = '<div onclick="<%= @malicious %>">Click me</div>'
      malicious_input = '" onclick="alert(1)"'
      result = evaluate_template(template, malicious: malicious_input)

      expected = '<div onclick="&quot; onclick=&quot;alert(1)&quot;">Click me</div>'
      assert_equal expected, result
    end

    test "multiple attribute values" do
      template = '<div class="<%= @css_class %>" data-value="<%= @user_input %>">Content</div>'
      result = evaluate_template(template, css_class: "test", user_input: "safe")
      expected = '<div class="test" data-value="safe">Content</div>'

      assert_equal expected, result
    end

    test "script context escaping" do
      template = '<script>var name = "<%= @malicious %>";</script>'
      malicious_input = '" onclick="alert(1)"'
      result = evaluate_template(template, malicious: malicious_input)

      expected = '<script>var name = "\\x22 onclick=\\x22alert(1)\\x22";</script>'
      assert_equal expected, result
    end

    test "erb control flow in attributes" do
      template = '<div <% if true %>class="active"<% end %>>Content</div>'
      result = evaluate_template(template)

      assert_equal '<div class="active">Content</div>', result
    end

    test "conditional attributes" do
      template1 = '<button type="submit"<% if false %> disabled<% end %><% if false %> aria-busy="true"<% end %> class="btn">Submit</button>'
      result1 = evaluate_template(template1)
      assert_equal '<button type="submit" class="btn">Submit</button>', result1

      template2 = '<button type="submit"<% if true %> disabled<% end %><% if true %> aria-busy="true"<% end %> class="btn">Submit</button>'
      result2 = evaluate_template(template2)

      assert_snapshot_matches(result2, "secure_compiler_test-0")
    end

    test "erb output in attribute position blocked" do
      template = "<div <%= @malicious %>>Content</div>"

      error = assert_raises(Herb::Engine::SecurityError) do
        compile_template(template)
      end

      assert_snapshot_matches(error.message, "secure_compiler_test-1")

      assert_snapshot_matches(error.suggestion, "secure_compiler_test-2")
      assert_equal 1, error.line
      assert_equal 5, error.column
    end

    test "erb output in attribute names blocked" do
      template = '<div data-<%= @name %>="value">Content</div>'

      error = assert_raises(Herb::Engine::SecurityError) do
        compile_template(template)
      end

      assert_snapshot_matches(error.message, "secure_compiler_test-3")

      assert_snapshot_matches(error.suggestion, "secure_compiler_test-4")
    end

    test "erb control flow in attribute position allowed" do
      template = '<div <% if active? %>class="active"<% else %>class="inactive"<% end %>>Content</div>'

      result = compile_template(template)
      assert result.is_a?(String)
    end

    test "tag.attributes in attribute position allowed" do
      template = '<input <%= tag.attributes(type: :text, aria: { label: "Search" }) %>>'

      result = compile_template(template)
      assert result.is_a?(String)
    end

    test "tag.attributes mixed with HTML attributes allowed" do
      template = '<button class="primary" <%= tag.attributes(id: "cta", aria: { expanded: false }) %>>Click</button>'

      result = compile_template(template)
      assert result.is_a?(String)
    end

    test "non-tag.attributes erb output in attribute position still blocked" do
      template = "<div <%= @malicious %>>Content</div>"

      error = assert_raises(Herb::Engine::SecurityError) do
        compile_template(template)
      end

      assert_snapshot_matches(error.message, "secure_compiler_test-5")
    end

    test "conditional tag.attributes in attribute position blocked" do
      template = '<div <%= tag.attributes(id: "main") if condition %>></div>'

      error = assert_raises(Herb::Engine::SecurityError) do
        compile_template(template)
      end

      assert_snapshot_matches(error.message, "secure_compiler_test-6")

      assert_snapshot_matches(error.suggestion, "secure_compiler_test-7")
    end

    test "tag.attributes with && operator blocked" do
      template = '<div <%= condition && tag.attributes(id: "main") %>></div>'

      error = assert_raises(Herb::Engine::SecurityError) do
        compile_template(template)
      end

      assert_snapshot_matches(error.message, "secure_compiler_test-8")
    end

    test "tag.attributes with ternary blocked" do
      template = '<div <%= condition ? tag.attributes(id: "a") : tag.attributes(id: "b") %>></div>'

      error = assert_raises(Herb::Engine::SecurityError) do
        compile_template(template)
      end

      assert_snapshot_matches(error.message, "secure_compiler_test-9")
    end

    test "token optimization basic" do
      template = "<div>Hello</div><span>World</span><p><%= @name %></p>"
      compiled = compile_template(template)

      assert_snapshot_matches(compiled, "secure_compiler_test-10")
    end

    test "mixed contexts" do
      template = '<div class="<%= @css_class %>" onclick="alert(\'<%= @name %>\')">Content</div>'
      result = evaluate_template(template, css_class: "test", name: "Alice")

      assert_snapshot_matches(result, "secure_compiler_test-11")
    end

    test "void elements" do
      template = '<input type="text" value="<%= @value %>"/><br/>'
      result = evaluate_template(template, value: "test")
      assert_equal '<input type="text" value="test"/><br/>', result
    end

    test "html comments with erb" do
      template = '<!-- Generated at <%= Time.now.strftime("%Y-%m-%d") %> -->'
      result = evaluate_template(template)

      assert_match(/\A<!-- Generated at \d{4}-\d{2}-\d{2} -->\z/, result)
    end

    test "mixed quote types" do
      template = '<div class=\'<%= @class %>\' data-value="<%= @value %>"></div>'
      result = evaluate_template(template, class: "test", value: "data")

      assert_snapshot_matches(result, "secure_compiler_test-13")
    end

    test "user profile card" do
      template = <<~ERB
        <div class="user-card <%= @card_class %>">
          <% if @user_avatar %>
            <img src="<%= @avatar_url %>" alt="<%= @name %>'s avatar">
          <% end %>

          <h3><%= @name %></h3>
          <p class="email"><%= @email %></p>

          <script>
            window.userProfile = {
              name: "<%= @name %>",
              email: "<%= @email %>",
              isActive: <%= @active %>
            };
          </script>
        </div>
      ERB

      context = {
        card_class: "featured",
        user_avatar: true,
        avatar_url: "https://example.com/avatar.jpg",
        name: "Alice Smith",
        email: "alice@example.com",
        active: true,
      }

      result = evaluate_template(template, context)

      assert_snapshot_matches(result, "secure_compiler_test-14")
    end

    test "security error provides location info" do
      template = <<~ERB
        <div>
          <p>Some content</p>
          <span <%= @bad_attribute %>>Error here</span>
        </div>
      ERB

      error = assert_raises(Herb::Engine::SecurityError) do
        compile_template(template)
      end

      assert_equal 3, error.line
      assert error.column.is_a?(Integer)
    end

    test "script context escaping in template literal" do
      template = "<script>const name = `<%= @malicious %>`;</script>"
      malicious_input = "${alert(1)}`;alert(2);//"
      result = evaluate_template(template, malicious: malicious_input)

      expected = '<script>const name = `\\x24{alert(1)}\\x60;alert(2);//`;</script>'
      assert_equal expected, result
    end

    test "script context escaping for block expressions" do
      template = "<script>const name = `<%= @wrap.call do %><% end %>`;</script>"
      wrap = ->(&block) { block.call || "${alert(1)}`;alert(2);//" }
      result = evaluate_template(template, wrap: wrap)

      expected = '<script>const name = `\\x24{alert(1)}\\x60;alert(2);//`;</script>'
      assert_equal expected, result
    end

    test "script context escaping for block expressions with escape: false" do
      template = '<script>const name = "<%= @wrap.call do %><% end %>";</script>'
      wrap = ->(&block) { block.call || '";alert(1);//' }
      result = evaluate_template(template, { wrap: wrap }, escape: false)

      expected = '<script>const name = "\\x22;alert(1);//";</script>'
      assert_equal expected, result
    end

    test "attribute context escaping for block expressions" do
      template = '<div title="<%= @wrap.call do %><% end %>"></div>'
      wrap = ->(&block) { block.call || "\" onmouseover=\"alert(1)" }
      result = evaluate_template(template, wrap: wrap)

      expected = '<div title="&quot; onmouseover=&quot;alert(1)"></div>'
      assert_equal expected, result
    end

    test "unquoted attribute value with erb output is quoted" do
      template = "<div class=<%= @malicious %>>Content</div>"
      result = evaluate_template(template, malicious: "a onmouseover=alert(1)")

      assert_equal '<div class="a onmouseover=alert(1)">Content</div>', result
    end

    test "unquoted attribute value with erb output and a quote is quoted and escaped" do
      template = "<div class=btn-<%= @malicious %>>Content</div>"
      result = evaluate_template(template, malicious: 'a" onmouseover="alert(1)')

      assert_equal '<div class="btn-a&quot; onmouseover=&quot;alert(1)">Content</div>', result
    end

    test "unquoted attribute value with erb output in a conditional is quoted" do
      template = "<div class=<% if @show %><%= @malicious %><% end %>>Content</div>"
      result = evaluate_template(template, show: true, malicious: "a onmouseover=alert(1)")

      assert_equal '<div class="a onmouseover=alert(1)">Content</div>', result
    end

    test "unquoted attribute value without erb output stays unquoted" do
      template = "<div class=<% if @show %>active<% else %>inactive<% end %> id=static>Content</div>"
      result = evaluate_template(template, show: true)

      assert_equal "<div class=active id=static>Content</div>", result
    end

    test "tag.attributes followed by HTML attributes allowed" do
      template = '<button <%= tag.attributes(id: "cta", aria: { expanded: false }) %> class="primary">Click</button>'

      result = compile_template(template)
      assert result.is_a?(String)
    end

    test "non-tag.attributes erb output followed by HTML attributes blocked" do
      template = '<div <%= @malicious %> class="primary">Content</div>'

      error = assert_raises(Herb::Engine::SecurityError) do
        compile_template(template)
      end

      assert_snapshot_matches(error.message, template)
    end

    test "tag.attributes in a conditional followed by an attribute without whitespace allowed" do
      template = '<button <% if @cta %><%= tag.attributes(id: "cta") %><% end %>disabled >Click</button>'

      result = compile_template(template)
      assert result.is_a?(String)
    end

    test "tag.attributes in a conditional with an attribute in the else branch allowed" do
      template = '<button <% if @cta %><%= tag.attributes(id: "cta") %><% else %>disabled <% end %>>Click</button>'

      result = compile_template(template)
      assert result.is_a?(String)
    end

    test "erb output in a conditional in attribute position blocked" do
      template = "<div <% if @show %><%= @malicious %><% end %>>Content</div>"

      error = assert_raises(Herb::Engine::SecurityError) do
        compile_template(template)
      end

      assert_snapshot_matches(error.message, template)
    end

    test "erb output in a conditional followed by an attribute blocked" do
      template = '<div <% if @show %><%= @malicious %><% end %>class="a">Content</div>'

      error = assert_raises(Herb::Engine::SecurityError) do
        compile_template(template)
      end

      assert_snapshot_matches(error.message, template)
    end

    test "erb output in an else branch in attribute position blocked" do
      template = "<div <% if @show %>hidden<% else %><%= @malicious %><% end %>>Content</div>"

      error = assert_raises(Herb::Engine::SecurityError) do
        compile_template(template)
      end

      assert_snapshot_matches(error.message, template)
    end

    test "erb output in a nested conditional in attribute position blocked" do
      template = "<div <% if @show %><% unless @hide %><%= @malicious %><% end %><% end %>>Content</div>"

      error = assert_raises(Herb::Engine::SecurityError) do
        compile_template(template)
      end

      assert_snapshot_matches(error.message, template)
    end

    test "erb output in a loop in attribute position blocked" do
      template = "<div <% @items.each do |item| %><%= item %> <% end %>>Content</div>"

      error = assert_raises(Herb::Engine::SecurityError) do
        compile_template(template)
      end

      assert_snapshot_matches(error.message, template)
    end

    test "tag.attributes in a conditional in attribute position allowed" do
      template = '<div <% if @show %><%= tag.attributes(id: "a") %><% end %>>Content</div>'

      result = compile_template(template)
      assert result.is_a?(String)
    end

    test "erb output in an attribute value in a conditional allowed" do
      template = '<div <% if @show %>class="<%= @name %>"<% end %>>Content</div>'

      result = compile_template(template)
      assert result.is_a?(String)
    end
  end
end
