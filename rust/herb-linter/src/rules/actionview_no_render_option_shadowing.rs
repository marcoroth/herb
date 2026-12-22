use std::collections::HashSet;
use std::sync::LazyLock;

use crate::location::RequiredLocation;
use crate::rules::prism_rule_utils::call_arguments;

use herb::nodes::{AnyNode, ERBRenderNode, RubyRenderLocalNode};
use herb::Visitor;

rule_visitor!(NoRenderOptionShadowingVisitor);
define_parser_rule!(
  ActionViewNoRenderOptionShadowingRule,
  "actionview-no-render-option-shadowing",
  Info,
  NoRenderOptionShadowingVisitor,
  parser_options: { render_nodes: true, prism_nodes: true },
  introduced_in: "0.11.0",
  frameworks: [ActionView]
);

const REPORTED_BY_PARSER: &[&str] = &["partial", "locals"];

static RENDER_OPTIONS: LazyLock<HashSet<&'static str>> = LazyLock::new(|| {
  herb::action_view_helpers::find_by_name("render")
    .map(|helper| helper.options)
    .unwrap_or_default()
    .iter()
    .map(|option| option.name)
    .filter(|name| !REPORTED_BY_PARSER.contains(name))
    .collect()
});

fn is_shorthand_form(node: &ERBRenderNode) -> bool {
  let call = match node.prism() {
    Some(call) if call.is("CallNode") => call,
    _ => return false,
  };

  match call_arguments(call).first() {
    Some(first) => !first.is("KeywordHashNode"),
    None => false,
  }
}

impl NoRenderOptionShadowingVisitor {
  fn check_local(&mut self, local: &RubyRenderLocalNode, has_block: bool) {
    let name = match local.name.as_ref() {
      Some(name) => name,
      None => return,
    };

    if !RENDER_OPTIONS.contains(name.value.as_str()) {
      return;
    }

    let shorthand = if has_block { "render \"partial\", ... do" } else { "render \"partial\", ..." };
    let keyword_form = if has_block {
      "render layout: \"...\", ... do"
    } else {
      "render partial: \"...\", ..."
    };

    self.add_offense(
      format!(
        "`{}:` is passed to the partial as a local, but `{}:` is also a `render` option. The shorthand `{}` form turns every keyword into a local, while `{}` reads the same keyword as the option, so the call means something different depending on how it is written. Pass it in an explicit `locals: {{ {}: ... }}` hash so it can only be read as a local.",
        name.value, name.value, shorthand, keyword_form, name.value
      ),
      name.location.required(),
    );
  }
}

impl Visitor for NoRenderOptionShadowingVisitor {
  fn visit_erb_render_node(&mut self, node: &ERBRenderNode) {
    if is_shorthand_form(node) {
      let has_block = node.prism().is_some_and(|call| call.has_field("block"));

      let locals: Vec<&RubyRenderLocalNode> = node
        .keywords
        .as_ref()
        .map(|keywords| {
          keywords
            .locals
            .iter()
            .filter_map(|local| match local {
              AnyNode::RubyRenderLocalNode(local) => Some(local.as_ref()),
              _ => None,
            })
            .collect()
        })
        .unwrap_or_default();

      for local in locals {
        self.check_local(local, has_block);
      }
    }

    self.walk_erb_render_node(node);
  }
}
