use crate::location::RequiredLocation;
use crate::offense::UnboundOffense;
use crate::rule::{LintContext, ParserRule, Rule};
use crate::utils::tag_utils::{element_has_attribute, get_tag_local_name};

use herb::nodes::HTMLElementNode;
use herb::{ParseResult, Visitor};
use herb_config::{Severity, SeverityConfig};

pub struct HerbScopedStyleSingleDeclarationRule;

struct ScopedStyleSingleDeclarationVisitor {
  rule_name: &'static str,
  offenses: Vec<UnboundOffense>,
  first_line: Option<u32>,
}

impl Visitor for ScopedStyleSingleDeclarationVisitor {
  fn visit_html_element_node(&mut self, node: &HTMLElementNode) {
    if get_tag_local_name(node).as_deref() == Some("style") && element_has_attribute(node, "scoped") {
      match self.first_line {
        Some(line) => {
          if let Some(open_tag) = node.open_tag.as_ref() {
            self.offenses.push(UnboundOffense::new(
              self.rule_name,
              format!(
                "This file already declares its scoped styles in the `<style scoped>` block on line {line}. A file declares its scoped styles once, so merge these rules into that block."
              ),
              open_tag.location().required(),
            ));
          }
        }

        None => self.first_line = Some(node.location.required().start.line),
      }
    }

    self.walk_html_element_node(node);
  }
}

impl Rule for HerbScopedStyleSingleDeclarationRule {
  fn name(&self) -> &'static str {
    "herb-scoped-style-single-declaration"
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

impl ParserRule for HerbScopedStyleSingleDeclarationRule {
  fn check(&self, result: &ParseResult, _context: &LintContext) -> Vec<UnboundOffense> {
    let mut visitor = ScopedStyleSingleDeclarationVisitor {
      rule_name: self.name(),
      offenses: Vec::new(),
      first_line: None,
    };

    visitor.visit_document_node(&result.value);

    visitor.offenses
  }
}
