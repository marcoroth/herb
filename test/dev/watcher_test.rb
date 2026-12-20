# frozen_string_literal: true

require "tmpdir"

require_relative "../test_helper"
require_relative "../../lib/herb/dev/watcher"

module Dev
  class WatcherTest < Minitest::Spec
    RawEvent = Struct.new(:kind, :path)

    FakeSource = Struct.new(:io, :events, :closed) do
      def poll = events.shift
      def poll_error = nil
      def close = self.closed = true
    end

    def with_watcher
      Dir.mktmpdir do |root|
        root = File.realpath(root)
        events = []
        config = Herb::Configuration.load(root)
        watcher = Herb::Dev::Watcher.new(config: config, root: root) { |event| events << event }

        yield root, watcher, events
      end
    end

    def summary(events)
      events.map { |event| [event.kind, event.relative_path] }
    end

    def relayout(watcher)
      watcher.send(:reconcile_layout, watcher.send(:relayout))
    end

    def write(root, relative_path, content)
      path = File.join(root, relative_path)

      FileUtils.mkdir_p(File.dirname(path))
      File.write(path, content)

      path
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

    test "closing the listener waits for the event it is delivering" do
      with_watcher do |root, watcher, events|
        path = write(root, "index.html.erb", "<p>Hi</p>")
        reader, writer = IO.pipe
        delivering = Queue.new
        source = FakeSource.new(reader, [RawEvent.new("created", path)])

        watcher.instance_variable_set(:@on_event, lambda { |event|
          delivering << true
          sleep(0.2)
          events << event
        })

        listener = Thread.new { watcher.send(:consume, source) }
        watcher.instance_variable_set(:@listener, listener)
        writer.write("x")
        delivering.pop

        watcher.send(:close_listener)

        assert_equal [[:added, "index.html.erb"]], summary(events)
        assert source.closed
      ensure
        writer&.close
      end
    end

    test "a directory event inside an excluded or hidden directory emits nothing" do
      with_watcher do |root, watcher, events|
        watcher.index
        write(root, "tmp/cache/a.html.erb", "a")
        write(root, ".git/objects/a.html.erb", "a")

        watcher.send(:handle, RawEvent.new("created", File.join(root, "tmp/cache")))
        watcher.send(:handle, RawEvent.new("created", File.join(root, ".git/objects")))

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

    test "watches the top-level directories that are neither excluded nor hidden by default" do
      Dir.mktmpdir do |root|
        root = File.realpath(root)

        ["app/views", "lib", "tmp/cache", "log", "node_modules/pkg", ".git/worktrees", "config"].each do |directory|
          FileUtils.mkdir_p(File.join(root, directory))
        end

        write(root, "Gemfile", "")

        expected = ["app", "config", "lib"].map { |directory| File.join(root, directory) }

        assert_equal expected, watcher_for(root, nil).watch_paths
      end
    end

    test "keeps watching an excluded directory that an include pattern reaches into" do
      Dir.mktmpdir do |root|
        root = File.realpath(root)

        FileUtils.mkdir_p(File.join(root, "app"))
        FileUtils.mkdir_p(File.join(root, "vendor/templates"))
        FileUtils.mkdir_p(File.join(root, ".templates"))
        File.write(File.join(root, ".herb.yml"), <<~YAML)
          files:
            include:
              - "vendor/templates/**/*.html.erb"
              - ".templates/**/*.html.erb"
        YAML

        expected = [".templates", "app", "vendor"].map { |directory| File.join(root, directory) }

        assert_equal expected, watcher_for(root, nil).watch_paths
      end
    end

    test "keeps watching a hidden directory that an include pattern matches at any depth" do
      Dir.mktmpdir do |root|
        root = File.realpath(root)

        FileUtils.mkdir_p(File.join(root, "app"))
        FileUtils.mkdir_p(File.join(root, ".templates"))
        FileUtils.mkdir_p(File.join(root, ".git"))
        File.write(File.join(root, ".herb.yml"), <<~YAML)
          files:
            include:
              - "**/.templates/**/*.html.erb"
        YAML

        expected = [".templates", "app"].map { |directory| File.join(root, directory) }

        assert_equal expected, watcher_for(root, nil).watch_paths
      end
    end

    test "keeps watching a hidden directory that a brace include names" do
      Dir.mktmpdir do |root|
        root = File.realpath(root)

        FileUtils.mkdir_p(File.join(root, "app"))
        FileUtils.mkdir_p(File.join(root, ".templates"))
        FileUtils.mkdir_p(File.join(root, ".git"))
        File.write(File.join(root, ".herb.yml"), <<~YAML)
          files:
            include:
              - ".{templates,shared}/**/*.html.erb"
        YAML

        expected = [".templates", "app"].map { |directory| File.join(root, directory) }

        assert_equal expected, watcher_for(root, nil).watch_paths
      end
    end

    test "watches the project root by default when it holds a template itself" do
      Dir.mktmpdir do |root|
        root = File.realpath(root)

        FileUtils.mkdir_p(File.join(root, "app"))
        FileUtils.mkdir_p(File.join(root, "tmp"))
        write(root, "index.html", "<p>Hi</p>")

        assert_equal [root], watcher_for(root, nil).watch_paths
      end
    end

    test "watches the project root by default when every directory is excluded" do
      Dir.mktmpdir do |root|
        root = File.realpath(root)

        FileUtils.mkdir_p(File.join(root, "tmp"))

        assert_equal [root], watcher_for(root, nil).watch_paths
      end
    end

    test "reports a change in a symlinked directory under the path inside the project" do
      Dir.mktmpdir do |base|
        base = File.realpath(base)
        root = File.join(base, "project")
        shared = File.join(base, "shared_views")

        FileUtils.mkdir_p([File.join(root, "app"), shared])
        File.symlink(shared, File.join(root, "linked"))

        events = []
        watcher = Herb::Dev::Watcher.new(config: Herb::Configuration.load(root), root: root) { |event| events << event }
        target = write(base, "shared_views/card.html.erb", "<p>Hi</p>")

        watcher.send(:handle, RawEvent.new("created", target))

        assert_equal [File.join(root, "app"), File.join(root, "linked")], watcher.watch_paths
        reported = events.map { |event| [event.kind, event.path, event.relative_path] }

        assert_equal [[:added, File.join(root, "linked/card.html.erb"), "linked/card.html.erb"]], reported
      end
    end

    test "leaves paths alone when a symlinked directory points inside the project" do
      Dir.mktmpdir do |root|
        root = File.realpath(root)

        FileUtils.mkdir_p(File.join(root, "app/views"))
        File.symlink(File.join(root, "app/views"), File.join(root, "views"))

        events = []
        watcher = Herb::Dev::Watcher.new(config: Herb::Configuration.load(root), root: root) { |event| events << event }
        path = write(root, "app/views/index.html.erb", "<p>Hi</p>")

        watcher.send(:handle, RawEvent.new("created", path))

        assert_equal ["app/views/index.html.erb"], events.map(&:relative_path)
      end
    end

    test "follows a top-level directory created after it started" do
      with_watcher do |root, watcher, events|
        FileUtils.mkdir_p(File.join(root, "app"))
        relayout(watcher)
        watcher.index

        write(root, "components/card.html.erb", "<p>card</p>")

        assert watcher.send(:layout_changed?)

        relayout(watcher)

        assert_equal [File.join(root, "app"), File.join(root, "components")], watcher.watch_paths
        assert_equal [[:added, "components/card.html.erb"]], summary(events)
        refute watcher.send(:layout_changed?)
      end
    end

    test "falls back to the project root when a template appears there after it started" do
      with_watcher do |root, watcher, events|
        FileUtils.mkdir_p(File.join(root, "app"))
        relayout(watcher)
        watcher.index

        write(root, "index.html", "<p>root</p>")
        relayout(watcher)

        assert_equal [root], watcher.watch_paths
        assert_equal [[:added, "index.html"]], summary(events)
      end
    end

    test "drops a top-level directory deleted after it started" do
      with_watcher do |root, watcher, events|
        write(root, "app/views/index.html.erb", "<p>app</p>")
        write(root, "lib/card.html.erb", "<p>card</p>")
        relayout(watcher)
        watcher.index
        events.clear

        FileUtils.rm_rf(File.join(root, "lib"))

        assert watcher.send(:layout_changed?)

        relayout(watcher)

        assert_equal [File.join(root, "app")], watcher.watch_paths
        assert_equal [[:removed, "lib/card.html.erb"]], summary(events)
      end
    end

    test "reports a change in an unchanged directory when it relayouts" do
      with_watcher do |root, watcher, events|
        path = write(root, "app/views/index.html.erb", "<p>before</p>")
        relayout(watcher)
        watcher.index
        events.clear

        File.write(path, "<p>after</p>")
        write(root, "components/card.html.erb", "<p>card</p>")
        relayout(watcher)

        assert_equal [[:added, "components/card.html.erb"], [:changed, "app/views/index.html.erb"]], summary(events).sort_by(&:last).reverse
      end
    end

    test "skips a named pipe in the project root when it relayouts" do
      with_watcher do |root, watcher, events|
        write(root, "index.html.erb", "<p>Hi</p>")
        pipe = File.join(root, "pipe.html.erb")
        File.mkfifo(pipe)

        relaying = Thread.new { relayout(watcher) }

        assert relaying.join(2)
        assert_equal [[:added, "index.html.erb"]], summary(events)
      ensure
        File.open(pipe, File::WRONLY | File::NONBLOCK, &:close) if relaying&.alive?
        relaying&.join(1)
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

    test "skips a named pipe in the asset builds when it relayouts" do
      with_watcher do |root, watcher, events|
        write(root, "app/assets/builds/application.css", "body {}")
        pipe = File.join(root, "app/assets/builds/pipe.css")
        File.mkfifo(pipe)

        relaying = Thread.new { relayout(watcher) }

        assert relaying.join(2)
        assert_equal [[:stylesheet, "app/assets/builds/application.css"]], summary(events)
      ensure
        File.open(pipe, File::WRONLY | File::NONBLOCK, &:close) if relaying&.alive?
        relaying&.join(1)
      end
    end

    test "reports the new content when a watched symlink points somewhere else" do
      Dir.mktmpdir do |base|
        base = File.realpath(base)
        root = File.join(base, "project")
        before = File.join(base, "before")
        after = File.join(base, "after")

        write(before, "card.html.erb", "<p>before</p>")
        write(after, "card.html.erb", "<p>after</p>")
        FileUtils.mkdir_p(root)
        File.symlink(before, File.join(root, "linked"))
        File.write(File.join(root, ".herb.yml"), <<~YAML)
          files:
            include:
              - "linked/**/*.html.erb"
        YAML

        events = []
        watcher = Herb::Dev::Watcher.new(config: Herb::Configuration.load(root), root: root) { |event| events << event }
        watcher.index

        File.unlink(File.join(root, "linked"))
        File.symlink(after, File.join(root, "linked"))
        relayout(watcher)

        assert_equal [[:changed, "linked/card.html.erb"]], summary(events)
        assert_equal "<p>after</p>", events.first.current
      end
    end

    test "stop leaves no listener running" do
      with_watcher do |root, watcher, _events|
        FileUtils.mkdir_p(File.join(root, "app"))
        listeners = -> { Thread.list.select { |thread| thread.name == "herb-dev-listener" && thread.alive? } }
        watcher.spawn
        deadline = Process.clock_gettime(Process::CLOCK_MONOTONIC) + 5
        sleep(0.01) while listeners.call.empty? && Process.clock_gettime(Process::CLOCK_MONOTONIC) < deadline

        refute_empty listeners.call

        watcher.stop

        assert_empty listeners.call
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

    test "stop gives up on a listener stuck delivering an event" do
      with_watcher do |_root, watcher, _events|
        ready = Queue.new
        stuck = Thread.new do
          Thread.handle_interrupt(Object => :never) do
            ready << true
            sleep
          end
        end
        ready.pop

        started = Process.clock_gettime(Process::CLOCK_MONOTONIC)
        watcher.send(:close, stuck)
        elapsed = Process.clock_gettime(Process::CLOCK_MONOTONIC) - started

        assert_operator elapsed, :<, Herb::Dev::Watcher::CLOSE_TIMEOUT + 1
      ensure
        stuck&.wakeup
        stuck&.join(1)
      end
    end

    test "a directory event for a link to the project reads nothing" do
      with_watcher do |root, watcher, events|
        write(root, "app/views/index.html.erb", "<p>Hi</p>")
        watcher.index
        File.symlink(root, File.join(root, "linked"))

        watcher.send(:handle, RawEvent.new("created", File.join(root, "linked")))

        assert_equal [], summary(events)
      end
    end

    test "an event outside the project that no watched link maps emits nothing" do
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

    test "an excluded alias does not hide the directory it points at" do
      Dir.mktmpdir do |root|
        root = File.realpath(root)

        File.write(File.join(root, ".herb.yml"), <<~YAML)
          files:
            exclude:
              - "moved/alias/**/*"
        YAML

        events = []
        watcher = Herb::Dev::Watcher.new(config: Herb::Configuration.load(root), root: root) { |event| events << event }
        watcher.index
        FileUtils.mkdir_p(File.join(root, "moved"))
        File.symlink(File.join(root, "moved/shared"), File.join(root, "moved/alias"))
        write(root, "moved/shared/card.html.erb", "<p>card</p>")

        watcher.send(:handle, RawEvent.new("renamed", File.join(root, "moved")))

        assert_equal [[:added, "moved/shared/card.html.erb"]], summary(events)
      end
    end

    test "skips excluded directories when it walks a directory" do
      Dir.mktmpdir do |root|
        root = File.realpath(root)

        File.write(File.join(root, ".herb.yml"), <<~YAML)
          files:
            exclude:
              - "moved/vendor/**/*"
        YAML

        watcher = Herb::Dev::Watcher.new(config: Herb::Configuration.load(root), root: root) { |event| event }
        write(root, "moved/card.html.erb", "<p>card</p>")
        write(root, "moved/vendor/pkg/index.html.erb", "<p>pkg</p>")

        assert_equal [File.join(root, "moved/card.html.erb")], watcher.send(:files_under, File.join(root, "moved"), [])
      end
    end

    test "keeps excluded templates out when it relayouts" do
      Dir.mktmpdir do |root|
        root = File.realpath(root)

        File.write(File.join(root, ".herb.yml"), <<~YAML)
          files:
            exclude:
              - "app/private/**/*"
        YAML

        events = []
        watcher = Herb::Dev::Watcher.new(config: Herb::Configuration.load(root), root: root) { |event| events << event }
        write(root, "app/views/index.html.erb", "<p>Hi</p>")
        write(root, "app/private/secret.html.erb", "<p>secret</p>")
        relayout(watcher)
        watcher.index
        events.clear

        write(root, "components/card.html.erb", "<p>card</p>")
        relayout(watcher)

        assert_equal [[:added, "components/card.html.erb"]], summary(events)
        refute watcher.file_states.key?(File.join(root, "app/private/secret.html.erb"))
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

    test "follows nested symlinked directories when it relayouts" do
      Dir.mktmpdir do |root|
        Dir.mktmpdir do |outside|
          root = File.realpath(root)
          outside = File.realpath(outside)

          events = []
          watcher = Herb::Dev::Watcher.new(config: Herb::Configuration.load(root), root: root) { |event| events << event }
          write(root, "app/views/index.html.erb", "<p>Hi</p>")
          relayout(watcher)
          watcher.index
          events.clear

          write(outside, "card.html.erb", "<p>card</p>")
          FileUtils.mkdir_p(File.join(root, "components"))
          File.symlink(outside, File.join(root, "components/shared"))
          File.symlink(root, File.join(root, "components/up"))
          relayout(watcher)

          assert_equal [[:added, "components/shared/card.html.erb"]], summary(events)
        end
      end
    end

    test "replays asset builds it missed while it relayouts" do
      Dir.mktmpdir do |root|
        root = File.realpath(root)

        events = []
        watcher = Herb::Dev::Watcher.new(config: Herb::Configuration.load(root), root: root) { |event| events << event }
        write(root, "app/views/index.html.erb", "<p>Hi</p>")
        write(root, "app/assets/builds/tailwind.css", ".a{}")
        write(root, "app/assets/builds/application.js", "console.log(1)")
        relayout(watcher)
        watcher.index
        events.clear

        write(root, "app/assets/builds/tailwind.css", ".a{} .b{}")
        write(root, "components/card.html.erb", "<p>card</p>")
        relayout(watcher)

        assert_equal [:added, :stylesheet], events.map(&:kind)
        assert_equal "app/assets/builds/tailwind.css", events.last.relative_path
      end
    end

    test "never relayouts the directories it is given" do
      Dir.mktmpdir do |root|
        root = File.realpath(root)
        views = File.join(root, "app/views")

        FileUtils.mkdir_p(views)
        watcher = watcher_for(root, [views])
        FileUtils.mkdir_p(File.join(root, "components"))

        refute watcher.send(:layout_changed?)
      end
    end

    test "skips a symlinked directory that points at the project or above it" do
      Dir.mktmpdir do |base|
        base = File.realpath(base)
        root = File.join(base, "project")

        FileUtils.mkdir_p(File.join(root, "app"))
        File.symlink(base, File.join(root, "parent"))
        File.symlink(root, File.join(root, "itself"))

        events = []
        watcher = Herb::Dev::Watcher.new(config: Herb::Configuration.load(root), root: root) { |event| events << event }
        path = write(root, "app/index.html.erb", "<p>Hi</p>")

        watcher.send(:handle, RawEvent.new("created", path))

        assert_equal [File.join(root, "app")], watcher.watch_paths
        assert_equal ["app/index.html.erb"], events.map(&:relative_path)
      end
    end

    test "keeps paths inside the project when a symlinked directory points above it" do
      Dir.mktmpdir do |base|
        base = File.realpath(base)
        root = File.join(base, "project")

        FileUtils.mkdir_p(File.join(root, "app"))
        File.symlink(base, File.join(root, "parent"))

        events = []
        watcher = Herb::Dev::Watcher.new(config: Herb::Configuration.load(root), root: root, watch_paths: [File.join(root, "parent"), File.join(root, "app")]) { |event| events << event }
        path = write(root, "app/index.html.erb", "<p>Hi</p>")

        watcher.send(:handle, RawEvent.new("created", path))

        assert_equal ["app/index.html.erb"], events.map(&:relative_path)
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
