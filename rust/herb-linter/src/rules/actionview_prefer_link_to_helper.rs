use crate::location::RequiredLocation;
use crate::offense::UnboundOffense;
use crate::rule::{LintContext, ParserRule, Rule};
use crate::utils::tag_helper_attributes::serialize_tag_helper_attributes;
use crate::utils::tag_utils::{get_attribute, get_open_tag, get_tag_local_name};

use herb::nodes::*;
use herb::prism::PrismNode;
use herb::{ParseResult, Visitor};
use herb_config::{Framework, Severity, SeverityConfig};

const NON_EMBEDDABLE_PRISM_TYPES: &[&str] = &[
  "IfNode",
  "UnlessNode",
  "WhileNode",
  "UntilNode",
  "CaseNode",
  "CaseMatchNode",
  "RescueModifierNode",
  "BeginNode",
  "ReturnNode",
  "BreakNode",
  "NextNode",
  "StatementsNode",
  "ProgramNode",
];

pub struct ActionViewPreferLinkToHelperRule;

fn collapse_whitespace(value: &str) -> String {
  value.split_whitespace().collect::<Vec<&str>>().join(" ")
}

fn is_unquotable_in_ruby_string(text: &str) -> bool {
  text.contains(['"', '\\', '#', '&'])
}

fn needs_parentheses(prism_node: &PrismNode) -> bool {
  if !prism_node.is("CallNode") {
    return false;
  }

  if prism_node.field_one("arguments").is_none() || prism_node.field_location("opening_loc").is_some() {
    return false;
  }

  prism_node.receiver().is_none() || prism_node.field_location("call_operator_loc").is_some()
}

fn is_erb_output_content(node: &AnyNode) -> Option<&ERBContentNode> {
  match node {
    AnyNode::ERBContentNode(erb) if erb.tag_opening.as_ref().is_some_and(|token| token.value == "<%=" || token.value == "<%==") => Some(erb.as_ref()),

    _ => None,
  }
}

fn embeddable_source(node: &ERBContentNode) -> Option<String> {
  let prism_node = node.prism()?;

  if NON_EMBEDDABLE_PRISM_TYPES.contains(&prism_node.node_type.as_str()) {
    return None;
  }

  let expression = collapse_whitespace(node.content.as_ref().map(|token| token.value.as_str()).unwrap_or(""));

  if expression.is_empty() {
    return None;
  }

  Some(if needs_parentheses(prism_node) {
    format!("({expression})")
  } else {
    expression
  })
}

fn single_output_node(children: &[AnyNode]) -> Option<&ERBContentNode> {
  if children.len() != 1 {
    return None;
  }

  is_erb_output_content(&children[0])
}

fn rendered_children(node: &HTMLElementNode) -> Vec<&AnyNode> {
  node
    .body
    .iter()
    .filter(|child| match child {
      AnyNode::HTMLTextNode(text) => !text.content.trim().is_empty(),
      _ => true,
    })
    .collect()
}

fn link_text_argument(node: &HTMLElementNode) -> Option<String> {
  let children = rendered_children(node);

  if children.len() != 1 {
    return None;
  }

  match children[0] {
    AnyNode::HTMLTextNode(text) => {
      let collapsed = collapse_whitespace(&text.content);

      if collapsed.is_empty() || is_unquotable_in_ruby_string(&collapsed) {
        return None;
      }

      Some(format!("\"{collapsed}\""))
    }

    child => is_erb_output_content(child).and_then(embeddable_source),
  }
}

fn serialize_link_options(open_tag: &HTMLOpenTagNode) -> Option<String> {
  let attributes: Vec<&AnyNode> = open_tag.children.iter().filter(|child| !matches!(child, AnyNode::WhitespaceNode(_))).collect();

  serialize_tag_helper_attributes(&attributes, true).map(|serialized| serialized.attributes)
}

struct PreferLinkToHelperVisitor {
  rule_name: &'static str,
  offenses: Vec<UnboundOffense>,
}

impl PreferLinkToHelperVisitor {
  fn check_anchor(&mut self, node: &HTMLElementNode) {
    if get_tag_local_name(node).as_deref() != Some("a") {
      return;
    }

    let open_tag = match get_open_tag(node) {
      Some(open_tag) => open_tag,
      None => return,
    };

    let href = match get_attribute(open_tag, "href") {
      Some(href) => href,
      None => return,
    };

    let output = match href.value.as_ref().and_then(|value| single_output_node(&value.children)) {
      Some(output) => output,
      None => return,
    };

    let url = match embeddable_source(output) {
      Some(url) => url,
      None => return,
    };

    let text = link_text_argument(node);
    let options = serialize_link_options(open_tag);
    let inline = text.is_some();

    let mut arguments: Vec<String> = Vec::new();

    if let Some(text) = text {
      arguments.push(text);
    }

    arguments.push(url);

    if let Some(options) = options.as_ref() {
      if !options.is_empty() {
        arguments.push(options.clone());
      }
    }

    let joined = arguments.join(", ");

    let content = if inline {
      format!("link_to {joined}")
    } else {
      format!("link_to {joined} do")
    };

    let mut moves: Vec<&str> = Vec::new();

    if !inline {
      moves.push("the link's content in the block");
    }

    if options.is_none() {
      moves.push("the remaining attributes as options");
    }

    let advice = if moves.is_empty() {
      format!("Write `<%= {content} %>` instead")
    } else {
      format!("Write `<%= {content} %>` with {} instead", moves.join(" and "))
    };

    self.offenses.push(
      UnboundOffense::new(
        self.rule_name,
        format!(
          "Prefer the `link_to` helper over a manual `<a>` tag with an ERB `href`. {advice}, which is the Action View API for links and keeps the URL and the link's attributes in one Ruby call."
        ),
        href.location.required(),
      )
      .not_autofixable(),
    );
  }
}

impl Visitor for PreferLinkToHelperVisitor {
  fn visit_html_element_node(&mut self, node: &HTMLElementNode) {
    self.check_anchor(node);
    self.walk_html_element_node(node);
  }
}

impl Rule for ActionViewPreferLinkToHelperRule {
  fn name(&self) -> &'static str {
    "actionview-prefer-link-to-helper"
  }

  fn introduced_in(&self) -> Option<&'static str> {
    Some("0.11.0")
  }

  fn default_enabled_in(&self) -> Option<&'static str> {
    Some("0.11.0")
  }

  fn frameworks(&self) -> Option<&'static [Framework]> {
    Some(&[Framework::ActionView])
  }

  fn default_severity(&self) -> SeverityConfig {
    SeverityConfig::Severity(Severity::Info)
  }

  fn parser_options(&self) -> herb::ParserOptions {
    herb::ParserOptions {
      prism_nodes: true,
      ..crate::rule::default_linter_parser_options()
    }
  }
}

impl ParserRule for ActionViewPreferLinkToHelperRule {
  fn check(&self, result: &ParseResult, _context: &LintContext) -> Vec<UnboundOffense> {
    let mut visitor = PreferLinkToHelperVisitor {
      rule_name: self.name(),
      offenses: Vec::new(),
    };

    visitor.visit_document_node(&result.value);

    visitor.offenses
  }
}
