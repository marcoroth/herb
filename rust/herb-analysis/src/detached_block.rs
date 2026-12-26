use herb::nodes::ERBBlockNode;
use herb::prism::PrismNode;
use herb::range::Range;

const DETACHED_BLOCK_HELPERS: [&str; 3] = ["content_for", "javascript_tag", "provide"];
const DETACHED_SILENT_BLOCK_HELPERS: [&str; 4] = ["content_for", "javascript_tag", "provide", "capture"];
const CALL_NODE: &str = "CallNode";
const BLOCK_NODE: &str = "BlockNode";

/// Whether the contents of a block render somewhere other than where the block
/// is written, such as `content_for` or an assigned `capture`. The markup around
/// the block says nothing about where its contents end up.
///
/// The calls that own the blocks a tag leaves open are read from the Prism node,
/// so the template has to be parsed with `prism_nodes`. A block that mentions one
/// of the helpers counts as detached when no such call can be found.
pub fn is_detached_block(node: &ERBBlockNode, output: bool) -> bool {
  let Some(content) = node.content.as_ref() else {
    return false;
  };

  let helpers: &[&str] = if output { &DETACHED_BLOCK_HELPERS } else { &DETACHED_SILENT_BLOCK_HELPERS };

  let mut words = content.value.split(|character: char| !character.is_ascii_alphanumeric() && character != '_');

  if !words.any(|word| helpers.contains(&word)) {
    return false;
  }

  let mut owners = Vec::new();

  if let (Some(prism), Some(range)) = (node.prism(), content.range.as_ref()) {
    collect_open_block_owners(prism, range, &mut owners);
  }

  owners.is_empty()
    || owners
      .iter()
      .any(|owner| owner.receiver().is_none() && owner.name.as_deref().is_some_and(|name| helpers.contains(&name)))
}

fn collect_open_block_owners<'a>(node: &'a PrismNode, range: &Range, owners: &mut Vec<&'a PrismNode>) {
  if node.is(CALL_NODE) && node.children.iter().any(|child| child.is(BLOCK_NODE) && is_left_open(child, range)) {
    owners.push(node);
  }

  for child in &node.children {
    collect_open_block_owners(child, range, owners);
  }
}

fn is_left_open(block: &PrismNode, range: &Range) -> bool {
  block.start_offset >= range.from && block.start_offset < range.to && block.end_offset > range.to
}
