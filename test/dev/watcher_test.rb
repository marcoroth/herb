# frozen_string_literal: true

require "tmpdir"

require "cruise"
require "minitest/mock"

require_relative "../test_helper"
require_relative "../../lib/herb/dev/watcher"

module Dev
  class WatcherTest < Minitest::Spec
    RawEvent = Struct.new(:kind, :path)
    READY = ->(*, on_ready:, **) { on_ready.call }

    def with_watcher(config: nil)
      Dir.mktmpdir do |root|
        root = File.realpath(root)
        events = []
        write(root, ".herb.yml", config) if config
        config = Herb::Configuration.load(root)
        watcher = Herb::Dev::Watcher.new(config: config, root: root) { |event| events << event }

        yield root, watcher, events
      end
    end

    def summary(events)
      events.map { |event| [event.kind, event.relative_path] }
    end

    def write(root, relative_path, content)
      path = File.join(root, relative_path)

      FileUtils.mkdir_p(File.dirname(path))
      File.write(path, content)

      path
    end

    test "a changed .herb.yml is one :config event per change" do
      with_watcher do |root, watcher, events|
        path = write(root, ".herb.yml", "framework: ruby\n")

        2.times { watcher.send(:handle, RawEvent.new("modified", path)) }
        File.delete(path)
        watcher.send(:handle, RawEvent.new("removed", path))

        changes = events.map { |event| [event.kind, event.relative_path, event.previous, event.current] }

        assert_equal [[:config, ".herb.yml", nil, "framework: ruby\n"], [:config, ".herb.yml", "framework: ruby\n", nil]], changes
      end
    end

    test "another configuration changes which templates are watched and keeps unreported edits" do
      with_watcher do |root, watcher, events|
        kept = write(root, "app/index.html.erb", "<p>Old</p>")
        excluded = write(root, "legacy/index.html.erb", "<p>Legacy</p>")
        watcher.index

        write(root, "app/index.html.erb", "<p>New</p>")
        write(root, ".herb.yml", "files:\n  exclude:\n    - legacy/**/*\n")

        assert_equal 1, watcher.reconfigure(Herb::Configuration.load(root))

        write(root, "legacy/index.html.erb", "<p>Changed</p>")
        [kept, excluded].each { |path| watcher.send(:handle, RawEvent.new("modified", path)) }

        assert_equal [[:changed, "app/index.html.erb"]], summary(events)
      end
    end

    test "a configuration it can't use leaves the watched templates as they are" do
      with_watcher do |root, watcher, events|
        path = write(root, "index.html.erb", "<p>Old</p>")
        watcher.index
        write(root, ".herb.yml", "files:\n  include: \"**/*.erb\"\n")

        assert_raises(NoMethodError) { watcher.reconfigure(Herb::Configuration.load(root)) }

        write(root, "index.html.erb", "<p>New</p>")
        watcher.send(:handle, RawEvent.new("modified", path))

        assert_equal [[:changed, "index.html.erb"]], summary(events)
      end
    end

    test "a .herb.yml changed after it was loaded is reported when watching starts" do
      with_watcher do |root, _watcher, events|
        write(root, ".herb.yml", "framework: ruby\n")
        config = Herb::Configuration.load(root)
        write(root, ".herb.yml", "framework: actionview\n")

        watcher = Herb::Dev::Watcher.new(config: config, root: root) { |event| events << event }

        Cruise.stub(:watch, READY) { 2.times { watcher.run } }

        changes = events.map { |event| [event.kind, event.previous, event.current] }

        assert_equal [[:config, "framework: ruby\n", "framework: actionview\n"]], changes
      end
    end

    test "a .herb.yml that is unchanged when watching starts emits nothing" do
      with_watcher do |root, _watcher, events|
        write(root, ".herb.yml", "\uFEFFframework: ruby\n")

        watcher = Herb::Dev::Watcher.new(config: Herb::Configuration.load(root), root: root) { |event| events << event }

        Cruise.stub(:watch, READY) { watcher.run }

        assert_equal [], summary(events)
      end
    end

    test "a .herb.yml above the watched directory is not reported as removed" do
      with_watcher do |root, _watcher, events|
        write(root, ".herb.yml", "framework: ruby\n")
        directory = File.join(root, "nested")
        FileUtils.mkdir_p(directory)

        watcher = Herb::Dev::Watcher.new(config: Herb::Configuration.load(directory), root: directory) { |event| events << event }

        Cruise.stub(:watch, READY) { watcher.run }

        assert_equal [], summary(events)
      end
    end

    test "a .herb.yml changed back to an earlier version after a reload is reported" do
      with_watcher do |root, watcher, events|
        path = write(root, ".herb.yml", "framework: ruby\n")
        watcher.send(:handle, RawEvent.new("modified", path))

        write(root, ".herb.yml", "framework: actionview\n")
        watcher.reconfigure(Herb::Configuration.load(root))

        write(root, ".herb.yml", "framework: ruby\n")
        watcher.send(:handle, RawEvent.new("modified", path))

        changes = events.map { |event| [event.kind, event.previous, event.current] }

        assert_equal [[:config, nil, "framework: ruby\n"], [:config, "framework: actionview\n", "framework: ruby\n"]], changes
      end
    end

    test "templates changed after they were indexed are reported when watching starts" do
      with_watcher do |root, watcher, events|
        write(root, "changed.html.erb", "old")
        write(root, "same.html.erb", "same")
        removed = write(root, "removed.html.erb", "removed")
        watcher.index

        write(root, "changed.html.erb", "new")
        write(root, "added.html.erb", "added")
        File.delete(removed)

        Cruise.stub(:watch, READY) { 2.times { watcher.run } }

        changes = events.map { |event| [event.kind, event.relative_path, event.previous, event.current] }.sort

        assert_equal [
          [:added, "added.html.erb", nil, "added"],
          [:changed, "changed.html.erb", "old", "new"],
          [:removed, "removed.html.erb", "removed", nil]
        ], changes
      end
    end

    test "only the directory that was indexed is checked when watching starts" do
      with_watcher do |root, watcher, events|
        write(root, "app/index.html.erb", "app")
        write(root, "lib/index.html.erb", "lib")
        watcher.index(File.join(root, "app"))

        Cruise.stub(:watch, READY) { watcher.run }

        assert_equal [], summary(events)
      end
    end

    test "templates added and removed together with the configuration are reported when watching starts" do
      Dir.mktmpdir do |directory|
        root = File.realpath(directory)
        events = []
        write(root, ".herb.yml", "framework: ruby\n")
        write(root, "kept.html.erb", "kept")
        write(root, "covered.tpl", "covered")
        removed = write(root, "removed.html.erb", "removed")

        watcher = Herb::Dev::Watcher.new(config: Herb::Configuration.load(root), root: root) do |event|
          events << event
          watcher.reconfigure(Herb::Configuration.load(root)) if event.kind == :config
        end
        watcher.index

        write(root, "added.html.erb", "added")
        File.delete(removed)
        write(root, ".herb.yml", "files:\n  include:\n    - \"**/*.tpl\"\n")

        Cruise.stub(:watch, READY) { 2.times { watcher.run } }

        assert_equal [[:config, ".herb.yml"], [:removed, "removed.html.erb"], [:added, "added.html.erb"]], summary(events)
        assert_equal({ "added.html.erb" => "added", "covered.tpl" => "covered", "kept.html.erb" => "kept" }, watcher.sources.sort.to_h)
      end
    end

    test "a file event reports a template added or removed right before the configuration changed" do
      with_watcher do |root, watcher, events|
        removed = write(root, "removed.html.erb", "removed")
        watcher.index

        added = write(root, "added.html.erb", "added")
        File.delete(removed)
        watcher.reconfigure(Herb::Configuration.load(root))

        watcher.send(:handle, RawEvent.new("created", added))
        watcher.send(:handle, RawEvent.new("removed", removed))

        assert_equal [[:added, "added.html.erb"], [:removed, "removed.html.erb"]], summary(events)
      end
    end

    test "an indexed directory that links outside the project keeps its path in the project" do
      with_watcher(config: "files:\n  exclude:\n    - \"views/private/**/*\"\n") do |root, watcher, events|
        Dir.mktmpdir do |shared|
          write(shared, "card.html.erb", "card")
          write(shared, "private/secret.html.erb", "secret")
          File.symlink(shared, File.join(root, "views"))

          assert_equal 1, watcher.index(File.join(root, "views"))
          assert_equal({ "views/card.html.erb" => "card" }, watcher.sources)

          write(shared, "card.html.erb", "new")
          Cruise.stub(:watch, READY) { watcher.run }

          assert_equal [[:changed, "views/card.html.erb"]], summary(events)
        end
      end
    end

    test "a pattern that names a nested link is followed when only a subdirectory is indexed" do
      with_watcher(config: "files:\n  include:\n    - \"**/shared/**/*.html.erb\"\n") do |root, watcher, events|
        Dir.mktmpdir do |shared|
          write(shared, "card.html.erb", "card")
          write(root, "app/index.html.erb", "index")
          File.symlink(shared, File.join(root, "app/shared"))

          assert_equal 2, watcher.index(File.join(root, "app"))
          assert_equal({ "app/index.html.erb" => "index", "app/shared/card.html.erb" => "card" }, watcher.sources)

          write(shared, "card.html.erb", "new")
          Cruise.stub(:watch, READY) { watcher.run }

          assert_equal [[:changed, "app/shared/card.html.erb"]], summary(events)
        end
      end
    end

    test "a pattern that names a nested link is followed inside an indexed directory that links outside the project" do
      with_watcher(config: "files:\n  include:\n    - \"**/shared/**/*.html.erb\"\n") do |root, watcher, _events|
        Dir.mktmpdir do |outside|
          write(outside, "views/index.html.erb", "index")
          write(outside, "views/vendor/widget.html.erb", "widget")
          write(outside, "partials/card.html.erb", "card")
          File.symlink(File.join(outside, "partials"), File.join(outside, "views/shared"))
          File.symlink(File.join(outside, "views"), File.join(root, "views"))

          assert_equal 3, watcher.index(File.join(root, "views"))
          assert_equal(
            { "views/index.html.erb" => "index", "views/shared/card.html.erb" => "card", "views/vendor/widget.html.erb" => "widget" },
            watcher.sources.sort.to_h
          )
        end
      end
    end

    test "a template the project excludes stays quiet when only a subdirectory is indexed" do
      with_watcher(config: <<~YAML) do |root, watcher, events|
        files:
          exclude:
            - "app/private/**/*"
      YAML
        write(root, "app/index.html.erb", "index")
        write(root, "app/private/secret.html.erb", "old")

        assert_equal 1, watcher.index(File.join(root, "app"))

        write(root, "app/private/secret.html.erb", "new")

        Cruise.stub(:watch, READY) { watcher.run }

        assert_equal [], summary(events)
        assert_equal 1, watcher.reconfigure(Herb::Configuration.load(root))
      end
    end

    test "a pattern below the indexed subdirectory is resolved from the project root" do
      with_watcher(config: <<~YAML) do |root, watcher, _events|
        files:
          include:
            - "app/custom/**/*.tpl"
      YAML
        write(root, "app/custom/card.tpl", "card")

        assert_equal 1, watcher.index(File.join(root, "app"))
        assert_equal({ "app/custom/card.tpl" => "card" }, watcher.sources)
      end
    end

    test "a directory indexed through a symlink uses the paths that are watched" do
      with_watcher do |root, watcher, _events|
        write(root, "index.html.erb", "index")

        Dir.mktmpdir do |directory|
          link = File.join(directory, "link")
          File.symlink(root, link)

          assert_equal 1, watcher.index(link)
          assert_equal({ "index.html.erb" => "index" }, watcher.sources)
        end
      end
    end

    test "an asset rebuilt while only a subdirectory is indexed is reported when watching starts" do
      with_watcher do |root, watcher, events|
        write(root, "app/assets/builds/tailwind.css", ".a{}")
        watcher.index(File.join(root, "app"))
        write(root, "app/assets/builds/tailwind.css", ".b{}")

        Cruise.stub(:watch, READY) { watcher.run }

        assert_equal [[:stylesheet, "app/assets/builds/tailwind.css"]], summary(events)
      end
    end

    test "an asset rebuilt after it was indexed is reported when watching starts" do
      with_watcher do |root, watcher, events|
        write(root, "app/assets/builds/tailwind.css", ".a{}")
        write(root, "app/assets/builds/application.js", "console.log(1)")
        watcher.index

        write(root, "app/assets/builds/tailwind.css", ".b{}")

        Cruise.stub(:watch, READY) { 2.times { watcher.run } }

        assert_equal [[:stylesheet, "app/assets/builds/tailwind.css"]], summary(events)
      end
    end

    test "an asset indexed through a relative path stays quiet until its content moves" do
      with_watcher do |root, watcher, events|
        path = write(root, "app/assets/builds/tailwind.css", ".a{}")

        Dir.chdir(root) { watcher.index(".") }
        watcher.send(:handle, RawEvent.new("modified", path))

        assert_equal [], summary(events)
      end
    end

    test "indexing and another configuration read nothing from a named pipe" do
      with_watcher do |root, watcher, _events|
        path = write(root, "index.html.erb", "<p>Hi</p>")
        pipe = File.join(root, "pipe.html.erb")
        File.mkfifo(pipe)

        reading = Thread.new { [watcher.index, watcher.reconfigure(Herb::Configuration.load(root))] }

        assert reading.join(2)
        assert_equal [1, 1], reading.value
        assert_equal({ path => "<p>Hi</p>" }, watcher.file_states)
      ensure
        reading&.kill
        reading&.join(1)
      end
    end

    test "indexes the templates it finds and remembers their content" do
      with_watcher do |root, watcher, _events|
        path = write(root, "app/views/posts/index.html.erb", "<p>Hi</p>")

        assert_equal 1, watcher.index
        assert_equal "<p>Hi</p>", watcher.file_states[path]
      end
    end

    test "a first sighting is :added and carries no previous content" do
      with_watcher do |root, watcher, events|
        path = write(root, "index.html.erb", "<p>Hi</p>")

        watcher.send(:handle, RawEvent.new("created", path))

        assert_equal [:added], events.map(&:kind)
        assert_nil events.first.previous
        assert_equal "<p>Hi</p>", events.first.current
      end
    end

    test "a change carries the previous and the current content" do
      with_watcher do |root, watcher, events|
        path = write(root, "index.html.erb", "<p>Hi</p>")
        watcher.index

        write(root, "index.html.erb", "<p>Hello</p>")
        watcher.send(:handle, RawEvent.new("modified", path))

        assert_equal [:changed], events.map(&:kind)
        assert_equal "<p>Hi</p>", events.first.previous
        assert_equal "<p>Hello</p>", events.first.current
        assert_equal "index.html.erb", events.first.relative_path
      end
    end

    test "an event without a content change emits nothing" do
      with_watcher do |root, watcher, events|
        path = write(root, "index.html.erb", "<p>Hi</p>")
        watcher.index

        watcher.send(:handle, RawEvent.new("modified", path))

        assert_empty events
      end
    end

    test "a removal carries the content the file had" do
      with_watcher do |root, watcher, events|
        path = write(root, "index.html.erb", "<p>Hi</p>")
        watcher.index

        File.delete(path)
        watcher.send(:handle, RawEvent.new("removed", path))

        assert_equal [:removed], events.map(&:kind)
        assert_equal "<p>Hi</p>", events.first.previous
        assert_nil events.first.current
        refute watcher.file_states.key?(path)
      end
    end

    test "a template renamed away is a removal" do
      with_watcher do |root, watcher, events|
        path = write(root, "index.html.erb", "<p>Hi</p>")
        watcher.index

        File.rename(path, File.join(root, "index.html.erb.bak"))
        watcher.send(:handle, RawEvent.new("renamed", path))

        assert_equal [:removed], events.map(&:kind)
        assert_equal "<p>Hi</p>", events.first.previous
        refute watcher.file_states.key?(path)
      end
    end

    test "a template renamed into place is an addition" do
      with_watcher do |root, watcher, events|
        path = File.join(root, "index.html.erb")
        staged = write(root, "index.html.erb.tmp", "<p>Hi</p>")

        File.rename(staged, path)
        watcher.send(:handle, RawEvent.new("renamed", path))

        assert_equal [:added], events.map(&:kind)
        assert_equal "<p>Hi</p>", events.first.current
      end
    end

    test "a rename of a path it never saw emits nothing" do
      with_watcher do |root, watcher, events|
        watcher.send(:handle, RawEvent.new("renamed", File.join(root, "ghost.html.erb")))

        assert_empty events
      end
    end

    test "a removed directory reports the templates it held as removed" do
      with_watcher do |root, watcher, events|
        write(root, "lib/a.html.erb", "a")
        write(root, "lib/sub/b.html.erb", "b")
        watcher.index

        FileUtils.rm_rf(File.join(root, "lib"))
        watcher.send(:handle, RawEvent.new("modified", File.join(root, "lib")))

        assert_equal [[:removed, "lib/a.html.erb"], [:removed, "lib/sub/b.html.erb"]], summary(events).sort
        assert_empty watcher.file_states
      end
    end

    test "a directory moved into place reports its templates as added" do
      with_watcher do |root, watcher, events|
        watcher.index
        write(root, "moved/a.html.erb", "a")
        write(root, "moved/notes.txt", "not a template")

        watcher.send(:handle, RawEvent.new("renamed", File.join(root, "moved")))

        assert_equal [[:added, "moved/a.html.erb"]], summary(events)
      end
    end

    test "a directory moved into place reports templates in included hidden directories" do
      Dir.mktmpdir do |root|
        root = File.realpath(root)

        File.write(File.join(root, ".herb.yml"), <<~YAML)
          files:
            include:
              - "**/.templates/**/*.html.erb"
        YAML

        events = []
        watcher = Herb::Dev::Watcher.new(config: Herb::Configuration.load(root), root: root) { |event| events << event }
        watcher.index
        write(root, "moved/.templates/card.html.erb", "card")
        write(root, "moved/.cache/card.html.erb", "cache")

        watcher.send(:handle, RawEvent.new("renamed", File.join(root, "moved")))

        assert_equal [[:added, "moved/.templates/card.html.erb"]], summary(events)
      end
    end

    test "a removal it already reported stays silent" do
      with_watcher do |root, watcher, events|
        path = write(root, "index.html.erb", "<p>Hi</p>")
        watcher.index

        File.delete(path)
        watcher.send(:handle, RawEvent.new("removed", path))
        watcher.send(:handle, RawEvent.new("removed", path))

        assert_equal [:removed], events.map(&:kind)
      end
    end

    test "a directory event inside an excluded or hidden directory emits nothing" do
      with_watcher do |root, watcher, events|
        watcher.index
        write(root, "tmp/cache/a.html.erb", "a")
        write(root, ".git/objects/a.html.erb", "a")

        watcher.send(:handle, RawEvent.new("renamed", File.join(root, "tmp/cache")))
        watcher.send(:handle, RawEvent.new("renamed", File.join(root, ".git/objects")))

        assert_empty events
      end
    end

    test "an excluded path emits nothing" do
      with_watcher do |root, watcher, events|
        path = write(root, "node_modules/thing/index.html.erb", "<p>Hi</p>")

        watcher.send(:handle, RawEvent.new("created", path))

        assert_empty events
      end
    end

    test "a file outside the include patterns emits nothing" do
      with_watcher do |root, watcher, events|
        path = write(root, "app/models/post.rb", "class Post; end")

        watcher.send(:handle, RawEvent.new("created", path))

        assert_empty events
      end
    end

    def watcher_for(root, watch_paths)
      Herb::Dev::Watcher.new(config: Herb::Configuration.load(root), root: root, watch_paths: watch_paths) { |event| event }
    end

    test "watches the project root when no watch paths are given" do
      Dir.mktmpdir do |root|
        root = File.realpath(root)

        assert_equal [root], watcher_for(root, nil).watch_paths
      end
    end

    test "an event for a named pipe reads nothing" do
      with_watcher do |root, watcher, events|
        FileUtils.mkdir_p(File.join(root, "app/views"))
        pipe = File.join(root, "app/views/pipe.html.erb")
        File.mkfifo(pipe)

        handling = Thread.new { watcher.send(:handle, RawEvent.new("created", pipe)) }

        assert handling.join(2)
        assert_equal [], summary(events)
      ensure
        File.open(pipe, File::WRONLY | File::NONBLOCK, &:close) if handling&.alive?
        handling&.join(1)
      end
    end

    test "a removal for a file that exists again is ignored" do
      with_watcher do |root, watcher, events|
        path = write(root, "app/views/index.html.erb", "<p>Hi</p>")
        watcher.index
        write(root, "app/views/index.html.erb", "<p>Hello</p>")

        watcher.send(:handle, RawEvent.new("created", path))
        watcher.send(:handle, RawEvent.new("removed", path))

        assert_equal [[:changed, "app/views/index.html.erb"]], summary(events)
        assert_equal "<p>Hello</p>", watcher.file_states[path]
      end
    end

    test "a directory event for a link to the project reads nothing" do
      with_watcher do |root, watcher, events|
        write(root, "app/views/index.html.erb", "<p>Hi</p>")
        watcher.index
        File.symlink(root, File.join(root, "linked"))

        watcher.send(:handle, RawEvent.new("renamed", File.join(root, "linked")))

        assert_equal [], summary(events)
      end
    end

    test "a directory named like a template reports the templates moved with it" do
      with_watcher do |root, watcher, events|
        directory = File.join(root, "app/pages.html.erb")
        write(root, "app/pages.html.erb/card.html.erb", "card")

        watcher.send(:handle, RawEvent.new("renamed", directory))
        File.rename(directory, File.join(root, "pages.bak"))
        watcher.send(:handle, RawEvent.new("renamed", directory))

        assert_equal [[:added, "app/pages.html.erb/card.html.erb"], [:removed, "app/pages.html.erb/card.html.erb"]], summary(events)
        assert_empty watcher.file_states
      end
    end

    test "a swapped directory reports what changed inside it" do
      with_watcher do |root, watcher, events|
        write(root, "app/views/a.html.erb", "old")
        write(root, "app/views/b.html.erb", "same")
        watcher.index

        FileUtils.rm_rf(File.join(root, "app/views"))
        write(root, "app/views/a.html.erb", "new")
        write(root, "app/views/b.html.erb", "same")
        watcher.send(:handle, RawEvent.new("renamed", File.join(root, "app/views")))

        assert_equal [[:changed, "app/views/a.html.erb"]], summary(events)
        assert_equal "old", events.first.previous
      end
    end

    test "a directory moved into place leaves out excluded templates" do
      Dir.mktmpdir do |root|
        root = File.realpath(root)

        File.write(File.join(root, ".herb.yml"), <<~YAML)
          files:
            exclude:
              - "app/private/**/*"
        YAML

        events = []
        watcher = Herb::Dev::Watcher.new(config: Herb::Configuration.load(root), root: root) { |event| events << event }
        write(root, "app/private/secret.html.erb", "secret")
        write(root, "app/shared/card.html.erb", "card")

        watcher.send(:handle, RawEvent.new("renamed", File.join(root, "app")))

        assert_equal [[:added, "app/shared/card.html.erb"]], summary(events)
      end
    end

    test "a named pipe in the asset builds reads nothing" do
      with_watcher do |root, watcher, events|
        FileUtils.mkdir_p(File.join(root, "app/assets/builds"))
        pipe = File.join(root, "app/assets/builds/pipe.css")
        File.mkfifo(pipe)

        handling = Thread.new { watcher.send(:handle, RawEvent.new("created", pipe)) }

        assert handling.join(2)
        assert_equal [], summary(events)
      ensure
        File.open(pipe, File::WRONLY | File::NONBLOCK, &:close) if handling&.alive?
        handling&.join(1)
      end
    end

    test "an event outside the project emits nothing" do
      Dir.mktmpdir do |base|
        base = File.realpath(base)
        root = File.join(base, "project")
        FileUtils.mkdir_p(File.join(root, "app"))

        events = []
        watcher = Herb::Dev::Watcher.new(config: Herb::Configuration.load(root), root: root) { |event| events << event }
        outside = write(base, "elsewhere/card.html.erb", "<p>Hi</p>")

        watcher.send(:handle, RawEvent.new("created", outside))

        assert_equal [], summary(events)
        assert_empty watcher.file_states
      end
    end

    test "a template replaced by a directory is a removal" do
      with_watcher do |root, watcher, events|
        path = write(root, "app/views/card.html.erb", "<p>Hi</p>")
        watcher.index

        File.delete(path)
        FileUtils.mkdir_p(path)
        watcher.send(:handle, RawEvent.new("created", path))

        assert_equal [[:removed, "app/views/card.html.erb"]], summary(events)
        assert_empty watcher.file_states
      end
    end

    test "a directory moved into place reports templates matched by brace includes" do
      Dir.mktmpdir do |root|
        root = File.realpath(root)

        File.write(File.join(root, ".herb.yml"), <<~YAML)
          files:
            include:
              - "**/*.{text,json}.erb"
        YAML

        events = []
        watcher = Herb::Dev::Watcher.new(config: Herb::Configuration.load(root), root: root) { |event| events << event }
        watcher.index
        write(root, "moved/card.text.erb", "<p>card</p>")
        write(root, "moved/notes.txt", "not a template")

        watcher.send(:handle, RawEvent.new("renamed", File.join(root, "moved")))

        assert_equal [[:added, "moved/card.text.erb"]], summary(events)
      end
    end

    test "watches only the directories it is given" do
      Dir.mktmpdir do |root|
        root = File.realpath(root)
        views = File.join(root, "app/views")
        components = File.join(root, "app/components")

        FileUtils.mkdir_p(views)
        FileUtils.mkdir_p(components)

        assert_equal [components, views], watcher_for(root, [views, components]).watch_paths
      end
    end

    test "ignores directories outside the project root" do
      Dir.mktmpdir do |root|
        Dir.mktmpdir do |outside|
          root = File.realpath(root)
          views = File.join(root, "app/views")

          FileUtils.mkdir_p(views)

          assert_equal [views], watcher_for(root, [views, File.realpath(outside)]).watch_paths
        end
      end
    end

    test "ignores paths that are not existing directories" do
      Dir.mktmpdir do |root|
        root = File.realpath(root)
        views = File.join(root, "app/views")

        FileUtils.mkdir_p(views)
        write(root, "app/views/index.html.erb", "<p>Hi</p>")

        watch_paths = watcher_for(root, [views, File.join(root, "nope"), File.join(root, "app/views/index.html.erb")]).watch_paths

        assert_equal [views], watch_paths
      end
    end

    test "collapses a nested directory into the one that already covers it" do
      Dir.mktmpdir do |root|
        root = File.realpath(root)
        views = File.join(root, "app/views")
        admin = File.join(views, "admin")

        FileUtils.mkdir_p(admin)

        assert_equal [views], watcher_for(root, [views, admin]).watch_paths
      end
    end

    test "falls back to the project root when nothing usable is left" do
      Dir.mktmpdir do |root|
        root = File.realpath(root)

        assert_equal [root], watcher_for(root, [File.join(root, "nope")]).watch_paths
      end
    end

    test "collapses to the project root when the root itself is included" do
      Dir.mktmpdir do |root|
        root = File.realpath(root)
        views = File.join(root, "app/views")

        FileUtils.mkdir_p(views)

        assert_equal [root], watcher_for(root, [root, views]).watch_paths
      end
    end

    test "a rebuilt stylesheet is one :stylesheet event per changed digest" do
      with_watcher do |root, watcher, events|
        path = write(root, "app/assets/builds/tailwind.css", ".a{}")

        watcher.send(:handle, RawEvent.new("created", path))
        watcher.send(:handle, RawEvent.new("modified", path))

        write(root, "app/assets/builds/tailwind.css", ".a{} .b{}")
        watcher.send(:handle, RawEvent.new("modified", path))

        assert_equal [:stylesheet, :stylesheet], events.map(&:kind)
        assert_equal "app/assets/builds/tailwind.css", events.first.relative_path
        assert_nil events.first.current
      end
    end

    test "an indexed stylesheet stays quiet until its content moves" do
      with_watcher do |root, watcher, events|
        path = write(root, "app/assets/builds/tailwind.css", ".a{}")

        watcher.index

        watcher.send(:handle, RawEvent.new("modified", path))

        assert_empty events

        write(root, "app/assets/builds/tailwind.css", ".b{}")
        watcher.send(:handle, RawEvent.new("modified", path))

        assert_equal [:stylesheet], events.map(&:kind)
      end
    end

    test "a narrowed watcher keeps the CSS build outputs in its watch paths" do
      Dir.mktmpdir do |root|
        root = File.realpath(root)
        views = File.join(root, "app/views")
        builds = File.join(root, "app/assets/builds")

        FileUtils.mkdir_p(views)
        FileUtils.mkdir_p(builds)

        assert_equal [builds, views], watcher_for(root, [views]).watch_paths
      end
    end

    test "a rebuilt script is a :script event" do
      with_watcher do |root, watcher, events|
        path = write(root, "app/assets/builds/application.js", "console.log(1)")

        watcher.send(:handle, RawEvent.new("modified", path))

        assert_equal [:script], events.map(&:kind)
      end
    end

    test "a removed asset stays silent, and an identical rebuild after it stays quiet" do
      with_watcher do |root, watcher, events|
        path = write(root, "app/assets/builds/tailwind.css", ".a{}")

        watcher.send(:handle, RawEvent.new("modified", path))
        events.clear

        File.delete(path)
        watcher.send(:handle, RawEvent.new("removed", path))

        write(root, "app/assets/builds/tailwind.css", ".a{}")
        watcher.send(:handle, RawEvent.new("created", path))

        assert_empty events
      end
    end
  end
end
