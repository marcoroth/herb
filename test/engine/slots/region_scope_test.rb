# frozen_string_literal: true

require_relative "../../test_helper"
require_relative "../../../lib/herb/engine"
require_relative "../../../lib/herb/engine/slots/visitor"
require_relative "../../../lib/herb/engine/slots/dynamics_compiler"

module Engine
  module Slots
    class RegionScopeTest < Minitest::Spec
      CHIP = %(<%# herb:slots %><button><%= count %></button>)

      REACTIONS = <<~ERB.chomp
        <%# herb:slots %>
        <%# herb:region post %>
        <div><%= render_chip(1) %><%= render_chip(2) %></div>
      ERB

      UNSCOPED = %(<%# herb:slots %><p><%= render_chip(1) %></p>)

      SIDEBAR = <<~ERB.chomp
        <%# herb:slots %>
        <%# herb:region post %>
        <aside><%= render_chip(3) %></aside>
      ERB

      SCOPE = "post_3.#{Herb::Engine::Slots::RegionScope.namespace("app/views/posts/_reactions.html.erb")}".freeze
      SIDEBAR_SCOPE = "post_3.#{Herb::Engine::Slots::RegionScope.namespace("app/views/posts/_sidebar.html.erb")}".freeze

      Record = Struct.new(:id) do
        def to_key = [id]
        def model_name = Struct.new(:param_key).new("post")
      end

      class View
        attr_accessor :post

        def initialize(templates, post: "post_3")
          @templates = templates
          @post = post
        end

        def render(name, **locals)
          source = @templates.fetch(name)

          locals.each { |key, value| define_singleton_method(key) { value } }

          instance_eval(source)
        end

        def render_chip(count)
          render(:chip, count: count)
        end
      end

      def html_templates
        {
          chip: compile(CHIP, "app/views/posts/_chip.html.erb"),
          reactions: compile(REACTIONS, "app/views/posts/_reactions.html.erb"),
          unscoped: compile(UNSCOPED, "app/views/posts/_unscoped.html.erb"),
          sidebar: compile(SIDEBAR, "app/views/posts/_sidebar.html.erb"),
        }
      end

      def values_templates
        {
          chip: Herb::Engine::Slots::DynamicsCompiler.new(CHIP, filename: "app/views/posts/_chip.html.erb").src,
          reactions: Herb::Engine::Slots::DynamicsCompiler.new(REACTIONS, filename: "app/views/posts/_reactions.html.erb").src,
        }
      end

      def compile(source, filename)
        Herb::Engine.new(source, visitors: [Herb::Engine::Slots::Visitor.new(mode: :client)], filename: filename).src
      end

      def occurrences(html)
        html.scan(/<!--herb-region:([^:]+):[0-9a-f]+:([^-]+)-->/)
      end

      test "a partial that declares herb:region numbers its regions and its partials' regions from the key" do
        html = View.new(html_templates).render(:reactions)

        assert_equal [
          ["app/views/posts/_reactions.html.erb", "#{SCOPE}.0"],
          ["app/views/posts/_chip.html.erb", "#{SCOPE}.0"],
          ["app/views/posts/_chip.html.erb", "#{SCOPE}.1"]
        ], occurrences(html)
      end

      test "the page and a fresh view, like a Turbo Stream renders in, give the partial the same regions" do
        page = View.new(html_templates)
        page_html = page.render(:unscoped) + page.render(:unscoped) + page.render(:reactions)

        stream_html = View.new(html_templates).render(:reactions)

        assert_equal occurrences(stream_html), occurrences(page_html).last(3)
      end

      test "regions after the scoped partial keep counting where the page left off" do
        view = View.new(html_templates)
        html = view.render(:unscoped) + view.render(:reactions) + view.render(:unscoped)

        assert_equal [
          ["app/views/posts/_unscoped.html.erb", "0"],
          ["app/views/posts/_chip.html.erb", "0"],
          ["app/views/posts/_reactions.html.erb", "#{SCOPE}.0"],
          ["app/views/posts/_chip.html.erb", "#{SCOPE}.0"],
          ["app/views/posts/_chip.html.erb", "#{SCOPE}.1"],
          ["app/views/posts/_unscoped.html.erb", "1"],
          ["app/views/posts/_chip.html.erb", "1"]
        ], occurrences(html)
      end

      test "the values program gives the partial the occurrences the page gave it" do
        payload = View.new(values_templates).render(:reactions)

        assert_equal "#{SCOPE}.0", payload[:occurrence]
        # TODO: Only match `occurrence: ` once we drop Ruby 3.3.
        assert_equal(["#{SCOPE}.0", "#{SCOPE}.1"], payload[:slots].values_at(0, 1).map { |chip| chip[/occurrence(?:: |=>)"([^"]+)"/, 1] })
      end

      test "the scope ends when the partial raises" do
        templates = html_templates.merge(chip: compile(%(<%# herb:slots %><b><%= raise "boom" %></b>), "app/views/posts/_chip.html.erb"))
        view = View.new(templates)

        assert_raises(RuntimeError) { view.render(:reactions) }

        assert_nil view.instance_variable_get(:@_herb_region_scope)
      end

      test "a partial inside a fallback gets its region from the key" do
        fragment = <<~ERB.chomp
          <%# herb:slots client %>
          <%# herb:region post %>
          <Fragment>
            <p><%= post %></p>
            <Fallback><%= render_chip(1) %></Fallback>
          </Fragment>
        ERB

        templates = html_templates.merge(fragment: compile(fragment, "app/views/posts/_fragment.html.erb"))
        view = View.new(templates)
        html = view.render(:unscoped) + view.render(:fragment)
        scope = "post_3.#{Herb::Engine::Slots::RegionScope.namespace("app/views/posts/_fragment.html.erb")}"

        assert_equal [
          ["app/views/posts/_unscoped.html.erb", "0"],
          ["app/views/posts/_chip.html.erb", "0"],
          ["app/views/posts/_fragment.html.erb", "#{scope}.0"],
          ["app/views/posts/_chip.html.erb", "#{scope}.fallback.#{Herb::Engine::Slots::RegionScope.namespace("app/views/posts/_fragment.html.erb")}.0"]
        ], occurrences(html)

        assert_nil view.instance_variable_get(:@_herb_region_scope)
      end

      test "a nil key leaves the partial numbered by render order" do
        html = View.new(html_templates, post: nil).render(:reactions)

        assert_equal [
          ["app/views/posts/_reactions.html.erb", "0"],
          ["app/views/posts/_chip.html.erb", "0"],
          ["app/views/posts/_chip.html.erb", "1"]
        ], occurrences(html)
      end

      test "a partial without a key keeps counting across renders in a fresh view" do
        [nil, ""].each do |key|
          view = View.new(html_templates, post: key)
          html = view.render(:reactions) + view.render(:reactions)

          assert_equal [
            ["app/views/posts/_reactions.html.erb", "0"],
            ["app/views/posts/_chip.html.erb", "0"],
            ["app/views/posts/_chip.html.erb", "1"],
            ["app/views/posts/_reactions.html.erb", "1"],
            ["app/views/posts/_chip.html.erb", "2"],
            ["app/views/posts/_chip.html.erb", "3"]
          ], occurrences(html)
        end
      end

      test "the values program keeps counting across renders without a key" do
        [nil, ""].each do |key|
          view = View.new(values_templates, post: key)

          assert_equal([0, 1], [view.render(:reactions), view.render(:reactions)].map { |payload| payload[:occurrence] })
        end
      end

      test "two templates with the same key give a partial they both render different regions" do
        view = View.new(html_templates)
        html = view.render(:reactions) + view.render(:sidebar)

        assert_equal [
          ["app/views/posts/_reactions.html.erb", "#{SCOPE}.0"],
          ["app/views/posts/_chip.html.erb", "#{SCOPE}.0"],
          ["app/views/posts/_chip.html.erb", "#{SCOPE}.1"],
          ["app/views/posts/_sidebar.html.erb", "#{SIDEBAR_SCOPE}.0"],
          ["app/views/posts/_chip.html.erb", "#{SIDEBAR_SCOPE}.0"]
        ], occurrences(html)
      end

      test "turns a record, an array and unsafe characters into a key the marker can carry" do
        assert_equal "post_7", Herb::Engine::Slots::RegionScope.key_for(Record.new(7))
        assert_equal "post_7-reactions", Herb::Engine::Slots::RegionScope.key_for([Record.new(7), :reactions])
        assert_equal "a%3Ab%2Dc%20d%E2%9C%93", Herb::Engine::Slots::RegionScope.key_for("a:b-c d\u2713")
        assert_nil Herb::Engine::Slots::RegionScope.key_for("")
      end

      FALLBACK = <<~ERB.chomp
        <%# herb:slots client %>
        <%# herb:state (peek: "basel") %>
        <Fragment><p><%= peek.upcase %></p><Fallback><%= render_chip(1) %></Fallback></Fragment>
      ERB

      FALLBACK_SCOPE = ".fallback.#{Herb::Engine::Slots::RegionScope.namespace("app/views/posts/_card.html.erb")}".freeze

      test "a partial inside a parked fallback leaves the numbers of the page's own partials alone" do
        view = View.new({ chip: compile(CHIP, "app/views/posts/_chip.html.erb"), card: compile(FALLBACK, "app/views/posts/_card.html.erb") })
        html = view.render(:card) + view.render(:chip, count: 2)

        assert_equal [
          ["app/views/posts/_card.html.erb", "0"],
          ["app/views/posts/_chip.html.erb", "#{FALLBACK_SCOPE}.0"],
          ["app/views/posts/_chip.html.erb", "0"]
        ], occurrences(html)
      end

      test "the values program gives a partial after a parked fallback the number it has on the page" do
        view = View.new({
          chip: Herb::Engine::Slots::DynamicsCompiler.new(CHIP, filename: "app/views/posts/_chip.html.erb").src,
          card: Herb::Engine::Slots::DynamicsCompiler.new(FALLBACK, filename: "app/views/posts/_card.html.erb").src,
        })

        view.render(:card)

        assert_equal 0, view.render(:chip, count: 2)[:occurrence]
      end

      test "a partial with its own key inside a parked fallback has the region its values response names" do
        fallback = FALLBACK.sub("render_chip(1)", "render(:reactions)")
        page = View.new(html_templates.merge(card: compile(fallback, "app/views/posts/_card.html.erb"))).render(:card)

        assert_equal [
          ["app/views/posts/_card.html.erb", "0"],
          ["app/views/posts/_reactions.html.erb", "#{SCOPE}.0"],
          ["app/views/posts/_chip.html.erb", "#{SCOPE}.0"],
          ["app/views/posts/_chip.html.erb", "#{SCOPE}.1"]
        ], occurrences(page)

        assert_equal "#{SCOPE}.0", View.new(values_templates).render(:reactions)[:occurrence]
      end

      test "a key named fallback is not a parked fallback's scope" do
        namespace = Herb::Engine::Slots::RegionScope.namespace("app/views/posts/_reactions.html.erb")

        ["fallback", ".fallback"].zip(["fallback", "%2Efallback"]).each do |key, scope|
          assert_equal "#{scope}.#{namespace}.0", View.new(values_templates, post: key).render(:reactions)[:occurrence]
        end
      end
    end
  end
end
