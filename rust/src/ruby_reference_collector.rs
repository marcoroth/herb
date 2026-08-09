use crate::action_view_helpers::helper_exists;
use crate::ruby_keywords::is_ruby_keyword;

#[cfg(feature = "prism")]
use crate::prism::PrismNode;

const LOCAL_ASSIGNS: &str = "local_assigns";

pub fn is_valid_local_name(name: &str) -> bool {
  let mut chars = name.chars();

  match chars.next() {
    Some(first) if first.is_ascii_lowercase() || first == '_' => {}
    _ => return false,
  }

  if !chars.all(|char| char.is_ascii_alphanumeric() || char == '_') {
    return false;
  }

  if is_ruby_keyword(name) {
    return false;
  }

  name != LOCAL_ASSIGNS
}

pub fn is_probable_local(name: &str) -> bool {
  if !is_valid_local_name(name) {
    return false;
  }

  if name.ends_with('?') || name.ends_with('!') {
    return false;
  }

  if name.ends_with("_path") || name.ends_with("_url") {
    return false;
  }

  !helper_exists(name)
}

#[derive(Clone, Debug)]
pub struct RubyReference {
  pub name: String,
  pub start_offset: usize,
  pub length: usize,
}

#[cfg(feature = "prism")]
#[derive(Default)]
pub struct RubyReferenceCollector {
  pub local_reads: Vec<RubyReference>,
  pub local_bindings: Vec<RubyReference>,
  pub instance_variable_reads: Vec<RubyReference>,
  pub instance_variable_writes: Vec<RubyReference>,
  pub bare_calls: Vec<RubyReference>,
}

#[cfg(feature = "prism")]
enum Bucket {
  LocalReads,
  LocalBindings,
  InstanceVariableReads,
  InstanceVariableWrites,
  BareCalls,
}

#[cfg(feature = "prism")]
impl RubyReferenceCollector {
  pub fn visit(&mut self, node: &PrismNode) {
    match node.node_type.as_str() {
      "LocalVariableReadNode" => self.push(Bucket::LocalReads, node, None),
      "LocalVariableWriteNode" | "LocalVariableAndWriteNode" | "LocalVariableOrWriteNode" | "LocalVariableOperatorWriteNode" => {
        self.push(Bucket::LocalBindings, node, Some("name_loc"))
      }
      "LocalVariableTargetNode" | "RequiredParameterNode" | "BlockLocalVariableNode" => self.push(Bucket::LocalBindings, node, None),
      "OptionalParameterNode"
      | "RequiredKeywordParameterNode"
      | "OptionalKeywordParameterNode"
      | "RestParameterNode"
      | "KeywordRestParameterNode"
      | "BlockParameterNode" => self.push(Bucket::LocalBindings, node, Some("name_loc")),
      "InstanceVariableReadNode" => self.push(Bucket::InstanceVariableReads, node, None),
      "InstanceVariableWriteNode" | "InstanceVariableAndWriteNode" | "InstanceVariableOrWriteNode" | "InstanceVariableOperatorWriteNode" => {
        self.push(Bucket::InstanceVariableWrites, node, Some("name_loc"))
      }
      "InstanceVariableTargetNode" => self.push(Bucket::InstanceVariableWrites, node, None),
      "CallNode" => {
        if node.receiver().is_none() && node.field_one("arguments").is_none() && node.field_one("block").is_none() {
          self.push(Bucket::BareCalls, node, Some("message_loc"));
        }
      }
      _ => {}
    }

    for child in &node.children {
      self.visit(child);
    }
  }

  fn push(&mut self, bucket: Bucket, node: &PrismNode, location_field: Option<&str>) {
    let name = match node.name.as_deref() {
      Some(name) if !name.is_empty() => name.to_string(),
      _ => return,
    };

    let (start, end) = location_field
      .and_then(|field| node.field_location(field))
      .unwrap_or((node.start_offset, node.end_offset));

    let reference = RubyReference {
      name,
      start_offset: start,
      length: end.saturating_sub(start),
    };

    match bucket {
      Bucket::LocalReads => self.local_reads.push(reference),
      Bucket::LocalBindings => self.local_bindings.push(reference),
      Bucket::InstanceVariableReads => self.instance_variable_reads.push(reference),
      Bucket::InstanceVariableWrites => self.instance_variable_writes.push(reference),
      Bucket::BareCalls => self.bare_calls.push(reference),
    }
  }
}
