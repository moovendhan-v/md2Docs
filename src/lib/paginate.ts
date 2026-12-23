//@ts-nocheck
/* Splits the measured document into A4 pages. Tables, lists and code blocks
   that don't fit are split so nothing is ever clipped off a page. */

/* heading id → 1-based page number */
export function headingPages(pages = []) {
  const map = {};
  pages.forEach((html, i) => {
    for (const m of html.matchAll(/<h[1-6] id="([^"]*)"/g)) map[m[1]] = i + 1;
  });
  return map;
}

/* The pieces a block may be broken into, and how to rebuild a chunk of them. */
function splitter(el) {
  if (el.tagName === "TABLE" && el.tBodies[0]?.rows.length > 1) {
    const rows = Array.from(el.tBodies[0].rows);
    const head = el.tHead?.outerHTML || "";
    return {
      parts: rows.map((r) => r.offsetHeight),
      overhead: el.tHead?.offsetHeight || 0,
      chunk: (from, to) => {
        const t = el.cloneNode(false);
        t.innerHTML = head + "<tbody>" + rows.slice(from, to).map((r) => r.outerHTML).join("") + "</tbody>";
        return t.outerHTML;
      },
    };
  }
  if ((el.tagName === "UL" || el.tagName === "OL") && el.children.length > 1) {
    const items = Array.from(el.children);
    return {
      parts: items.map((li, i) => (items[i + 1] ? items[i + 1].offsetTop - li.offsetTop : li.offsetHeight)),
      overhead: 0,
      chunk: (from, to) => {
        const list = el.cloneNode(false);
        list.innerHTML = items.slice(from, to).map((c) => c.outerHTML).join("");
        return list.outerHTML;
      },
    };
  }
  if (el.tagName === "PRE" && el.children.length > 1) {
    const lines = Array.from(el.children);
    const style = getComputedStyle(el);
    return {
      parts: lines.map((l) => l.offsetHeight),
      overhead: parseFloat(style.paddingTop) + parseFloat(style.paddingBottom) + 2,
      chunk: (from, to) => {
        const pre = el.cloneNode(false);
        pre.innerHTML = lines.slice(from, to).map((l) => l.outerHTML).join("");
        return pre.outerHTML;
      },
    };
  }
  return null;
}

export function paginate(container, pageHeight) {
  const blocks = Array.from(container.children);
  const pages = [];
  let current = [];
  let pageTop = 0;       // document offset where the current page starts
  let used = 0;          // height used by the current page

  const close = () => {
    if (current.length) pages.push(current.join(""));
    current = [];
    used = 0;
  };

  blocks.forEach((el, index) => {
    if (el.classList.contains("page-break")) { close(); return; }

    const style = getComputedStyle(el);
    const marginTop = parseFloat(style.marginTop) || 0;
    const top = el.offsetTop;
    const height = el.offsetHeight;
    if (!current.length) pageTop = top - marginTop;
    let bottom = top + height - pageTop;

    // keep a heading with the start of whatever follows it
    if (/^H[1-6]$/.test(el.tagName) && current.length) {
      const next = blocks[index + 1];
      const needed = next ? Math.min(next.offsetHeight + 12, 90) : 0;
      if (bottom + needed > pageHeight) { close(); pageTop = top - marginTop; bottom = height + marginTop; }
    }

    if (bottom <= pageHeight) {
      current.push(el.outerHTML);
      used = bottom;
      return;
    }

    const split = splitter(el);
    if (!split) {
      close();
      current.push(el.outerHTML);
      used = height + marginTop;
      pageTop = top - marginTop;
      return;
    }

    const { parts, overhead, chunk } = split;
    let from = 0;
    let room = pageHeight - (current.length ? top - pageTop : marginTop) - overhead;
    while (from < parts.length) {
      let to = from;
      let size = 0;
      while (to < parts.length && size + parts[to] <= room) size += parts[to++];
      if (to - from < Math.min(2, parts.length - from) && current.length) {
        close();                              // too little room: start on a fresh page
        room = pageHeight - overhead;
        continue;
      }
      if (to === from) { to = from + 1; size = parts[from]; }
      // don't leave a single line of code on its own page
      if (el.tagName === "PRE" && parts.length - to === 1 && to - from > 2) size -= parts[--to];
      current.push(chunk(from, to));
      from = to;
      if (from < parts.length) {
        close();
        room = pageHeight - overhead;
      } else {
        used = (pageHeight - room - overhead) + size + overhead;
        pageTop = top + height - used;
      }
    }
  });
  close();
  return pages;
}
