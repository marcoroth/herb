package org.herb;

import static org.junit.jupiter.api.Assertions.*;

import java.nio.charset.StandardCharsets;
import java.util.concurrent.atomic.AtomicInteger;

import org.herb.ast.ErrorNode;
import org.herb.ast.Node;
import org.herb.ast.Visitor;

import org.junit.jupiter.api.Test;

public class HerbTest {
  @Test
  void testVersion() {
    String version = Herb.version();

    assertNotNull(version);
    assertTrue(version.contains("herb java"));
  }

  @Test
  void testLexBasic() {
    LexResult result = Herb.lex("<div><%= foo %></div>");

    assertFalse(result.isEmpty());
    assertTrue(result.tokens.size() > 0);
    assertEquals("TOKEN_HTML_TAG_START", result.tokens.get(0).getType());

    Token last = result.tokens.get(result.tokens.size() - 1);
    assertEquals("TOKEN_EOF", last.getType());
  }

  @Test
  void testLexEmpty() {
    LexResult result = Herb.lex("");

    assertFalse(result.isEmpty());

    Token last = result.tokens.get(result.tokens.size() - 1);
    assertEquals("TOKEN_EOF", last.getType());
  }

  @Test
  void testLexTokenValues() {
    LexResult result = Herb.lex("<h1>hello</h1>");
    String inspected = result.inspect();

    assertTrue(inspected.contains("TOKEN_HTML_TAG_START"));
    assertTrue(inspected.contains("TOKEN_IDENTIFIER"));
  }

  @Test
  void testParseBasic() {
    ParseResult result = Herb.parse("<div><%= foo %></div>");

    assertNotNull(result.value);
    assertTrue(result.isSuccessful());
    assertFalse(result.hasErrors());
    assertEquals("DocumentNode", result.value.getType());
  }

  @Test
  void testParseEmpty() {
    ParseResult result = Herb.parse("");

    assertNotNull(result.value);
    assertTrue(result.isSuccessful());
  }

  @Test
  void testParseWithErrors() {
    ParseResult result = Herb.parse("<div>");

    assertNotNull(result.value);
    assertTrue(result.hasErrors());
    assertTrue(result.getErrorCount() > 0);
  }

  @Test
  void testExtractRuby() {
    String ruby = Herb.extractRuby("<%= foo %>");

    assertNotNull(ruby);
    assertTrue(ruby.contains("foo"));
  }

  @Test
  void testExtractHTML() {
    String html = Herb.extractHTML("<div><%= foo %></div>");

    assertNotNull(html);
    assertTrue(html.contains("<div>"));
    assertTrue(html.contains("</div>"));
  }

  @Test
  void testParserOptionsTrackWhitespace() {
    String source = "<div     class=\"example\">content</div>";

    ParseResult withoutTrackWhitespace = Herb.parse(source);
    ParseResult withTrackWhitespace = Herb.parse(source, ParserOptions.create().trackWhitespace(true));

    String inspectWithout = withoutTrackWhitespace.value.inspect();
    String inspectWith = withTrackWhitespace.value.inspect();

    assertTrue(inspectWith.contains("WhitespaceNode"));
    assertFalse(inspectWithout.contains("WhitespaceNode"));
  }

  @Test
  void testErrorCount() {
    ParseResult clean = Herb.parse("<div class=\"example\">content</div>");
    ParseResult unclosed = Herb.parse("<div>");
    ParseResult rubyError = Herb.parse("<% if condition without end %>");

    assertEquals(Integer.valueOf(0), clean.errorCount);
    assertEquals(0, clean.recursiveErrors().size());

    assertEquals(Integer.valueOf(1), unclosed.errorCount);
    assertEquals(unclosed.errorCount.intValue(), unclosed.recursiveErrors().size());

    assertEquals(Integer.valueOf(1), rubyError.errorCount);
    assertEquals(rubyError.errorCount.intValue(), rubyError.recursiveErrors().size());
  }

  @Test
  void testParserOptionsRubyVersion() {
    String source = "<% def greet(name,) = name %>";

    ParseResult byDefault = Herb.parse(source);
    ParseResult withNull = Herb.parse(source, ParserOptions.create().rubyVersion(null));
    ParseResult older = Herb.parse(source, ParserOptions.create().rubyVersion("3.4"));
    ParseResult newer = Herb.parse(source, ParserOptions.create().rubyVersion("4.1"));

    assertEquals(1, byDefault.recursiveErrors().size());
    assertEquals(1, withNull.recursiveErrors().size());
    assertEquals(1, older.recursiveErrors().size());
    assertEquals(0, newer.recursiveErrors().size());
  }

  @Test
  void testParserOptionsUnsupportedRubyVersion() {
    IllegalArgumentException error = assertThrows(
      IllegalArgumentException.class,
      () -> Herb.parse("<%= user %>", ParserOptions.create().rubyVersion("2.7"))
    );

    assertEquals("ruby_version \"2.7\" is not supported", error.getMessage());
  }

  @Test
  void testParserOptionsTrackLocations() {
    String source = "<div class=\"example\">content</div>";

    ParseResult withLocations = Herb.parse(source);
    ParseResult withoutLocations = Herb.parse(source, ParserOptions.create().trackLocations(false));

    assertNotNull(withLocations.value.getLocation());
    assertNull(withoutLocations.value.getLocation());
    assertEquals(withLocations.value.getType(), withoutLocations.value.getType());
    assertEquals(withLocations.getErrorCount(), withoutLocations.getErrorCount());
  }

  @Test
  void testParserOptionsPrismNodes() {
    String source = "<%= user.name %>";

    ParseResult withPrism = Herb.parse(source, ParserOptions.create().prismNodes(true));
    String inspected = withPrism.inspect();

    assertTrue(inspected.contains("prism_node:"));
  }

  @Test
  void testParserOptionsPrismNodesString() {
    String source = "<%= \"String\" %>";

    ParseResult withPrism = Herb.parse(source, ParserOptions.create().prismNodes(true));
    String inspected = withPrism.inspect();

    assertTrue(inspected.contains("prism_node:"));
    assertTrue(inspected.contains("String"));
  }

  @Test
  void testParserOptionsPrismProgram() {
    String source = "<%= \"hello\" %>";

    ParseResult withPrism = Herb.parse(source, ParserOptions.create().prismProgram(true));
    String inspected = withPrism.inspect();

    assertTrue(inspected.contains("prism_node:"));
  }

  @Test
  void testParserOptionsPrismNodesDeep() {
    String source = "<% if true %><%= \"yes\" %><% end %>";

    ParseResult withDeep = Herb.parse(source, ParserOptions.create().prismNodes(true).prismNodesDeep(true));
    ParseResult withoutDeep = Herb.parse(source, ParserOptions.create().prismNodes(true).prismNodesDeep(false));

    String inspectDeep = withDeep.inspect();
    String inspectShallow = withoutDeep.inspect();

    assertTrue(inspectDeep.contains("prism_node:"));
    assertTrue(inspectShallow.contains("prism_node:"));
  }

  @Test
  void testParseRuby() {
    byte[] result = Herb.parseRuby("link_to('Home', root_path)");

    assertNotNull(result);
    assertTrue(result.length > 0);
  }

  @Test
  void testParseRubyEmpty() {
    byte[] result = Herb.parseRuby("");

    assertNotNull(result);
    assertTrue(result.length > 0);
  }

  @Test
  void testParserOptionsAnalyze() {
    String source = "<% if true %><div></div><% end %>";

    ParseResult withAnalyze = Herb.parse(source, ParserOptions.create().analyze(true));
    ParseResult withoutAnalyze = Herb.parse(source, ParserOptions.create().analyze(false));

    String inspectWith = withAnalyze.value.inspect();
    String inspectWithout = withoutAnalyze.value.inspect();

    assertTrue(inspectWith.contains("ERBIfNode"));
    assertFalse(inspectWithout.contains("ERBIfNode"));
  }

  @Test
  void testLexEmojiText() {
    LexResult result = Herb.lex("🌿<b>");

    Token emoji = result.tokens.get(0);
    Token tagStart = result.tokens.get(1);

    assertEquals("TOKEN_CHARACTER", emoji.getType());
    assertEquals("🌿", emoji.getValue());
    assertEquals(new Range(0, 4), emoji.getRange());
    assertEquals(new Location(new Position(1, 0), new Position(1, 1)), emoji.getLocation());

    assertEquals("TOKEN_HTML_TAG_START", tagStart.getType());
    assertEquals(new Range(4, 5), tagStart.getRange());
    assertEquals(new Location(new Position(1, 1), new Position(1, 2)), tagStart.getLocation());
  }

  @Test
  void testLexEmojiInERBContent() {
    LexResult result = Herb.lex("<%= \"é🌿\" %>");

    Token content = result.tokens.get(1);

    assertEquals("TOKEN_ERB_CONTENT", content.getType());
    assertEquals(" \"é🌿\" ", content.getValue());
    assertEquals(new Range(3, 13), content.getRange());
    assertEquals(new Location(new Position(1, 3), new Position(1, 9)), content.getLocation());
  }

  @Test
  void testParseEmojiInRubyCode() {
    ParseResult result = Herb.parse("<p title=\"🌿\">🌿</p><%= \"🌿\" %>");

    assertEquals(0, result.recursiveErrors().size());
    assertEquals(new Location(new Position(1, 0), new Position(1, 28)), result.value.getLocation());
  }

  @Test
  void testEmojiInTruncatedErrorMessage() {
    ParserOptions options = ParserOptions.create().strictLocals(true);

    for (int count = 120; count <= 128; count++) {
      String prefix = "a".repeat(count);
      ParseResult result = Herb.parse("<%# locals: " + prefix + "🌿" + "b".repeat(20) + " %>", options);
      ErrorNode error = (ErrorNode) result.recursiveErrors().get(0);

      String quoted = count <= 124 ? prefix + "🌿" + "b".repeat(124 - count) : prefix;

      assertEquals(
        "Strict locals declaration requires parentheses. Expected `locals: (...)` but got `locals: " + quoted + "`.",
        error.errorMessage
      );
    }
  }

  @Test
  void testExtractEmoji() {
    String source = "🌿<%= \"🌿\" %>";

    assertEquals("        \"🌿\"  ;", Herb.extractRuby(source));
    assertEquals("🌿" + " ".repeat(13), Herb.extractHTML(source));
  }

  @Test
  void testParseRubyEmoji() {
    String serialized = new String(Herb.parseRuby("x = \"🌿\""), StandardCharsets.UTF_8);

    assertTrue(serialized.contains("🌿"));
    assertFalse(serialized.contains("invalid multibyte character"));
  }

  @Test
  void testDiffEmoji() {
    DiffResult result = Herb.diff("<p>🌿</p>", "<p>🌱</p>");
    DiffOperation operation = result.getOperations().get(0);

    Location location = new Location(new Position(1, 3), new Position(1, 4));

    assertEquals(location, ((Node) operation.getOldNode()).getLocation());
    assertEquals(location, ((Node) operation.getNewNode()).getLocation());
    assertTrue(((Node) operation.getOldNode()).inspect().contains("content: \"🌿\""));
    assertTrue(((Node) operation.getNewNode()).inspect().contains("content: \"🌱\""));
  }

  @Test
  void testParserOptionsUnsupportedRubyVersionWithEmoji() {
    ParserOptions options = ParserOptions.create().rubyVersion("a" + "🌿".repeat(12));

    IllegalArgumentException error = assertThrows(IllegalArgumentException.class, () -> Herb.parse("", options));

    assertEquals("ruby_version \"a" + "🌿".repeat(7) + "\" is not supported", error.getMessage());
  }

  @Test
  void testSourceStopsAtNullCharacter() {
    String source = "a\0<b>";
    LexResult lexed = Herb.lex(source);
    ParseResult parsed = Herb.parse(source);

    assertEquals(2, lexed.tokens.size());
    assertEquals("a", lexed.tokens.get(0).getValue());
    assertEquals("TOKEN_EOF", lexed.tokens.get(1).getType());

    assertEquals(source, parsed.source);
    assertEquals(0, parsed.recursiveErrors().size());
    assertEquals(new Location(new Position(1, 0), new Position(1, 1)), parsed.value.getLocation());

    assertEquals("a", Herb.extractHTML(source));
    assertEquals(" ", Herb.extractRuby(source));
    assertTrue(Herb.diff(source, "a").isIdentical());
  }

  @Test
  void testSourceWithLoneSurrogate() {
    String source = "a\uD83Cb";
    ParseResult result = Herb.parse(source);

    assertEquals(source, result.source);
    assertEquals("a?b", Herb.extractHTML(source));
    assertEquals(new Location(new Position(1, 0), new Position(1, 3)), result.value.getLocation());
  }

  @Test
  void testTagsOfConditionalElementAreVisitedOnce() {
    ParseResult result = Herb.parse("<% if x %><div <% invalid( %>><% end %>Content<% if x %></div><% end %>");
    AtomicInteger openTags = new AtomicInteger();

    result.value.accept(new Visitor<Void, Void>() {
      @Override
      public Void visitNode(Node node, Void context) {
        if (node.getType().equals("HTMLOpenTagNode")) openTags.incrementAndGet();

        return super.visitNode(node, context);
      }
    }, null);

    assertEquals(1, openTags.get());
    assertEquals(1, result.recursiveErrors().size());
  }

  @Test
  void testAttributesAreNotCheckedByDefault() {
    ParseResult result = Herb.parse("<input plceholder=\"Name\">");

    assertTrue(result.warnings.isEmpty());
  }

  @Test
  void testValidateAttributes() {
    String source = "<input plceholder=\"Ñame\" href=\"/\" type=\"🌿\">";
    ParseResult result = Herb.parse(source, ParserOptions.create().validateAttributes(true));

    assertTrue(result.isSuccessful());
    assertFalse(result.hasErrors());
    assertEquals(3, result.warnings.size());

    Warnings.UnknownAttributeWarning unknown = (Warnings.UnknownAttributeWarning) result.warnings.get(0);
    assertEquals("UNKNOWN_ATTRIBUTE_WARNING", unknown.type);
    assertEquals("Unknown attribute `plceholder` on `<input>`. Did you mean `placeholder`?", unknown.message);
    assertEquals(new Location(new Position(1, 7), new Position(1, 17)), unknown.location);
    assertEquals("input", unknown.tagName);
    assertEquals("plceholder", unknown.attributeName);
    assertEquals("placeholder", unknown.suggestion);

    Warnings.MisplacedAttributeWarning misplaced = (Warnings.MisplacedAttributeWarning) result.warnings.get(1);
    assertEquals("href", misplaced.attributeName);

    Warnings.InvalidAttributeValueWarning invalid = (Warnings.InvalidAttributeValueWarning) result.warnings.get(2);
    assertEquals("🌿", invalid.attributeValue);
    assertNull(invalid.suggestion);
  }

  @Test
  void testManyWarningsAreAllReported() {
    ParseResult result = Herb.parse("<input foo>".repeat(10_000), ParserOptions.create().validateAttributes(true));

    assertEquals(10_000, result.warnings.size());
  }
}
