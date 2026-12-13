use std::sync::Arc;

use crate::rule::LintContext;
use crate::utils::element_stack::ElementStack;

use herb::action_view_partial_callers::{ancestor_verdict, closest_ancestor, empty_chain, AncestorChain, AncestorVerdict, PartialCallerIndex, PartialContext};
use herb::action_view_partial_resolution::project_relative_path;
use herb::nodes::ERBBlockNode;

const DETACHED_BLOCK_HELPERS: &[&str] = &["content_for", "javascript_tag"];

/// Whether an ERB block opens with a call to one of the given helpers.
///
/// A block node's content is its opening statement, so the helper being called
/// is the leading identifier. Anchoring there keeps `my_content_for` and
/// `helper.content_for` out without needing to guard the boundaries.
pub fn block_opens_with(node: &ERBBlockNode, helpers: &[&str]) -> bool {
  let content = node.content.as_ref().map(|token| token.value.as_str()).unwrap_or("");
  let call = content.trim().split([' ', '(', '\t', '\n']).next().unwrap_or("");

  helpers.contains(&call)
}

/// The ancestors this file renders into at every call site, so a partial can
/// be judged by the context its callers place it in.
pub struct RenderedScope {
  callers: Option<Arc<PartialCallerIndex>>,
  source_file: Option<String>,
  detached_block_depth: usize,
}

impl RenderedScope {
  pub fn new(context: &LintContext) -> Self {
    Self {
      callers: context.partial_callers.clone(),
      source_file: context
        .file_name
        .as_deref()
        .map(|file_name| project_relative_path(file_name, context.project_path.as_deref())),
      detached_block_depth: 0,
    }
  }

  /// Call from `visit_erb_block_node`, around the walk.
  pub fn enter_block(&mut self, node: &ERBBlockNode) -> bool {
    let detached = block_opens_with(node, DETACHED_BLOCK_HELPERS);

    if detached {
      self.detached_block_depth += 1;
    }

    detached
  }

  pub fn leave_block(&mut self, detached: bool) {
    if detached {
      self.detached_block_depth -= 1;
    }
  }

  /// Whether the walk is currently inside a block whose content is captured
  /// rather than rendered in place.
  pub fn is_inside_detached_block(&self) -> bool {
    self.detached_block_depth > 0
  }

  fn rendered_context(&self, stack: &ElementStack) -> PartialContext {
    if stack.inside_any(&["html", "head", "body"]) {
      return PartialContext {
        chains: vec![empty_chain()],
        resolved: true,
      };
    }

    if self.detached_block_depth > 0 {
      return PartialContext::default();
    }

    match (&self.callers, &self.source_file) {
      (Some(callers), Some(source_file)) => callers.context_of(source_file),
      _ => PartialContext::default(),
    }
  }

  fn local_ancestors(stack: &ElementStack) -> Vec<String> {
    stack.ancestors().map(String::from).collect()
  }

  /// Like `ElementStack::inside_any`, but also considers the ancestors this
  /// file renders into at every call site.
  ///
  /// Returns `Mixed` when the call sites disagree and `Unknown` when there is
  /// not enough information to tell, both of which rules should stay silent on.
  pub fn is_inside_element_across_callers(&self, stack: &ElementStack, tag_names: &[&str]) -> AncestorVerdict {
    ancestor_verdict(&self.rendered_context(stack), &Self::local_ancestors(stack), tag_names)
  }

  /// Like `is_inside_element_across_callers`, but ignores the local element
  /// stack, for rules that already check the current file themselves.
  pub fn is_rendered_inside_element(&self, stack: &ElementStack, tag_names: &[&str]) -> AncestorVerdict {
    ancestor_verdict(&self.rendered_context(stack), &[], tag_names)
  }

  /// The innermost ancestor matching one of the given tags, across the local
  /// element stack and the ancestors this file renders into.
  pub fn closest_element_across_callers(&self, stack: &ElementStack, tag_names: &[&str]) -> Option<String> {
    let context = self.rendered_context(stack);
    let local = Self::local_ancestors(stack);

    closest_ancestor(&context, &local, tag_names).map(String::from)
  }

  /// The innermost matching ancestor from the callers alone.
  pub fn closest_rendered_element(&self, stack: &ElementStack, tag_names: &[&str]) -> Option<String> {
    closest_ancestor(&self.rendered_context(stack), &[], tag_names).map(String::from)
  }

  /// The first resolved chain that nests this file inside one of the given
  /// tags, so a `Mixed` report can name a call site that is at fault.
  pub fn rendered_chain_inside(&self, stack: &ElementStack, tag_names: &[&str]) -> Option<AncestorChain> {
    self
      .rendered_context(stack)
      .chains
      .into_iter()
      .find(|chain| chain.tags.iter().any(|tag| tag_names.contains(&tag.as_str())))
  }

  /// Judges every resolved chain with a predicate over the full ancestor list,
  /// for rules whose question is more than "inside this tag".
  pub fn placement_across_callers(&self, stack: &ElementStack, misplaced: impl Fn(&[String]) -> bool) -> (AncestorVerdict, Option<AncestorChain>) {
    let context = self.rendered_context(stack);
    let local = Self::local_ancestors(stack);

    if context.chains.is_empty() {
      return (AncestorVerdict::Unknown, None);
    }

    let offending: Vec<&AncestorChain> = context
      .chains
      .iter()
      .filter(|chain| {
        let mut ancestors = chain.tags.clone();
        ancestors.extend(local.iter().cloned());
        misplaced(&ancestors)
      })
      .collect();

    if offending.len() == context.chains.len() {
      return (AncestorVerdict::Always, offending.first().map(|chain| (*chain).clone()));
    }

    if !offending.is_empty() {
      return (AncestorVerdict::Mixed, offending.first().map(|chain| (*chain).clone()));
    }

    (AncestorVerdict::Never, None)
  }

  /// The default chain for `addOffenseWithCallChain`: the first one, or none
  /// when the file is judged on its own contents.
  pub fn first_chain(&self, stack: &ElementStack) -> Option<AncestorChain> {
    self.rendered_context(stack).chains.into_iter().next()
  }
}
