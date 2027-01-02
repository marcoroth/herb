# frozen_string_literal: true

require_relative "../test_helper"

module Parser
  class OptionalClosingTagsTest < Minitest::Spec
    include SnapshotUtils

    test "li elements with implicit closing - followed by another li" do
      assert_parsed_snapshot(<<~HTML)
        <ul>
          <li>List Item 1
          <li>List Item 2
        </ul>
      HTML
    end

    test "li elements with implicit closing - closed by parent" do
      assert_parsed_snapshot(<<~HTML)
        <ul>
          <li>List Item 1
        </ul>
      HTML
    end

    test "li elements with explicit closing tags" do
      assert_parsed_snapshot(<<~HTML)
        <ul>
          <li>List Item 1</li>
          <li>List Item 2</li>
        </ul>
      HTML
    end

    test "li elements mixed explicit and implicit closing" do
      assert_parsed_snapshot(<<~HTML)
        <ul>
          <li>Item 1</li>
          <li>Item 2
          <li>Item 3</li>
        </ul>
      HTML
    end

    test "nested ul with implicit li closing" do
      assert_parsed_snapshot(<<~HTML)
        <ul>
          <li>Item 1
            <ul>
              <li>Nested 1
              <li>Nested 2
            </ul>
          <li>Item 2
        </ul>
      HTML
    end

    test "ol with implicit li closing" do
      assert_parsed_snapshot(<<~HTML)
        <ol>
          <li>First
          <li>Second
          <li>Third
        </ol>
      HTML
    end

    test "dt elements with implicit closing - followed by another dt" do
      assert_parsed_snapshot(<<~HTML)
        <dl>
          <dt>Term 1
          <dt>Term 2
        </dl>
      HTML
    end

    test "dt element implicitly closed by dd" do
      assert_parsed_snapshot(<<~HTML)
        <dl>
          <dt>Term
          <dd>Definition
        </dl>
      HTML
    end

    test "dd elements with implicit closing - followed by another dd" do
      assert_parsed_snapshot(<<~HTML)
        <dl>
          <dd>Definition 1
          <dd>Definition 2
        </dl>
      HTML
    end

    test "dd element implicitly closed by dt" do
      assert_parsed_snapshot(<<~HTML)
        <dl>
          <dd>Definition
          <dt>Term
        </dl>
      HTML
    end

    test "complete definition list with implicit closing" do
      assert_parsed_snapshot(<<~HTML)
        <dl>
          <dt>Term 1
          <dd>Definition 1
          <dt>Term 2
          <dd>Definition 2
        </dl>
      HTML
    end

    test "p element implicitly closed by another p" do
      assert_parsed_snapshot(<<~HTML)
        <div>
          <p>Paragraph 1
          <p>Paragraph 2
        </div>
      HTML
    end

    test "p element implicitly closed by div" do
      assert_parsed_snapshot(<<~HTML)
        <div>
          <p>Paragraph
          <div>Block element</div>
        </div>
      HTML
    end

    test "p element implicitly closed by heading" do
      assert_parsed_snapshot(<<~HTML)
        <div>
          <p>Paragraph
          <h1>Heading</h1>
        </div>
      HTML
    end

    test "p element implicitly closed by ul" do
      assert_parsed_snapshot(<<~HTML)
        <div>
          <p>Paragraph
          <ul><li>List item</li></ul>
        </div>
      HTML
    end

    test "p element implicitly closed by parent" do
      assert_parsed_snapshot(<<~HTML)
        <div>
          <p>Paragraph
        </div>
      HTML
    end

    test "rt elements with implicit closing" do
      assert_parsed_snapshot(<<~HTML)
        <ruby>
          漢<rt>かん
          字<rt>じ
        </ruby>
      HTML
    end

    test "rt element implicitly closed by rp" do
      assert_parsed_snapshot(<<~HTML)
        <ruby>
          漢<rt>かん<rp>(</rp>
        </ruby>
      HTML
    end

    test "rp elements with implicit closing" do
      assert_parsed_snapshot(<<~HTML)
        <ruby>
          漢<rp>(<rp>(
        </ruby>
      HTML
    end

    test "rp element implicitly closed by rt" do
      assert_parsed_snapshot(<<~HTML)
        <ruby>
          漢<rp>(<rt>かん
        </ruby>
      HTML
    end

    test "option elements with implicit closing" do
      assert_parsed_snapshot(<<~HTML)
        <select>
          <option>Option 1
          <option>Option 2
          <option>Option 3
        </select>
      HTML
    end

    test "option element implicitly closed by optgroup" do
      assert_parsed_snapshot(<<~HTML)
        <select>
          <option>Option 1
          <optgroup label="Group">
            <option>Option 2</option>
          </optgroup>
        </select>
      HTML
    end

    test "optgroup elements with implicit closing" do
      assert_parsed_snapshot(<<~HTML)
        <select>
          <optgroup label="Group 1">
            <option>Option 1</option>
          <optgroup label="Group 2">
            <option>Option 2</option>
        </select>
      HTML
    end

    test "thead implicitly closed by tbody" do
      assert_parsed_snapshot(<<~HTML)
        <table>
          <thead>
            <tr><th>Header</th></tr>
          <tbody>
            <tr><td>Data</td></tr>
          </tbody>
        </table>
      HTML
    end

    test "thead implicitly closed by tfoot" do
      assert_parsed_snapshot(<<~HTML)
        <table>
          <thead>
            <tr><th>Header</th></tr>
          <tfoot>
            <tr><td>Footer</td></tr>
          </tfoot>
        </table>
      HTML
    end

    test "tbody elements with implicit closing" do
      assert_parsed_snapshot(<<~HTML)
        <table>
          <tbody>
            <tr><td>Body 1</td></tr>
          <tbody>
            <tr><td>Body 2</td></tr>
        </table>
      HTML
    end

    test "tbody implicitly closed by tfoot" do
      assert_parsed_snapshot(<<~HTML)
        <table>
          <tbody>
            <tr><td>Body</td></tr>
          <tfoot>
            <tr><td>Footer</td></tr>
        </table>
      HTML
    end

    test "tr elements with implicit closing" do
      assert_parsed_snapshot(<<~HTML)
        <table>
          <tr><td>Row 1</td>
          <tr><td>Row 2</td>
        </table>
      HTML
    end

    test "tr implicitly closed by parent tbody" do
      assert_parsed_snapshot(<<~HTML)
        <table>
          <tbody>
            <tr><td>Row 1</td>
          </tbody>
        </table>
      HTML
    end

    test "td elements with implicit closing" do
      assert_parsed_snapshot(<<~HTML)
        <table>
          <tr>
            <td>Cell 1
            <td>Cell 2
          </tr>
        </table>
      HTML
    end

    test "td implicitly closed by th" do
      assert_parsed_snapshot(<<~HTML)
        <table>
          <tr>
            <td>Data
            <th>Header
          </tr>
        </table>
      HTML
    end

    test "th elements with implicit closing" do
      assert_parsed_snapshot(<<~HTML)
        <table>
          <tr>
            <th>Header 1
            <th>Header 2
          </tr>
        </table>
      HTML
    end

    test "th implicitly closed by td" do
      assert_parsed_snapshot(<<~HTML)
        <table>
          <tr>
            <th>Header
            <td>Data
          </tr>
        </table>
      HTML
    end

    test "colgroup implicitly closed by thead" do
      assert_parsed_snapshot(<<~HTML)
        <table>
          <colgroup>
            <col>
          <thead>
            <tr><th>Header</th></tr>
          </thead>
        </table>
      HTML
    end

    test "colgroup implicitly closed by tbody" do
      assert_parsed_snapshot(<<~HTML)
        <table>
          <colgroup>
            <col>
          <tbody>
            <tr><td>Data</td></tr>
          </tbody>
        </table>
      HTML
    end

    test "colgroup implicitly closed by tr" do
      assert_parsed_snapshot(<<~HTML)
        <table>
          <colgroup>
            <col>
          <tr><td>Data</td></tr>
        </table>
      HTML
    end

    test "complete table with implicit closing tags" do
      assert_parsed_snapshot(<<~HTML)
        <table>
          <colgroup>
            <col>
            <col>
          <thead>
            <tr>
              <th>Header 1
              <th>Header 2
          <tbody>
            <tr>
              <td>Cell 1
              <td>Cell 2
            <tr>
              <td>Cell 3
              <td>Cell 4
          <tfoot>
            <tr>
              <td>Footer 1
              <td>Footer 2
        </table>
      HTML
    end

    {
      "p" => ["center", "dd", "dialog", "dir", "dt", "hr", "li", "listing", "plaintext", "search", "summary", "xmp"],
      "rb" => ["rb", "rp", "rt", "rtc"],
      "rt" => ["rb", "rtc"],
      "rp" => ["rb", "rtc"],
      "rtc" => ["rb", "rtc"],
      "optgroup" => ["hr"],
      "option" => ["hr"],
      "caption" => ["caption", "col", "colgroup", "tbody", "td", "tfoot", "th", "thead", "tr"],
      "thead" => ["caption", "col", "colgroup", "thead"],
      "tbody" => ["caption", "col", "colgroup", "thead"],
      "tfoot" => ["caption", "col", "colgroup", "tbody", "tfoot", "thead"],
      "tr" => ["caption", "col", "colgroup", "tbody", "tfoot", "thead"],
      "td" => ["caption", "col", "colgroup", "tbody", "tfoot", "thead", "tr"],
      "th" => ["caption", "col", "colgroup", "tbody", "tfoot", "thead", "tr"],
    }.each do |name, closers|
      closers.each do |closer|
        test "#{name} ends before #{closer}" do
          assert_ends_after_text(name, "<#{name}>text<#{closer}>")
        end
      end
    end

    {
      "li" => ["dir"],
      "dd" => ["div"],
      "dt" => ["div"],
      "p" => ["address", "canvas", "caption", "center", "dialog", "dir", "dl", "dt", "h1", "h2", "h3", "h4", "h5", "h6", "hgroup", "listing", "menu", "object", "ol", "pre", "search", "slot", "summary", "ul"],
      "rb" => ["ruby"],
      "rt" => ["rtc"],
      "rp" => ["rtc"],
      "rtc" => ["ruby"],
      "option" => ["optgroup"],
      "caption" => ["table"],
      "td" => ["table", "tbody", "tfoot", "thead"],
      "th" => ["table", "tbody", "tfoot", "thead"],
    }.each do |name, parents|
      parents.each do |parent|
        test "#{name} ends at the end of #{parent}" do
          assert_ends_after_text(name, "<#{name}>text</#{parent}>")
        end
      end
    end

    test "colgroup keeps a template" do
      assert_parsed_snapshot(%(<table><colgroup><col><template></template><tr><td>Cell</table>))
    end

    test "p element with an explicit closing tag keeps a dialog" do
      assert_parsed_snapshot(%(<p>Text<dialog>Dialog</dialog></p>))
    end

    test "p elements implicitly closed by dialog and search and summary" do
      assert_parsed_snapshot(<<~HTML)
        <p>Before dialog
        <dialog>Dialog</dialog>
        <p>Before search
        <search>Search</search>
        <p>Before summary
        <summary>Summary</summary>
      HTML
    end

    test "option and optgroup elements implicitly closed by hr" do
      assert_parsed_snapshot(<<~HTML)
        <select>
          <optgroup label="Group">
            <option>Option 1
          <hr>
          <option>Option 2
          <hr>
          <option>Option 3
        </select>
      HTML
    end

    test "table with an omitted tbody start tag and implicit caption and row closing" do
      assert_parsed_snapshot(<<~HTML)
        <table>
          <caption>Caption
          <tr>
            <td>Cell 1
          <tbody>
            <tr>
              <td>Cell 2
        </table>
      HTML
    end

    test "colgroup ends after a template with a nested element" do
      assert_parsed_snapshot(%(<table><colgroup><col><template><div></div></template><tr><td>Cell</table>))
    end

    test "td keeps an empty nested table" do
      assert_parsed_snapshot(%(<table><tr><td><table></table></tr></table>))
    end

    test "td keeps a nested table with rows" do
      assert_parsed_snapshot(%(<table><tr><td>Outer<table><tr><td>Inner</td></tr></table></tr></table>))
    end

    test "li keeps a nested list with closing tags" do
      assert_parsed_snapshot(<<~HTML)
        <ul>
          <li>Item 1
            <ul>
              <li>Nested</li>
            </ul>
          <li>Item 2
        </ul>
      HTML
    end

    test "dd keeps a nested div" do
      assert_parsed_snapshot(%(<dl><div><dt>Term<dd><div>Nested</div>Details</div></dl>))
    end

    test "p ends after a template" do
      assert_parsed_snapshot(%(<div><p>Text<template><p>Nested</p></template>More</div>))
    end

    test "empty p before an adjacent hr" do
      assert_parsed_snapshot(%(<div><p><hr></div>))
    end

    test "empty option before an adjacent hr" do
      assert_parsed_snapshot(%(<select><option><hr></select>))
    end

    test "empty li elements next to each other" do
      assert_parsed_snapshot(%(<ul><li><li></ul>))
    end

    test "nested elements with the same name and case differences" do
      assert_parsed_snapshot(%(<DIV><div><Div>Text</DIV></div></div>))
    end

    private

    def assert_ends_after_text(name, source)
      element = Herb.parse(source, strict: false).value.children.first

      assert_equal name, element.tag_name.value
      assert_equal ["AST_HTML_TEXT_NODE"], element.body.map(&:type)
      assert_equal "AST_HTML_OMITTED_CLOSE_TAG_NODE", element.close_tag.type
    end
  end
end
