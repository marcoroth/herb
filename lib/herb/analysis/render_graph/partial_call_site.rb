# frozen_string_literal: true

require_relative "call_site_location"

module Herb
  module Analysis
    class RenderGraph
      PartialCallSite = Data.define(:caller, :locals, :ancestors, :ancestor_attributes, :via, :location, :opaque_at, :detached)

      class PartialCallSite
        #: (caller: String, locals: Array[String], ancestors: Array[String], ancestor_attributes: Array[Hash[String, String]]?, via: String?, location: CallSiteLocation?, ?opaque_at: Integer?, ?detached: bool) -> void
        def initialize(caller:, locals:, ancestors:, ancestor_attributes:, via:, location:, opaque_at: nil, detached: false)
          super
        end

        #: (Hash[String, untyped]) -> PartialCallSite
        def self.from(data)
          new(
            caller: data["caller"],
            locals: data["locals"] || [],
            ancestors: data["ancestors"] || [],
            ancestor_attributes: data["ancestorAttributes"],
            via: data["via"],
            location: CallSiteLocation.from(data["location"]),
            opaque_at: data["opaqueAt"],
            detached: data.fetch("detached", false)
          )
        end

        #: () -> bool
        def layout?
          via == "layout"
        end

        #: () -> Hash[String, untyped]
        def to_h
          hash = {
            "caller" => caller,
            "locals" => locals,
            "ancestors" => ancestors
          }

          hash["ancestorAttributes"] = ancestor_attributes if ancestor_attributes
          hash["opaqueAt"] = opaque_at if opaque_at
          hash["detached"] = detached if detached
          hash["via"] = via if via
          hash["location"] = location.to_h if location

          hash
        end
      end
    end
  end
end
