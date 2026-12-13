use crate::location::RequiredLocation;
use crate::offense::UnboundOffense;
use crate::rule::{LintContext, ParserRule, Rule};
use crate::utils::tag_utils::{element_has_attribute, get_tag_local_name};

use herb::nodes::{DocumentNode, HTMLElementNode};
use herb::{ParseResult, Visitor};
use herb_config::{Severity, SeverityConfig};

pub struct HerbScopedStyleRequireTopLevelRule;

struct ScopedStyleRequireTopLevelVisitor {
  rule_name: &'static str,
  offenses: Vec<UnboundOffense>,
  /// Identities of the document's own children, which are the only places a
  /// scoped style belongs.
  top_level: Vec<(u32, u32)>,
}

impl Visitor for ScopedStyleRequireTopLevelVisitor {
  fn visit_document_node(&mut self, node: &DocumentNode) {
    self.top_level = node
      .children
      .iter()
      .map(|child| {
        let location = child.location().required();

        (location.start.line, location.start.column)
      })
      .collect();

    self.walk_document_node(node);
  }

  fn visit_html_element_node(&mut self, node: &HTMLElementNode) {
    let is_scoped_style = get_tag_local_name(node).as_deref() == Some("style") && element_has_attribute(node, "scoped");

    if is_scoped_style {
      let identity = (node.location.required().start.line, node.location.required().start.column);

      if !self.top_level.contains(&identity) {
        if let Some(open_tag) = node.open_tag.as_ref() {
          self.offenses.push(UnboundOffense::new(
            self.rule_name,
            "A `<style scoped>` block styles the whole file it was written in, not the element it is nested in. Move it to the top level of the file, so where it sits reads like what it applies to.",
            open_tag.location().required(),
          ));
        }
      }
    }

    self.walk_html_element_node(node);
  }
}

impl Rule for HerbScopedStyleRequireTopLevelRule {
  fn name(&self) -> &'static str {
    "herb-scoped-style-require-top-level"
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
}

impl ParserRule for HerbScopedStyleRequireTopLevelRule {
  fn check(&self, result: &ParseResult, _context: &LintContext) -> Vec<UnboundOffense> {
    let mut visitor = ScopedStyleRequireTopLevelVisitor {
      rule_name: self.name(),
      offenses: Vec::new(),
      top_level: Vec::new(),
    };

    visitor.visit_document_node(&result.value);

    visitor.offenses
  }
}
