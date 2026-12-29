# frozen_string_literal: true

require "delegate"

require_relative "../../test_helper"
require_relative "../../snapshot_utils"

module Engine
  class ReportErrorPageTest < Minitest::Spec
    include SnapshotUtils

    PAGE = "<html><body><h1>Hello</h1></body></html>"
    SOURCE = "<div>\n  <form>\n    <h1>Title</h1>\n</div>\n"
    HTML_ENV = { "HTTP_ACCEPT" => "text/html" }.freeze

    class Wrapper < StandardError; end

    class Proxy < SimpleDelegator; end

    class TemplateSyntaxError < StandardError
      attr_reader :cause

      def initialize(cause)
        @cause = cause

        super("Encountered a syntax error while rendering template")
      end
    end

    def diagnostic
      Herb::Diagnostic.new(
        template: "app/views/posts/_post.html.erb",
        message: "Opening tag `<form>` does not have a matching closing tag.",
        code: "MissingClosingTagError",
        origin: "Herb Parser",
        location: Herb::Location.from(2, 2, 2, 8),
        suggestion: "Close the `<form>` before the `</div>` on line 4."
      )
    end

    def parse_error
      Herb::Engine::ParseError.new(
        "\nHTML+ERB Compilation Errors",
        diagnostics: [diagnostic],
        source: SOURCE,
        filename: "app/views/posts/_post.html.erb"
      )
    end

    def second_diagnostic
      Herb::Diagnostic.new(
        template: "app/views/posts/_post.html.erb",
        message: "The state `rate` has a Float default.",
        code: "herb-state-declaration",
        origin: "Herb Compiler",
        location: Herb::Location.from(3, 4, 3, 9),
        suggestion: "Declare it as an Integer or a String instead."
      )
    end

    def compile_error(filename: "app/views/posts/_post.html.erb")
      errors = [diagnostic, second_diagnostic]
      formatter = Herb::Diagnostic::Formatter.new(SOURCE, errors, filename: filename)

      Herb::Engine::CompilationError.new(formatter.summary, details: formatter, diagnostics: errors)
    end

    def ok_app
      ->(_env) { [200, { "content-type" => "text/html" }, [PAGE]] }
    end

    def raising_app(error)
      ->(_env) { raise error }
    end

    def wrapped_app(error)
      lambda do |_env|
        raise error
      rescue StandardError
        raise Wrapper, "ActionView::Template::Error"
      end
    end

    def proxied_app(error)
      ->(_env) { raise TemplateSyntaxError, Proxy.new(error) }
    end

    def middleware(app, **)
      Herb::Engine::Runtime::ErrorPage.new(app, **)
    end

    def payload(body)
      JSON.parse(body[%r{data-herb-diagnostics[^>]*>(.+?)</script>}m, 1].gsub("\\u003c", "<"))
    end

    def without_version(body)
      body.gsub(Herb::VERSION, "0.0.0")
    end

    describe "a request that succeeds" do
      test "passes the response through untouched" do
        status, _headers, body = middleware(ok_app).call(HTML_ENV)

        assert_equal 200, status
        assert_equal [PAGE], body
      end
    end

    describe "an error that is not Herb's" do
      test "is raised on, so nothing else is swallowed" do
        assert_raises(Wrapper) do
          middleware(raising_app(Wrapper.new("boom"))).call(HTML_ENV)
        end
      end

      test "is raised on even when it wraps something else" do
        assert_raises(Wrapper) do
          middleware(wrapped_app(ArgumentError.new("boom"))).call(HTML_ENV)
        end
      end
    end

    describe "a compilation error" do
      test "answers with a page of its own" do
        status, headers, = middleware(raising_app(parse_error)).call(HTML_ENV)

        assert_equal 500, status
        assert_equal "text/html; charset=utf-8", headers["content-type"]
        assert_equal "no-store", headers["cache-control"]
      end

      test "is found through the error Action View wraps it in" do
        status, _headers, body = middleware(wrapped_app(parse_error)).call(HTML_ENV)

        assert_equal 500, status

        assert_snapshot_matches(without_version(body.first), "error_page_test-0")
      end

      test "sets a content length matching the body it serves" do
        _status, headers, body = middleware(raising_app(parse_error)).call(HTML_ENV)

        assert_equal body.first.bytesize.to_s, headers["content-length"]
      end

      test "is found through the delegator Action View stands in front of a syntax error" do
        status, _headers, body = middleware(proxied_app(parse_error)).call(HTML_ENV)

        assert_equal 500, status

        assert_snapshot_matches(without_version(body.first), "error_page_test-17")
      end

      test "names the error that delegator wraps, not the delegator itself" do
        _status, _headers, body = middleware(proxied_app(parse_error)).call(HTML_ENV)

        assert_equal "Herb::Engine::ParseError", payload(body.first)["meta"]["error_class"]
      end

      test "raises on when the delegator wraps an error that is not Herb's" do
        assert_raises(TemplateSyntaxError) do
          middleware(proxied_app(ArgumentError.new("boom"))).call(HTML_ENV)
        end
      end
    end

    describe "the payload it carries" do
      test "asks for a blocking overlay on every diagnostic" do
        _status, _headers, body = middleware(raising_app(parse_error)).call(HTML_ENV)

        entries = payload(body.first)["diagnostics"]

        assert_equal 1, entries.size
        assert_equal "blocking", entries.first["overlay"]
        assert_equal "MissingClosingTagError", entries.first["code"]
      end

      test "carries the template source so the panel can show an excerpt" do
        _status, _headers, body = middleware(raising_app(parse_error)).call(HTML_ENV)

        assert_equal(
          { "app/views/posts/_post.html.erb" => SOURCE },
          payload(body.first)["sources"]
        )
      end

      test "carries every diagnostic a compile error collected, not just its summary" do
        _status, _headers, body = middleware(raising_app(compile_error)).call(HTML_ENV)

        entries = payload(body.first)["diagnostics"]

        assert_equal(["MissingClosingTagError", "herb-state-declaration"], entries.map { |entry| entry["code"] })
        assert_equal(["blocking", "blocking"], entries.map { |entry| entry["overlay"] })
      end

      test "keeps the template and location a compile error's diagnostics carry" do
        _status, _headers, body = middleware(raising_app(compile_error)).call(HTML_ENV)

        entry = payload(body.first)["diagnostics"].last

        assert_equal "app/views/posts/_post.html.erb", entry["template"]
        assert_equal 3, entry["location"]["start"]["line"]
        assert_equal "Declare it as an Integer or a String instead.", entry["suggestion"]
      end

      test "carries the source of a compile error that is not a parse error" do
        _status, _headers, body = middleware(raising_app(compile_error)).call(HTML_ENV)

        assert_equal(
          { "app/views/posts/_post.html.erb" => SOURCE },
          payload(body.first)["sources"]
        )
      end

      test "keys that source by the template its diagnostics name, not the path it compiled" do
        error = compile_error(filename: "/Users/me/app/app/views/posts/_post.html.erb")

        _status, _headers, body = middleware(raising_app(error)).call(HTML_ENV)

        assert_equal(
          { "app/views/posts/_post.html.erb" => SOURCE },
          payload(body.first)["sources"]
        )
      end

      test "makes one up for an error carrying no diagnostics" do
        error = Herb::Engine::CompilationError.new("Something went wrong.")

        _status, _headers, body = middleware(raising_app(error)).call(HTML_ENV)

        entry = payload(body.first)["diagnostics"].first

        assert_equal "Something went wrong.", entry["message"]
        assert_equal "blocking", entry["overlay"]
        assert_equal "Herb Compiler", entry["origin"]
      end
    end

    describe "the page it serves" do
      test "says what is wrong without any JavaScript" do
        _status, _headers, body = middleware(raising_app(parse_error)).call(HTML_ENV)

        assert_snapshot_matches(without_version(body.first), "error_page_test-1")
      end

      test "prints one row per source line, with no blank line between them" do
        _status, _headers, body = middleware(raising_app(parse_error)).call(HTML_ENV)

        pre = body.first[%r{<pre>(.+?)</pre>}m, 1]

        assert_equal 4, pre.scan("<span").size
        assert_equal 0, pre.scan("\n").size
      end

      test "escapes the source it prints" do
        _status, _headers, body = middleware(raising_app(parse_error)).call(HTML_ENV)

        assert_snapshot_matches(without_version(body.first), "error_page_test-2")

        assert_snapshot_matches(without_version(body.first[%r{<pre>.+?</pre>}m]), "error_page_test-3")
      end

      test "keeps the provenance footer inside the container its rules are scoped to" do
        _status, _headers, body = middleware(raising_app(parse_error)).call(HTML_ENV)

        main = body.first[%r{<main class="herb-error">.+?</main>}m]

        assert_snapshot_matches(without_version(main), "error_page_test-4")
        assert_equal 1, body.first.scan("herb-error-provenance\"").size
      end

      test "scopes every style rule to itself" do
        _status, _headers, body = middleware(raising_app(parse_error)).call(HTML_ENV)

        css = body.first[%r{<style>(.+?)</style>}m, 1]
        selectors = css.gsub(/\{[^}]*\}/m, "\n").split("\n").map(&:strip).reject(&:empty?)

        stray = selectors.reject { |selector| selector == "body" || selector.start_with?(".herb-error") }

        assert_empty stray, "every rule but `body` has to be scoped to .herb-error"
      end

      test "shows a section for every diagnostic, not just the first" do
        error = Herb::Engine::ParseError.new(
          "\nHTML+ERB Compilation Errors",
          diagnostics: [
            diagnostic,
            Herb::Diagnostic.new(
              template: "app/views/posts/_post.html.erb",
              message: "Found closing tag `</span>` without a matching opening tag.",
              code: "missing-opening-tag",
              origin: "Herb Parser",
              location: Herb::Location.from(5, 0, 5, 7)
            )
          ],
          source: SOURCE,
          filename: "app/views/posts/_post.html.erb"
        )

        _status, _headers, body = middleware(raising_app(error)).call(HTML_ENV)

        assert_equal 2, body.first.scan("<section>").size
        assert_equal 2, payload(body.first)["diagnostics"].size

        assert_snapshot_matches(without_version(body.first), "error_page_test-5")
      end

      test "shows a section with an excerpt for every diagnostic a compile error collected" do
        _status, _headers, body = middleware(raising_app(compile_error)).call(HTML_ENV)

        assert_equal 2, body.first.scan("<section>").size
        assert_equal 2, body.first.scan("<pre>").size

        assert_snapshot_matches(without_version(body.first), "error_page_test-6")
      end

      test "starts the dev tools when it is told where they are" do
        _status, _headers, body = middleware(raising_app(parse_error), dev_tools: "/assets/herb.js").call(HTML_ENV)

        assert_snapshot_matches(without_version(body.first), "error_page_test-7")
      end

      test "reloads itself once the dev server says the file compiles again" do
        _status, _headers, body = middleware(raising_app(parse_error), dev_tools: "/assets/herb.js").call(HTML_ENV)

        assert_snapshot_matches(without_version(body.first), "error_page_test-8")
      end

      test "hears that even when something else started the dev tools first" do
        _status, _headers, body = middleware(raising_app(parse_error), dev_tools: "/assets/herb.js").call(HTML_ENV)

        assert_snapshot_matches(without_version(body.first), "error_page_test-9")
      end

      test "names the dev server port, so the tools reach a project that moved it" do
        _status, _headers, body = middleware(raising_app(parse_error), dev_server_port: 9999).call(HTML_ENV)

        assert_snapshot_matches(without_version(body.first), "error_page_test-10")
      end

      test "asks for that port at the time it serves too" do
        _status, _headers, body = middleware(raising_app(parse_error), dev_server_port: -> { 4321 }).call(HTML_ENV)

        assert_snapshot_matches(without_version(body.first), "error_page_test-11")
      end

      test "leaves the port out when nobody named one, so the default still applies" do
        _status, _headers, body = middleware(raising_app(parse_error)).call(HTML_ENV)

        assert_snapshot_matches(without_version(body.first), "error_page_test-12")
      end

      test "asks for the path at the time it serves, for a pipeline that boots later" do
        resolved = -> { "/assets/herb-abc123.js" }

        _status, _headers, body = middleware(raising_app(parse_error), dev_tools: resolved).call(HTML_ENV)

        assert_snapshot_matches(without_version(body.first), "error_page_test-13")
      end

      test "costs the overlay and not the page when it cannot answer" do
        _status, _headers, body = middleware(raising_app(parse_error), dev_tools: -> { raise "no pipeline" }).call(HTML_ENV)

        assert_snapshot_matches(without_version(body.first), "error_page_test-14")
      end

      test "leaves the script out when it names nothing yet" do
        _status, _headers, body = middleware(raising_app(parse_error), dev_tools: -> {}).call(HTML_ENV)

        assert_snapshot_matches(without_version(body.first), "error_page_test-15")
      end

      test "leaves the script out when it is not" do
        _status, _headers, body = middleware(raising_app(parse_error)).call(HTML_ENV)

        assert_snapshot_matches(without_version(body.first), "error_page_test-16")
      end

      test "names the dev server url, so the tools reach a server on a specific address" do
        _status, _headers, body = middleware(raising_app(parse_error), dev_server_port: 8592, dev_server_url: -> { "ws://192.0.2.1:8592" }).call(HTML_ENV)

        assert_snapshot_matches(without_version(body.first), "error_page_test-17")
      end

      test "leaves the url out when localhost reaches the dev server" do
        port_only = middleware(raising_app(parse_error), dev_server_port: 8592).call(HTML_ENV)
        without_url = middleware(raising_app(parse_error), dev_server_port: 8592, dev_server_url: -> {}).call(HTML_ENV)

        assert_equal port_only, without_url
      end

      test "names the project, so the tools ignore a dev server of another one" do
        _status, _headers, body = middleware(raising_app(parse_error), project_path: "/projects/my \"blog\"").call(HTML_ENV)

        assert_snapshot_matches(without_version(body.first), "error_page_test-18")
      end
    end

    describe "when it should stay out of the way" do
      test "raises on while disabled" do
        assert_raises(Herb::Engine::ParseError) do
          middleware(raising_app(parse_error), enabled: false).call(HTML_ENV)
        end
      end

      test "raises on for a request that did not ask for HTML" do
        assert_raises(Herb::Engine::ParseError) do
          middleware(raising_app(parse_error)).call({ "HTTP_ACCEPT" => "application/json" })
        end
      end

      test "answers a request that asked for nothing in particular" do
        status, = middleware(raising_app(parse_error)).call({})

        assert_equal 500, status
      end
    end

    describe "a cause chain that loops" do
      test "gives up rather than walking it forever" do
        outer = Wrapper.new("outer")

        outer.define_singleton_method(:cause) { outer }

        assert_raises(Wrapper) do
          middleware(raising_app(outer)).call(HTML_ENV)
        end
      end
    end
  end
end
