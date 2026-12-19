# typed: false

module Cruise
  def self.watch(path, only: nil, &block); end

  class Watcher
    def initialize(*paths, glob: nil, debounce: nil, only: nil); end
    def io; end
    def poll; end
    def poll_error; end
    def close; end
  end
end
