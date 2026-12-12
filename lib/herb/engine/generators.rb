# frozen_string_literal: true
# typed: false

require_relative "helpers"
require_relative "generators/base"
require_relative "generators/concat"
require_relative "generators/implicit_capture"
require_relative "generators/output_buffer"

module Herb
  class Engine
    module Generators
      ALL = {
        [:concat, :append] => Concat,
        [:concat, :implicit] => ImplicitCapture,
        [:output_buffer, :append] => OutputBuffer,
      }.freeze
    end
  end
end
