use crate::offense::UnboundOffense;
use crate::rule::{LintContext, ParserRule, Rule};
use crate::utils::source_slice::{location_from_offset, substring_from_byte_offset};

use herb::nodes::*;
use herb::prism::PrismNode;
use herb::{ParseResult, Visitor};
use herb_config::{Framework, Severity, SeverityConfig};

const COUNT_METHODS: &[&str] = &["length", "size", "count"];
const PRISM_NEWLINE_FLAG: u32 = 1;

pub struct ActionViewPreferPluralizeHelperRule;

fn single_expression(node: Option<&PrismNode>) -> Option<&PrismNode> {
  let node = node?;

  if node.is("ProgramNode") {
    let statements = node.field_one("statements")?;
    let body = statements.field("body");

    return if body.len() == 1 { Some(&body[0]) } else { None };
  }

  if node.is("StatementsNode") {
    let body = node.field("body");

    return if body.len() == 1 { Some(&body[0]) } else { None };
  }

  Some(node)
}

fn count_expression(node: &ERBContentNode) -> Option<&PrismNode> {
  let expression = single_expression(node.prism())?;

  if !expression.is("CallNode") {
    return None;
  }

  if expression.receiver().is_none() {
    return None;
  }

  let name = expression.name.as_deref()?;

  if !COUNT_METHODS.contains(&name) {
    return None;
  }

  Some(expression)
}

fn string_pluralize_call(node: &ERBContentNode) -> Option<&PrismNode> {
  let expression = single_expression(node.prism())?;

  if !expression.is("CallNode") || expression.name.as_deref() != Some("pluralize") {
    return None;
  }

  let receiver = expression.receiver()?;

  if !receiver.is("StringNode") && !receiver.is("InterpolatedStringNode") {
    return None;
  }

  let arguments = expression.field_one("arguments")?;

  if arguments.field("arguments").len() != 1 {
    return None;
  }

  Some(expression)
}

fn fingerprints_match(left: &PrismNode, right: &PrismNode) -> bool {
  if left.node_type != right.node_type
    || left.name != right.name
    || left.unescaped != right.unescaped
    || left.has_block != right.has_block
    || (left.flags & !PRISM_NEWLINE_FLAG) != (right.flags & !PRISM_NEWLINE_FLAG)
    || left.children.len() != right.children.len()
  {
    return false;
  }

  match (left.key.as_ref(), right.key.as_ref()) {
    (Some(left_key), Some(right_key)) if !fingerprints_match(left_key, right_key) => return false,
    (Some(_), None) | (None, Some(_)) => return false,
    _ => {}
  }

  left
    .children
    .iter()
    .zip(right.children.iter())
    .all(|(left_child, right_child)| fingerprints_match(left_child, right_child))
}

fn static_text(node: &AnyNode) -> Option<String> {
  match node {
    AnyNode::LiteralNode(node) => Some(node.content.clone()),
    AnyNode::HTMLTextNode(node) => Some(node.content.clone()),
    _ => None,
  }
}

fn is_erb_output(node: &ERBContentNode) -> bool {
  node.tag_opening.as_ref().is_some_and(|token| token.value.ends_with('='))
}

fn erb_output_content(node: &AnyNode) -> Option<&ERBContentNode> {
  match node {
    AnyNode::ERBContentNode(node) if is_erb_output(node) => Some(node.as_ref()),
    _ => None,
  }
}

fn escape_for_quote(text: &str, quote: char) -> String {
  let escaped = text.replace('\\', "\\\\").replace(quote, &format!("\\{quote}"));

  if quote != '"' {
    return escaped;
  }

  let mut result = String::with_capacity(escaped.len());
  let mut characters = escaped.chars().peekable();

  while let Some(character) = characters.next() {
    if character == '#' && matches!(characters.peek(), Some('{') | Some('$') | Some('@')) {
      result.push('\\');
    }

    result.push(character);
  }

  result
}

fn collapse_whitespace(text: &str) -> String {
  let mut result = String::with_capacity(text.len());
  let mut in_whitespace = false;

  for character in text.chars() {
    if character.is_whitespace() {
      if !in_whitespace {
        result.push(' ');
        in_whitespace = true;
      }
    } else {
      result.push(character);
      in_whitespace = false;
    }
  }

  result.strip_prefix(' ').map(str::to_string).unwrap_or(result)
}

struct PreferPluralizeHelperVisitor {
  rule_name: &'static str,
  offenses: Vec<UnboundOffense>,
  source: String,
}

impl PreferPluralizeHelperVisitor {
  fn slice(&self, node: &PrismNode) -> String {
    substring_from_byte_offset(&self.source, node.start_offset, node.end_offset - node.start_offset)
  }

  fn singular_for(&self, receiver: &PrismNode, intervening_text: &str) -> Option<String> {
    let text = collapse_whitespace(intervening_text);
    let receiver_source = self.slice(receiver);

    if text.is_empty() {
      return Some(receiver_source);
    }

    let (opening_start, opening_end) = receiver.field_location("opening_loc")?;

    if opening_start != receiver.start_offset {
      return None;
    }

    let quote = substring_from_byte_offset(&self.source, opening_start, opening_end - opening_start);

    if quote != "\"" && quote != "'" {
      return None;
    }

    let quote_character = quote.chars().next()?;

    Some(format!(
      "{quote}{}{}",
      escape_for_quote(&text, quote_character),
      &receiver_source[quote.len()..]
    ))
  }

  fn add_pluralize_offense(&mut self, count: &PrismNode, pluralize: &PrismNode, intervening_text: &str) {
    let receiver = match pluralize.receiver() {
      Some(receiver) => receiver,
      None => return,
    };

    let singular = match self.singular_for(receiver, intervening_text) {
      Some(singular) => singular,
      None => return,
    };

    let suggestion = format!("pluralize({}, {singular})", self.slice(count));

    let location = location_from_offset(&self.source, pluralize.start_offset, pluralize.end_offset);

    self.offenses.push(UnboundOffense::new(
      self.rule_name,
      format!("Prefer the `pluralize` helper over separate count and `String#pluralize` output. Use `<%= {suggestion} %>` instead."),
      location,
    ));
  }

  fn check_siblings(&mut self, nodes: &[AnyNode]) {
    for index in 0..nodes.len() {
      let first = match erb_output_content(&nodes[index]) {
        Some(first) => first,
        None => continue,
      };

      let count = match count_expression(first) {
        Some(count) => count.clone(),
        None => continue,
      };

      let mut next_index = index + 1;
      let mut intervening_text = String::new();

      while next_index < nodes.len() {
        match static_text(&nodes[next_index]) {
          Some(text) => {
            intervening_text.push_str(&text);
            next_index += 1;
          }

          None => break,
        }
      }

      if next_index >= nodes.len() {
        continue;
      }

      let second = match erb_output_content(&nodes[next_index]) {
        Some(second) => second,
        None => continue,
      };

      let pluralize = match string_pluralize_call(second) {
        Some(pluralize) => pluralize.clone(),
        None => continue,
      };

      let pluralize_count = match pluralize.field_one("arguments").map(|arguments| arguments.field("arguments")) {
        Some(arguments) if !arguments.is_empty() => arguments[0].clone(),
        _ => continue,
      };

      if !fingerprints_match(&count, &pluralize_count) {
        continue;
      }

      self.add_pluralize_offense(&count, &pluralize, &intervening_text.clone());
    }
  }
}

impl Visitor for PreferPluralizeHelperVisitor {
  fn visit_document_node(&mut self, node: &DocumentNode) {
    let children = node.children.clone();

    self.check_siblings(&children);
    self.walk_document_node(node);
  }

  fn visit_html_element_node(&mut self, node: &HTMLElementNode) {
    let children = node.body.clone();

    self.check_siblings(&children);
    self.walk_html_element_node(node);
  }

  fn visit_erb_if_node(&mut self, node: &ERBIfNode) {
    let children = node.statements.clone();

    self.check_siblings(&children);
    self.walk_erb_if_node(node);
  }

  fn visit_erb_else_node(&mut self, node: &ERBElseNode) {
    let children = node.statements.clone();

    self.check_siblings(&children);
    self.walk_erb_else_node(node);
  }

  fn visit_erb_unless_node(&mut self, node: &ERBUnlessNode) {
    let children = node.statements.clone();

    self.check_siblings(&children);
    self.walk_erb_unless_node(node);
  }

  fn visit_erb_block_node(&mut self, node: &ERBBlockNode) {
    let children = node.body.clone();

    self.check_siblings(&children);
    self.walk_erb_block_node(node);
  }

  fn visit_erb_iteration_block_node(&mut self, node: &ERBIterationBlockNode) {
    let children = node.body.clone();

    self.check_siblings(&children);
    self.walk_erb_iteration_block_node(node);
  }

  fn visit_erb_when_node(&mut self, node: &ERBWhenNode) {
    let children = node.statements.clone();

    self.check_siblings(&children);
    self.walk_erb_when_node(node);
  }

  fn visit_erb_in_node(&mut self, node: &ERBInNode) {
    let children = node.statements.clone();

    self.check_siblings(&children);
    self.walk_erb_in_node(node);
  }

  fn visit_erb_case_node(&mut self, node: &ERBCaseNode) {
    let children = node.children.clone();

    self.check_siblings(&children);
    self.walk_erb_case_node(node);
  }

  fn visit_erb_while_node(&mut self, node: &ERBWhileNode) {
    let children = node.statements.clone();

    self.check_siblings(&children);
    self.walk_erb_while_node(node);
  }

  fn visit_erb_until_node(&mut self, node: &ERBUntilNode) {
    let children = node.statements.clone();

    self.check_siblings(&children);
    self.walk_erb_until_node(node);
  }

  fn visit_erb_for_node(&mut self, node: &ERBForNode) {
    let children = node.statements.clone();

    self.check_siblings(&children);
    self.walk_erb_for_node(node);
  }

  fn visit_erb_begin_node(&mut self, node: &ERBBeginNode) {
    let children = node.statements.clone();

    self.check_siblings(&children);
    self.walk_erb_begin_node(node);
  }

  fn visit_erb_render_node(&mut self, node: &ERBRenderNode) {
    let children = node.body.clone();

    self.check_siblings(&children);
    self.walk_erb_render_node(node);
  }
}

impl Rule for ActionViewPreferPluralizeHelperRule {
  fn name(&self) -> &'static str {
    "actionview-prefer-pluralize-helper"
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
    SeverityConfig::Severity(Severity::Warning)
  }

  fn parser_options(&self) -> herb::ParserOptions {
    herb::ParserOptions {
      prism_nodes: true,
      prism_program: true,
      ..crate::rule::default_linter_parser_options()
    }
  }
}

impl ParserRule for ActionViewPreferPluralizeHelperRule {
  fn check(&self, result: &ParseResult, _context: &LintContext) -> Vec<UnboundOffense> {
    let source = match result.value.source.as_ref() {
      Some(source) => source.to_string(),
      None => return Vec::new(),
    };

    let mut visitor = PreferPluralizeHelperVisitor {
      rule_name: self.name(),
      offenses: Vec::new(),
      source,
    };

    visitor.visit_document_node(&result.value);

    visitor.offenses
  }
}
