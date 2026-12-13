use crate::location::RequiredLocation;
use crate::offense::UnboundOffense;
use crate::rule::{LintContext, ParserRule, Rule};
use crate::utils::counted_folds::collect_counted_folds;
use crate::utils::derived_state::bare_read_name;
use crate::utils::state_scopes::{block_scope, StateDeclaration, StateScopeMap};
use crate::utils::tag_utils::{get_attribute_name, get_open_tag_children, get_tag_local_name};

use herb::nodes::*;
use herb::{ParseResult, Visitor};
use herb_config::{Severity, SeverityConfig};

pub struct HerbStateValidBindingsRule;

const BOUND_ELEMENTS: &[&str] = &["input", "textarea", "select", "option"];
const BOOLEAN_ATTRIBUTES: &[&str] = &["checked", "selected"];
const TEXT_KINDS: &[&str] = &["string", "integer", "seeded"];

fn capitalize(word: &str) -> String {
  let mut characters = word.chars();

  match characters.next() {
    Some(first) => first.to_uppercase().collect::<String>() + characters.as_str(),
    None => String::new(),
  }
}

struct StateValidBindingsVisitor {
  rule_name: &'static str,
  offenses: Vec<UnboundOffense>,
  states: StateScopeMap,
  counted: Vec<String>,
  stack: Vec<Option<(usize, usize)>>,
}

impl StateValidBindingsVisitor {
  fn add_offense(&mut self, message: String, location: herb::Location) {
    self.offenses.push(UnboundOffense::new(self.rule_name, message, location));
  }

  fn check_attributes(&mut self, node: &HTMLElementNode, tag: &str) {
    for child in get_open_tag_children(node).to_vec() {
      let attribute = match &child {
        AnyNode::HTMLAttributeNode(attribute) => attribute.as_ref(),
        _ => continue,
      };

      let attribute_name = get_attribute_name(attribute).unwrap_or_default();

      if attribute_name != "value" && !BOOLEAN_ATTRIBUTES.contains(&attribute_name.as_str()) {
        continue;
      }

      let value_nodes = attribute.value.as_ref().map(|value| value.children.clone()).unwrap_or_default();

      let read = match self.bound_read(&value_nodes) {
        Some(read) => read,
        None => continue,
      };

      let (name, declaration) = read;

      if tag == "select" && attribute_name == "value" {
        self.add_offense(
          format!(
            "`value` on `<select>` binds the state `{name}`, and HTML has no `value` attribute on a `<select>`. The browser ignores it, so a server-rendered page shows the first option and not the current one. Write the choice with an action, like `data-herb-set=\"{name}=$value\"`, and mark the rendered option with `selected` so a value other than the first option renders selected."
          ),
          attribute.location.required(),
        );

        continue;
      }

      if declaration.is_derived() {
        self.add_offense(
          format!(
            "`{attribute_name}` binds the derived state `{name}`, and a binding writes back what the user changes. A derived state cannot be written, so bind one of its sources, or show the value outside a form control."
          ),
          attribute.location.required(),
        );

        continue;
      }

      if self.counted.contains(&name) {
        self.add_offense(
          format!(
            "`{attribute_name}` binds the counted state `{name}`, and a binding writes back what the user changes. A counted state follows its items, so show the value outside a form control."
          ),
          attribute.location.required(),
        );

        continue;
      }

      let kind = declaration.declared_kind().to_string();

      if BOOLEAN_ATTRIBUTES.contains(&attribute_name.as_str()) {
        if kind != "boolean" && kind != "seeded" {
          self.add_offense(
            format!(
              "`{attribute_name}` binds the {} state `{name}`, and `{attribute_name}` holds a boolean. Declare it as one, like `({name}: false)`, or bind a different state.",
              capitalize(&kind)
            ),
            attribute.location.required(),
          );
        }

        continue;
      }

      if !TEXT_KINDS.contains(&kind.as_str()) {
        self.add_offense(
          format!(
            "`value` on `<{tag}>` binds the {} state `{name}`, and a `value` holds text. Declare it as a String, like `({name}: \"\")`.",
            capitalize(&kind)
          ),
          attribute.location.required(),
        );
      }
    }
  }

  fn check_textarea_content(&mut self, node: &HTMLElementNode) {
    let read = match self.bound_read(&node.body) {
      Some(read) => read,
      None => return,
    };

    let (name, declaration) = read;

    if declaration.is_derived() {
      self.add_offense(
        format!(
          "`<textarea>` binds the derived state `{name}`, and a binding writes back what the user changes. A derived state cannot be written, so bind one of its sources, or show the value outside a form control."
        ),
        node.location.required(),
      );

      return;
    }

    if self.counted.contains(&name) {
      self.add_offense(
        format!(
          "`<textarea>` binds the counted state `{name}`, and a binding writes back what the user changes. A counted state follows its items, so show the value outside a form control."
        ),
        node.location.required(),
      );

      return;
    }

    let kind = declaration.declared_kind().to_string();

    if !TEXT_KINDS.contains(&kind.as_str()) {
      self.add_offense(
        format!(
          "`<textarea>` binds the {} state `{name}`, and a textarea holds text. Declare it as a String, like `({name}: \"\")`.",
          capitalize(&kind)
        ),
        node.location.required(),
      );
    }
  }

  /// The single state read the nodes bind, when they hold nothing else.
  fn bound_read(&self, nodes: &[AnyNode]) -> Option<(String, StateDeclaration)> {
    let outputs: Vec<&ERBContentNode> = nodes
      .iter()
      .filter_map(|child| match child {
        AnyNode::ERBContentNode(erb) => {
          let tag = erb.tag_opening.as_ref().map(|token| token.value.as_str());

          if tag == Some("<%=") || tag == Some("<%==") {
            Some(erb.as_ref())
          } else {
            None
          }
        }

        _ => None,
      })
      .collect();

    let literal = match nodes {
      [AnyNode::RubyLiteralNode(literal)] => Some(literal.as_ref()),
      _ => None,
    };

    if outputs.len() != 1 && literal.is_none() {
      return None;
    }

    if nodes.iter().any(|child| matches!(child, AnyNode::HTMLElementNode(_))) {
      return None;
    }

    let source = match literal {
      Some(literal) => literal.content.clone(),

      None => outputs[0].content.as_ref().map(|token| token.value.clone()).unwrap_or_default(),
    };

    let name = bare_read_name(&source)?;
    let declaration = self.states.resolve(&self.stack, &name)?;

    Some((name, declaration.clone()))
  }
}

impl Visitor for StateValidBindingsVisitor {
  fn visit_erb_block_node(&mut self, node: &ERBBlockNode) {
    self.stack.push(block_scope(node));
    self.walk_erb_block_node(node);
    self.stack.pop();
  }

  fn visit_html_element_node(&mut self, node: &HTMLElementNode) {
    if let Some(tag) = get_tag_local_name(node) {
      if BOUND_ELEMENTS.contains(&tag.as_str()) {
        self.check_attributes(node, &tag);

        if tag == "textarea" {
          self.check_textarea_content(node);
        }
      }
    }

    self.walk_html_element_node(node);
  }
}

impl Rule for HerbStateValidBindingsRule {
  fn name(&self) -> &'static str {
    "herb-state-valid-bindings"
  }

  fn introduced_in(&self) -> Option<&'static str> {
    Some("0.11.0")
  }

  fn default_enabled_in(&self) -> Option<&'static str> {
    Some("0.11.0")
  }

  fn default_severity(&self) -> SeverityConfig {
    SeverityConfig::Severity(Severity::Error)
  }

  fn parser_options(&self) -> herb::ParserOptions {
    herb::ParserOptions {
      strict_locals: true,
      action_view_helpers: true,
      herb_directives: true,
      ..crate::rule::default_linter_parser_options()
    }
  }
}

impl ParserRule for HerbStateValidBindingsRule {
  fn check(&self, result: &ParseResult, _context: &LintContext) -> Vec<UnboundOffense> {
    let states = StateScopeMap::collect(&result.value);

    if !states.has_declarations() {
      return Vec::new();
    }

    let counted: Vec<String> = collect_counted_folds(&result.value, &states).into_iter().map(|fold| fold.name).collect();

    let mut visitor = StateValidBindingsVisitor {
      rule_name: self.name(),
      offenses: Vec::new(),
      states,
      counted,
      stack: vec![None],
    };

    visitor.visit_document_node(&result.value);

    visitor.offenses
  }
}
