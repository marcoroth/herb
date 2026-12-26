# frozen_string_literal: true
# typed: true

require "digest"

module Herb
  class Engine
    module Slots
      # Gives the regions of a template that declares `<%# herb:region key %>` an identity derived
      # from the key and not from the render order.
      #
      # Every template numbers its regions per file with a counter on the view. A Turbo Stream or a
      # Turbo Frame renders a partial in a fresh view, so its counter starts over and the partial's
      # regions would take the numbers of regions already on the page. Inside a declared scope the
      # counter starts over as well, but every occurrence is prefixed with the key and a short hash of
      # the declaring template, so the partial gets the same occurrences on the page, in a stream, in a
      # frame and in a values response, and two templates with the same key never share a child region.
      #
      # A `<Fallback>` a page parks is rendered inside a scope of its own too. The values program never
      # renders it, so counting its partials with the page's would leave every later region of the same
      # partial with a number no payload names. That scope extends the one around it with a `fallback`
      # part, which no key can produce because a key never holds a dot. A partial in the fallback that
      # declares its own key leaves the scope and keeps the occurrences its values response has.
      #
      module RegionScope
        SCOPE = "@_herb_region_scope" #: String
        OUTER = "__herb_region_outer" #: String
        FALLBACK = "fallback" #: String
        FALLBACK_OUTER = "__herb_fallback_outer" #: String
        UNSAFE = /[^A-Za-z0-9_]/n #: Regexp

        #: (Array[untyped]) -> String?
        def self.key_expression_in(children)
          children.each do |child|
            next unless child.is_a?(Herb::AST::HerbDirectiveNode)
            next unless child.directive == "region"

            expression = child.argument.to_s.strip

            return expression unless expression.empty?
          end

          nil
        end

        #: (untyped, Integer) -> (Integer | String)
        def self.occurrence(scope, count)
          scope ? "#{scope}.#{count}" : count
        end

        #: (String) -> String
        def self.namespace(identifier)
          Digest::SHA256.hexdigest(identifier).slice(0, 6).to_s
        end

        #: (untyped, String, untyped, String) -> [untyped, untyped]?
        def self.enter(view, occurrences, value, namespace)
          key = key_for(value)

          return nil if key.nil?

          replace_scope(view, occurrences, "#{key}.#{namespace}")
        end

        #: (untyped, String, String) -> [untyped, untyped]
        def self.enter_fallback(view, occurrences, namespace)
          replace_scope(view, occurrences, "#{view.instance_variable_get(SCOPE)}.#{FALLBACK}.#{namespace}")
        end

        #: (untyped, String, String) -> [untyped, untyped]
        def self.replace_scope(view, occurrences, scope)
          outer = [view.instance_variable_get(SCOPE), view.instance_variable_get(occurrences)] #: [untyped, untyped]

          view.instance_variable_set(SCOPE, scope)
          view.instance_variable_set(occurrences, ::Hash.new(0))

          outer
        end

        #: (untyped, String, [untyped, untyped]?) -> void
        def self.leave(view, occurrences, outer)
          return if outer.nil?

          view.instance_variable_set(SCOPE, outer[0])
          view.instance_variable_set(occurrences, outer[1])
        end

        #: (untyped) -> String?
        def self.key_for(value)
          key = case value
                when nil then nil
                when Array then value.map { |part| part_for(part) }.join("-")
                else part_for(value)
                end

          key.nil? || key.empty? ? nil : key
        end

        #: (untyped) -> String
        def self.part_for(value)
          escape(record_key(value) || value.to_s)
        end

        #: (untyped) -> String?
        def self.record_key(value)
          return nil unless value.respond_to?(:to_key)

          return ::ActionView::RecordIdentifier.dom_id(value) if defined?(::ActionView::RecordIdentifier)

          return nil unless value.respond_to?(:model_name)

          [value.model_name.param_key, *value.to_key].join("_")
        end

        #: (String) -> String
        def self.escape(text)
          text.b.gsub(UNSAFE) { |character| format("%%%02X", character.ord) }
        end
      end
    end
  end
end
