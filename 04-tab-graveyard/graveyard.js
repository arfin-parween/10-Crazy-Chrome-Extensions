// The graveyard page: one tombstone per buried tab. Reads the graveyard
// from storage and asks the background to revive or forget a grave.
(() => {
  const ANIM_MS = matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 450;
  const $ = (id) => document.getElementById(id);
  const yard = $("yard");
  let graveyard = [];
  let query = "";

  // Page titles are written by websites, so they only ever go in as text.
  function h(tag, props = {}, ...children) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (k === "class") el.className = v;
      else if (k === "text") el.textContent = v;
      else el.setAttribute(k, v);
    }
    el.append(...children);
    return el;
  }

  let toastTimer = 0;
  function toast(text) {
    const t = $("toast");
    t.textContent = text;
    t.classList.add("on");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove("on"), 3000);
  }

  function favicon(url) {
    const src = chrome.runtime.getURL(`/_favicon/?pageUrl=${encodeURIComponent(url)}&size=32`);
    const img = h("img", { class: "fav", alt: "", width: "22", height: "22", src });
    img.addEventListener("error", () => img.replaceWith(h("span", { class: "fav fallback", text: "🪦" })), { once: true });
    return img;
  }

  function stoneEl(s, now) {
    const revive = h("button", { type: "button", class: "revive", text: "🧟 Revive" });
    const forget = h("button", { type: "button", class: "forget", text: "Forget" });
    const el = h("article", { class: "stone", "data-id": s.id, title: s.url },
      h("span", { class: "rip", text: "R.I.P." }),
      favicon(s.url),
      h("p", { class: "title", text: s.title }),
      h("p", { class: "host", text: s.host }),
      h("p", { class: "epitaph", text: s.epitaph }),
      h("p", { class: "dates", text: `Last seen ${TabGraveyard.ago(now - s.lastSeen)} · buried ${TabGraveyard.ago(now - s.buriedAt)}` }),
      h("div", { class: "actions" }, revive, forget)
    );
    revive.addEventListener("click", () => leave(el, "rising", { type: "tg-revive", id: s.id }, s));
    forget.addEventListener("click", () => leave(el, "fading", { type: "tg-forget", id: s.id }, s));
    return el;
  }

  // Animate the stone away, then tell the background. The storage change
  // that follows re-renders the yard.
  function leave(el, how, msg, s) {
    el.querySelectorAll("button").forEach((b) => (b.disabled = true));
    el.classList.add(how);
    setTimeout(async () => {
      const res = await chrome.runtime.sendMessage(msg);
      if (msg.type !== "tg-revive") return;
      if (res) {
        toast(`🧟 "${s.title}" is back, in a new tab.`);
      } else {
        el.classList.remove(how);
        el.querySelectorAll("button").forEach((b) => (b.disabled = false));
        toast("Couldn't reopen that page.");
      }
    }, ANIM_MS);
  }

  function render() {
    const now = Date.now();
    const n = graveyard.length;
    $("count").textContent = n ? `${n} tab${n === 1 ? "" : "s"} laid to rest` : "Nobody here yet";
    document.title = n ? `Tab Graveyard (${n})` : "Tab Graveyard";
    $("forget-all").hidden = !n;
    $("search").hidden = !n;

    if (!n) {
      yard.replaceChildren(h("div", { class: "empty" },
        h("p", { class: "big", text: "No graves yet." }),
        h("p", { text: "Your tabs are alive and well. For now." }),
        h("p", { text: "Tabs you don't look at for a while get buried here, and you can revive them any time." })
      ));
      return;
    }

    const list = TabGraveyard.search(graveyard, query);
    if (!list.length) {
      yard.replaceChildren(h("div", { class: "empty" }, h("p", { text: `No graves match "${query}".` })));
      return;
    }

    const groups = new Map();
    for (const s of list) {
      const g = TabGraveyard.group(s, now);
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g).push(stoneEl(s, now));
    }
    const out = [];
    for (const [name, stones] of groups) {
      out.push(h("h2", { text: name }), h("section", { class: "row", "aria-label": name }, ...stones));
    }
    yard.replaceChildren(...out);
  }

  $("search").addEventListener("input", (e) => {
    query = e.target.value;
    render();
  });

  // Two clicks, so one slip doesn't wipe the graveyard.
  let armedUntil = 0;
  $("forget-all").addEventListener("click", (e) => {
    const btn = e.currentTarget;
    if (Date.now() < armedUntil) {
      armedUntil = 0;
      btn.classList.remove("armed");
      btn.textContent = "🕯️ Forget all";
      chrome.runtime.sendMessage({ type: "tg-forget-all" });
      return;
    }
    armedUntil = Date.now() + 4000;
    btn.classList.add("armed");
    btn.textContent = "Sure? Click again";
    setTimeout(() => {
      if (Date.now() >= armedUntil) {
        btn.classList.remove("armed");
        btn.textContent = "🕯️ Forget all";
      }
    }, 4100);
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.graveyard) {
      graveyard = changes.graveyard.newValue || [];
      render();
    }
  });

  chrome.storage.local.get("graveyard").then(({ graveyard: g }) => {
    graveyard = g || [];
    render();
  });
})();
