// Runs inside the page when you ask for a podcast (chrome.scripting), and
// returns the article: its title, site, address and readable text. Selected
// text wins if there's enough of it. The last expression is the result.
(() => {
  const meta = (name) => {
    const el = document.querySelector(`meta[property="${name}"], meta[name="${name}"]`);
    return el && el.content ? el.content.trim() : "";
  };
  const h1 = document.querySelector("h1");
  const base = {
    title: meta("og:title") || (h1 && h1.textContent.trim()) || document.title,
    site: meta("og:site_name") || location.hostname.replace(/^www\./, ""),
    url: location.href
  };

  const selected = String(window.getSelection ? window.getSelection() : "").trim();
  if ((selected.match(/\S+/g) || []).length >= 80) return { ...base, text: selected, from: "selection" };

  // Page furniture that isn't the article.
  const SKIP =
    "nav, aside, footer, form, script, style, noscript, template, button, select, svg, iframe, figure, " +
    "[role=navigation], [role=complementary], [role=contentinfo], [aria-hidden=true], [hidden], " +
    ".comments, #comments, .comment, .share, .social, .related, .newsletter, .subscribe, .advert, .ad, .ads, .sponsored, .cookie, .sidebar";
  const BLOCKS = "p, h2, h3, h4, li, blockquote, pre";
  const shown = (el) => (el.checkVisibility ? el.checkVisibility() : true);
  // How much article-like text an element holds: its visible paragraphs,
  // minus the words that are links (menus, "most read", teasers).
  const paragraphText = (el) => {
    let n = 0;
    for (const p of el.querySelectorAll("p")) {
      if (p.closest(SKIP) || !shown(p)) continue;
      let links = 0;
      for (const a of p.querySelectorAll("a")) links += a.textContent.trim().length;
      const own = p.textContent.trim().length - links;
      if (own >= 40) n += own;
    }
    return n;
  };

  // The likely containers, plus every element that holds paragraphs.
  const candidates = new Set(
    document.querySelectorAll("article, main, [role=main], [itemprop=articleBody], .post-content, .entry-content, .article-body, .post-body, .story-body")
  );
  for (const p of document.querySelectorAll("p")) if (p.parentElement) candidates.add(p.parentElement);
  candidates.add(document.body);
  const scored = [...candidates].filter((el) => !el.closest(SKIP)).map((el) => ({ el, n: paragraphText(el) }));
  const best = Math.max(0, ...scored.map((s) => s.n));
  // The smallest container that still holds nearly all of the best text:
  // the article itself, not the whole page around it.
  const pick = scored
    .filter((s) => s.n >= best * 0.85)
    .sort((x, y) => x.el.querySelectorAll("*").length - y.el.querySelectorAll("*").length)[0];
  const root = pick ? pick.el : document.body;

  const parts = [];
  for (const el of root.querySelectorAll(BLOCKS)) {
    if (el.closest(SKIP) || !shown(el)) continue;
    const outer = el.parentElement && el.parentElement.closest(BLOCKS);
    if (outer && root.contains(outer)) continue; // a <p> inside an <li>: the <li> has it
    const text = el.textContent.replace(/\s+/g, " ").trim();
    if (text) parts.push(text);
  }
  return { ...base, text: parts.join("\n\n"), from: "page" };
})();
