# frozen_string_literal: true

require_relative "../test_helper"

module Analyze
  class ConditionalElementTest < Minitest::Spec
    include SnapshotUtils

    test "simple conditional element" do
      assert_parsed_snapshot(<<~HTML)
        <% if @with_icon %>
          <div class="icon">
        <% end %>
          <span>Hello</span>
        <% if @with_icon %>
          </div>
        <% end %>
      HTML
    end

    test "conditional element with unless" do
      assert_parsed_snapshot(<<~HTML)
        <% unless @compact %>
          <div class="wrapper">
        <% end %>
          <span>Content</span>
        <% unless @compact %>
          </div>
        <% end %>
      HTML
    end

    test "nested conditional elements" do
      assert_parsed_snapshot(<<~HTML)
        <% if @outer %>
          <div class="outer">
        <% end %>
          <% if @inner %>
            <div class="inner">
          <% end %>
            <span>Nested</span>
          <% if @inner %>
            </div>
          <% end %>
        <% if @outer %>
          </div>
        <% end %>
      HTML
    end

    test "conditional element with body content" do
      assert_parsed_snapshot(<<~HTML)
        <% if @with_wrapper %>
          <section class="wrapper">
        <% end %>
          <h1>Title</h1>
          <p>Description</p>
          <% if true %>
            <span>Conditional inside</span>
          <% end %>
        <% if @with_wrapper %>
          </section>
        <% end %>
      HTML
    end

    test "conditional element with attributes" do
      assert_parsed_snapshot(<<~HTML)
        <% if @styled %>
          <div id="container" class="styled" data-value="test">
        <% end %>
          <span>Content</span>
        <% if @styled %>
          </div>
        <% end %>
      HTML
    end

    test "non-matching: if vs unless should not match" do
      assert_parsed_snapshot(<<~HTML)
        <% if @condition %>
          <div>
        <% end %>
          <span>Content</span>
        <% unless @condition %>
          </div>
        <% end %>
      HTML
    end

    test "non-matching: different conditions" do
      assert_parsed_snapshot(<<~HTML)
        <% if @open_condition %>
          <div>
        <% end %>
          <span>Content</span>
        <% if @close_condition %>
          </div>
        <% end %>
      HTML
    end

    test "non-matching: else branch present" do
      assert_parsed_snapshot(<<~HTML)
        <% if @condition %>
          <div>
        <% else %>
          <span>Else content</span>
        <% end %>
          <span>Content</span>
        <% if @condition %>
          </div>
        <% end %>
      HTML
    end

    test "non-matching: multiple tags in conditional" do
      assert_parsed_snapshot(<<~HTML)
        <% if @condition %>
          <div>
          <span>Extra tag</span>
        <% end %>
          Content
        <% if @condition %>
          </div>
        <% end %>
      HTML
    end

    test "multiple nested open and close tags in same conditional" do
      assert_parsed_snapshot(<<~HTML)
        <% if @wrapped %>
          <div class="outer">
            <div class="inner">
        <% end %>
          <span>Body</span>
        <% if @wrapped %>
            </div>
          </div>
        <% end %>
      HTML
    end

    test "non-matching: nested conditionals with different nesting in open and close" do
      assert_parsed_snapshot(<<~HTML)
        <% if true? %>
          <% if something? %>
            <div class="outer">
          <% end %>
          <div class="inner">
        <% end %>
        <span>Body</span>
        <% if true? %>
            </div>
          <% if something? %>
            </div>
          <% end %>
        <% end %>
      HTML
    end

    test "non-matching: condition mismatch" do
      assert_parsed_snapshot(<<~HTML)
        <% if true? %>
          <div class="outer">
        <% end %>
        <span>Body</span>
        <% if true %>
          </div>
        <% end %>
      HTML
    end

    test "non-matching: different tag names" do
      assert_parsed_snapshot(<<~HTML)
        <% if @condition %>
          <div>
        <% end %>
          <span>Content</span>
        <% if @condition %>
          </span>
        <% end %>
      HTML
    end

    test "conditional element inside block" do
      assert_parsed_snapshot(<<~HTML)
        <% items.each do |item| %>
          <% if item.wrapped? %>
            <div class="item-wrapper">
          <% end %>
            <span><%= item.name %></span>
          <% if item.wrapped? %>
            </div>
          <% end %>
        <% end %>
      HTML
    end

    test "multiple sequential conditional elements" do
      assert_parsed_snapshot(<<~HTML)
        <% if @first %>
          <div class="first">
        <% end %>
          <span>First</span>
        <% if @first %>
          </div>
        <% end %>

        <% if @second %>
          <section class="second">
        <% end %>
          <span>Second</span>
        <% if @second %>
          </section>
        <% end %>
      HTML
    end

    test "complete elements inside matching if blocks should not trigger multiple tags error" do
      assert_parsed_snapshot(<<~HTML)
        <% if condition %>
          <div>
            <h2>Title</h2>
            <p>Description</p>
          </div>
        <% end %>

        <% if condition %>
          <div>
            <h2>Title</h2>
            <p>Description</p>
          </div>
        <% end %>
      HTML
    end

    test "complete elements with same condition in nested scope should not trigger error" do
      assert_parsed_snapshot(<<~HTML)
        <div>
          <% if @is_owner %>
            <div class="section">
              <h2>Title</h2>
              <p>Description</p>
            </div>
          <% end %>

          <% if @is_owner %>
            <div class="section">
              <h2>Title</h2>
              <p>Description</p>
            </div>
          <% end %>
        </div>
      HTML
    end

    test "matching unless blocks with balanced tags should not trigger error" do
      assert_parsed_snapshot(<<~HTML)
        <% unless hidden %>
          <div>
            <h2>Title</h2>
          </div>
        <% end %>
        <% unless hidden %>
          <div>
            <span>Content</span>
          </div>
        <% end %>
      HTML
    end

    test "if blocks with deeply nested balanced tags should not trigger error" do
      assert_parsed_snapshot(<<~HTML)
        <% if condition %>
          <div>
            <section>
              <h1>Title</h1>
              <p>Description</p>
            </section>
          </div>
        <% end %>
        <% if condition %>
          <div>
            <section>
              <h1>Title</h1>
              <p>Description</p>
            </section>
          </div>
        <% end %>
      HTML
    end

    test "multiple tags in matching conditionals" do
      assert_parsed_snapshot(<<~HTML)
        <% if condition %>
          <div>
          <span>
        <% end %>
          content
        <% if condition %>
          </span>
          </div>
        <% end %>
      HTML
    end

    test "conditional element inside case/when branch" do
      assert_parsed_snapshot(<<~HTML)
        <% case value %>
        <% when 1 %>
          <% if condition %>
            <div>
          <% end %>
          Content
          <% if condition %>
            </div>
          <% end %>
        <% end %>
      HTML
    end

    test "conditional element inside case/in branch" do
      assert_parsed_snapshot(<<~HTML)
        <% case value %>
        <% in 1 %>
          <% if condition %>
            <div>
          <% end %>
          Content
          <% if condition %>
            </div>
          <% end %>
        <% end %>
      HTML
    end

    test "conditional elements inside multiple case/in branches" do
      assert_parsed_snapshot(<<~HTML)
        <% case value %>
        <% in Integer %>
          <% if condition %>
            <div>
          <% end %>
          Integer
          <% if condition %>
            </div>
          <% end %>
        <% in String %>
          <% unless condition %>
            <span>
          <% end %>
          String
          <% unless condition %>
            </span>
          <% end %>
        <% end %>
      HTML
    end

    test "conditional element inside else branch of case/in" do
      assert_parsed_snapshot(<<~HTML)
        <% case value %>
        <% in 1 %>
          One
        <% else %>
          <% if condition %>
            <div>
          <% end %>
          Content
          <% if condition %>
            </div>
          <% end %>
        <% end %>
      HTML
    end

    test "non-matching: different conditions inside case/in branch" do
      assert_parsed_snapshot(<<~HTML)
        <% case value %>
        <% in 1 %>
          <% if first %>
            <div>
          <% end %>
          Content
          <% if second %>
            </div>
          <% end %>
        <% end %>
      HTML
    end

    test "conditional element with assignment beside the opening tag" do
      assert_parsed_snapshot(<<~HTML, strict: true)
        <select>
          <% options.each do |group_name, opts| %>
            <% next if opts.empty? %>
            <% if group_name %>
              <% attributes = {"label" => group_name} %>
              <optgroup <%== html_attrs(attributes) %>>
            <% end %>
            <% opts.each do |value, text| %>
              <option value="<%= value %>"><%= text %></option>
            <% end %>
            <% if group_name %>
              </optgroup>
            <% end %>
          <% end %>
        </select>
      HTML
    end

    test "conditional element with silent tags beside the opening and closing tag" do
      assert_parsed_snapshot(<<~HTML, strict: true)
        <% if wrapped %>
          <%# Wrapper %>
          <%- count += 1 -%>
          <div>
        <% end %>
          Content
        <% if wrapped %>
          </div>
          <% count -= 1 %>
        <% end %>
      HTML
    end

    test "conditional element with assignment in the opening condition" do
      assert_parsed_snapshot(<<~HTML, strict: true)
        <% if (collapsible = count > 10) %><details><% end %>
          Content
        <% if collapsible %></details><% end %>
      HTML
    end

    test "conditional element with unparenthesized instance variable assignment in the opening condition" do
      assert_parsed_snapshot(<<~HTML, strict: true)
        <% unless @flat = params[:flat] %><details><% end %>
          Content
        <% unless @flat %></details><% end %>
      HTML
    end

    test "non-matching: assignment beside the opening tag with different conditions" do
      assert_parsed_snapshot(<<~HTML)
        <% if first %>
          <% attributes = {} %>
          <div>
        <% end %>
          Content
        <% if second %>
          </div>
        <% end %>
      HTML
    end

    test "non-matching: output tag beside the opening tag" do
      assert_parsed_snapshot(<<~HTML)
        <% if wrapped %>
          <%= label %>
          <div>
        <% end %>
          Content
        <% if wrapped %>
          </div>
        <% end %>
      HTML
    end

    test "non-matching: opening condition assigns a different variable" do
      assert_parsed_snapshot(<<~HTML)
        <% if (collapsible = count > 10) %><details><% end %>
          Content
        <% if count %></details><% end %>
      HTML
    end

    test "non-matching: opening condition is more than the assignment" do
      assert_parsed_snapshot(<<~HTML)
        <% if (collapsible = count > 10) && enabled %><details><% end %>
          Content
        <% if collapsible %></details><% end %>
      HTML
    end

    test "non-matching: opening condition compares the variable" do
      assert_parsed_snapshot(<<~HTML)
        <% if collapsible == true %><details><% end %>
          Content
        <% if collapsible %></details><% end %>
      HTML
    end

    test "elements sharing an opening conditional with separate closing conditionals" do
      assert_parsed_snapshot(<<~HTML, strict: true)
        <div>
          <% if collapsible %><details><summary><% end %>
          <h3>Title</h3>
          <% if collapsible %></summary><% end %>
          <p>Content</p>
          <% if collapsible %></details><% end %>
        </div>
      HTML
    end

    test "elements sharing an opening conditional with an assignment in the condition" do
      assert_parsed_snapshot(<<~HTML, strict: true)
        <% if (collapsible = count > 10) %><details><summary><% end %>
          <h3>Title</h3>
        <% if collapsible %></summary><% end %>
          <p>Content</p>
        <% if collapsible %></details><% end %>
      HTML
    end

    test "three elements sharing an opening conditional with separate closing conditionals" do
      assert_parsed_snapshot(<<~HTML, strict: true)
        <% if collapsible %><details><summary><span><% end %>
          Title
        <% if collapsible %></span><% end %>
          Subtitle
        <% if collapsible %></summary><% end %>
          Content
        <% if collapsible %></details><% end %>
      HTML
    end

    test "three elements sharing an opening conditional with two sharing a closing conditional" do
      assert_parsed_snapshot(<<~HTML, strict: true)
        <% if collapsible %><details><summary><span><% end %>
          Title
        <% if collapsible %></span></summary><% end %>
          Content
        <% if collapsible %></details><% end %>
      HTML
    end

    test "elements sharing a closing conditional with separate opening conditionals" do
      assert_parsed_snapshot(<<~HTML, strict: true)
        <% if wrapped %><section><% end %>
          Title
        <% if wrapped %><div><% end %>
          Content
        <% if wrapped %></div></section><% end %>
      HTML
    end

    test "elements sharing conditionals that overlap" do
      assert_parsed_snapshot(<<~HTML, strict: true)
        <% if wrapped %><section><div><% end %>
          Title
        <% if wrapped %><span><% end %>
          Content
        <% if wrapped %></span></div><% end %>
          Footer
        <% if wrapped %></section><% end %>
      HTML
    end

    test "elements sharing conditionals without a body" do
      assert_parsed_snapshot(<<~HTML, strict: true)
        <% if wrapped %><section><div><% end %><% if wrapped %></div></section><% end %>
      HTML
    end

    test "non-matching: shared opening conditional with a different closing condition" do
      assert_parsed_snapshot(<<~HTML)
        <% if first %><details><summary><% end %>
          Title
        <% if second %></summary><% end %>
          Content
        <% if first %></details><% end %>
      HTML
    end

    test "non-matching: shared opening conditional closed in the wrong order" do
      assert_parsed_snapshot(<<~HTML)
        <% if collapsible %><details><summary><% end %>
          Title
        <% if collapsible %></details><% end %>
          Content
        <% if collapsible %></summary><% end %>
      HTML
    end

    test "non-matching: shared opening and closing conditional closed in the wrong order" do
      assert_parsed_snapshot(<<~HTML)
        <% if wrapped %><section><div><% end %>
          Content
        <% if wrapped %></section></div><% end %>
      HTML
    end

    test "non-matching: shared opening conditional with an element that is never closed" do
      assert_parsed_snapshot(<<~HTML)
        <% if collapsible %><details><summary><span><% end %>
          Title
        <% if collapsible %></summary><% end %>
          Content
        <% if collapsible %></details><% end %>
      HTML
    end

    test "non-matching: separate conditional elements closed in the wrong order" do
      assert_parsed_snapshot(<<~HTML)
        <% if first %><div><% end %>
          Title
        <% if second %><span><% end %>
          Content
        <% if first %></div><% end %>
          Footer
        <% if second %></span><% end %>
      HTML
    end

    test "overlapping conditional elements" do
      assert_parsed_snapshot(<<~HTML)
        <% if first %>
          <div>
        <% end %>
        <% if second %>
          <section>
        <% end %>
        Content
        <% if first %>
          </div>
        <% end %>
        <% if second %>
          </section>
        <% end %>
      HTML
    end

    test "nested conditional elements with different assignments in the opening conditions" do
      assert_parsed_snapshot(<<~HTML, strict: true)
        <% if (outer = count > 10) %><section><% end %>
          <% if (inner = count > 20) %><div><% end %>
            Content
          <% if inner %></div><% end %>
        <% if outer %></section><% end %>
      HTML
    end

    test "conditional elements reusing the same assignment in the opening conditions" do
      assert_parsed_snapshot(<<~HTML, strict: true)
        <% if (open = first?) %><div><% end %>
          First
        <% if open %></div><% end %>
        <% if (open = second?) %><div><% end %>
          Second
        <% if open %></div><% end %>
      HTML
    end

    test "conditional element with the same assignment in the opening and closing condition" do
      assert_parsed_snapshot(<<~HTML, strict: true)
        <% if (open = count > 10) %><div><% end %>
          Content
        <% if (open = count > 10) %></div><% end %>
      HTML
    end

    test "conditional element closed past an unclosed assignment in an opening condition" do
      assert_parsed_snapshot(<<~HTML)
        <% if (outer = count > 10) %><div><% end %>
          <% if (inner = count > 20) %><div><% end %>
            Content
        <% if outer %></div><% end %>
      HTML
    end

    test "non-matching: several opening conditions assign different variables" do
      assert_parsed_snapshot(<<~HTML)
        <% if (first = count > 10) %><div><% end %>
        <% if (second = count > 20) %><div><% end %>
        <% if (third = count > 30) %><div><% end %>
          Content
        <% if fourth %></div><% end %>
        <% if fifth %></div><% end %>
        <% if sixth %></div><% end %>
      HTML
    end

    test "non-matching: only the closing condition is an assignment" do
      assert_parsed_snapshot(<<~HTML)
        <% if open %><div><% end %>
          Content
        <% if (open = count > 10) %></div><% end %>
      HTML
    end
  end
end
