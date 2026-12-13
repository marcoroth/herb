use crate::location::RequiredLocation;
use crate::rules::prism_rule_utils::walk_prism;
use crate::utils::erb_utils::is_output_tag_opening;
use crate::utils::tag_utils::{get_attribute, get_open_tag, get_static_attribute_value};

use herb::nodes::{AnyNode, HTMLElementNode};
use herb::prism::PrismNode;
use herb::Visitor;

const SERIALIZE_METHOD_NAMES: &[&str] = &["to_json", "json_escape"];
const ESCAPE_JAVASCRIPT_METHOD_NAMES: &[&str] = &["j", "escape_javascript"];

fn child_lists(node: &AnyNode) -> Vec<&[AnyNode]> {
  match node {
    AnyNode::HTMLElementNode(node) => vec![&node.body],
    AnyNode::ERBIfNode(node) => vec![&node.statements],
    AnyNode::ERBElseNode(node) => vec![&node.statements],
    AnyNode::ERBUnlessNode(node) => vec![&node.statements],
    AnyNode::ERBBlockNode(node) => vec![&node.body],
    AnyNode::ERBIterationBlockNode(node) => vec![&node.body],
    AnyNode::ERBWhenNode(node) => vec![&node.statements],
    AnyNode::ERBInNode(node) => vec![&node.statements],
    AnyNode::ERBCaseNode(node) => vec![&node.children, &node.conditions],
    AnyNode::ERBCaseMatchNode(node) => vec![&node.children, &node.conditions],
    AnyNode::ERBWhileNode(node) => vec![&node.statements],
    AnyNode::ERBUntilNode(node) => vec![&node.statements],
    AnyNode::ERBForNode(node) => vec![&node.statements],
    AnyNode::ERBBeginNode(node) => vec![&node.statements],
    AnyNode::ERBRescueNode(node) => vec![&node.statements],
    AnyNode::ERBEnsureNode(node) => vec![&node.statements],
    AnyNode::ERBRenderNode(node) => vec![&node.body],
    AnyNode::HTMLAttributeValueNode(node) => vec![&node.children],
    _ => Vec::new(),
  }
}

rule_visitor!(ERBNoUnsafeScriptInterpolationVisitor);
define_parser_rule!(
  ERBNoUnsafeScriptInterpolationRule,
  "erb-no-unsafe-script-interpolation",
  Error,
  ERBNoUnsafeScriptInterpolationVisitor,
  parser_options: { prism_nodes: true },
  introduced_in: "0.9.0"
);

fn is_serialized_output(node: Option<&PrismNode>) -> bool {
  let node = match node {
    Some(node) => node,
    None => return false,
  };

  if node.is("ProgramNode") {
    return is_serialized_output(node.field_one("statements"));
  }

  if node.is("StatementsNode") {
    let body = node.field("body");

    return body.len() == 1 && is_serialized_output(Some(&body[0]));
  }

  if node.is("ParenthesesNode") {
    return is_serialized_output(node.field_one("body"));
  }

  if node.is("IfNode") {
    return is_serialized_output(node.field_one("statements")) && is_serialized_output(node.field_one("subsequent"));
  }

  if node.is("ElseNode") {
    return is_serialized_output(node.field_one("statements"));
  }

  if !node.is("CallNode") {
    return false;
  }

  let name = node.name.as_deref().unwrap_or("");

  if SERIALIZE_METHOD_NAMES.contains(&name) {
    return true;
  }

  if name == "html_safe" {
    if let Some(receiver) = node.receiver() {
      return is_serialized_output(Some(receiver));
    }
  }

  if name == "raw" && node.receiver().is_none() {
    let arguments = node.field_one("arguments").map(|arguments| arguments.field("arguments")).unwrap_or(&[]);

    return arguments.len() == 1 && is_serialized_output(Some(&arguments[0]));
  }

  false
}

#[derive(Default)]
struct SafeCallDetector {
  has_escape_javascript_call: bool,
}

impl SafeCallDetector {
  fn detect(prism_node: &PrismNode) -> Self {
    let mut detector = Self::default();

    walk_prism(prism_node, &mut |node| {
      if node.is("CallNode") {
        if let Some(name) = node.name.as_deref() {
          if ESCAPE_JAVASCRIPT_METHOD_NAMES.contains(&name) {
            detector.has_escape_javascript_call = true;
          }
        }
      }

      true
    });

    detector
  }
}

impl ERBNoUnsafeScriptInterpolationVisitor {
  fn check_nodes_for_unsafe_output(&mut self, nodes: &[AnyNode]) {
    for child in nodes {
      self.check_output_node(child);

      self.descend(child);
    }
  }

  fn descend(&mut self, node: &AnyNode) {
    for list in child_lists(node) {
      self.check_nodes_for_unsafe_output(list);
    }

    match node {
      AnyNode::ERBIfNode(node) => self.descend_subsequent(node.subsequent.as_ref()),

      AnyNode::ERBUnlessNode(node) => {
        if let Some(else_clause) = node.else_clause.as_ref() {
          self.check_nodes_for_unsafe_output(&else_clause.statements.clone());
        }
      }

      AnyNode::ERBCaseNode(node) => {
        if let Some(else_clause) = node.else_clause.as_ref() {
          self.check_nodes_for_unsafe_output(&else_clause.statements.clone());
        }
      }

      AnyNode::ERBCaseMatchNode(node) => {
        if let Some(else_clause) = node.else_clause.as_ref() {
          self.check_nodes_for_unsafe_output(&else_clause.statements.clone());
        }
      }

      AnyNode::ERBBeginNode(node) => {
        if let Some(rescue_clause) = node.rescue_clause.as_ref() {
          self.check_nodes_for_unsafe_output(&rescue_clause.statements.clone());
        }

        if let Some(else_clause) = node.else_clause.as_ref() {
          self.check_nodes_for_unsafe_output(&else_clause.statements.clone());
        }

        if let Some(ensure_clause) = node.ensure_clause.as_ref() {
          self.check_nodes_for_unsafe_output(&ensure_clause.statements.clone());
        }
      }

      _ => {}
    }
  }

  fn descend_subsequent(&mut self, subsequent: Option<&herb::union_types::ERBElseNodeOrERBIfNode>) {
    match subsequent {
      Some(herb::union_types::ERBElseNodeOrERBIfNode::ERBElseNode(node)) => {
        self.check_nodes_for_unsafe_output(&node.statements.clone());
      }

      Some(herb::union_types::ERBElseNodeOrERBIfNode::ERBIfNode(node)) => {
        self.check_nodes_for_unsafe_output(&node.statements.clone());
        self.descend_subsequent(node.subsequent.as_ref());
      }

      None => {}
    }
  }

  fn check_output_node(&mut self, child: &AnyNode) {
    let (tag_opening_token, location, prism_node) = match child {
      AnyNode::ERBContentNode(erb) => (erb.tag_opening.as_ref(), &erb.location, erb.prism()),
      AnyNode::ERBBlockNode(erb) => (erb.tag_opening.as_ref(), &erb.location, erb.prism()),
      AnyNode::ERBRenderNode(erb) => (erb.tag_opening.as_ref(), &erb.location, erb.prism()),
      AnyNode::ERBYieldNode(erb) => (erb.tag_opening.as_ref(), &erb.location, None),
      _ => return,
    };

    let tag_opening = tag_opening_token.map(|token| token.value.as_str()).unwrap_or("");

    if !is_output_tag_opening(tag_opening) {
      return;
    }

    if is_serialized_output(prism_node) {
      return;
    }

    let detector = match prism_node {
      Some(prism_node) => SafeCallDetector::detect(prism_node),
      None => SafeCallDetector::default(),
    };

    if detector.has_escape_javascript_call {
      self.add_offense(
        "Avoid `j()` / `escape_javascript()` in `<script>` tags. It is only safe inside quoted string literals. Use `.to_json` instead, which is safe in any position.",
        location.required(),
      );

      return;
    }

    self.add_offense(
      "Unsafe ERB output in `<script>` tag. Use `.to_json` to safely serialize values into JavaScript.",
      location.required(),
    );
  }
}

impl Visitor for ERBNoUnsafeScriptInterpolationVisitor {
  fn visit_html_element_node(&mut self, node: &HTMLElementNode) {
    if let Some(open_tag) = get_open_tag(node) {
      let is_script = open_tag.tag_name.as_ref().map(|token| token.value.to_lowercase()).as_deref() == Some("script");

      let is_html_template = get_attribute(open_tag, "type")
        .and_then(get_static_attribute_value)
        .map(|value| value == "text/html")
        .unwrap_or(false);

      if is_script && !is_html_template {
        self.check_nodes_for_unsafe_output(&node.body);
      }
    }

    self.walk_html_element_node(node);
  }
}
