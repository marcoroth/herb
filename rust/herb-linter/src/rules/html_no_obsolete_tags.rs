use std::collections::HashMap;
use std::sync::LazyLock;

use crate::location::RequiredLocation;
use crate::offense::UnboundOffense;
use crate::rule::{LintContext, ParserRule, Rule};
use crate::rules::html_data::is_deprecated_element;
use crate::utils::element_stack::ElementStack;
use crate::utils::tag_utils::get_tag_local_name;

use herb::nodes::{ERBOpenTagNode, HTMLElementNode, HTMLOpenTagNode};
use herb::{ParseResult, Token, Visitor};
use herb_config::{Severity, SeverityConfig};

const FOREIGN_CONTENT_TAGS: &[&str] = &["svg", "math"];

static OBSOLETE_ELEMENT_REPLACEMENTS: LazyLock<HashMap<&'static str, &'static str>> = LazyLock::new(|| {
  [
    ("acronym", "Use `<abbr>` instead."),
    ("applet", "Use `<embed>` or `<object>` instead."),
    ("basefont", "Set the font with CSS instead."),
    ("bgsound", "Use `<audio>` instead."),
    ("big", "Set the size with the CSS `font-size` property instead."),
    ("blink", "Use CSS animations instead."),
    ("center", "Center the content with CSS instead."),
    ("dir", "Use `<ul>` instead."),
    ("font", "Set the font with CSS instead."),
    ("frame", "Use `<iframe>` instead."),
    ("frameset", "Lay the page out with CSS and use `<iframe>` for embedded documents instead."),
    ("isindex", "Use a `<form>` with a text `<input>` instead."),
    ("keygen", "Use the Web Crypto API instead."),
    ("listing", "Use `<pre>` instead."),
    ("marquee", "Use CSS animations instead."),
    ("menuitem", "Use `<button>` instead."),
    ("multicol", "Use the CSS multi-column layout properties instead."),
    ("nextid", "Remove it, it has no replacement."),
    ("nobr", "Set the CSS `white-space` property to `nowrap` instead."),
    ("noembed", "Put the fallback content inside `<object>` instead."),
    ("noframes", "Remove it together with the surrounding `<frameset>`."),
    ("param", "Set the `data` attribute on `<object>` instead."),
    ("plaintext", "Use `<pre>` instead."),
    ("rb", "Put the base text directly inside `<ruby>` instead."),
    ("rtc", "Use `<rt>` instead."),
    ("spacer", "Space the content with CSS instead."),
    (
      "strike",
      "Use `<del>` for removed content or `<s>` for content that is no longer accurate instead.",
    ),
    ("tt", "Use `<code>`, `<kbd>`, `<samp>` or `<var>` instead."),
    ("xmp", "Use `<pre>` with escaped content instead."),
  ]
  .into_iter()
  .collect()
});

pub struct HTMLNoObsoleteTagsRule;

struct NoObsoleteTagsVisitor {
  rule_name: &'static str,
  offenses: Vec<UnboundOffense>,
  element_stack: ElementStack,
}

impl NoObsoleteTagsVisitor {
  fn check_tag_name(&mut self, tag_name_token: Option<&Token>) {
    if self.element_stack.inside_any(FOREIGN_CONTENT_TAGS) {
      return;
    }

    let token = match tag_name_token {
      Some(token) if !token.value.is_empty() => token,
      _ => return,
    };

    if !is_deprecated_element(&token.value) {
      return;
    }

    let replacement = OBSOLETE_ELEMENT_REPLACEMENTS
      .get(token.value.to_lowercase().as_str())
      .copied()
      .unwrap_or_default();

    self.offenses.push(UnboundOffense::with_tags(
      self.rule_name,
      format!("`<{}>` is an obsolete HTML element. {replacement}", token.value),
      token.location.required(),
      vec!["deprecated".to_string()],
    ));
  }
}

impl Visitor for NoObsoleteTagsVisitor {
  fn visit_html_element_node(&mut self, node: &HTMLElementNode) {
    self.element_stack.push_optional(get_tag_local_name(node));
    self.walk_html_element_node(node);
    self.element_stack.pop();
  }

  fn visit_html_open_tag_node(&mut self, node: &HTMLOpenTagNode) {
    let token = node.tag_name.clone();

    self.check_tag_name(token.as_ref());
    self.walk_html_open_tag_node(node);
  }

  fn visit_erb_open_tag_node(&mut self, node: &ERBOpenTagNode) {
    let token = node.tag_name.clone();

    self.check_tag_name(token.as_ref());
    self.walk_erb_open_tag_node(node);
  }
}

impl Rule for HTMLNoObsoleteTagsRule {
  fn name(&self) -> &'static str {
    "html-no-obsolete-tags"
  }

  fn introduced_in(&self) -> Option<&'static str> {
    Some("0.11.0")
  }

  fn default_enabled_in(&self) -> Option<&'static str> {
    Some("0.11.0")
  }

  fn default_severity(&self) -> SeverityConfig {
    SeverityConfig::Severity(Severity::Warning)
  }

  fn parser_options(&self) -> herb::ParserOptions {
    herb::ParserOptions {
      action_view_helpers: true,
      ..crate::rule::default_linter_parser_options()
    }
  }
}

impl ParserRule for HTMLNoObsoleteTagsRule {
  fn check(&self, result: &ParseResult, _context: &LintContext) -> Vec<UnboundOffense> {
    let mut visitor = NoObsoleteTagsVisitor {
      rule_name: self.name(),
      offenses: Vec::new(),
      element_stack: ElementStack::new(),
    };

    visitor.visit_document_node(&result.value);

    visitor.offenses
  }
}
