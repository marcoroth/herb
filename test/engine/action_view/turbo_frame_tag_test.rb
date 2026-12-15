# frozen_string_literal: true

require_relative "action_view_test_helper"

module Engine
  module ActionView
    class TurboFrameTagTest < Minitest::Spec
      include ActionViewTestHelper

      ModelName = Data.define(:param_key)

      Article = Data.define(:id) do
        def self.model_name = ModelName.new(param_key: "article")
        def model_name = self.class.model_name
        def to_key = id && [id]
      end

      test "turbo_frame_tag with block" do
        assert_optimized_snapshot(<<~ERB)
          <%= turbo_frame_tag "tray" do %>
            Content
          <% end %>
        ERB
      end

      test "turbo_frame_tag without block" do
        assert_optimized_snapshot('<%= turbo_frame_tag "tray" %>')
      end

      test "turbo_frame_tag with src" do
        assert_optimized_snapshot('<%= turbo_frame_tag "tray", src: "/path" %>')
      end

      test "turbo_frame_tag with src and target" do
        assert_optimized_snapshot('<%= turbo_frame_tag "tray", src: "/path", target: "_top" %>')
      end

      test "turbo_frame_tag with loading lazy" do
        assert_optimized_snapshot('<%= turbo_frame_tag "tray", src: "/path", loading: "lazy" %>')
      end

      test "turbo_frame_tag with class and block" do
        assert_optimized_snapshot(<<~ERB)
          <%= turbo_frame_tag "tray", class: "frame" do %>
            Content
          <% end %>
        ERB
      end

      test "turbo_frame_tag with variable id" do
        assert_optimized_snapshot(
          "<%= turbo_frame_tag dom_id do %>Content<% end %>",
          { dom_id: "post_1" }
        )
      end

      test "turbo_frame_tag with data attributes" do
        assert_optimized_snapshot('<%= turbo_frame_tag "tray", data: { controller: "frame" } do %>Content<% end %>')
      end

      test "turbo_frame_tag with variable string id" do
        assert_optimized_snapshot("<%= turbo_frame_tag frame_id %>", { frame_id: "tray" })
      end

      test "turbo_frame_tag with variable nil id" do
        assert_optimized_snapshot("<%= turbo_frame_tag frame_id %>", { frame_id: nil })
      end

      test "turbo_frame_tag with variable id that needs escaping" do
        assert_optimized_snapshot("<%= turbo_frame_tag frame_id %>", { frame_id: %(a"b'<c>&d) })
      end

      test "turbo_frame_tag with unset instance variable" do
        assert_optimized_snapshot("<%= turbo_frame_tag @frame %>")
      end

      test "turbo_frame_tag with multiple static ids" do
        assert_optimized_snapshot('<%= turbo_frame_tag "a", "b" %>')
      end

      test "turbo_frame_tag with symbol and string ids and src" do
        assert_optimized_snapshot('<%= turbo_frame_tag :a, "b", :c, src: "/path" %>')
      end

      test "turbo_frame_tag with string and integer ids" do
        assert_optimized_snapshot('<%= turbo_frame_tag "tray", 1 %>')
      end

      test "turbo_frame_tag with string and variable ids and block" do
        assert_optimized_snapshot('<%= turbo_frame_tag "tray", number do %>Content<% end %>', { number: 1 })
      end

      test "turbo_frame_tag with interpolated string id" do
        assert_optimized_snapshot('<%= turbo_frame_tag "tray_#{number}" %>', { number: 1 })
      end

      test "turbo_frame_tag with interpolated string id and suffix" do
        assert_optimized_snapshot('<%= turbo_frame_tag "tray_#{number}", :comments %>', { number: 1 })
      end

      test "turbo_frame_tag with array id" do
        assert_optimized_snapshot('<%= turbo_frame_tag [number, "tray"] %>', { number: 1 })
      end

      test "turbo_frame_tag with splatted ids" do
        assert_optimized_snapshot("<%= turbo_frame_tag(*ids) %>", { ids: ["a", 1] })
      end

      test "turbo_frame_tag with empty splatted ids" do
        assert_optimized_snapshot("<%= turbo_frame_tag(*ids) %>", { ids: [] })
      end

      test "turbo_frame_tag with record" do
        assert_optimized_snapshot("<%= turbo_frame_tag article %>", { article: Article.new(id: 1) })
      end

      test "turbo_frame_tag with new record" do
        assert_optimized_snapshot("<%= turbo_frame_tag article %>", { article: Article.new(id: nil) })
      end

      test "turbo_frame_tag with record class" do
        assert_optimized_snapshot("<%= turbo_frame_tag record_class %>", { record_class: Article })
      end

      test "turbo_frame_tag with record and prefix" do
        assert_optimized_snapshot("<%= turbo_frame_tag article, :comments %>", { article: Article.new(id: 1) })
      end

      test "turbo_frame_tag with nil record and prefix" do
        assert_optimized_snapshot("<%= turbo_frame_tag article, :comments %>", { article: nil })
      end

      test "turbo_frame_tag with record, prefix, options and block" do
        assert_optimized_snapshot(
          '<%= turbo_frame_tag article, :comments, src: "/path", target: "_top", class: "frame" do %>Content<% end %>',
          { article: Article.new(id: 1) }
        )
      end

      test "turbo_frame_tag with record and prefix across lines" do
        assert_optimized_snapshot(<<~ERB, { article: Article.new(id: 1) })
          <%= turbo_frame_tag(
            article, # the record
            :comments,
            src: "/path"
          ) %>
        ERB
      end

      test "turbo_frame_tag with dom_id call" do
        assert_optimized_snapshot("<%= turbo_frame_tag dom_id(article, :edit) %>", { article: Article.new(id: 1) })
      end

      test "turbo_frame_tag with dom_id call and suffix" do
        assert_optimized_snapshot('<%= turbo_frame_tag dom_id(article), "comments" %>', { article: Article.new(id: 1) })
      end

      test "turbo_frame_tag with variable named dom_id holding nil" do
        assert_optimized_snapshot("<%= turbo_frame_tag dom_id %>", { dom_id: nil })
      end

      test "turbo_frame_tag without an id" do
        assert_optimized_snapshot("<%= turbo_frame_tag do %>Content<% end %>")
      end

      test "turbo_frame_tag with only src" do
        assert_optimized_snapshot('<%= turbo_frame_tag src: "/path" %>')
      end
    end
  end
end
