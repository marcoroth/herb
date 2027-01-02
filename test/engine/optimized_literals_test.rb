# frozen_string_literal: true

require_relative "../test_helper"
require_relative "../snapshot_utils"
require "herb/engine/visitors/optimize_visitor"

module Engine
  class OptimizedLiteralsTest < Minitest::Spec
    include SnapshotUtils

    def optimize_options(**options)
      { visitors: [Herb::Engine::OptimizeVisitor.new], **options }
    end

    def render(source, flag:)
      binding.tap { |context| context.local_variable_set(:flag, flag) }.eval(source)
    end

    describe "what folds into text" do
      test "a string literal" do
        assert_compiled_snapshot(%(<p><%= "Total" %>: <%= count %></p>), optimize_options)
      end

      test "an integer literal" do
        assert_compiled_snapshot("<p><%= 1 %> of <%= count %></p>", optimize_options)
      end

      test "a float literal" do
        assert_compiled_snapshot("<p><%= 1.5 %> of <%= count %></p>", optimize_options)
      end

      test "a literal in a branch" do
        assert_compiled_snapshot(%(<% if flag %><%= "yes" %><% end %>), optimize_options)
      end

      test "a literal behind a statement modifier, inside the branch the parser unrolls it into" do
        assert_compiled_snapshot(%(<p><%= "yes" if flag %></p>), optimize_options)
      end

      test "a template left fully static collapses to the string it renders" do
        assert_compiled_snapshot(%(<h1><%= "hello" %></h1>), optimize_options)
      end

      test "a fully static template collapses with verify on, because a literal leaves nothing to verify" do
        assert_compiled_snapshot(%(<h1><%= "hello" %></h1>), visitors: [Herb::Engine::OptimizeVisitor.new(verify: true)])
      end
    end

    describe "how it escapes" do
      test "applies at compile time the escaping the renderer would have applied" do
        assert_compiled_snapshot(%(<p><%= "it's" %></p>), optimize_options(escape: true))
      end

      test "leaves raw output raw" do
        assert_compiled_snapshot(%(<p><%= "<b>bold</b>" %></p>), optimize_options)
      end

      test "honors the double equals indicator escaping when the engine does not" do
        assert_compiled_snapshot(%(<p><%== "<b>bold</b>" %></p>), optimize_options)
      end

      test "honors the double equals indicator staying raw when the engine escapes" do
        assert_compiled_snapshot(%(<p><%== "<b>bold</b>" %></p>), optimize_options(escape: true))
      end

      test "applies the attribute escape inside an attribute value" do
        assert_compiled_snapshot(%(<img alt="<%= "Herb's logo" %>">), optimize_options)
      end

      test "applies the JavaScript escape inside a script element" do
        assert_compiled_snapshot(%(<script>let text = "<%= "line\\nbreak" %>";</script>), optimize_options)
      end

      test "applies the CSS escape inside a style element" do
        assert_compiled_snapshot(%(<style>.a { color: <%= "red" %>; }</style>), optimize_options)
      end
    end

    describe "how it quotes an unquoted attribute value" do
      test "a literal" do
        assert_compiled_snapshot(%(<div title=<%= "a b" %>></div>), optimize_options)
      end

      test "a literal next to static text" do
        assert_compiled_snapshot(%(<div class=btn-<%= "primary" %>></div>), optimize_options)
      end

      test "a literal in a branch" do
        assert_compiled_snapshot(%(<div title=<% if flag %><%= "a b" %><% end %>></div>), optimize_options)
      end

      test "a literal behind a statement modifier" do
        assert_compiled_snapshot(%(<div title=<%= "a b" if flag %>></div>), optimize_options)
      end

      test "a ternary over literals" do
        assert_compiled_snapshot(%(<div title=<%= flag ? "a b" : "c d" %>></div>), optimize_options)
      end

      test "static text in a branch stays unquoted" do
        assert_compiled_snapshot(%(<div class=<% if flag %>active<% else %>inactive<% end %>></div>), optimize_options)
      end

      test "a disabled attribute escape stays unquoted" do
        assert_compiled_snapshot(%(<div title=<%= "a" %>></div>), optimize_options(attrfunc: nil))
      end

      {
        %(<div title=<%= "a b" %>></div>) => [%(<div title="a b"></div>), %(<div title="a b"></div>)],
        %(<div title=<%= "a b" if flag %> class=c></div>) => [%(<div title="a b" class=c></div>), %(<div title="" class=c></div>)],
        %(<div title=<%= "a b" unless flag %>></div>) => [%(<div title=""></div>), %(<div title="a b"></div>)],
        %(<div title=<%= flag ? "a b" : "c d" %>></div>) => [%(<div title="a b"></div>), %(<div title="c d"></div>)],
        %(<div title=<%= ("a b" if flag) %>></div>) => [%(<div title="a b"></div>), %(<div title=""></div>)],
        %(<div title=<%= flag.to_s if flag %>></div>) => [%(<div title="true"></div>), %(<div title=""></div>)],
        %(<div class=<% if flag %>active<% else %>inactive<% end %>></div>) => [%(<div class=active></div>), %(<div class=inactive></div>)],
      }.each do |template, (truthy, falsy)|
        {
          "without the visitor" => -> { {} },
          "with the visitor" => -> { { visitors: [Herb::Engine::OptimizeVisitor.new] } },
          "with only the conditionals transformed" => -> { { parser_options: { transform_conditionals: true } } },
        }.each do |name, options|
          test "#{template} #{name}" do
            source = Herb::Engine.new(template, **options.call).src

            assert_equal truthy, render(source, flag: true)
            assert_equal falsy, render(source, flag: false)
          end
        end
      end
    end

    describe "what stays dynamic" do
      test "an expression" do
        assert_compiled_snapshot("<p><%= greeting %></p>", optimize_options)
      end

      test "a string with interpolation" do
        assert_compiled_snapshot(%(<p><%= "a\#{b}" %></p>), optimize_options)
      end

      test "a literal in a trimming tag" do
        assert_compiled_snapshot(%(<p><%= "hi" -%>\ntail</p>), optimize_options)
      end

      test "a literal in a tag that spans lines" do
        assert_compiled_snapshot(%(<p><%=\n"hello" %></p>), optimize_options)
      end

      test "a literal that renders nothing" do
        assert_compiled_snapshot(%(<p><%= "" %></p>), optimize_options)
      end

      test "a value a swapped-out escape function might treat differently" do
        assert_compiled_snapshot(%(<p><%= "it's" %></p>), optimize_options(escape: true, escapefunc: "::CGI.escapeHTML"))
      end
    end

    describe "with a swapped-out escape function" do
      test "a value the stock function leaves untouched still folds" do
        assert_compiled_snapshot(%(<p><%= "hello" %></p>), optimize_options(escape: true, escapefunc: "::CGI.escapeHTML"))
      end
    end

    describe "what it renders" do
      test "renders what the expressions would have rendered" do
        assert_evaluated_snapshot(
          %(<p><%= "Total" %>: <%= count %> <%= "item" %><%= "s" if count != 1 %></p>),
          { count: 2 },
          optimize_options
        )
      end

      test "renders escaped text the way the renderer would have" do
        assert_evaluated_snapshot(
          %(<img alt="<%= "Herb's logo" %>" title="<%= title %>">),
          { title: "Herb" },
          optimize_options(escape: true)
        )
      end
    end
  end
end
