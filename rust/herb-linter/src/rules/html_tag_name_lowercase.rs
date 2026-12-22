use crate::autofix::{close_tag_name, for_each_element_mut, location_matches};
use crate::location::RequiredLocation;
use crate::offense::Offense;
use crate::offense::UnboundOffense;
use crate::rule::{LintContext, ParserRule, Rule};
use crate::rules::html_data::SVG_CAMEL_CASE_ELEMENTS;
use crate::utils::element_stack::ElementStack;
use crate::utils::rendered_context::RenderedScope;
use crate::utils::tag_utils::get_open_tag;
use crate::utils::tag_utils::{get_tag_local_name, get_tag_name_from_open_tag, tag_name_location};

use herb::action_view_partial_callers::AncestorVerdict;
use herb::union_types::*;

use herb::nodes::*;
use herb::ParseResult;
use herb::Visitor;
use herb_config::{Severity, SeverityConfig};

struct XMLDeclarationChecker {
  has_xml_declaration: bool,
}

impl Visitor for XMLDeclarationChecker {
  fn visit_xml_declaration_node(&mut self, _node: &XMLDeclarationNode) {
    self.has_xml_declaration = true;
  }
}

struct TagNameLowercaseVisitor {
  rule_name: &'static str,
  offenses: Vec<UnboundOffense>,
  stack: ElementStack,
  scope: RenderedScope,
}

/// A PascalCase tag that is not a known HTML element is a component tag, which
/// keeps its casing on purpose.
fn is_component_tag_name(tag_name: &str) -> bool {
  if crate::rules::built_in_components::is_built_in_component(tag_name) {
    return true;
  }

  let starts_uppercase = tag_name.chars().next().is_some_and(|character| character.is_ascii_uppercase());
  let has_lowercase = tag_name.chars().any(|character| character.is_ascii_lowercase());

  starts_uppercase && has_lowercase && !crate::rules::html_data::is_known_html_element(&tag_name.to_lowercase())
}

impl TagNameLowercaseVisitor {
  fn add_offense(&mut self, message: impl Into<String>, location: herb::Location) {
    self.offenses.push(UnboundOffense::new(self.rule_name, message, location));
  }

  fn may_be_inside_svg(&self) -> bool {
    matches!(
      self.scope.is_inside_element_across_callers(&self.stack, &["svg"]),
      AncestorVerdict::Always | AncestorVerdict::Mixed
    )
  }

  fn svg_ancestry_unknown(&self) -> bool {
    matches!(self.scope.is_inside_element_across_callers(&self.stack, &["svg"]), AncestorVerdict::Unknown)
  }

  fn check_open_tag(&mut self, node: &HTMLOpenTagNode) {
    if let Some(tag_name) = get_tag_name_from_open_tag(node) {
      if is_component_tag_name(tag_name) {
        return;
      }

      if SVG_CAMEL_CASE_ELEMENTS.contains(&tag_name) && self.svg_ancestry_unknown() {
        return;
      }

      let lowercase = tag_name.to_lowercase();
      if tag_name != lowercase {
        let location = tag_name_location(node);

        self.add_offense(
          format!("Opening tag name `<{}>` should be lowercase. Use `<{}>` instead.", tag_name, lowercase),
          location,
        );
      }
    }
  }

  fn check_close_tag(&mut self, node: &HTMLCloseTagNode) {
    if let Some(token) = &node.tag_name {
      let tag_name = &token.value;

      if is_component_tag_name(tag_name) {
        return;
      }

      if SVG_CAMEL_CASE_ELEMENTS.contains(&tag_name.as_str()) && self.svg_ancestry_unknown() {
        return;
      }

      let lowercase = tag_name.to_lowercase();

      if tag_name.as_str() != lowercase {
        self.add_offense(
          format!("Closing tag name `</{}>` should be lowercase. Use `</{}>` instead.", tag_name, lowercase),
          token.location.required(),
        );
      }
    }
  }
}

impl Visitor for TagNameLowercaseVisitor {
  fn visit_html_element_node(&mut self, node: &HTMLElementNode) {
    self.stack.push_optional(get_tag_local_name(node));
    self.walk_html_element_node(node);
    self.stack.pop();
  }

  fn visit_html_open_tag_node(&mut self, node: &HTMLOpenTagNode) {
    if !self.may_be_inside_svg() || self.stack.current_tag_name() == Some("svg") {
      self.check_open_tag(node);
    }

    self.walk_html_open_tag_node(node);
  }

  fn visit_html_close_tag_node(&mut self, node: &HTMLCloseTagNode) {
    if !self.may_be_inside_svg() || self.stack.current_tag_name() == Some("svg") {
      self.check_close_tag(node);
    }

    self.walk_html_close_tag_node(node);
  }

  fn visit_erb_block_node(&mut self, node: &herb::nodes::ERBBlockNode) {
    let detached = self.scope.enter_block(node);
    self.walk_erb_block_node(node);
    self.scope.leave_block(detached);
  }
}

pub struct HTMLTagNameLowercaseRule;

impl Rule for HTMLTagNameLowercaseRule {
  fn has_autofix(&self) -> bool {
    true
  }

  fn autocorrectable(&self) -> bool {
    true
  }

  fn name(&self) -> &'static str {
    "html-tag-name-lowercase"
  }

  fn introduced_in(&self) -> Option<&'static str> {
    Some("0.4.0")
  }

  fn default_severity(&self) -> SeverityConfig {
    SeverityConfig::Severity(Severity::Error)
  }

  fn default_exclude(&self) -> &[&str] {
    &["**/*.xml", "**/*.xml.erb"]
  }
}

impl ParserRule for HTMLTagNameLowercaseRule {
  fn check(&self, result: &ParseResult, context: &LintContext) -> Vec<UnboundOffense> {
    // Skip if the file contains an XML declaration
    let mut xml_checker = XMLDeclarationChecker { has_xml_declaration: false };
    xml_checker.visit_document_node(&result.value);
    if xml_checker.has_xml_declaration {
      return Vec::new();
    }

    let mut visitor = TagNameLowercaseVisitor {
      rule_name: self.name(),
      offenses: Vec::new(),
      stack: ElementStack::new(),
      scope: RenderedScope::new(context),
    };
    visitor.visit_document_node(&result.value);
    visitor.offenses
  }
  fn autofix(&self, offense: &Offense, document: &mut DocumentNode, _context: &LintContext) -> bool {
    let mut fixed = false;

    for_each_element_mut(document, &mut |element| {
      let open_matches = get_open_tag(element)
        .and_then(|open_tag| open_tag.tag_name.as_ref())
        .map(|token| location_matches(token.location.required_ref(), offense))
        .unwrap_or(false);

      let close_matches = close_tag_name(element)
        .map(|token| location_matches(token.location.required_ref(), offense))
        .unwrap_or(false);

      if !open_matches && !close_matches {
        return;
      }

      let corrected = if open_matches {
        get_open_tag(element)
          .and_then(|tag| tag.tag_name.as_ref())
          .map(|token| token.value.to_lowercase())
      } else {
        close_tag_name(element).map(|token| token.value.to_lowercase())
      };

      let corrected = match corrected {
        Some(corrected) => corrected,
        None => return,
      };

      if let Some(ERBOpenTagNodeOrHTMLConditionalOpenTagNodeOrHTMLOpenTagNode::HTMLOpenTagNode(open_tag)) = element.open_tag.as_mut() {
        if let Some(token) = open_tag.tag_name.as_mut() {
          token.value = corrected.clone();
        }
      }

      if let Some(ERBEndNodeOrHTMLCloseTagNodeOrHTMLOmittedCloseTagNodeOrHTMLVirtualCloseTagNode::HTMLCloseTagNode(close_tag)) = element.close_tag.as_mut() {
        if let Some(token) = close_tag.tag_name.as_mut() {
          token.value = corrected;
        }
      }

      fixed = true;
    });

    fixed
  }
}
