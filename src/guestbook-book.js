(() => {
  const siteverifyScript = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
  let turnstileLoading;

  function loadTurnstile() {
    if (window.turnstile?.render) return Promise.resolve(window.turnstile);
    return turnstileLoading ||= new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = siteverifyScript;
      script.async = true;
      const finish = () => {
        clearTimeout(timeout);
        if (window.turnstile?.render) resolve(window.turnstile);
        else {
          script.remove();
          turnstileLoading = undefined;
          reject(new Error("turnstile"));
        }
      };
      const timeout = setTimeout(finish, 12000);
      script.addEventListener("load", finish, { once: true });
      script.addEventListener("error", finish, { once: true });
      document.head.append(script);
    });
  }

  async function challenge(container, sitekey, signal) {
    const service = await loadTurnstile();
    signal.throwIfAborted();
    return new Promise((resolve, reject) => {
      let widget, finished = false;
      const finish = (token) => {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        signal.removeEventListener("abort", aborted);
        queueMicrotask(() => {
          if (widget != null) service.remove(widget);
          container.replaceChildren();
        });
        if (token) resolve(token);
        else reject(new Error("turnstile"));
      };
      const aborted = () => finish();
      const timer = setTimeout(aborted, 180000);
      signal.addEventListener("abort", aborted, { once: true });
      try {
        widget = service.render(container, {
          sitekey, action: "guestbook_post", execution: "execute", appearance: "interaction-only",
          "response-field": false, callback: finish,
          "expired-callback": aborted, "timeout-callback": aborted, "error-callback": aborted,
        });
        if (!finished) service.execute(container);
      } catch {
        finish();
      }
    });
  }

  function mine() {
    const key = "gb-mine";
    const cache = new Map();
    const loaded = () => {
      try {
        const value = JSON.parse(localStorage.getItem(key) || "{}");
        return value && typeof value === "object" && !Array.isArray(value) ? value : {};
      } catch { return {}; }
    };
    const get = (id) => {
      const tokens = loaded().tokens;
      const token = cache.get(id) || (tokens && Object.hasOwn(tokens, id) ? tokens[id] : null);
      return typeof token === "string" && token.length > 0 ? token : null;
    };
    const write = (id, token) => {
      if (token) cache.set(id, token);
      else cache.delete(id);
      const value = loaded();
      value.tokens = Object.assign(Object.create(null), value.tokens);
      if (token) value.tokens[id] = token;
      else delete value.tokens[id];
      if (!Object.keys(value.tokens).length) delete value.tokens;
      try { localStorage.setItem(key, JSON.stringify(value)); return true; }
      catch { return false; }
    };
    return { get, write };
  }

  function readPosts(body) {
    if (!Array.isArray(body?.posts) || (body.nextCursor !== null &&
      (typeof body.nextCursor !== "string" || !body.nextCursor || body.nextCursor.length > 512))) throw new Error("read");
    const records = body.posts.map(({ id, text }) => {
      if (typeof id !== "string" || !/^[\w-]{1,72}$/.test(id) || typeof text !== "string" ||
        !text.trim() || Array.from(text).length > 1000) throw new Error("read");
      return { id, text };
    });
    return { records, cursor: body.nextCursor, hidden: body.hasHidden === true };
  }

  window.mountGuestbookBook = function mountGuestbookBook(hero, strings, signal) {
    const zone = document.getElementById("gb3");
    if (!zone || !strings) return;
    const get = id => document.getElementById(id);
    const object = get("gb3-object"), sheets = get("gb3-pages"), turnLayer = get("gb3-leaf-motion");
    const nav = zone.querySelector(".gb3-nav"), prompt = hero.querySelector(".gx-ask");
    const status = get("gb3-status"), dialog = get("gb3-dialog");
    const originalForm = hero.querySelector("form.gbf"), originalInput = get("gx-t");
    const originalConsent = originalForm.elements.xfer, originalMsg = originalForm.querySelector(".msg");
    const desktop = matchMedia("(min-width:720px)"), motion = matchMedia("(prefers-reduced-motion:reduce)");
    const local = mine(), added = new Map(), removed = new Set(), reported = new Set();
    let posts = [], slots = [], index = 0, cursor = null;
    let draft = "", consented = false, editor = false, syncing = false, submitting = false;
    let reading = false, readState = "loading", pending = null, confirmation = null, gesture = null, skipTap = false;
    let refitAfterSubmit = false;
    const shownPart = new Map(), segmentCache = new Map();
    const effects = () => !motion.matches && document.documentElement.dataset.motion !== "reduce";
    const step = () => desktop.matches ? 2 : 1;
    const normalized = i => Math.floor(i / step()) * step();
    const last = () => normalized(slots.length - 1), latest = () => normalized(slots.length - 2);
    const on = (node, event, handler) => node.addEventListener(event, handler, { signal });

    async function request(path, method = "GET", data) {
      signal.throwIfAborted();
      const controller = new AbortController();
      const abort = () => controller.abort();
      const timeout = setTimeout(abort, 12000);
      signal.addEventListener("abort", abort, { once: true });
      try {
        const response = await fetch(new URL(path, zone.dataset.worker), {
          method, credentials: "omit", redirect: "error", cache: "no-store", signal: controller.signal,
          ...(data === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) }),
        });
        const body = await response.json();
        if (!response.ok) throw Object.assign(new Error("request"), { status: response.status, reason: body?.reason });
        return body;
      } finally {
        clearTimeout(timeout);
        signal.removeEventListener("abort", abort);
      }
    }

    function create(tag, className, text) {
      const node = document.createElement(tag);
      if (className) node.className = className;
      if (text !== undefined) node.textContent = text;
      return node;
    }
    function button(text, handler) {
      const node = create("button", "", text);
      node.type = "button";
      node.addEventListener("click", handler);
      return node;
    }
    function scrollToBook(animate = true) {
      zone.focus({ preventScroll: true });
      zone.scrollIntoView({ block: "start", behavior: animate && effects() ? "smooth" : "instant" });
    }
    const peek = create("a", "gb3-peek");
    peek.href = "#gb3";
    peek.innerHTML = '<svg viewBox="0 0 28 18" aria-hidden="true"><path d="M14 4C10 1 6 1 2 2v12c4-1 8 0 12 3 4-3 8-4 12-3V2c-4-1-8-1-12 2v13" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/></svg>';
    peek.append(strings.peek);
    peek.addEventListener("click", event => { event.preventDefault(); scrollToBook(); });
    hero.append(peek);
    if ("IntersectionObserver" in window) {
      const observer = new IntersectionObserver(([entry]) => {
        document.body.classList.toggle("gb3-reading", entry.intersectionRatio >= .36);
      }, { threshold: .36 });
      observer.observe(zone);
      signal.addEventListener("abort", () => {
        observer.disconnect();
        document.body.classList.remove("gb3-reading");
      }, { once: true });
    }

    function sync(source) {
      if (source === "hero") {
        draft = originalInput.value;
        consented = originalConsent.checked;
        const form = sheets.querySelector(".gb3-form");
        if (form) {
          form.elements.message.value = draft;
          form.elements.xfer.checked = consented;
        }
      } else {
        originalInput.value = draft;
        originalConsent.checked = consented;
        syncing = true;
        originalInput.dispatchEvent(new Event("input", { bubbles: true }));
        syncing = false;
      }
    }
    originalForm.dataset.workerReady = "1";
    originalInput.dispatchEvent(new Event("input"));
    on(originalForm, "input", () => {
      if (syncing) return;
      originalMsg.textContent = "";
      originalInput.removeAttribute("aria-invalid");
      sync("hero");
    });
    on(originalForm, "submit", event => {
      event.preventDefault();
      sync("hero");
      submit(originalForm, originalInput, originalConsent, originalMsg);
    });

    function editorMarkup() {
      const form = create("form", "gb3-form");
      form.setAttribute("aria-label", strings.write);
      const input = create("textarea");
      input.name = "message"; input.required = true; input.maxLength = 1000;
      input.placeholder = strings.placeholder; input.setAttribute("aria-label", strings.placeholder);
      input.value = draft;
      const label = create("label");
      const checkbox = create("input");
      checkbox.type = "checkbox"; checkbox.name = "xfer"; checkbox.required = true; checkbox.checked = consented;
      label.append(checkbox, originalConsent.nextElementSibling.cloneNode(true));
      const hp = originalForm.elements._gotcha.cloneNode();
      hp.value = "";
      const tools = create("div");
      const send = create("button", "", strings.send); send.type = "submit";
      tools.append(send, button(strings.close, () => {
        if (submitting) return;
        editor = false;
        render();
        sheets.querySelector(".gb3-prompt")?.focus({ preventScroll: true });
      }));
      const help = create("p", "gb3-form-status");
      help.setAttribute("role", "status");
      form.append(input, hp, label, create("div", "gb3-challenge"), tools, help);
      form.addEventListener("input", () => {
        draft = input.value; consented = checkbox.checked;
        help.textContent = ""; input.removeAttribute("aria-invalid");
        sync("book");
      });
      form.addEventListener("submit", event => {
        event.preventDefault();
        draft = input.value; consented = checkbox.checked;
        submit(form, input, checkbox, help);
      });
      return form;
    }

    function leaf(slot, side, interactive = true, measuring = null) {
      const page = create("div", "gb3-leaf");
      page.dataset.side = side;
      if (slot) page.dataset.slot = slot.kind;
      const body = create("div", "gb3-leaf-body");
      const folio = create("span", "gb3-folio", slot?.folio == null ? "" : String(slot.folio).padStart(2, "0"));
      page.append(body, folio);
      if (!interactive) page.inert = true;
      if (!slot) return page;
      if (slot.kind === "waiting") body.append(create("p", "gb3-waiting", strings.waiting));
      if (slot.kind === "write") {
        if (editor && interactive) {
          body.classList.add("is-editor");
          body.append(editorMarkup());
        } else {
          const action = button("", () => {
            if (pending) return;
            editor = true;
            render();
            const input = sheets.querySelector(".gb3-form textarea");
            input?.focus({ preventScroll: true });
            if (effects()) input?.form.animate([{ opacity: .4 }, { opacity: 1 }], { duration: 185 });
          });
          action.className = "gb3-prompt";
          action.append(create("span", "", strings.write));
          body.append(action);
        }
      }
      if (slot.kind !== "post") return page;
      const post = slot.post;
      page.dataset.post = post.id;
      const parts = measuring ? null : split(post);
      const piece = Math.min(shownPart.get(post.id) || 0, (parts?.length || 1) - 1);
      const text = measuring ? measuring.text : parts[piece];
      const before = measuring ? measuring.before : piece > 0;
      const after = measuring ? measuring.after : piece < parts.length - 1;
      if (before || after || measuring) body.classList.add("is-long");
      body.append(create("p", "gb3-text", text));
      if (before || after) {
        const row = create("div", "gb3-cont");
        const turnPart = delta => {
          if (pending) return;
          const outgoing = leaf(slot, side, false);
          shownPart.set(post.id, piece + delta);
          render();
          animate(outgoing, leaf(slot, side, false), delta, step() === 2 ? side : "");
          object.focus({ preventScroll: true });
        };
        row.append(before ? button(strings.backPart, () => turnPart(-1)) : create("span", ""));
        if (after) row.append(button(strings.continue, () => turnPart(1)));
        body.append(row);
      }
      const actions = create("div", "gb3-actions");
      if (local.get(post.id)) actions.append(create("span", "gb3-owner", strings.own),
        button(strings.delete, event => ask("delete", post, event.currentTarget)));
      const flag = button(reported.has(post.id) ? strings.reported : strings.report, event => {
        if (!reported.has(post.id)) ask("report", post, event.currentTarget);
      });
      if (reported.has(post.id)) flag.setAttribute("aria-disabled", "true");
      actions.append(flag);
      page.append(actions);
      return page;
    }

    function split(post) {
      if (segmentCache.has(post.id)) return segmentCache.get(post.id);
      const raw = post.text;
      const slot = { kind: "post", post, folio: 1 };
      const measure = create("div", "gb3-measure");
      measure.style.width = `${object.clientWidth / step()}px`;
      object.append(measure);
      function fits(text, before, after) {
        const page = leaf(slot, "left", false, { text, before, after });
        measure.replaceChildren(page);
        const body = page.firstElementChild;
        const edge = body.getBoundingClientRect().bottom - 2;
        return body.scrollHeight <= body.clientHeight && [...body.children].every(child => child.getBoundingClientRect().bottom <= edge);
      }
      const boundaries = [0];
      if ("Segmenter" in Intl) {
        for (const token of new Intl.Segmenter(document.documentElement.lang).segment(raw)) boundaries.push(token.index + token.segment.length);
      } else {
        for (const symbol of raw) boundaries.push(boundaries.at(-1) + symbol.length);
      }
      const parts = [];
      let offset = 0;
      while (offset < raw.length) {
        if (fits(raw.slice(offset), offset > 0, false)) { parts.push(raw.slice(offset)); break; }
        let lo = boundaries.findIndex(value => value > offset), hi = boundaries.length - 1, best = lo;
        while (lo <= hi) {
          const middle = (lo + hi) >> 1;
          if (fits(raw.slice(offset, boundaries[middle]), offset > 0, true)) { best = middle; lo = middle + 1; }
          else hi = middle - 1;
        }
        const max = boundaries[best];
        const word = boundaries.slice(0, best + 1).findLast(value =>
          value > offset + (max - offset) * .81 && /\s/.test(raw[value - 1]));
        const end = word && fits(raw.slice(offset, word), offset > 0, true) ? word : max;
        parts.push(raw.slice(offset, end));
        offset = end;
      }
      measure.remove();
      segmentCache.set(post.id, parts);
      return parts;
    }

    function slotsForPosts() {
      slots = posts.map((post, i) => ({ kind: "post", post, folio: i + 1 }));
      if (!slots.length) slots.push({ kind: "waiting", folio: 1 });
      const written = slots.length;
      if (step() === 2 && written % 2 === 0) slots.unshift(null);
      slots.push({ kind: "write", folio: written + 1 });
    }
    function position() {
      const labels = slots.slice(index, index + step()).filter(Boolean).map(slot => slot.folio);
      return strings.page.replace("{number}", labels.join("–") || "1");
    }
    const anchor = () => slots[index]?.post?.id || slots[index + (step() - 1)]?.post?.id;
    function rebuild({ latestPage = false, id = null, writePage = false } = {}) {
      slotsForPosts();
      const found = id == null ? -1 : slots.findIndex(slot => slot?.post?.id === id);
      index = writePage ? last() : latestPage || found === -1 ? latest() : normalized(found);
      render();
    }
    function render() {
      if (readState !== "ready" && !posts.length) {
        const pane = create("div", "gb3-initial");
        pane.append(create("p", "", readState === "loading" ? strings.loading : strings.loadFailed));
        if (readState === "failed") pane.append(button(strings.retry, () => load()));
        sheets.replaceChildren(pane);
        nav.hidden = true;
        return;
      }
      sheets.replaceChildren(...Array.from({ length: step() }, (_, i) => leaf(slots[index + i], i ? "right" : "left")));
      nav.hidden = false;
      get("gb3-position").textContent = position();
      for (const control of nav.querySelectorAll("[data-gb3-nav]")) {
        const toStart = ["first", "prev"].includes(control.dataset.gb3Nav);
        control.setAttribute("aria-disabled", String(toStart ? index === 0 && !cursor : index === last()));
      }
    }

    function settle() {
      if (!pending) return;
      clearTimeout(pending);
      pending = null;
      turnLayer.hidden = true;
      turnLayer.replaceChildren();
      render();
    }
    function face(page, reverse = false) {
      const wrapper = create("div", `gb3-turn-face${reverse ? " flip" : ""}`);
      wrapper.append(page);
      return wrapper;
    }
    function animate(outgoing, incoming, direction, half) {
      if (!effects()) { render(); return; }
      const back = direction < 0;
      const turning = create("div", `gb3-turn${half ? " is-" + half + "-half" : " is-single"}${back ? " is-back" : ""}`);
      // The reverse face gets the destination page. It never reuses the front's text.
      turning.append(face(outgoing), face(incoming, true));
      turnLayer.replaceChildren(turning);
      turnLayer.hidden = false;
      turning.getBoundingClientRect();
      turning.classList.add("is-turning");
      turning.style.setProperty("--angle", `${direction * (half ? -180 : -133)}deg`);
      pending = setTimeout(settle, 660);
    }
    function move(target) {
      if (pending || submitting || nav.hidden) return;
      const end = Math.max(0, Math.min(normalized(target), last()));
      if (end === index) return;
      const previous = index;
      const direction = end > index ? 1 : -1;
      index = end;
      if (!effects()) { render(); return; }
      if (step() === 1) {
        sheets.replaceChildren(leaf(slots[end], "left", false));
        animate(leaf(slots[previous], "left", false), leaf(slots[end], "left", false), direction, "");
        return;
      }
      const forward = direction > 0;
      const half = forward ? "right" : "left";
      const out = forward ? previous + 1 : previous;
      const back = forward ? end : end + 1;
      sheets.replaceChildren(leaf(slots[forward ? previous : end], "left", false),
        leaf(slots[forward ? end + 1 : previous + 1], "right", false));
      animate(leaf(slots[out], half, false), leaf(slots[back], forward ? "left" : "right", false), direction, half);
    }

    async function load(older = false, all = false) {
      if (reading || signal.aborted) return;
      reading = true;
      sheets.setAttribute("aria-busy", "true");
      const id = anchor();
      if (!older) { readState = "loading"; render(); }
      let next = older ? cursor : null;
      const knownCursors = new Set();
      const names = new Map(older ? posts.map(post => [post.id, post]) : []);
      let received = [], isHidden = false;
      try {
        do {
          const suffix = next ? `?cursor=${encodeURIComponent(next)}` : "";
          const body = readPosts(await request("/posts" + suffix));
          isHidden ||= body.hidden;
          for (const entry of body.records) if (!names.has(entry.id) && !removed.has(entry.id) && !added.has(entry.id)) {
            names.set(entry.id, entry);
            received.push(entry);
          }
          next = body.cursor;
          if (next && knownCursors.has(next)) throw new Error("read");
          knownCursors.add(next);
        } while (all && next && !signal.aborted);
        signal.throwIfAborted();
        cursor = next;
        readState = "ready";
        posts = [...received.reverse(), ...(older ? posts : added.values())];
        const marker = get("gb3-hidden");
        marker.hidden = older ? marker.hidden && !isHidden : !isHidden;
        prompt.textContent = posts.length ? strings.promptHero : strings.emptyHero;
        rebuild({ id, latestPage: !older });
        if (older) move(all ? 0 : index - step());
      } catch {
        if (!signal.aborted) {
          if (!older && !posts.length) {
            readState = "failed";
            render();
          } else status.textContent = strings.loadFailed;
        }
      } finally {
        reading = false;
        sheets.setAttribute("aria-busy", "false");
      }
    }
    function navigate(target) {
      if (pending || reading || submitting || nav.hidden) return;
      status.textContent = "";
      if (cursor && (target === "first" || target === "prev" && index === 0)) {
        load(true, target === "first");
        return;
      }
      const destinations = { first: 0, prev: index - step(), next: index + step(), last: last() };
      move(destinations[target]);
    }
    for (const control of nav.querySelectorAll("[data-gb3-nav]")) {
      on(control, "click", () => navigate(control.dataset.gb3Nav));
    }
    on(zone, "keydown", event => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || dialog.open ||
        !["ArrowLeft", "ArrowRight"].includes(event.key) || event.target.closest("textarea,input")) return;
      event.preventDefault();
      navigate(event.key === "ArrowLeft" ? "prev" : "next");
    });
    on(object, "pointerdown", event => {
      skipTap = false;
      if (event.pointerType === "mouse" || !event.isPrimary || pending ||
        event.target.closest("textarea,input,label,a,.gb3-actions,.gb3-cont,.gb3-form")) return;
      gesture = { id: event.pointerId, x: event.clientX, y: event.clientY };
    });
    on(object, "pointerup", event => {
      if (gesture?.id !== event.pointerId) return;
      const dx = event.clientX - gesture.x, dy = event.clientY - gesture.y;
      gesture = null;
      if (Math.abs(dx) > 43 && Math.abs(dx) > 1.3 * Math.abs(dy)) {
        skipTap = true;
        navigate(dx < 0 ? "next" : "prev");
      }
    });
    on(object, "pointercancel", () => { gesture = null; });
    object.addEventListener("click", event => {
      if (!skipTap || event.detail === 0) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      skipTap = false;
    }, { capture: true, signal });

    function validate(text, checkbox) {
      if (!text) return "empty";
      if (text.length > 1000) return "length";
      if (!checkbox.checked) return "needConsent";
      return "";
    }
    function reason(error) {
      if (error.status === 429) return "rate";
      if (error.status === 503 && error.reason === "paused") return "paused";
      if (error.message === "turnstile") return "turnstile";
      return ["link", "contact", "word", "repeat", "empty", "length", "turnstile", "invalid"].includes(error.reason)
        ? (error.reason === "contact" ? "link" : error.reason) : "failed";
    }
    async function submit(form, input, checkbox, message) {
      if (submitting) return;
      const text = draft.trim();
      const failure = validate(text, checkbox);
      if (failure) {
        message.textContent = strings[failure];
        const control = failure === "needConsent" ? checkbox : input;
        control.setAttribute("aria-invalid", "true");
        control.focus({ preventScroll: true });
        return;
      }
      settle();
      const send = form.querySelector("button[type=submit]");
      submitting = true;
      send.disabled = true;
      input.readOnly = true;
      originalForm.dataset.workerReady = "0";
      message.textContent = strings.sending;
      try {
        const token = await challenge(form.querySelector(".gb3-challenge"), zone.dataset.sitekey, signal);
        const result = await request("/posts", "POST", {
          text, lang: document.documentElement.lang, consent: true, turnstile: token, hp: form.elements._gotcha?.value || "",
        });
        if (!/^[\w-]{1,72}$/.test(result?.id || "") || typeof result.deleteToken !== "string" || !result.deleteToken) {
          throw new Error("response");
        }
        if (signal.aborted) return;
        const saved = local.write(result.id, result.deleteToken);
        const post = { id: result.id, text };
        added.set(post.id, post);
        if (!posts.some(existing => existing.id === post.id)) posts.push(post);
        form.reset();
        if (form !== originalForm) originalForm.reset();
        draft = ""; consented = false; editor = false;
        sync("book");
        originalInput.removeAttribute("aria-invalid");
        originalInput.blur();
        originalForm.classList.remove("op");
        originalForm.querySelector(".gx-pill").classList.remove("open");
        originalMsg.textContent = "";
        prompt.textContent = strings.promptHero;
        rebuild({ latestPage: true });
        status.textContent = saved ? strings.posted : strings.posted + " " + strings.storage;
        scrollToBook(form === originalForm);
      } catch (error) {
        if (!signal.aborted) {
          message.textContent = strings[reason(error)];
          input.setAttribute("aria-invalid", "true");
          if (input.isConnected) input.focus({ preventScroll: true });
        }
      } finally {
        submitting = false;
        send.disabled = false;
        input.readOnly = false;
        originalForm.dataset.workerReady = "1";
        syncing = true;
        originalInput.dispatchEvent(new Event("input"));
        syncing = false;
        if (refitAfterSubmit) {
          refitAfterSubmit = false;
          reflow(true);
        }
      }
    }

    function ask(kind, post, control) {
      confirmation = { kind, post, control };
      get("gb3-dialog-title").textContent = strings[kind + "Ask"];
      get("gb3-dialog-description").textContent = strings[kind + "Note"];
      get("gb3-confirm").textContent = kind === "delete" ? strings.delete : strings.reportConfirm;
      dialog.showModal();
      get("gb3-cancel").focus();
    }
    on(get("gb3-cancel"), "click", () => dialog.close());
    on(dialog, "close", () => {
      confirmation?.control.focus({ preventScroll: true });
      confirmation = null;
    });
    on(get("gb3-confirm"), "click", async event => {
      if (!confirmation) return;
      const { kind, post } = confirmation, control = event.currentTarget;
      const description = get("gb3-dialog-description");
      const cancel = get("gb3-cancel");
      control.disabled = cancel.disabled = true;
      try {
        const path = `/posts/${encodeURIComponent(post.id)}`;
        if (kind === "delete") {
          const deleteToken = local.get(post.id);
          if (!deleteToken) throw new Error("token");
          await request(path, "DELETE", { deleteToken });
          local.write(post.id, null);
          added.delete(post.id);
          removed.add(post.id);
          posts = posts.filter(entry => entry.id !== post.id);
          if (!posts.length && readState === "ready") prompt.textContent = strings.emptyHero;
          if (!posts.length && readState !== "ready") load();
          else rebuild({ id: anchor() });
          status.textContent = strings.deleteOk;
        } else {
          await request(path + "/report", "POST");
          reported.add(post.id);
          render();
          status.textContent = strings.reportOk;
        }
        confirmation = null;
        if (dialog.open) dialog.close();
        object.focus({ preventScroll: true });
      } catch {
        if (!signal.aborted) description.textContent = strings.failed;
      } finally {
        control.disabled = cancel.disabled = false;
      }
    });
    let width = object.clientWidth;
    function reflow(force = false) {
      if (signal.aborted || !force && width === object.clientWidth) return;
      if (submitting) {
        refitAfterSubmit = true;
        return;
      }
      const writingForm = sheets.querySelector(".gb3-form");
      const focused = document.activeElement;
      const isWritingFocus = writingForm?.contains(focused);
      const selection = focused === writingForm?.elements.message ? [focused.selectionStart, focused.selectionEnd] : null;
      const id = anchor(), writePage = Boolean(writingForm) || slots[index]?.kind === "write";
      width = object.clientWidth;
      segmentCache.clear();
      shownPart.clear();
      settle();
      if (slots.length) rebuild({ id, writePage });
      if (isWritingFocus) {
        const replacement = sheets.querySelector(".gb3-form");
        const control = replacement?.elements[focused.name] || replacement?.querySelector("button[type=submit]");
        control?.focus({ preventScroll: true });
        if (selection) control?.setSelectionRange?.(...selection);
      }
    }
    if ("ResizeObserver" in window) {
      const resized = new ResizeObserver(() => reflow());
      resized.observe(object);
      signal.addEventListener("abort", () => resized.disconnect(), { once: true });
    }
    on(desktop, "change", () => reflow(true));
    on(motion, "change", () => { if (!effects()) settle(); });
    signal.addEventListener("abort", () => { clearTimeout(pending); }, { once: true });
    document.fonts?.ready.then(() => reflow(true));
    load();
  };
})();
