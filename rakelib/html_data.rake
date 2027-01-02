# frozen_string_literal: true

require "json"

module HTMLData
  FLAGS = ["deprecated", "experimental"].freeze
  GLOBAL = "*"

  LANGUAGES = {
    "html" => { elements: "html_elements", attributes: "html_attributes", specs: ["html", "css-shadow-1", "html-media-capture"] },
    "svg" => { elements: "svg", attributes: "svg", specs: ["SVG2", "svg-animations", "filter-effects-1", "css-masking-1"] },
    "mathml" => { elements: "mathml", attributes: "mathml", specs: ["mathml-core"] },
  }.freeze

  # Elements that are only proposals, keys that aren't attributes, and pairs that don't exist because
  # a specification defines an attribute once for several elements.
  IGNORED = {
    "html" => [
      "camera", "fencedframe", "geolocation", "install", "microphone", "model", "usermedia",
      "button action", "button autocomplete", "button enctype", "button method", "button novalidate", "button target",
      "fieldset autocomplete",
      "form formaction", "form formenctype", "form formmethod", "form formnovalidate", "form formtarget",
      "iframe cross-origin-top-navigation-by-user-activation",
      "object autocomplete", "object disabled",
      "output autocomplete", "output disabled"
    ],
    "svg" => [
      "* requiredExtensions",
      "animate keyPoints", "animate origin", "animate rotate",
      "feComponentTransfer amplitude", "feComponentTransfer exponent", "feComponentTransfer intercept", "feComponentTransfer offset",
      "feComponentTransfer slope", "feComponentTransfer tableValues", "feComponentTransfer type",
      "view svgView"
    ],
    "mathml" => ["mover accentunder", "munder accent"],
  }.freeze

  CATEGORIES_URL = "https://html.spec.whatwg.org/multipage/indices.html"
  CATEGORIES_HEADER = ["Category", "Elements", "Elements with exceptions"].freeze

  # A category that only affects how two attributes are inherited, and a pair that the definition of
  # form-associated elements doesn't include.
  IGNORED_CATEGORIES = ["autocapitalize-and-autocorrect inheriting", "label form-associated"].freeze

  # HTML lists both as obsolete, while MDN describes a proposal to bring them back.
  OVERRIDDEN = { "html" => ["area hreflang", "area type"] }.freeze

  def self.package(name, file)
    path = File.join("node_modules", name, file)

    abort "#{path} is missing. Run `yarn install` to install #{name}." unless File.exist?(path)

    JSON.parse(File.read(path, encoding: "UTF-8"))
  end

  def self.mdn
    @mdn ||= package("@mdn/browser-compat-data", "data.json")
  end

  def self.definitions(spec, type)
    package("@webref/xref", "ed/dfns/#{spec}.json").fetch("dfns").select { |definition| definition["type"] == type }
  end

  def self.download(url)
    attempts ||= 0
    uri = URI(url)
    response = Net::HTTP.start(uri.host, uri.port, use_ssl: uri.scheme == "https", open_timeout: 10, read_timeout: 20) { |http| http.get(uri.path) }

    raise "it responded with #{response.code}" unless response.is_a?(Net::HTTPSuccess)

    response.body.force_encoding("UTF-8")
  rescue StandardError => e
    attempts += 1

    abort "Could not download #{url}: #{e.message}" if attempts == 3

    sleep attempts
    retry
  end

  def self.categories
    @categories ||= begin
      table = Nokogiri::HTML5(download(CATEGORIES_URL)).at_css("#element-content-categories ~ table")
      header = table&.css("thead th")&.map { |cell| cell.text.strip }

      abort "The table of element content categories changed at #{CATEGORIES_URL}" unless header == CATEGORIES_HEADER

      table.css("tbody tr").to_h do |row|
        category, always, conditional = row.css("td").to_a

        [category.text.split.join(" ").downcase.sub(/ (content|elements)\z/, ""), { always: always.css("code").map(&:text), conditional: conditional_elements(conditional) }]
      end
    end
  end

  # The conditions mention other elements and attributes, so only the start of each item counts.
  def self.conditional_elements(cell)
    cell.css("> code").select { |code| code.previous_sibling.nil? || code.previous_sibling.text.strip.match?(/(\A|;)\z/) }.map(&:text)
  end

  class Vocabulary
    attr_reader :language, :changes, :problems

    def initialize(language)
      paths = LANGUAGES.fetch(language)

      @language = language
      @specs = paths[:specs]
      @elements = Yerba.parse_file("config/#{paths[:elements]}.yml")
      @attributes = paths[:elements] == paths[:attributes] ? @elements : Yerba.parse_file("config/#{paths[:attributes]}.yml")
      @mdn = HTMLData.mdn.fetch(language)
      @changes = []
      @problems = []
    end

    def sync
      add_elements
      add_attributes
      add_aria_attributes if html?

      update_entries
    end

    def sync_categories
      update_categories if html?
    end

    def report
      (changes + problems).each { |message| warn "#{language}: #{message}" }
    end

    def up_to_date?
      changes.empty? && problems.empty?
    end

    def save!
      [@elements, @attributes].uniq.each { |document| document.save!(apply: true) }
    end

    private

    def html? = language == "html"

    def entries(section, element = nil)
      list = section == "elements" ? @elements.root[section] : @attributes.root[section]

      element ? list[element] : list
    end

    def names(list)
      list.map { |entry| entry["name"].value }
    end

    def add(list, entry, label)
      list << entry
      list.sort(by: "name")
      list.document.blank_lines(list.selector, 1)

      changes << "Added #{label}, which needs a description and a type"
    end

    def ignored?(label)
      HTMLData::IGNORED.fetch(language, []).include?(label)
    end

    def add_elements
      from_specs = @specs.select { |spec| File.exist?("node_modules/@webref/elements/#{spec}.json") }.flat_map do |spec|
        HTMLData.package("@webref/elements", "#{spec}.json").fetch("elements").map { |element| element["name"] }
      end

      missing = (from_specs | @mdn["elements"].keys) - names(entries("elements"))

      missing.reject { |name| ignored?(name) }.each { |name| add(entries("elements"), { "name" => name }, "<#{name}>") }
    end

    def add_attributes
      known = described_attributes
      elements = [nil, GLOBAL, *names(entries("elements"))]

      global, specific = (attributes_from_specs | attributes_from_mdn).partition { |element, _name| element == GLOBAL }

      (global + specific).each do |element, name|
        label = [element, name].compact.join(" ")

        next if !elements.include?(element) || ignored?(label) || known.include?([GLOBAL, name]) || known.include?([element, name])
        next if element.nil? && known.any? { |_element, known_name| known_name == name }

        add_attribute(element, name, label)
        known << [element, name]
      end
    end

    def add_attribute(element, name, label)
      if element.nil?
        problems << "The specification doesn't say which elements have `#{name}`"
      elsif element == GLOBAL
        add(entries("global_attributes"), { "name" => name }, label)
      elsif html? && entries("element_attributes").key?(element)
        add(entries("element_attributes", element), { "name" => name }, label)
      elsif html?
        problems << "`#{element}` has no attributes yet, add `#{name}`"
      else
        add(entries("element_attributes"), { "name" => name, "elements" => [element] }, label)
      end
    end

    def add_aria_attributes
      list = entries("aria_attributes")
      names = HTMLData.definitions("wai-aria-1.3", "attribute").map { |definition| definition["linkingText"].first }
      names = names.grep(/\Aaria/).map { |name| "aria-#{name.delete_prefix("aria").sub(/Elements?\z/, "").downcase}" }

      (names - names(list)).each { |name| add(list, { "name" => name }, name) }
    end

    def described_attributes
      global = names(entries("global_attributes")).map { |name| [GLOBAL, name] }

      specific = if html?
                   entries("element_attributes").keys.flat_map { |element| names(entries("element_attributes", element)).map { |name| [element, name] } }
                 else
                   entries("element_attributes").flat_map { |entry| entry["elements"].to_a.map { |element| [element, entry["name"].value] } }
                 end

      Set.new(global + specific)
    end

    def attributes_from_specs
      @specs.flat_map { |spec| HTMLData.definitions(spec, "element-attr") }.flat_map do |definition|
        elements = definition["for"].map { |element| element.end_with?("global") ? GLOBAL : element }

        definition["linkingText"].grep_v(/\Aon/).product(elements.empty? ? [nil] : elements).map(&:reverse)
      end
    end

    def attributes_from_mdn
      elements = @mdn["elements"].slice(*names(entries("elements"))).flat_map { |element, features| features.keys.map { |name| [element, name] } }
      globals = @mdn["global_attributes"].keys.map { |name| [GLOBAL, name] }

      (elements + globals).filter_map do |element, key|
        name = key.sub(/\A(xlink|xml)_/, "\\1:")

        [element, html? ? name.downcase : name] unless name.include?("_")
      end
    end

    def update_entries
      entries("elements").each { |entry| update(entry, "", [@mdn.dig("elements", entry["name"].value)]) }
      entries("global_attributes").each { |entry| update(entry, "#{GLOBAL} ", [mdn_attribute(@mdn["global_attributes"], entry)]) }

      if html?
        entries("element_attributes").keys.sort.each { |element| entries("element_attributes", element).each { |entry| update_attribute(entry, [element]) } }
      else
        entries("element_attributes").each { |entry| update_attribute(entry, entry["elements"].to_a) }
      end
    end

    def update_attribute(entry, elements)
      update(entry, "#{elements.join(",")} ", elements.map { |element| mdn_attribute(@mdn["elements"].fetch(element, {}), entry) })
    end

    def mdn_attribute(features, entry)
      key = entry["name"].value.tr(":", "_")

      features[key] || features.find { |name, _feature| name.casecmp?(key) }&.last
    end

    def update(entry, prefix, features)
      label = "#{prefix}#{entry["name"].value}"
      facts = features.compact.filter_map { |feature| feature["__compat"] }

      return if facts.empty? || HTMLData::OVERRIDDEN.fetch(language, []).include?(label)

      update_docs(entry, label, facts.filter_map { |fact| fact["mdn_url"] }.first, keep_link: html? && !prefix.empty? && !prefix.start_with?(GLOBAL))

      FLAGS.each do |flag|
        values = facts.map { |fact| fact["status"].fetch(flag) }.uniq

        values.size == 1 ? update_flag(entry, label, flag, values.first) : problems << "`#{flag}` differs between the elements of `#{label}`, split the entry"
      end
    end

    # MDN often links attributes of an HTML element to a general page, so more precise links are kept.
    def update_docs(entry, label, docs, keep_link:)
      return if docs.nil? || (entry.key?("docs") && (keep_link || entry["docs"].value == docs))

      changes << "#{label} is documented at #{docs}"

      entry["docs"] = docs
    end

    def update_categories
      specified = HTMLData.categories.except(*HTMLData::IGNORED_CATEGORIES)
      known = Herb::Template::HTMLContentModel::CATEGORIES

      (specified.keys - known).each { |category| problems << "HTML defines the category `#{category}`, add it to `HTMLContentModel::CATEGORIES`" }
      (known - specified.keys).each { |category| problems << "HTML doesn't define the category `#{category}`, remove it from `HTMLContentModel::CATEGORIES`" }

      entries("elements").each do |entry|
        name = entry["name"].value
        belonging = specified.reject { |category, _elements| HTMLData::IGNORED_CATEGORIES.include?("#{name} #{category}") }
        conditional = belonging.select { |_category, elements| elements[:conditional].include?(name) }.keys
        always = belonging.select { |_category, elements| elements[:always].include?(name) }.keys

        update_list(entry, "categories", always | conditional, after: "docs")
        update_list(entry, "conditional_categories", conditional, after: "categories")
      end
    end

    def update_list(entry, key, values, after:)
      current = entry.key?(key) ? entry[key].to_a : []
      added = values - current
      removed = current - values

      return if added.empty? && removed.empty?

      changes << "#{entry["name"].value} #{key}: #{[*added.map { |value| "added #{value}" }, *removed.map { |value| "removed #{value}" }].join(", ")}"

      if values.empty?
        entry.delete(key)
      elsif entry.key?(key)
        entry.set(key, (current - removed) + added, style: :flow)
      else
        entry.insert(key, values, after: after, style: :flow)
      end

      entry[key].each { |value| value.quote_style = :double } if values.any?
    end

    def update_flag(entry, label, flag, value)
      return if (entry.key?(flag) && entry[flag].value) == value

      changes << "#{label} is #{"not " unless value}#{flag}"

      value ? entry[flag] = true : entry.delete(flag)
    end
  end
end

namespace :html_data do
  task :compile do
    require "net/http"
    require "nokogiri"
    require "yerba"

    require_relative "../templates/template"

    @vocabularies = HTMLData::LANGUAGES.keys.map { |language| HTMLData::Vocabulary.new(language).tap(&:sync) }
  end

  desc "Update the HTML, SVG and MathML data in config/ from webref, MDN and the HTML specification"
  task sync: :compile do
    @vocabularies.each(&:sync_categories)
    @vocabularies.each(&:report)
    @vocabularies.each(&:save!)
  end

  desc "Check that the HTML, SVG and MathML data in config/ matches the installed packages"
  task check: :compile do
    @vocabularies.each(&:report)

    abort "Run `bundle exec rake html_data:sync` to update config/." unless @vocabularies.all?(&:up_to_date?)

    puts "The HTML, SVG and MathML data is up to date."
  end
end
