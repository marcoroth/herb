use herb::{Location, Range};

const MISSING: &str = "the linter parses with track_locations enabled, so every node it sees carries a location";

/// The parser drops locations only when a caller asks it to with `track_locations: false`.
/// The linter never does, and neither its config nor its FFI exposes the option, so a node
/// reaching a rule always carries its location and its range.
pub trait RequiredLocation {
  fn required(&self) -> Location;
  fn required_ref(&self) -> &Location;
}

impl RequiredLocation for Option<Location> {
  fn required(&self) -> Location {
    self.expect(MISSING)
  }

  fn required_ref(&self) -> &Location {
    self.as_ref().expect(MISSING)
  }
}

impl RequiredLocation for Option<&Location> {
  fn required(&self) -> Location {
    *self.expect(MISSING)
  }

  fn required_ref(&self) -> &Location {
    self.expect(MISSING)
  }
}

pub trait RequiredRange {
  fn required(&self) -> Range;
}

impl RequiredRange for Option<Range> {
  fn required(&self) -> Range {
    self.expect(MISSING)
  }
}
