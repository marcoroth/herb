# frozen_string_literal: true
# typed: true

module Herb
  class Engine
    # Extended onto a text or comment node a visitor inserts around generated code, such as a slot
    # marker. The compiler renders it where it stands, but decides whitespace trimming as if it
    # were not there, so the template renders with the same whitespace with and without it.
    module Marker
    end
  end
end
