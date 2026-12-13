use crate::offense::UnboundOffense;
use crate::rule::{LintContext, ParserRule, Rule};
use crate::utils::tag_utils::{get_tag_local_name, has_attribute, open_tag_location};

use herb::nodes::HTMLElementNode;
use herb::ParseResult;
use herb::Visitor;
use herb_config::{Framework, Severity, SeverityConfig};

pub struct HTMLNoStyleElementsRule;

impl Rule for HTMLNoStyleElementsRule {
  fn name(&self) -> &'static str {
    "html-no-style-elements"
  }

  fn introduced_in(&self) -> Option<&'static str> {
    Some("0.11.0")
  }

  fn default_enabled(&self) -> bool {
    false
  }

  fn default_severity(&self) -> SeverityConfig {
    SeverityConfig::Severity(Severity::Error)
  }

  fn parser_options(&self) -> herb::ParserOptions {
    herb::ParserOptions {
      action_view_helpers: true,
      ..crate::rule::default_linter_parser_options()
    }
  }
}

struct NoStyleElementsVisitor {
  rule_name: &'static str,
  offenses: Vec<UnboundOffense>,
  framework: Option<Framework>,
}

impl NoStyleElementsVisitor {
  fn suggestion(&self) -> &'static str {
    if self.framework == Some(Framework::ActionView) {
      return "If the styles belong to this file, mark the block `<style scoped>`. Otherwise extract the CSS into a separate `.css` file and include it with `stylesheet_link_tag`.";
    }

    "If the styles belong to this file, mark the block `<style scoped>`. Otherwise extract the CSS into a separate `.css` file and deliver it through your framework's asset pipeline."
  }
}

impl Visitor for NoStyleElementsVisitor {
  fn visit_html_element_node(&mut self, node: &HTMLElementNode) {
    let is_scoped = match node.open_tag.as_ref() {
      Some(herb::union_types::ERBOpenTagNodeOrHTMLConditionalOpenTagNodeOrHTMLOpenTagNode::HTMLOpenTagNode(open_tag)) => has_attribute(open_tag, "scoped"),

      _ => false,
    };

    if get_tag_local_name(node).as_deref() == Some("style") && !is_scoped {
      self.offenses.push(UnboundOffense::new(
        self.rule_name,
        format!("Avoid inline `<style>` tags. {}", self.suggestion()),
        open_tag_location(node),
      ));
    }

    self.walk_html_element_node(node);
  }
}

impl ParserRule for HTMLNoStyleElementsRule {
  fn check(&self, result: &ParseResult, context: &LintContext) -> Vec<UnboundOffense> {
    let mut visitor = NoStyleElementsVisitor {
      rule_name: self.name(),
      offenses: Vec::new(),
      framework: context.framework,
    };

    visitor.visit_document_node(&result.value);

    visitor.offenses
  }
}
