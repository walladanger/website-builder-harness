/*
 * CDC visual-editing bridge. Injected by the preview server into every page it
 * serves; does nothing unless the page is inside the CDC preview iframe.
 * Talks to the app with postMessage: the app sets a mode, the bridge reports
 * what the user selected and any live resize / reorder they made.
 */
(function () {
  if (window.parent === window || window.__cdcBridge) return;
  window.__cdcBridge = true;

  var MODE = "browse";
  var selected = null;
  var dragging = null;
  var Z = 2147483000;

  function post(msg) { msg.source = "cdc-bridge"; window.parent.postMessage(msg, "*"); }

  function box(color, dashed) {
    var d = document.createElement("div");
    d.setAttribute("data-cdc", "1");
    d.style.cssText = "position:fixed;pointer-events:none;z-index:" + Z + ";border:2px " + (dashed ? "dashed " : "solid ") + color +
      ";border-radius:3px;display:none;box-sizing:border-box;transition:all .06s";
    document.documentElement.appendChild(d);
    return d;
  }
  var hoverBox = box("rgba(217,119,87,.9)", true);
  var selBox = box("#D97757", false);
  var label = document.createElement("div");
  label.setAttribute("data-cdc", "1");
  label.style.cssText = "position:fixed;z-index:" + (Z + 1) + ";pointer-events:none;display:none;background:#D97757;color:#fff;font:600 11px/1.4 ui-monospace,Menlo,monospace;padding:1px 6px;border-radius:4px;white-space:nowrap";
  document.documentElement.appendChild(label);
  var dropLine = box("#4FA36B", false);
  dropLine.style.borderWidth = "2px 0 0 0";

  var handles = {};
  ["e", "s", "se"].forEach(function (k) {
    var h = document.createElement("div");
    h.setAttribute("data-cdc", "1");
    h.style.cssText = "position:fixed;z-index:" + (Z + 2) + ";width:10px;height:10px;background:#fff;border:2px solid #D97757;border-radius:2px;display:none;box-sizing:border-box;cursor:" +
      (k === "e" ? "ew-resize" : k === "s" ? "ns-resize" : "nwse-resize");
    h.addEventListener("mousedown", function (ev) { startResize(ev, k); });
    document.documentElement.appendChild(h);
    handles[k] = h;
  });

  function isOurs(el) { return el && el.closest && el.closest("[data-cdc]"); }

  function selectorFor(el) {
    if (!el || el.nodeType !== 1) return "";
    if (el.id && /^[A-Za-z][\w-]*$/.test(el.id)) return "#" + el.id;
    var parts = [];
    while (el && el.nodeType === 1 && el !== document.documentElement) {
      var part = el.tagName.toLowerCase();
      if (el.id && /^[A-Za-z][\w-]*$/.test(el.id)) { parts.unshift("#" + el.id); break; }
      var parent = el.parentElement;
      if (parent) {
        var same = Array.prototype.filter.call(parent.children, function (c) { return c.tagName === el.tagName; });
        if (same.length > 1) part += ":nth-of-type(" + (same.indexOf(el) + 1) + ")";
      }
      parts.unshift(part);
      if (el.tagName === "BODY") break;
      el = parent;
    }
    return parts.join(" > ");
  }

  function info(el) {
    var cs = getComputedStyle(el);
    var r = el.getBoundingClientRect();
    var html = el.outerHTML || "";
    return {
      selector: selectorFor(el),
      tag: el.tagName.toLowerCase(),
      id: el.id || "",
      classes: (el.className && typeof el.className === "string") ? el.className.trim().split(/\s+/).filter(Boolean) : [],
      text: (el.innerText || el.textContent || "").trim().replace(/\s+/g, " ").slice(0, 200),
      html: html.length > 600 ? html.slice(0, 600) + "…" : html,
      rect: { x: Math.round(r.left), y: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height) },
      styles: {
        color: cs.color, backgroundColor: cs.backgroundColor, fontSize: cs.fontSize, fontWeight: cs.fontWeight,
        fontFamily: cs.fontFamily, lineHeight: cs.lineHeight, padding: cs.padding, margin: cs.margin,
        width: cs.width, height: cs.height, display: cs.display, borderRadius: cs.borderRadius, textAlign: cs.textAlign,
      },
      path: location.pathname,
      siblings: el.parentElement ? el.parentElement.children.length : 1,
      index: el.parentElement ? Array.prototype.indexOf.call(el.parentElement.children, el) : 0,
    };
  }

  function place(b, el) {
    if (!el) { b.style.display = "none"; return; }
    var r = el.getBoundingClientRect();
    b.style.display = "block";
    b.style.left = r.left + "px"; b.style.top = r.top + "px";
    b.style.width = r.width + "px"; b.style.height = r.height + "px";
  }

  function refresh() {
    place(selBox, selected);
    var showHandles = selected && MODE === "move";
    if (selected) {
      var r = selected.getBoundingClientRect();
      label.style.display = "block";
      label.textContent = selected.tagName.toLowerCase() + (selected.id ? "#" + selected.id : "") + "  " + Math.round(r.width) + "×" + Math.round(r.height);
      label.style.left = Math.max(0, r.left) + "px";
      label.style.top = Math.max(0, r.top - 20) + "px";
      handles.e.style.left = (r.right - 5) + "px"; handles.e.style.top = (r.top + r.height / 2 - 5) + "px";
      handles.s.style.left = (r.left + r.width / 2 - 5) + "px"; handles.s.style.top = (r.bottom - 5) + "px";
      handles.se.style.left = (r.right - 5) + "px"; handles.se.style.top = (r.bottom - 5) + "px";
    } else {
      label.style.display = "none";
    }
    ["e", "s", "se"].forEach(function (k) { handles[k].style.display = showHandles ? "block" : "none"; });
  }

  function select(el) {
    selected = el;
    refresh();
    post({ type: "select", info: el ? info(el) : null });
  }

  /* hover + click selection */
  document.addEventListener("mousemove", function (ev) {
    if (dragging) return;
    if (MODE === "browse") { hoverBox.style.display = "none"; return; }
    var el = document.elementFromPoint(ev.clientX, ev.clientY);
    if (!el || isOurs(el) || el === document.documentElement || el === document.body) { hoverBox.style.display = "none"; return; }
    place(hoverBox, el);
  }, true);

  function swallow(ev) {
    if (MODE === "browse" || isOurs(ev.target)) return;
    ev.preventDefault();
    ev.stopPropagation();
  }
  ["click", "dblclick", "submit", "auxclick"].forEach(function (t) { document.addEventListener(t, swallow, true); });

  document.addEventListener("mousedown", function (ev) {
    if (MODE === "browse" || isOurs(ev.target) || ev.button !== 0) return;
    ev.preventDefault();
    ev.stopPropagation();
    var el = document.elementFromPoint(ev.clientX, ev.clientY);
    if (!el || isOurs(el)) return;
    if (MODE === "move" && selected && (el === selected || selected.contains(el))) { startReorder(ev); return; }
    select(el === document.documentElement ? document.body : el);
  }, true);

  /* resize with handles */
  function startResize(ev, kind) {
    if (!selected) return;
    ev.preventDefault(); ev.stopPropagation();
    var r = selected.getBoundingClientRect();
    dragging = { kind: "resize", edge: kind, x: ev.clientX, y: ev.clientY, w: r.width, h: r.height };
  }

  /* drag to reorder among siblings */
  function startReorder(ev) {
    dragging = { kind: "reorder", target: null, before: true, x: ev.clientX, y: ev.clientY, moved: false };
    selected.style.opacity = "0.55";
  }

  document.addEventListener("mousemove", function (ev) {
    if (!dragging || !selected) return;
    ev.preventDefault();
    if (dragging.kind === "resize") {
      var dx = ev.clientX - dragging.x, dy = ev.clientY - dragging.y;
      if (dragging.edge !== "s") selected.style.width = Math.max(8, Math.round(dragging.w + dx)) + "px";
      if (dragging.edge !== "e") selected.style.height = Math.max(8, Math.round(dragging.h + dy)) + "px";
      if (dragging.edge !== "s" && getComputedStyle(selected).display === "inline") selected.style.display = "inline-block";
      refresh();
      return;
    }
    // reorder: find the sibling under the pointer
    if (Math.abs(ev.clientX - dragging.x) + Math.abs(ev.clientY - dragging.y) > 4) dragging.moved = true;
    var parent = selected.parentElement;
    if (!parent) return;
    var under = document.elementFromPoint(ev.clientX, ev.clientY);
    while (under && under.parentElement !== parent) under = under.parentElement;
    if (!under || under === selected || isOurs(under)) { dropLine.style.display = "none"; dragging.target = null; return; }
    var r = under.getBoundingClientRect();
    var row = getComputedStyle(parent).flexDirection.indexOf("row") === 0 && getComputedStyle(parent).display.indexOf("flex") !== -1;
    var before = row ? ev.clientX < r.left + r.width / 2 : ev.clientY < r.top + r.height / 2;
    dragging.target = under; dragging.before = before;
    dropLine.style.display = "block";
    if (row) {
      dropLine.style.borderWidth = "0 0 0 3px";
      dropLine.style.left = (before ? r.left : r.right) - 1 + "px"; dropLine.style.top = r.top + "px";
      dropLine.style.width = "3px"; dropLine.style.height = r.height + "px";
    } else {
      dropLine.style.borderWidth = "3px 0 0 0";
      dropLine.style.left = r.left + "px"; dropLine.style.top = (before ? r.top : r.bottom) - 1 + "px";
      dropLine.style.width = r.width + "px"; dropLine.style.height = "3px";
    }
  }, true);

  document.addEventListener("mouseup", function () {
    if (!dragging || !selected) { dragging = null; return; }
    var d = dragging;
    dragging = null;
    if (d.kind === "resize") {
      post({ type: "changed", change: { kind: "resize", selector: selectorFor(selected), width: selected.style.width || null, height: selected.style.height || null }, info: info(selected) });
      return;
    }
    selected.style.opacity = "";
    dropLine.style.display = "none";
    if (!d.moved || !d.target) return;
    var targetSel = selectorFor(d.target);
    var oldSel = selectorFor(selected);
    d.target.parentElement.insertBefore(selected, d.before ? d.target : d.target.nextSibling);
    refresh();
    post({ type: "changed", change: { kind: "reorder", selector: oldSel, newSelector: selectorFor(selected), relativeTo: targetSel, position: d.before ? "before" : "after" }, info: info(selected) });
  }, true);

  window.addEventListener("scroll", refresh, true);
  window.addEventListener("resize", refresh);

  /* commands from the app */
  window.addEventListener("message", function (ev) {
    var m = ev.data;
    if (!m || m.source !== "cdc-host") return;
    if (m.type === "mode") {
      MODE = m.mode || "browse";
      document.documentElement.style.cursor = MODE === "browse" ? "" : "crosshair";
      if (MODE === "browse") { hoverBox.style.display = "none"; }
      refresh();
    } else if (m.type === "clear") {
      select(null);
    } else if (m.type === "style" && selected) {
      Object.keys(m.styles || {}).forEach(function (k) { selected.style[k] = m.styles[k]; });
      refresh();
      post({ type: "select", info: info(selected), silent: true });
    } else if (m.type === "resetStyle" && selected) {
      selected.removeAttribute("style");
      refresh();
      post({ type: "select", info: info(selected), silent: true });
    } else if (m.type === "reorder" && selected && selected.parentElement) {
      var p = selected.parentElement;
      var sib = m.dir < 0 ? selected.previousElementSibling : selected.nextElementSibling;
      if (!sib) return;
      var oldSel = selectorFor(selected), relSel = selectorFor(sib);
      p.insertBefore(selected, m.dir < 0 ? sib : sib.nextSibling);
      refresh();
      post({ type: "changed", change: { kind: "reorder", selector: oldSel, newSelector: selectorFor(selected), relativeTo: relSel, position: m.dir < 0 ? "before" : "after" }, info: info(selected) });
    } else if (m.type === "selectParent" && selected && selected.parentElement && selected.parentElement !== document.documentElement) {
      select(selected.parentElement);
    }
  });

  post({ type: "ready", path: location.pathname, title: document.title });
})();
