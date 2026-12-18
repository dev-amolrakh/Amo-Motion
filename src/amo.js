/*
 * Amo Motion - interaction helpers
 * The core library is CSS-first. This file only adds pointer-position effects
 * that cannot be expressed cleanly with CSS alone, plus the small amount of
 * state the docks need (handoff, speed dial, shrink on scroll), the stretch
 * direction of toggle groups and the goo filters of the liquid effects.
 */
(function (global) {
  "use strict";

  function each(selector, fn, root) {
    (root || document).querySelectorAll(selector).forEach(fn);
  }

  function position(el, ev, xKey, yKey) {
    var r = el.getBoundingClientRect();
    el.style.setProperty(xKey, ((ev.clientX - r.left) / r.width) * 100 + "%");
    el.style.setProperty(yKey, ((ev.clientY - r.top) / r.height) * 100 + "%");
  }

  function init(root) {
    root = root || document;
    if (
      global.matchMedia &&
      global.matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      return;

    each(
      ".fx-ripple",
      function (el) {
        el.addEventListener("pointerenter", function (ev) {
          position(el, ev, "--rx", "--ry");
        });
      },
      root,
    );

    each(
      ".fx-magnetic",
      function (el) {
        el.addEventListener("pointermove", function (ev) {
          var r = el.getBoundingClientRect();
          var x = (ev.clientX - r.left) / r.width;
          var y = (ev.clientY - r.top) / r.height;
          el.style.setProperty("--mx", (x - 0.5) * 10 + "px");
          el.style.setProperty("--my", (y - 0.5) * 8 + "px");
          el.style.setProperty("--mry", (x - 0.5) * 16 + "deg");
          el.style.setProperty("--mrx", (0.5 - y) * 16 + "deg");
        });
        el.addEventListener("pointerleave", function () {
          ["--mx", "--my", "--mrx", "--mry"].forEach(function (k) {
            el.style.removeProperty(k);
          });
        });
      },
      root,
    );

    each(
      ".cd-tilt",
      function (el) {
        el.addEventListener("pointermove", function (ev) {
          var r = el.getBoundingClientRect();
          var x = (ev.clientX - r.left) / r.width;
          var y = (ev.clientY - r.top) / r.height;
          el.style.setProperty("--ry", (x - 0.5) * 14 + "deg");
          el.style.setProperty("--rx", (0.5 - y) * 14 + "deg");
          el.style.setProperty("--gx", x * 100 + "%");
          el.style.setProperty("--gy", y * 100 + "%");
        });
        el.addEventListener("pointerleave", function () {
          ["--rx", "--ry"].forEach(function (k) {
            el.style.removeProperty(k);
          });
        });
      },
      root,
    );

    each(
      ".cd-spot",
      function (el) {
        el.addEventListener("pointermove", function (ev) {
          position(el, ev, "--mx", "--my");
        });
      },
      root,
    );

    each(
      ".cd-parallax, .im-parallax",
      function (el) {
        el.addEventListener("pointermove", function (ev) {
          var r = el.getBoundingClientRect();
          el.style.setProperty(
            "--px",
            ((ev.clientX - r.left) / r.width - 0.5) * 2,
          );
          el.style.setProperty(
            "--py",
            ((ev.clientY - r.top) / r.height - 0.5) * 2,
          );
        });
        el.addEventListener("pointerleave", function () {
          ["--px", "--py"].forEach(function (k) {
            el.style.removeProperty(k);
          });
        });
      },
      root,
    );

    each(
      ".nv-group",
      function (group) {
        var items = Array.from(group.querySelectorAll(".nv-group__item"));
        function place(el) {
          var gr = group.getBoundingClientRect();
          var r = el.getBoundingClientRect();
          group.style.setProperty("--gx", r.left - gr.left + "px");
          group.style.setProperty("--gw", r.width + "px");
          group.style.setProperty("--gon", "1");
        }
        items.forEach(function (item) {
          item.addEventListener("pointerenter", function () {
            place(item);
          });
          item.addEventListener("focus", function () {
            place(item);
          });
        });
        group.addEventListener("pointerleave", function () {
          group.style.setProperty("--gon", "0");
        });
      },
      root,
    );

    each(
      ".tx-scramble",
      function (el) {
        var out = el.firstElementChild;
        if (!out) return;
        var word = out.textContent;
        var glyphs =
          "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789#%&@";
        el.addEventListener("pointerenter", function () {
          el.style.minInlineSize = el.offsetWidth + "px";
          clearInterval(el._amoTimer);
          var frame = 0;
          el._amoTimer = setInterval(function () {
            frame++;
            var done = Math.floor((frame / 18) * word.length);
            out.textContent = Array.from(word)
              .map(function (c, i) {
                return c === " " || i < done
                  ? c
                  : glyphs[(Math.random() * glyphs.length) | 0];
              })
              .join("");
            if (frame >= 18) {
              clearInterval(el._amoTimer);
              out.textContent = word;
            }
          }, 40);
        });
      },
      root,
    );
  }

  /* ------------------------------------------------------------------
     Toggle groups, docks and switches. These run even with reduced
     motion: they keep state and focus, the CSS decides how it moves.
     ------------------------------------------------------------------ */
  var GOO =
    '<svg aria-hidden="true" focusable="false" style="position:absolute;width:0;height:0;overflow:hidden">' +
    '<filter id="amo-goo"><feGaussianBlur in="SourceGraphic" stdDeviation="6" result="b"/>' +
    '<feColorMatrix in="b" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 22 -10" result="g"/>' +
    '<feComposite in="SourceGraphic" in2="g" operator="atop"/></filter>' +
    '<filter id="amo-goo-sm"><feGaussianBlur in="SourceGraphic" stdDeviation="3.5" result="b"/>' +
    '<feColorMatrix in="b" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 20 -9" result="g"/>' +
    '<feComposite in="SourceGraphic" in2="g" operator="atop"/></filter></svg>';

  /** The liquid effects need the goo filters once per page. */
  function ensureGoo(root) {
    if (document.getElementById("amo-goo")) return;
    if (!(root || document).querySelector(".tg-liquid, .sw-liquid")) return;
    document.body.insertAdjacentHTML("beforeend", GOO);
  }

  function itemsOf(group) {
    return Array.prototype.filter.call(group.children, function (el) {
      return el.classList.contains("tg__item");
    });
  }
  function indexOf(group) {
    var items = itemsOf(group);
    for (var i = 0; i < items.length; i++) {
      var input = items[i].querySelector("input");
      if ((input && input.checked) || items[i].getAttribute("aria-pressed") === "true") return i;
    }
    return 0;
  }
  /** Tells the CSS which way the thumb moves (.tg-stretch). */
  function track(group) {
    if (group._amoTg) return;
    group._amoTg = true;
    var last = indexOf(group);
    group._amoSync = function () {
      var now = indexOf(group);
      if (now !== last) group.setAttribute("data-dir", now > last ? "next" : "prev");
      last = now;
    };
    group.addEventListener("change", group._amoSync);
  }
  /** A group of buttons: one is pressed at a time; arrow keys move along it. */
  function buttonGroup(group) {
    if (group._amoBtn) return;
    group._amoBtn = true;
    var items = itemsOf(group);
    function press(target) {
      items.forEach(function (it) {
        it.setAttribute("aria-pressed", it === target ? "true" : "false");
      });
      group._amoSync && group._amoSync();
      group.dispatchEvent(new CustomEvent("amo:toggle", { bubbles: true, detail: { index: items.indexOf(target) } }));
    }
    items.forEach(function (it) {
      it.addEventListener("click", function () { press(it); });
    });
    group.addEventListener("keydown", function (ev) {
      var step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[ev.key];
      var at = items.indexOf(document.activeElement);
      if (!step || at < 0) return;
      ev.preventDefault();
      var next = items[(at + step + items.length) % items.length];
      next.focus();
      press(next);
    });
  }

  /** Dock → edge handoff: [data-amo-open="0|1"] opens the panel, [data-amo-close] or Escape closes it. */
  function handoff(box) {
    if (box._amoHandoff) return;
    box._amoHandoff = true;
    var dock = box.querySelector(".dock:not(.dk-edge)");
    var edge = box.querySelector(".dk-edge");
    function set(open, value) {
      box.classList.toggle("is-open", open);
      if (value != null) box.setAttribute("data-open", value);
      var now = box.getAttribute("data-open") || "0";
      box.querySelectorAll("[data-amo-open]").forEach(function (b) {
        b.setAttribute("aria-pressed", b.getAttribute("data-amo-open") === now ? "true" : "false");
      });
      [dock, edge].forEach(function (g) { g && g._amoSync && g._amoSync(); });
      if (dock) dock.inert = open;
      if (edge) edge.inert = !open;
      var panel = box.querySelector(".dock__panel");
      if (panel) panel.inert = !open;
    }
    box.addEventListener("click", function (ev) {
      var opener = ev.target.closest("[data-amo-open]");
      if (opener && box.contains(opener)) {
        var wasOpen = box.classList.contains("is-open");
        set(true, opener.getAttribute("data-amo-open"));
        if (!wasOpen) {
          var mine = edge && edge.querySelector('[aria-pressed="true"]');
          mine && mine.focus({ preventScroll: true });
        }
        return;
      }
      if (ev.target.closest("[data-amo-close]")) {
        set(false);
        var back = dock && dock.querySelector('[aria-pressed="true"]');
        back && back.focus({ preventScroll: true });
      }
    });
    box.addEventListener("keydown", function (ev) {
      if (ev.key === "Escape" && box.classList.contains("is-open")) {
        set(false);
        var back = dock && dock.querySelector('[aria-pressed="true"]');
        back && back.focus({ preventScroll: true });
      }
    });
    set(box.classList.contains("is-open"));
  }

  /** Speed dial: the main button opens and closes it (touch screens have no hover). */
  function fab(box) {
    if (box._amoFab) return;
    box._amoFab = true;
    var main = box.querySelector(".dock__main");
    if (!main) return;
    main.addEventListener("click", function () {
      var open = !box.classList.contains("is-open");
      box.classList.toggle("is-open", open);
      main.setAttribute("aria-expanded", String(open));
    });
    box.addEventListener("keydown", function (ev) {
      if (ev.key === "Escape") {
        box.classList.remove("is-open");
        main.setAttribute("aria-expanded", "false");
        main.focus();
      }
    });
  }

  /** A capsule dock that turns compact while the page is scrolled down, and back near the top or the end. */
  function shrink(dock) {
    if (dock._amoShrink) return;
    dock._amoShrink = true;
    var last = global.scrollY;
    global.addEventListener(
      "scroll",
      function () {
        var now = global.scrollY;
        var left = document.documentElement.scrollHeight - global.innerHeight - now;
        if (now < 40 || left < 40) dock.classList.remove("dk-compact");
        else if (Math.abs(now - last) >= 6) dock.classList.toggle("dk-compact", now > last);
        else return;
        last = now;
      },
      { passive: true },
    );
  }

  function initControls(root) {
    root = root || document;
    ensureGoo(root);
    each(".tg", track, root);
    each(".tg[data-amo-toggle]", buttonGroup, root);
    each("[data-amo-handoff]", handoff, root);
    each("[data-amo-fab]", fab, root);
    each("[data-amo-shrink]", shrink, root);
  }

  var hoverInit = init;
  init = function (root) {
    initControls(root);
    hoverInit(root);
  };

  global.Amo = global.Amo || {};
  global.Amo.init = init;
  global.Amo.controls = initControls;

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function () {
      init(document);
    });
  } else {
    init(document);
  }
})(window);
