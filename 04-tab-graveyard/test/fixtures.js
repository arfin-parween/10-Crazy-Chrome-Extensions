// Sample graves and tabs for the page tests and screenshots. Needs
// graveyard-state.js loaded first.
(function (global) {
  const H = 60 * 60 * 1000;
  const D = 24 * H;

  // [url, title, buried this long ago, idle this long before burial]
  const GRAVES = [
    ["https://www.youtube.com/watch?v=rust101", "Rust for absolute beginners: full course (3 hours)", 2 * H, 3 * D],
    ["https://stackoverflow.com/questions/927358/how-do-i-undo-the-most-recent-local-commits-in-git", "How do I undo the most recent local commits in Git?", 5 * H, 4 * D],
    ["https://github.com/sindresorhus/awesome", "Awesome lists about all kinds of interesting topics", 7 * H, 3 * D],
    ["https://www.amazon.in/cart", "Amazon.in Shopping Cart", 26 * H, 5 * D],
    ["https://medium.com/@someone/vs-code-extensions", "10 VS Code extensions you need (12 min read)", 30 * H, 3 * D],
    ["https://developer.mozilla.org/en-US/docs/Web/API/Intersection_Observer_API", "Intersection Observer API - Web APIs | MDN", 3 * D, 6 * D],
    ["https://en.wikipedia.org/wiki/List_of_lists_of_lists", "List of lists of lists - Wikipedia", 4 * D, 3 * D],
    ["https://www.google.com/search?q=how+to+close+tabs", "how to close tabs - Google Search", 9 * D, 3 * D],
    ["https://www.linkedin.com/feed/update/urn:li:activity:1", "Excited to announce that I've opened my 400th tab", 12 * D, 4 * D]
  ];

  function tgFixtureStones(now) {
    return GRAVES.map(([url, title, ago, idle], i) => {
      const buriedAt = now - ago;
      return TabGraveyard.stone({ id: 500 + i, url, title }, { [500 + i]: buriedAt - idle }, buriedAt, () => 0);
    });
  }

  // Tabs for the popup: one active, the rest at different stages of neglect.
  function tgFixtureTabs(now) {
    return {
      tabs: [
        { id: 1, url: "https://example.com/reading", title: "The page you're on", active: true },
        { id: 2, url: "https://news.ycombinator.com/", title: "Hacker News", pinned: true },
        { id: 3, url: "https://open.spotify.com/", title: "Lo-fi beats to forget tabs to", audible: true },
        { id: 4, url: "https://docs.python.org/3/library/asyncio.html", title: "asyncio: Asynchronous I/O" },
        { id: 5, url: "https://www.youtube.com/watch?v=abc", title: "Watch later: system design interview" },
        { id: 6, url: "https://blog.example.org/post", title: "A blog post from last week" },
        { id: 7, url: "chrome://settings/", title: "Settings" }
      ],
      lastSeen: {
        1: now,
        2: now - 30 * D,
        3: now - 30 * D,
        4: now - 2 * D, // 1 day left
        5: now - (3 * D + H), // overdue: next sweep
        6: now - 2 * H, // 2d 22h left
        7: now - 30 * D
      }
    };
  }

  global.tgFixtureStones = tgFixtureStones;
  global.tgFixtureTabs = tgFixtureTabs;
  if (typeof module !== "undefined") module.exports = { tgFixtureStones, tgFixtureTabs };
})(typeof globalThis !== "undefined" ? globalThis : this);
