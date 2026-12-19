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

  window.mountGuestbookBook = function mountGuestbookBook(hero, strings, signal, { openComposer, scrollTo }) {
    const zone = document.getElementById("gb3");
    if (!zone || !strings) return;
    const get = id => document.getElementById(id);
    const object = get("gb3-object"), sheets = get("gb3-pages"), turnLayer = get("gb3-leaf-motion");
    const nav = zone.querySelector(".gb3-nav"), prompt = hero.querySelector(".gx-ask");
    const status = get("gb3-status"), dialog = get("gb3-dialog");
    const originalForm = hero.querySelector("form.gbf"), originalInput = get("gx-t");
    const originalConsent = originalForm.elements.xfer, originalMsg = originalForm.querySelector(".msg");
    const send = originalForm.querySelector("button[type=submit]");
    const desktop = matchMedia("(min-width:720px)"), motion = matchMedia("(prefers-reduced-motion:reduce)");
    const local = mine(), added = new Map(), removed = new Set(), reported = new Set();
    let posts = [], slots = [], index = 0, cursor = null;
    let submitting = false;
    // 12/17 동원 '열 때 연결 막기'(처리방침 L1): 책을 열어도 동의 전에는 Cloudflare로 아무 요청도 가지 않음 — 읽기 동의(단추)를 누른 뒤에만 글을 불러옴.
    // 동의는 이 쪽을 다시 열 때까지(메모리) 기억 · 기기 저장소에는 적지 않음 · 글을 보내면(보내기 동의) 같은 받는 곳이라 그 뒤부터는 바로 불러옴
    let reading = false, readState = window.__gbReadOk ? "loading" : "gate", pending = null, confirmation = null, gesture = null, skipTap = false;
    let refitAfterSubmit = false;
    const shownPart = new Map(), segmentCache = new Map();
    const effects = () => !motion.matches && document.documentElement.dataset.motion !== "reduce";
    const step = () => desktop.matches ? 2 : 1;
    const normalized = i => Math.floor(i / step()) * step();
    const last = () => normalized(slots.length - 1), latest = () => normalized(Math.max(0, posts.length - 1));  // 가장 새 글이 있는 쪽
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
        if (!response.ok) throw Object.assign(new Error("request"), { status: response.status, reason: body?.reason, limit: body?.limit, retryAt: body?.retryAt });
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
    function scrollToBook() {
      zone.focus({ preventScroll: true });
      scrollTo(zone, effects());
    }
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

    originalForm.dataset.workerReady = "1";
    send.disabled = !originalInput.value.trim();
    on(originalForm, "input", () => {
      originalMsg.textContent = "";
      originalInput.removeAttribute("aria-invalid");
    });
    on(originalForm, "submit", event => {
      event.preventDefault();
      submit();
    });

    function leaf(slot, side, interactive = true, measuring = null) {
      const page = create("div", "gb3-leaf");
      page.dataset.side = side;
      if (slot) page.dataset.slot = slot.kind;
      const body = create("div", "gb3-leaf-body");
      const folio = create("span", "gb3-folio", slot?.folio == null ? "" : String(slot.folio).padStart(2, "0"));
      page.append(body, folio);
      if (!interactive) page.inert = true;
      if (!slot) return page;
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
      // 12/17 동원 '이것도 없애자' — 책의 '여기에 글 남기기' 칸을 뺌(글쓰기는 첫 화면 칸). 넓은 창은 두 쪽씩이라 홀수면 빈 오른쪽 쪽
      slots = posts.map((post, i) => ({ kind: "post", post, folio: i + 1 }));
      if (!slots.length) slots.push({ kind: "waiting", folio: 1 });
      if (step() === 2 && slots.length % 2 === 1) slots.push({ kind: "blank", folio: slots.length + 1 });
    }
    function position() {
      const labels = slots.slice(index, index + step()).filter(Boolean).map(slot => slot.folio);
      return strings.page.replace("{number}", labels.join("–") || "1");
    }
    const anchor = () => slots[index]?.post?.id || slots[index + (step() - 1)]?.post?.id;
    function rebuild({ latestPage = false, id = null } = {}) {
      slotsForPosts();
      const found = id == null ? -1 : slots.findIndex(slot => slot?.post?.id === id);
      index = latestPage || found === -1 ? latest() : normalized(found);
      render();
    }
    function render() {
      if (readState === "gate" && !posts.length) {
        const pane = create("div", "gb3-initial gb3-gate");
        const text = create("p", "");
        const [head, tail = ""] = strings.gate.split(/[(（]\{privacy\}[)）]/);
        text.append(head);
        const link = document.querySelector(".gb3-privacy a");  // 쓰기 칸의 동의 문장에 있는 '자세히' 링크를 그대로 빌림
        if (link) text.append("(", link.cloneNode(true), ")");
        text.append(tail);
        pane.append(text, button(strings.gateButton, () => { window.__gbReadOk = true; load(); }));
        sheets.replaceChildren(pane);
        sheets.setAttribute("aria-busy", "false");  // 12/18 안내 칸은 기다리는 중이 아님 — 첫 HTML의 true가 남아 화면 읽기 프로그램이 안내 · 단추를 건너뛸 수 있었음(글을 불러오면 load()가 다시 true)
        nav.hidden = true;
        return;
      }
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
        prompt.textContent = strings.promptHero;
        rebuild({ id, latestPage: !older });
        if (older) move(all ? 0 : index - step());
      } catch {
        if (!signal.aborted) {
          if (!older && !posts.length) {
            readState = "failed";
            render();
          } else {
            status.textContent = strings.loadFailed;
            notify(strings.loadFailed, "alert", 4200);
          }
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
        event.target.closest("textarea,input,label,a,.gb3-actions,.gb3-cont")) return;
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
      if (text.length > 150) return "length";  // 읽기(위)는 전에 적힌 긴 글도 보이게 1,000 그대로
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
    /* 12/16 동원 'A안 토스트로' — 진행 표시는 화면 아래 토스트 하나가 '보안 확인 중 → 싣는 중 → 실렸어요'로 이어져요. 읽어 주기는 .msg(role=status)가 그대로 함 */
    let toast = null, toastTimer = 0, toastGone = 0;
    // 12/16 동원 '본인에게 해당되는 내용 띄워주면 되지' — 걸린 제한과 다시 되는 때를 그대로. 서버가 안 알려 주면 두 기준을 함께
    const code429 = error => error.status === 429;
    function failureText(error) {
      const code = reason(error), at = Number(error.retryAt);
      if (code !== "rate" || !Number.isFinite(at)) return strings[code];
      if (error.limit === "minute") return strings.rateMinute.replace("{n}", String(Math.min(60, Math.max(1, Math.ceil((at - Date.now()) / 1000)))));
      if (error.limit === "day") {
        const when = new Date(at), today = when.toDateString() === new Date().toDateString();
        return strings.rateDay.replace("{when}", new Intl.DateTimeFormat(document.documentElement.lang,
          { ...(today ? {} : { month: "long", day: "numeric" }), hour: "numeric", minute: "2-digit" }).format(when));
      }
      return strings[code];
    }
    function showProgress(stage) {
      originalForm.dataset.gb3Progress = stage;
      originalMsg.textContent = strings[stage];
      showToast(strings[stage], stage);
    }
    function notify(text, kind, ms) {  // 결과 한 줄 — kind: published(체크) · alert(!)
      showToast(text, kind);
      hideToast(ms);
    }
    function showToast(text, stage) {
      clearTimeout(toastTimer);
      clearTimeout(toastGone);
      if (!toast?.isConnected) {
        toast = document.createElement("div");
        toast.className = "gb3-toast";
        toast.setAttribute("aria-hidden", "true");
        toast.innerHTML = '<svg viewBox="0 0 44 44" focusable="false"><circle class="track" cx="22" cy="22" r="19"/>'
          + '<circle class="arc" cx="22" cy="22" r="19" pathLength="100"/><circle class="disc" cx="22" cy="22" r="21"/>'
          + '<path class="check" d="M13 22l6 6 12-12" pathLength="1"/><path class="bang" d="M22 12v13M22 32v.1"/></svg><span></span>';
        document.body.append(toast);
        void toast.offsetWidth;  // 처음 뜰 때도 transition이 걸리게
      }
      toast.dataset.stage = stage;
      fill(stage, text);
      toast.classList.add("on");
    }
    /* 12/17 동원 '퍼센트로' — 진짜 진행률은 알 수 없어 단계마다 목표(확인 60 · 적기 95 · 끝 100)까지 차오름 */
    let pct = 0, pctFrame = 0;
    function fill(stage, label) {
      cancelAnimationFrame(pctFrame);
      const goal = { checking: 60, publishing: 95, published: 100 }[stage];
      const arc = toast.querySelector(".arc"), span = toast.querySelector("span");
      if (goal === undefined) { span.textContent = label; return; }
      if (stage === "checking") pct = 0;
      const still = matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.dataset.motion === "reduce";
      const tick = () => {
        pct = still ? goal : Math.min(goal, pct + Math.max((goal - pct) * (stage === "published" ? .3 : .025), .12));
        arc.style.strokeDashoffset = String(100 - pct);
        span.textContent = stage === "published" ? label : label + " · " + Math.round(pct) + "%";
        if (pct < goal && toast?.isConnected) pctFrame = requestAnimationFrame(tick);
      };
      tick();
    }
    function hideToast(delay = 0) {
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => {
        const node = toast;
        if (!node) return;
        node.classList.remove("on");
        toastGone = setTimeout(() => node.remove(), 500);
      }, delay);
    }
    signal.addEventListener("abort", () => { clearTimeout(toastTimer); clearTimeout(toastGone); toast?.remove(); }, { once: true });
    on(originalForm, "gb:limit", event => { if (!submitting) notify(event.detail || strings.length, "alert", 3000); });
    function holdPublished() {
      return new Promise(resolve => {
        const timer = setTimeout(finish, 800);
        function finish() {
          clearTimeout(timer);
          signal.removeEventListener("abort", finish);
          resolve();
        }
        signal.addEventListener("abort", finish, { once: true });
      });
    }
    async function submit() {
      if (submitting) return;
      const form = originalForm, input = originalInput, checkbox = originalConsent, message = originalMsg;
      const text = input.value.trim();
      delete form.dataset.gb3Toasted;  // 다음 안내(동의 · 빈 글)는 칸 곁에 보이게
      const failure = validate(text, checkbox);
      if (failure) {
        message.textContent = strings[failure];
        const control = failure === "needConsent" ? checkbox : input;
        control.setAttribute("aria-invalid", "true");
        control.focus({ preventScroll: true });
        return;
      }
      settle();
      submitting = true;
      send.disabled = true;
      input.readOnly = true;
      originalForm.dataset.workerReady = "0";
      showProgress("checking");
      try {
        const token = await challenge(form.querySelector(".gb3-challenge"), zone.dataset.sitekey, signal);
        showProgress("publishing");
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
        showProgress("published");
        await holdPublished();
        form.reset();
        if (signal.aborted) return;
        originalInput.removeAttribute("aria-invalid");
        originalInput.blur();
        originalForm.classList.remove("op");
        originalForm.querySelector(".gx-pill").classList.remove("open");
        originalMsg.textContent = "";
        prompt.textContent = strings.promptHero;
        rebuild({ latestPage: true });
        status.textContent = saved ? "" : strings.storage;  // 읽어 주기용(화면엔 토스트) · 성공 말은 토스트 한 곳만
        scrollToBook();
        window.__gbReadOk = true;  // 글을 보낼 때 이미 같은 받는 곳(Cloudflare)으로의 전송에 동의하셨으므로 나머지 글도 이어서 불러옴
        if (readState === "gate") load();
        if (saved) hideToast(500);  // 책에 닿기 전에 사라져 넘김 단추를 가리지 않게
        else notify(strings.storage, "alert", 4200);
      } catch (error) {
        hideToast();
        if (!signal.aborted) {
          const text = failureText(error);
          message.textContent = text;
          form.dataset.gb3Toasted = "1";
          notify(text, "alert", code429(error) ? 7000 : 4200);
          input.setAttribute("aria-invalid", "true");
          if (input.isConnected) input.focus({ preventScroll: true });
        }
      } finally {
        delete form.dataset.gb3Progress;
        submitting = false;
        input.readOnly = false;
        originalForm.dataset.workerReady = "1";
        send.disabled = !originalInput.value.trim();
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
      const { kind, post } = confirmation, mine = confirmation, control = event.currentTarget;  // mine: 12/18 요청 중 Esc로 닫고 다른 글 창을 열어도 이 요청이 새 창을 닫지 않게
      const description = get("gb3-dialog-description");
      const cancel = get("gb3-cancel");
      control.disabled = cancel.disabled = true;
      let done = "";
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
          if (!posts.length && readState !== "ready") load();
          else {
            // 12/18 지운 글이 보던 쪽 첫 칸이면 anchor()가 지운 글을 가리켜 맨 끝 쪽으로 튀었음 → 지운 글을 뺀 가장 가까운 글(뒤쪽 먼저, 없으면 앞쪽)을 기준으로
            const keep = anchor() !== post.id ? anchor()
              : [...slots.slice(index), ...slots.slice(0, index).reverse()].map(slot => slot?.post?.id).find(id => id && id !== post.id);
            rebuild({ id: keep });
          }
          done = strings.deleteOk;
        } else {
          await request(path + "/report", "POST");
          reported.add(post.id);
          render();
          done = strings.reportOk;
        }
        if (confirmation === mine) {
          confirmation = null;
          if (dialog.open) dialog.close();
        }
        if (!dialog.open) object.focus({ preventScroll: true });
        status.textContent = done;  // 읽어 주기용
        notify(done, "published", 2600);  // 팝업이 닫힌 뒤에 — 열려 있으면 팝업 뒤에 가려짐
      } catch {
        if (!signal.aborted) {
          if (confirmation === mine && dialog.open) description.textContent = strings.failed;
          else notify(strings.failed, "alert", 4200);  // 창을 이미 닫았거나 다른 글 창이 열려 있으면 토스트로
        }
      } finally {
        control.disabled = cancel.disabled = false;
      }
    });
    let width = object.clientWidth, height = object.clientHeight;
    function reflow(force = false) {
      if (signal.aborted || !force && width === object.clientWidth && height === object.clientHeight) return;
      if (submitting) {
        refitAfterSubmit = true;
        return;
      }
      const id = anchor();
      width = object.clientWidth;
      height = object.clientHeight;
      segmentCache.clear();
      shownPart.clear();
      settle();
      if (slots.length) rebuild({ id });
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
    if (readState === "gate") render();
    else load();
  };
})();

// namdongwon.com — 움직임 C(큰 장면 + 결) · 사진 넘기기 · 문의 폼
// 장면: 문(첫 방문 한 번) · 탁본 · 기록 / 결: 이름을 자모로 쳐 나감 · 칸 요소가 차례로 떠오름 · 맨 위 띠 — 칸 사이 셔터는 10/25 뺌
// '동작 줄이기'를 켠 사람과 IntersectionObserver가 없는 브라우저는 움직임 없이 다 보이게 둔다
(() => {
  // ── 페이지 이어 받기(11/21 B — Hotwire Turbo, 동원 버튼 "Hotwire Turbo (권장)"): 소개 ↔ 시집은 페이지를 새로 받지 않고 body만 갈아 끼움.
  // 아래 boot()가 지금 페이지의 기능을 붙이고, 돌려주는 함수가 떼어 냄 — 처음 열 때 한 번 · Turbo가 body를 바꿀 때마다 떼고 다시 붙임.
  // 창(window) · 문서(document)에 붙이는 듣기는 모두 signal로 묶어 한 번에 떼고(겹쳐 쌓이지 않게) · 도는 타이머 · 관찰자 · 그리기 고리도 함께 멈춤.
  // 요소에 붙인 듣기는 요소가 body와 함께 버려져 따로 뗄 것이 없음
  const ASSET = document.currentScript ? new URL("./", document.currentScript.src).href : "assets/";
  // 12/18 동원 '③ 국외로… 나오면서 그라데이션 줄은 좋은데 사라질 때 너무 툭 끊겨' — 이동한 줄의 옅은 바탕(.hit)이 올 때는 1.4초에 번지는데(.hit 안의 transition)
  // 클래스를 떼면 그 transition도 같이 사라져 툭 꺼졌음 → 뗄 때 요소에 transition을 잠깐 직접 달아 같은 1.4초로 사라지게(움직임 줄이기면 바로)
  const flashHit = el => {
    el.classList.add("hit");
    setTimeout(() => {
      const still = document.documentElement.getAttribute("data-motion") === "reduce" || matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (!still) { el.style.transition = "background 1.4s ease"; setTimeout(() => { el.style.transition = ""; }, 1500); }
      el.classList.remove("hit");
    }, 1600);
  };
  const boot = (via = false) => {  // via: Turbo로 갈아 끼워 연 페이지
  const AC = new AbortController(), SIG = AC.signal, IV = [], OB = [], OFF = [];
  let dead = false;
  const o_ = o => (o === undefined ? { signal: SIG } : typeof o === "boolean" ? { capture: o, signal: SIG } : { ...o, signal: SIG });
  const on = (tg, t, f, o) => tg.addEventListener(t, f, o_(o));
  const addEventListener = (t, f, o) => window.addEventListener(t, f, o_(o));  // eslint-disable-line no-shadow
  const docOn = (t, f, o) => document.addEventListener(t, f, o_(o));
  const setInterval = (f, ms) => { const i = window.setInterval(f, ms); IV.push(i); return i; };  // eslint-disable-line no-shadow
  const requestAnimationFrame = f => window.requestAnimationFrame(t => { if (!dead) f(t); });  // eslint-disable-line no-shadow
  const track = C => C && class extends C { constructor(...a) { super(...a); OB.push(this); } };
  const MutationObserver = track(window.MutationObserver), IntersectionObserver = track(window.IntersectionObserver), ResizeObserver = track(window.ResizeObserver);  // eslint-disable-line no-shadow
  const H = document.documentElement;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches || H.getAttribute("data-motion") === "reduce";  // 판권면 '움직임 줄이기' 스위치(11/1 밤)도 같은 값
  const motion = !reduce && "IntersectionObserver" in window;
  const revisit = H.classList.contains("seen");  // 다시 온 방문(head 스크립트 — 이 기기에 문 장면을 본 표시가 있음): 첫 화면 이름 · 책 · 창살 빛을 처음부터 머문 자리로(10/27 숨 재기 3)
  const home = document.querySelector("#home");
  // 영어판(10/24): 안내 문구는 쪽에 실린 ui 글(content/ui.json → 빌드)에서 — 없으면 한국어 그대로.
  // 그림 자리는 이 스크립트가 있는 assets 폴더 기준(영어판은 한 칸 아래 폴더라 "assets/…"로는 못 찾음)
  const UI = (() => { try { return JSON.parse(document.getElementById("ui").textContent); } catch (x) { return {}; } })();
  const uiText = (k, d, v = {}) => (UI[k] || d).replace(/\{(\w+)\}/g, (m, n) => (n in v ? v[n] : m));
  // 불러오는 중 고리(11/6 동원 "로딩중인 게 있다면 이런 표시" → 목업 불러오는중표시시안_v1 → "B로 가자" — '맨 위로' · 당겨서 새로 고침과 같은 먹 고리) — 화면 읽기에는 숨김(곁의 글 · 상태 줄이 알림)
  const spinEl = (extra = "") => { const x = document.createElement("span"); x.className = "spin" + (extra ? " " + extra : ""); x.setAttribute("aria-hidden", "true"); return x; };
  const { gaShare, shareOrCopy } = window.ndwShare;
  // 화면에 한 번 들어오면 fn을 부르고 그만 봄
  const once = (els, fn, opt) => {
    const io = new IntersectionObserver(es => es.forEach(e => {
      if (e.isIntersecting) { io.unobserve(e.target); fn(e.target); }
    }), opt);
    els.forEach(el => io.observe(el));
  };

  // 이름 — 커서와 함께 자모로 쳐 나감(10/24). 치는 차례는 build.py가 data-type에 적어 둠(그 글자들이 줄인 글꼴에 들어가게).
  const nameEl = home && home.querySelector(".name");
  let typeName = () => {};
  if (motion && !revisit && nameEl && nameEl.dataset.type) {
    const steps = nameEl.dataset.type.split("|"), full = nameEl.textContent;
    nameEl.textContent = "";
    const sr = document.createElement("span");
    sr.className = "sr";
    sr.textContent = full;
    const out = document.createElement("span");
    out.setAttribute("aria-hidden", "true");
    const caret = document.createElement("i");
    caret.className = "caret";
    caret.setAttribute("aria-hidden", "true");
    nameEl.append(sr, out, caret);
    typeName = () => {
      let i = 0;
      const next = () => {
        out.textContent = steps[i++];
        if (i < steps.length) setTimeout(next, 105);
        else setTimeout(() => caret.classList.add("off"), 1200);
      };
      next();
    };
  }
  if (nameEl) nameEl.classList.add("ty");

  // 서 있는 책(10/24) — 26°로 서 있고, 옆으로 밀면 돌아가 책등·뒤표지, 놓으면 제자리. 첫 화면 책과 시집 칸 책 카드가 같은 손맛(10/25 시집 칸 A 손으로만)
  // 첫 화면 책은 누르기 · 키보드로도(10/27 점검 a11y 10 — 끌기로만 되던 것): 살짝 누르기 · Enter · Space는 TAP대로, ← → 는 한 면씩
  const TAP = "step";  // "step" 누를 때마다 한 면씩(그 면에 머묾 — 10/27 동원 "내가 버튼 누를 때마다 옆모습 뒷모습 보여주는 거로 바꾸자") · "around" 한 바퀴(책등 · 뒤표지를 차례로 보이고 제자리 — 처음 고른 A)
  const turnable = (bk, keys) => {
    const b = bk.querySelector(".b"), REST = 26, FACES = [REST, 90, 180 + REST];  // 앞표지 · 책등 · 뒤표지 각도
    let ry = REST, run = 0, drag = null, face = 0, seq = 0;
    const set = v => { ry = v; b.style.setProperty("--ry", v.toFixed(2) + "deg"); };
    const take = () => {  // CSS가 잡고 있던 각도(처음 자세·4초 안전 장치)를 그대로 넘겨받음 — 시집 칸 책은 처음부터 on이라 26°에서 시작
      if (bk.classList.contains("on")) return;
      set(parseFloat(getComputedStyle(b).getPropertyValue("--ry")) || REST);
      bk.classList.add("on");
    };
    const tween = (to, ms, done) => {
      const from = ry, t0 = performance.now(), id = ++run;
      const step = now => {
        if (id !== run) return;
        const p = Math.min(1, (now - t0) / ms);
        set(from + (to - from) * (1 - Math.pow(1 - p, 4)));
        if (p < 1) requestAnimationFrame(step); else if (done) done();
      };
      requestAnimationFrame(step);
    };
    const go = (f, ms = 700, done) => {  // f번째 면으로 — 도는 쪽 그대로(뒤표지 다음 앞표지는 한 바퀴 더 돌아 제자리)
      take();
      const n = FACES.length, next = ((f % n) + n) % n, fwd = f >= face;
      let to = FACES[next];
      if (fwd) while (to <= ry + 1) to += 360; else while (to >= ry - 1) to -= 360;
      face = next;
      const end = () => { set(FACES[next]); if (done) done(); };
      if (reduce) end(); else tween(to, ms, end);
    };
    const around = () => {  // 한 바퀴 — '움직임 줄이기'면 한 면씩
      if (reduce) return go(face + 1);
      const id = ++seq, k = face, hold = (ms, f) => setTimeout(() => { if (id === seq) f(); }, ms);
      go(k + 1, 650, () => hold(450, () => go(k + 2, 750, () => hold(550, () => go(k + 3, 900)))));
    };
    const press = () => { if (TAP === "around") around(); else { seq++; go(face + 1); } };
    bk.addEventListener("pointerdown", e => {
      if (e.button) return;
      take();
      run++;
      seq++;
      drag = { x: e.clientX, ry, t: performance.now() };
      bk.classList.add("drag");
      try { bk.setPointerCapture(e.pointerId); } catch {}
    });
    bk.addEventListener("pointermove", e => { if (drag) set(drag.ry + (e.clientX - drag.x) * 0.9); });
    const up = e => {
      if (!drag) return;
      const tap = keys && e.type === "pointerup" && Math.abs(e.clientX - drag.x) < 6 && performance.now() - drag.t < 350;  // 살짝 누름
      drag = null;
      bk.classList.remove("drag");
      if (tap) return press();
      face = 0;
      if (reduce) set(REST);
      else tween(REST, 1100);
    };
    bk.addEventListener("pointerup", up);
    bk.addEventListener("pointercancel", up);  // 세로로 밀어 화면이 넘어가면 브라우저가 가져감 → 제자리
    if (keys) {
      bk.addEventListener("keydown", e => {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); press(); }
        else if (e.key === "ArrowRight" || e.key === "ArrowLeft") { e.preventDefault(); seq++; go(face + (e.key === "ArrowRight" ? 1 : -1)); }
      });
      bk.addEventListener("blur", () => { if (!face) return; seq++; face = 0; if (reduce) set(REST); else tween(REST, 900); });  // 다른 데로 가면 제자리
    }
    return { turnIn: () => { if (!drag) { take(); tween(REST, 1000); } }, back: () => { if (!drag) { seq++; go(2, 1400); } } };
  };
  // 첫 화면 책만 처음에 책등이 보이게 비스듬히(78°) 서 있다가 26°로 돌아섬. 돌아서는 때는 문 장면이 정함
  // (첫 방문: 문이 열리고 0.9초 뒤 — 표지가 0.6초부터 0.8초 동안 떠오르니 거의 다 보인 뒤 / 다시 온 사람: 책이 화면에 들어오면)
  const bk = home && home.querySelector(".bk");
  let bookIn = () => {};
  if (bk) {
    const t = turnable(bk, true);
    if (motion) bookIn = t.turnIn;
    // 메뉴 '시집 뒷면' 카드(book/#back — 11/17 동원 시안 'A 바로 뒷면'): 앞표지로 서는 대신 곧장 뒤표지로 돌아 섬
    // 처음 온 사람(문 장면 · 화면에 들어올 때)은 bookIn 자리에서, 다시 온 사람(책이 처음부터 서 있음)은 0.25초 뒤 · 움직임 줄이기면 바로 그 면으로
    // 주소의 #back은 그대로 둠 — 열리는 도중에 지우면 쪽 겹쳐 바뀜(뷰 트랜지션)이 끊김(11/17 실측 InvalidStateError) · 새로 고쳐도 뒷면으로(그 주소가 곧 뒷면)
    if (location.hash === "#back") {
      if (motion) bookIn = t.back;
      if (!motion || revisit) setTimeout(t.back, motion ? 250 : 0);
    }
    docOn("click", ev => {  // 시집 페이지에서 그 카드를 누르면(쪽이 새로 열리지 않음) — 첫 화면으로 올라가며 뒤표지로
      const a = ev.target.closest('a[href$="#back"]');
      if (!a || ev.button !== 0 || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return;
      const to = new URL(a.href, location.href);
      if (to.pathname !== location.pathname) return;
      ev.preventDefault();
      if (location.hash !== "#back") history.pushState(null, "", to.pathname + "#back");
      home.scrollIntoView({ behavior: reduce ? "auto" : "smooth" });
      setTimeout(t.back, reduce ? 0 : 350);
    });
  }
  const cardBook = document.querySelector(".pbook .bk");  // 시집 칸 책 카드 — 들어올 때 돌아서지 않고 만질 때만(10/25 A) · 누르기 · 키보드도 첫 화면 책과 같게(10/27 동원 "시집 칸에 있는 책도 똑같이")
  if (cardBook) turnable(cardBook, true);

  // ① 문 — 첫 방문 한 번만(head의 스크립트가 html.intro를 붙였을 때). 문이 열리는 순간 이름이 나타남
  // 글꼴은 문 글자 · 큰 제목에 쓰는 것만, 0.8초까지만 기다림 — 글꼴이 늦으면 검은 문 앞에서 오래 서 있게 되므로(늦게 온 글꼴은 그 뒤에 바뀌어 들어옴).
  // 모든 글꼴(document.fonts.ready)을 기다리면 아래 칸의 통째 판까지 기다리게 됨 — 한국어판은 둘 다 첫 화면 작은 판이라 곧 옴(10/27 B)
  const door = document.querySelector(".door");
  if (H.classList.contains("intro") && door && motion) {
    // 문 글자는 첫 화면 제목과 같은 자리 · 크기 · 두 줄 · 글꼴로(10/29 동원 '한 컷으로' — 새 눈 비평 그 밖 5): 문이 갈라지며 흰 글자가 같은 자리의 먹 글자로 남는 한 컷.
    // 전엔 가운데 21px 한 줄이라 문이 열리면 글자가 바뀌어 보였음. 아래 글꼴 기다리기(want)도 이 모양으로 잼
    const ht = home && home.querySelector(".ht");
    const alignDoor = () => {
      if (!ht || !door.isConnected) return;
      const r = ht.getBoundingClientRect(), s = getComputedStyle(ht);
      door.querySelectorAll(".t").forEach(t => {
        t.innerHTML = ht.innerHTML;
        Object.assign(t.style, { top: r.top + "px", paddingLeft: r.left + "px", fontFamily: s.fontFamily, fontWeight: s.fontWeight, fontSize: s.fontSize, lineHeight: s.lineHeight, letterSpacing: s.letterSpacing });
      });
      door.classList.add("hd");
    };
    alignDoor();
    addEventListener("resize", alignDoor, { passive: true });
    // 글꼴 목록의 맨 앞 하나만 — fonts.load는 목록에 든 가족을 모두 받으므로, 통째로 넘기면 뒤의 통째 판(BMJ 보통 90KB)까지 기다림[실측 10/27 — 문 열림 3.9초]
    const face = el => { const s = getComputedStyle(el); return document.fonts.load(`${s.fontStyle} ${s.fontWeight} ${s.fontSize} ${s.fontFamily.split(",")[0]}`, el.textContent); };
    const want = document.fonts ? Promise.all([door.querySelector(".t"), home && home.querySelector(".ht")].filter(Boolean).map(face)).catch(() => {}) : Promise.resolve();
    let opened = false;
    const openDoor = () => {  // 문 열림 — 이름은 0.15초 · 책은 0.9초 뒤로 겹쳐 두고, 1.4초 뒤 문을 걷어 냄
      if (opened) return;
      opened = true;
      ["wheel", "touchmove", "keydown", "pointerdown"].forEach(k => removeEventListener(k, early, true));
      door.classList.add("open");
      H.classList.add("opened");
      home.classList.add("go");
      setTimeout(typeName, 150);
      setTimeout(bookIn, 900);
      setTimeout(() => { door.remove(); H.classList.remove("intro"); }, 1400);
    };
    // 기다리지 않는 사람(10/27 숨 재기 2) — 문이 덮은 동안 누르기 · 스크롤 · 키는 문을 바로 엶. 그 손짓은 문 뒤 쪽에 닿지 않게:
    // 스크롤은 막고, 누름은 뒤따르는 click까지 삼킴(문이 열리며 손가락 밑에 링크가 드러나도 눌리지 않게 — 0.6초 안에 오지 않으면 풀어 둠)
    const SCROLL_KEYS = [" ", "PageDown", "PageUp", "ArrowDown", "ArrowUp", "End", "Home"];
    const eat = ev => { ev.preventDefault(); ev.stopPropagation(); removeEventListener("click", eat, true); };
    const early = ev => {
      if (opened || (ev.type === "keydown" && (ev.metaKey || ev.ctrlKey || ev.altKey))) return;  // 브라우저 단축키는 그대로
      if (ev.type === "wheel" || ev.type === "touchmove" || SCROLL_KEYS.includes(ev.key)) ev.preventDefault();
      if (ev.type === "pointerdown") {
        addEventListener("click", eat, true);
        setTimeout(() => removeEventListener("click", eat, true), 600);
      }
      openDoor();
    };
    ["wheel", "touchmove", "keydown", "pointerdown"].forEach(k => addEventListener(k, early, { capture: true, passive: false }));
    Promise.race([want, new Promise(r => setTimeout(r, 800))]).then(() => {
      if (opened) return;
      // 첫 화면이 3초 안에 다 서게(10/24 B) — 문 열림 1.55 → 1.1초, 나머지는 그 뒤로 겹쳐 둠
      setTimeout(() => { if (!opened) door.classList.add("on"); }, 200);
      setTimeout(() => { if (!opened) door.classList.add("lit"); }, 800);
      setTimeout(openDoor, 1100);
    });
  } else {
    H.classList.remove("intro");
    // 한 문장이 숨은 채로 한 번 그려진 뒤에 'go'를 붙여야 흐림 → 또렷이 보임(같은 순간에 붙이면 그냥 나타남 — 10/24 실측)
    if (home) requestAnimationFrame(() => requestAnimationFrame(() => home.classList.add("go")));
    // 다시 온 사람: 글꼴을 0.8초까지만 기다렸다가 바로 침
    Promise.race([document.fonts ? document.fonts.ready : Promise.resolve(), new Promise(r => setTimeout(r, 800))]).then(() => setTimeout(typeName, 150));
    if (bk && motion && !revisit) once([bk], () => setTimeout(bookIn, 250));
  }

  let isStepScrolling = () => false;
  // 결 — 칸 요소들이 화면에 들어오면 차례로 떠오름(시·기록은 장면이 맡음)
  if (motion) {
    const aboutIntro = [...document.querySelectorAll("#me.hub .hi > :is(.label, .h2, .bio)")];
    const toc = document.querySelector("#toc.bx-toc");
    const tocItems = toc ? [...toc.querySelectorAll(".toc-h, .bx-part, .toc-tail")] : [];
    const grouped = new Set([...aboutIntro, ...tocItems]);
    const sels = ["main :is(section,article) > .label", "#poem .h2", ".pbook", "#me .h2", ".tagl", ".bio", ".years li", ".now", "#photo .head", "#photo .caps",
      "#photo .nav2", ".bhead", ".btext", ".btoc h3", ".btoc .parts > div", ".btoc .parts > details", ".btoc .tail", ".ch2", ".big", ".vt", ".sub", ".toc li", ".empty", ".pastnone", "#contact .h2", ".lead", ".ask > *", ".sns", ".colo", "#palette .h2", ".pal", ".pk"];
    const seen = new Set(grouped);
    sels.forEach(sel => document.querySelectorAll(sel).forEach(el => {
      if (seen.has(el)) return;
      seen.add(el);
      el.classList.add("rv");
      el.style.setProperty("--i", Math.max(0, [...el.parentElement.children].filter(c => c.matches(sel)).indexOf(el)));
    }));
    // Turbo가 되돌린 DOM에 .rv가 이미 붙어 있어도 묶음은 이쪽 관찰자에서 빼요.
    once([...document.querySelectorAll(".rv, .nt")].filter(el => !grouped.has(el)),
      el => el.classList.add("in"), { rootMargin: "0px 0px -8% 0px" });  // .nt — '준비 중' 점은 보일 때 세 번만 숨 쉼

    const revealTogether = items => {
      let revealed = false, waiting = false, lastY = 0;
      const reveal = () => {
        if (revealed) return;
        revealed = true;
        observer.disconnect();
        items.forEach(el => el.classList.add("in"));
      };
      const whenStill = () => {
        if (revealed) return;
        // 한 칸 이동과 탭의 부드러운 스크롤이 제목을 지나가는 동안에는 등장을 기다려요.
        if (isStepScrolling() || scrollY !== lastY) {
          lastY = scrollY;
          requestAnimationFrame(whenStill);
          return;
        }
        waiting = false;
        if (items.some(el => {
          const r = el.getBoundingClientRect();
          return r.top < innerHeight && r.bottom > 0;
        })) reveal();
      };
      const observer = new IntersectionObserver(entries => {
        if (waiting || !entries.some(entry => entry.isIntersecting)) return;
        waiting = true;
        lastY = scrollY;
        requestAnimationFrame(whenStill);
      }, { rootMargin: "0px 0px -8% 0px" });
      items.forEach((el, i) => {
        el.classList.add("rv");
        el.style.setProperty("--i", i);
        observer.observe(el);
      });
      return reveal;
    };
    if (aboutIntro.length) revealTogether(aboutIntro);

    if (toc && !/^#t\d+$/.test(location.hash)) {
      const reveal = revealTogether(tocItems);
      const showRows = () => {
        tocItems.forEach(el => el.classList.remove("rv"));
        reveal();
      };
      // 찾기나 깊은 링크로 곧바로 가면 해당 제목을 바로 읽을 수 있게 해요.
      docOn("bx-goto", event => { if (/^#t\d+$/.test(event.detail)) showRows(); });
      addEventListener("hashchange", () => { if (/^#t\d+$/.test(location.hash)) showRows(); });
      on(toc, "focusin", event => {
        if (event.target.matches(".bx-part li, .toc-tail li")) showRows();
      });
    } else {
      tocItems.forEach(el => el.classList.remove("rv"));
    }
  }

  // ④ 소개 허브(11/23 동원 "소개는 B랑 C 합치면" → 시안 기준/브랜드 시안/소개허브시안_v2/BC_합침 · "둘 다 넣어"):
  // 연도 롤 — 큰 연도가 화면 가운데선을 지나면 왼쪽(휴대폰은 위 띠) 연도의 바뀐 자리만 0.4초 굴러 바뀜(왼쪽 자리부터 45ms) · 눈금을 누르면 그 해로
  // 가운데 실 — 스크롤만큼 먹색으로 차오름(화면 55%까지) · 실 끝(첫 문 위 선)에 닿으면 매듭 → 선이 가운데서 양옆으로 → 첫 문 그림이 가운데 틈에서 열림
  // 큰 연도 — 숫자가 마스크 아래에서 60ms씩 · 문 2~4 — 화면에 18% 들어오면 열림. 움직임 줄이기면 다 펼친 채(실 표시만 스크롤 따라)
  (() => {
    const hub = document.querySelector("#me.hub");
    if (!hub) return;
    const yt = hub.querySelector(".yt"), flow = hub.querySelector(".hflow"), thread = hub.querySelector(".thread");  // 12/13 연표 한 장(.yt)
    const g1 = hub.querySelector(".gps"), gates = g1 ? [g1] : [];  // 12/13 갈래 다섯 칸(.gps) — 실 끝 · 나타남 · 넘김 자리
    // 갈래 다섯 칸 — 마우스를 올리거나 초점을 받은 칸이 넓어짐(11/28 '툭 끊기는 바뀜 없게' — 넓이는 CSS가 0.6초에 이음)
    const cells = g1 ? [...g1.querySelectorAll(".gp")] : [];
    // 12/14 동원 "마우스 오버 되면 사진 크기가 커지거든 이정도의 비율로 다른 4개도 똑같이" — 사진 칸은 폭이 넓어지며 그림이 덮어 채우느라 커짐.
    // 그 커지는 비율을 지금 화면 크기로 셈해 --gz에 두고, 나머지 네 칸의 그림이 같은 비율로 커짐(CSS). 2.9 = .gp.on의 flex-grow · 1.03 = 올림 때 그림 배율
    const zoom = () => {
      const row = g1.querySelector(".gps-row"), n = cells.length, im = g1.querySelector(".gp-photo img");
      if (!row || innerWidth < 768 || n < 2) return;
      const box = row.getBoundingClientRect(), free = box.width - (parseFloat(getComputedStyle(row).columnGap) || 0) * (n - 1);
      const ar = im && im.naturalWidth ? im.naturalWidth / im.naturalHeight : .75, tall = w => Math.max(w / ar, box.height);
      row.style.setProperty("--gz", (tall(free * 2.9 / (1.9 + n)) / tall(free / n) * 1.03).toFixed(3));
      row.style.setProperty("--rw", `${(free / n).toFixed(1)}px`);  // 쉬는 칸 폭 — 사진 그림의 가장 작은 폭(칸이 넓어져도 덮어 채우기가 따로 키우지 않게)
    };
    if (g1) { zoom(); addEventListener("resize", zoom, { passive: true }); }
    cells.forEach(a => {
      const open_ = () => { zoom(); cells.forEach(x => x.classList.toggle("on", x === a)); };
      a.addEventListener("pointerenter", ev => { if (ev.pointerType === "mouse") open_(); });
      a.addEventListener("focus", open_);
    });
    // 12/13 동원 "마우스를 띄면 저 아름다울 남도 다른 것들 크기처럼 돌아가야할 거 같은데" — 마우스(초점)가 다섯 칸을 벗어나면 모두 같은 폭으로(처음에도 같은 폭 · 넓이는 CSS가 0.6초에 이음)
    const row_ = g1 && g1.querySelector(".gps-row"), rest_ = () => cells.forEach(x => x.classList.remove("on"));
    if (row_) {
      row_.addEventListener("pointerleave", ev => { if (ev.pointerType === "mouse" && !row_.querySelector(":focus-visible")) rest_(); });
      row_.addEventListener("focusout", ev => { if (!row_.contains(ev.relatedTarget)) rest_(); });
    }
    if (!yt || !g1 || !thread) return;
    if (motion) hub.classList.add("mo");
    else { yt.classList.add("in"); gates.forEach(g => g.classList.add("in")); }
    // 12/13 동원 "이거 위에 꼬다리 이 상자 위에까지 연결해줘" — 실은 다섯 칸 윗선(.gps-row)까지(전엔 칸을 감싼 자리 .gps 위에서 끊겨 칸과 사이가 빔)
    // 12/13 동원 "이 선 끊지말고 계속 연결 해야지" — 첫 화면 선(.hi-line) 끝 점에서 바로 이어 다섯 칸 윗선까지 한 줄(전엔 점과 연표 사이가 비었음)
    const layout = () => {
      const ft = flow.getBoundingClientRect().top, hl = hub.querySelector(".hi-line"), up = hl ? Math.max(0, ft - hl.getBoundingClientRect().bottom) : 0;
      thread.style.top = -up + "px";
      thread.style.height = Math.max(0, (g1.querySelector(".gps-row") || g1).getBoundingClientRect().top - ft + up) + "px";
    };
    addEventListener("resize", layout);
    if (window.ResizeObserver) new ResizeObserver(layout).observe(hub);
    if (document.fonts) document.fonts.ready.then(() => { if (!dead) layout(); });
    if (motion) {
      // 12/13 동원 "그 밑에는 동작 안 하거든? 스크롤 내릴 때마다 동작하게 해줘" — 전엔 화면에 살짝 걸리자마자 한 번만 켜서, 다음 연도는 도착 전에 이미 끝나 있었음.
      // 이제 가운데(연도) · 위쪽 45%(다섯 칸)에 올 때 켜고, 화면에 35% 아래만 남으면 꺼서 다시 올 때 또 움직임
      // 12/13 동원 "푸터 갔다가 위로 올리면 빈칸이야" — 켜는 눈(위 45%)과 끄는 눈(화면 35%)을 따로 두었는데, 바닥글에서 다섯 칸 아랫선이 화면 맨 위에 딱 닿으면
      // 켜는 눈은 '아직 보이는 중'으로 남아 돌아와도 다시 켜지 않았음 → 눈 하나로: 칸의 30% 넘게 보이면 켜고 20% 아래면 끔
      const replay = els => {
        const io = new IntersectionObserver(es => es.forEach(x => {
          if (x.intersectionRatio > .3) x.target.classList.add("in");
          else if (x.intersectionRatio < .2) x.target.classList.remove("in");
        }), { threshold: [0, .2, .31, .5] });
        els.forEach(el => io.observe(el));
        OFF.push(() => io.disconnect());
      };
      replay([yt]);
      replay(gates);
    }
    // 12/13 동원 "걸어온 길 눌렀는데 왜 이게 처음에 나와" — #y1은 1995 줄 글자를 화면 맨 위에 붙여 2013이 먼저 보였음. 연도 링크(메뉴 · 찾기 · 주소)는 연표 한 장이 화면 가운데에 오게
    const toYear = (id, soft) => {
      const el = document.getElementById(id), yr = el && el.closest(".hub .yt");
      if (!yr) return false;
      scrollTo({ top: yr.getBoundingClientRect().top + scrollY + yr.offsetHeight / 2 - innerHeight / 2, behavior: soft && motion ? "smooth" : "auto" });
      return true;
    };
    docOn("click", ev => {
      const a = ev.target.closest && ev.target.closest('a[href*="#y"]');
      if (!a || ev.button !== 0 || ev.metaKey || ev.ctrlKey || ev.shiftKey) return;
      const u = new URL(a.href, location.href), m = /^#(y\d+)$/.exec(u.hash);
      if (m && u.origin === location.origin && u.pathname === location.pathname && toYear(m[1], true)) ev.preventDefault();
    });
    const h0 = /^#(y\d+)$/.exec(location.hash);
    if (h0) (document.fonts ? document.fonts.ready : Promise.resolve()).then(() => requestAnimationFrame(() => { if (!dead) toYear(h0[1], false); }));
    // 12/13 다섯 칸이 화면 위쪽에 있는 동안은 메뉴 아래 흰 안개(.fog.t 96px)를 걷음 — 칸 윗부분(사진 · 출처 · 준비 중)이 하얗게 가려졌음(동원 캡처)
    const fogOff = new IntersectionObserver(es => H.classList.toggle("gps-top", es[es.length - 1].isIntersecting), { rootMargin: "0px 0px -75% 0px" });
    fogOff.observe(g1);
    OFF.push(() => { fogOff.disconnect(); H.classList.remove("gps-top"); });
    layout();
  })();

  // ② 탁본 — 시 칸 글자는 움직이지 않음(10/27 숨 재기 4 — 한 줄씩 찍힘은 「탁본」 한 장에만, 아래 길게 누르기)

  // ③ 기록 — 캔버스 하나에 칸을 그림(칸을 요소로 만들면 1,559개가 되어 무거움) + 숫자도 같은 네모 점으로(점 숫자).
  // 움직임이 없으면 다 찬 그림과 숫자. 글자 숫자(.n)는 화면 읽기 프로그램용으로 늘 끝 값 그대로
  const rec = document.querySelector(".rec");
  if (rec) {
    const cvs = [...rec.querySelectorAll("canvas.grid")], dots = [...rec.querySelectorAll("canvas.dot-n")];
    // 5×7 점 글꼴(숫자와 쉼표)
    const F = {
      "0": [".###.", "#...#", "#..##", "#.#.#", "##..#", "#...#", ".###."],
      "1": ["..#..", ".##..", "..#..", "..#..", "..#..", "..#..", ".###."],
      "2": [".###.", "#...#", "....#", "...#.", "..#..", ".#...", "#####"],
      "3": ["#####", "...#.", "..#..", "...#.", "....#", "#...#", ".###."],
      "4": ["...#.", "..##.", ".#.#.", "#..#.", "#####", "...#.", "...#."],
      "5": ["#####", "#....", "####.", "....#", "....#", "#...#", ".###."],
      "6": ["..##.", ".#...", "#....", "####.", "#...#", "#...#", ".###."],
      "7": ["#####", "....#", "...#.", "..#..", ".#...", ".#...", ".#..."],
      "8": [".###.", "#...#", "#...#", ".###.", "#...#", "#...#", ".###."],
      "9": [".###.", "#...#", "#...#", ".####", "....#", "...#.", ".##.."],
      ",": ["..", "..", "..", "..", ".#", ".#", "#."]
    };
    const shown = new Map();  // 점 숫자마다 지금 보이는 값
    const tone = k => getComputedStyle(H).getPropertyValue(k).trim();  // 색은 style.css 낱말에서(어두운 모드면 어두운 값)
    // 점 한 칸: 컴퓨터 11px · 휴대폰 8px(10/29 고침 3 — 17 · 12px에서 한 단 작게, 휴대폰 숫자 높이 81 → 53px) — 끝 값(1,121이면 26칸)이 기록 칸 폭에 다 안 들어가면 들어갈 때까지 줄임(10/24, 좁은 화면·태블릿에서 칸을 넘지 않게).
    // 두 숫자는 같은 크기로(넓은 쪽에 맞춤) · 화면 폭이 바뀌면 다시 잼
    const span = c => { const f = (+c.dataset.to).toLocaleString("ko-KR"); return [...f].reduce((n, ch) => n + F[ch][0].length, 0) + f.length - 1; };
    let step = 12;
    const fit = () => {
      const max = innerWidth >= 768 ? 11 : 8, room = rec.clientWidth, cols = Math.max(1, ...dots.map(span));
      step = room ? Math.max(4, Math.min(max, Math.floor((room + 3) / cols))) : max;
    };
    fit();
    // 끝 값의 모양(예: 1,121)에 맞춰 자리를 잡고, 지금 값을 0으로 채워 찍음 — 앞자리 0은 옅게, 꺼진 점은 아주 옅게
    const dot = (c, v) => {
      shown.set(c, v);
      const fmt = (+c.dataset.to).toLocaleString("ko-KR"), dpr = Math.min(2, devicePixelRatio || 1);
      const cell = step - 3;
      const s = String(v).padStart(fmt.replace(/,/g, "").length, "0"), lead = s.length - String(v).length;
      let di = 0;
      const chars = [...fmt].map(ch => (ch === "," ? "," : s[di++]));
      const cols = chars.reduce((n, ch) => n + F[ch][0].length, 0) + chars.length - 1;
      const W = cols * step - 3, Hh = 7 * step - 3;
      c.width = W * dpr;
      c.height = Hh * dpr;
      c.style.width = W + "px";
      c.style.height = Hh + "px";
      const x = c.getContext("2d"), on = tone("--ink"), dim = tone("--dot-lead"), off = tone("--dot-off");
      x.setTransform(dpr, 0, 0, dpr, 0, 0);
      let col = 0, d = 0;
      chars.forEach(ch => {
        const m = F[ch], faint = ch !== "," && d++ < lead;
        for (let r = 0; r < 7; r++) for (let k = 0; k < m[r].length; k++) {
          if (ch === "," && m[r][k] !== "#") continue;  // 쉼표 칸은 꺼진 점 없이 켜진 점만 — 숫자 한 칸('1 ı 1 1 7')이 아니라 부호로 읽히게(10/29 고침 3)
          x.fillStyle = m[r][k] === "#" ? (faint ? dim : on) : off;
          x.fillRect((col + k) * step, r * step, cell, cell);
        }
        col += m[0].length + 1;
      });
    };
    const drawn = new Map();  // 칸 그림마다 지금까지 칠한 칸 수
    // 다 찬 뒤 옅어진 정도(0 먹 → 1 옅은 회색) — 끝의 올해 본 칸(data-y)만 먹으로 남음(10/29 동원 'B 올해만 먹' — 새 눈 비평 고침 3: 차오를 때는 화려하게, 멈추면 옅게)
    let rest = motion ? 0 : 1;
    const grid = c => {
      const W = c.clientWidth, cell = 3, gap = 2, step = cell + gap, cols = Math.max(1, Math.floor((W + gap) / step));  // 칸 3px + 틈 2px(10/29 고침 3 — 6px이면 1,117칸이 휴대폰 208px 먹 덩어리)
      return { W, cell, step, cols, rows: Math.ceil(+c.dataset.n / cols) };
    };
    // 처음부터 다 그림(처음 · 화면 폭이 바뀔 때 · 옅어지는 동안). 선명도는 2배까지만
    const full = (c, n) => {
      const g = grid(c), dpr = Math.min(2, devicePixelRatio || 1);
      drawn.set(c, n);
      if (!g.W) return;
      c.width = Math.round(g.W * dpr);
      c.height = Math.round(g.rows * g.step * dpr);
      c.style.height = g.rows * g.step + "px";
      const x = c.getContext("2d"), on = tone("--ink"), off = tone("--cell-off"), past = tone("--line"), N = +c.dataset.n, y = +c.dataset.y || 0;
      x.setTransform(dpr, 0, 0, dpr, 0, 0);
      for (let i = 0; i < N; i++) {
        const px = (i % g.cols) * g.step, py = Math.floor(i / g.cols) * g.step;
        x.fillStyle = i >= n ? off : rest && i < N - y ? past : on;
        x.fillRect(px, py, g.cell, g.cell);
        if (i < n && rest && rest < 1 && i < N - y) {  // 옅어지는 중 — 회색 위에 먹을 (1 − rest)만큼 겹침
          x.globalAlpha = 1 - rest;
          x.fillStyle = on;
          x.fillRect(px, py, g.cell, g.cell);
          x.globalAlpha = 1;
        }
      }
    };
    // 새로 찬 칸만 칠함(1,559칸을 매번 다시 그리지 않게)
    const more = (c, n) => {
      const from = drawn.get(c) || 0, g = grid(c);
      if (n <= from || !g.W) return;
      const x = c.getContext("2d");
      x.fillStyle = tone("--ink");
      for (let i = from; i < n; i++) x.fillRect((i % g.cols) * g.step, Math.floor(i / g.cols) * g.step, g.cell, g.cell);
      drawn.set(c, n);
    };
    if (motion) {
      cvs.forEach(c => full(c, 0));
      dots.forEach(c => dot(c, 0));
      once([rec], () => {
        const t0 = performance.now(), D = 2200;
        const tick = () => {
          const p = Math.min(1, (performance.now() - t0) / D), q = 1 - Math.pow(1 - p, 3);
          cvs.forEach(c => more(c, Math.round(q * +c.dataset.n)));
          dots.forEach(c => dot(c, Math.round(q * +c.dataset.to)));
          if (p < 1) requestAnimationFrame(tick);
          else setTimeout(fade, 600);  // 다 찬 모습을 0.6초 보인 뒤
        };
        // 0.8초에 옅게 — 올해 본 칸만 먹으로 남음(10/29 고침 3)
        const fade = () => {
          const t1 = performance.now();
          const step2 = () => {
            const p = Math.min(1, (performance.now() - t1) / 800);
            rest = Math.max(p * p * (3 - 2 * p), 0.001);
            cvs.forEach(c => full(c, +c.dataset.n));
            if (p < 1) requestAnimationFrame(step2);
          };
          requestAnimationFrame(step2);
        };
        requestAnimationFrame(tick);
      }, { rootMargin: "0px 0px -35% 0px", threshold: 0.01 });
    } else {
      cvs.forEach(c => full(c, +c.dataset.n));
      dots.forEach(c => dot(c, +c.dataset.to));
    }
    let rt = 0;
    addEventListener("resize", () => {
      clearTimeout(rt);
      rt = setTimeout(() => { fit(); cvs.forEach(c => full(c, drawn.get(c))); dots.forEach(c => dot(c, shown.get(c))); }, 150);
    });
    const redraw = () => { cvs.forEach(c => full(c, drawn.get(c) || 0)); dots.forEach(c => dot(c, shown.get(c) || 0)); };
    new MutationObserver(redraw).observe(H, { attributes: true, attributeFilter: ["data-theme"] });
    on(matchMedia("(prefers-color-scheme: dark)"), "change", redraw);  // 11/21 떼기에 묶음(갈아 끼울 때 쌓이지 않게)
  }


  // 지금 보는 쪽(10/31 쪽 나누기 — 전엔 한 장에서 칸을 따라 밑줄이 미끄러졌음, 10/24 B) — 빌드가 그 쪽 메뉴에 on · aria-current="page"를 붙여 둠 → 그 이름 아래 밑줄만
  const nav = document.querySelector(".top nav");
  if (nav) {
    const ul = nav.querySelector(":scope > .ul") || document.createElement("i");  // 11/23 갈아 끼울 때 turbo:before-render가 미리 넣어 둔 점 · 밑줄이 있으면 그대로 이어 씀(아래)
    ul.className = "ul" + (ul.isConnected ? " on" : "");
    ul.setAttribute("aria-hidden", "true");
    const dt = nav.querySelector(":scope > .dt") || document.createElement("i");  // 지금 쪽 이름 위 작은 먹 점(11/4 동원 '위에 점도 있으면 좋다' — recent.design 사이드바 점 실측 8px · 우리 메뉴 글자 12.5px라 4px)
    dt.className = "dt" + (dt.isConnected ? " on" : "");
    dt.setAttribute("aria-hidden", "true");
    nav.append(ul, dt);
    const on = nav.querySelector('a[aria-current="page"]');
    const place = to => {  // to: 누른 메뉴(아래 — 점이 튀어 감) — 없으면 지금 쪽
      const was = ul.classList.contains("on");
      const at0 = to || on, at = at0 && !at0.classList.contains("cta") ? at0 : null;  // 연락하기는 먹 상자라 밑줄을 그리지 않음(10/28 A — 상자가 곧 표시)
      if (at) {
        if (!was) ul.style.transition = "none";  // 처음 나타날 땐 그 자리에서(왼쪽 끝에서 미끄러져 오지 않게)
        ul.style.width = at.offsetWidth - (parseFloat(getComputedStyle(at).letterSpacing) || 0) + "px";  // 글자 뒤 자간(.12em)만큼 빼서 글자 폭에 맞춤
        const dy = at.offsetTop + at.offsetHeight - nav.clientHeight;  // 메뉴가 두 줄이면(글 간격을 넓힌 읽기 도구 등 — 돋보기 · 언어 단추가 아랫줄로) 밑줄도 그 칸 이름의 줄 바닥으로
        ul.style.transform = `translate(${at.offsetLeft}px, ${Math.abs(dy) > 2 ? dy : 0}px)`;  // 한 줄일 때는 반올림 차이로 1px 흔들리지 않게 0
        dt.style.transform = `translate(${at.offsetLeft + (at.offsetWidth - (parseFloat(getComputedStyle(at).letterSpacing) || 0)) / 2 - 2}px, ${at.offsetTop}px)`;  // 글자 폭 가운데 · 글자 위(CSS top)
        if (!was) { void ul.offsetWidth; ul.style.transition = ""; }
      }
      ul.classList.toggle("on", !!at);
      dt.classList.toggle("on", !!at);
    };
    place();
    // 메뉴를 누르면 점이 통 튀어 그 이름 위로 넘어가고 밑줄이 따라 미끄러짐 — 그동안 ⑩ 원이 그 자리로 닫히고(0.55초) 다음 쪽이 거기서 열림
    // (11/4 동원 '공이 튀면서 옆으로 넘어가 … 우리도' · '밑줄은 클릭할 때만 딸려오면' — 손을 대기만 하면 그대로 · 11/4 ⑨ 손 대면 미끄러짐은 뺌)
    // recent.design 실측: 0.4초 · 처음 빠르고 끝에 천천히 앉음 · 가는 길과 직각으로 휨(짧은 거리 18px · 긴 거리 58px) → 우리는 가로 메뉴라 위로 휘는 포물선(6~16px)
    if (!reduce) nav.closest(".top").addEventListener("click", ev => {
      const a = ev.target.closest("a[href]");
      if (!a || ev.button !== 0 || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey || a.target === "_blank" || !nav.offsetWidth) return;
      const to = new URL(a.href, location.href);
      if (to.origin !== location.origin || to.pathname === location.pathname) return;
      const at = [...nav.querySelectorAll("a[data-pg]")].find(x => new URL(x.href, location.href).pathname === to.pathname);  // 이름(로고)을 눌러도 '소개'로
      const x0 = dt.classList.contains("on") ? (/translate\(([-\d.]+)px, ([-\d.]+)px\)/.exec(dt.style.transform) || []).slice(1).map(Number) : [];
      if (!at) { ul.classList.remove("on"); dt.classList.remove("on"); return; }  // 연락하기(먹 상자가 곧 표시)면 점 · 밑줄이 옅어져 사라짐
      if ("onpagereveal" in window) return;  // 11/19 저녁 쪽 사이 View Transition이 되는 브라우저는 점 · 밑줄을 그대로 두고 쪽 사이로 이어 옮김(style.css ndw-dot · ndw-ul) — 여기서 먼저 옮기면 옛 쪽 사진에 이미 옮겨 간 자리가 찍혀 안 움직임
      place(at);  // 밑줄은 0.28초 미끄러짐(CSS)
      if (x0.length < 2) return;
      const [x1, y1] = (/translate\(([-\d.]+)px, ([-\d.]+)px\)/.exec(dt.style.transform) || []).slice(1).map(Number), h = Math.min(16, 6 + Math.abs(x1 - x0[0]) * 0.04), ease = t => 1 - Math.pow(1 - t, 3), kf = [];
      for (let k = 0; k <= 24; k++) { const p = ease(k / 24); kf.push({ transform: `translate(${x0[0] + (x1 - x0[0]) * p}px, ${x0[1] + (y1 - x0[1]) * p - h * 4 * p * (1 - p)}px)` }); }
      dt.animate(kf, { duration: 450, easing: "linear" });
    });
    // 글꼴이 늦게 오거나 화면 폭이 바뀌면 글자 폭이 달라지므로 밑줄 자리를 다시 잼
    if (document.fonts) document.fonts.ready.then(() => place());  // 인자 없이 — then이 넘기는 FontFaceSet을 손 댄 메뉴로 읽던 결함(11/4 점심 QA)
    let pt = 0;
    addEventListener("resize", () => { clearTimeout(pt); pt = setTimeout(place, 150); });
  }
  // 메뉴 펼침(11/15 동원 무인양품 캡처 → 메뉴펼침시안_v1 'B 사진 카드' — 빌드의 #mm): 넓은 창(1024~) · 마우스 기기에서 맨 위 메뉴에 0.15초 머물면 띠 아래로 그 쪽 칸이 열림
  // (지나가기만 하면 안 열림) · 열린 채 다른 메뉴로 옮기면 칸은 두고 안만 바뀜 · 띠와 칸 밖으로 나가면 0.2초 뒤 닫힘 · 이름 · 찾기 · 연락하기 위로 가도 닫힘 · Esc · 스크롤 · 키보드 초점이면 닫힘
  // 닫혀 있을 땐 inert + aria-hidden(키보드 · 읽기 도구는 메뉴 링크 그대로 — 같은 링크는 바닥글에도 있음) · 사진은 처음 열 때 받음(data-src)
  // 12/13 동원 "사진 gnb 마우스 오버하면 처음에는 항상 저 첫 색의 물고기가 나오게" — 메뉴 색 띠(mm-xs)는 열 때마다 첫 색(맨 왼쪽) 사진이 펼쳐진 채
  // (12/9 '페이지에서 마지막에 본 사진 먼저'(sessionStorage xs-seen)는 이 지시로 접음) · 숨은 채 바꿔서 열릴 때 이미 그 자리
  const xsFirst = root => {
    if (!root) return;
    root.querySelectorAll(".mm-xs").forEach(b => [...b.children].forEach((x, i) => x.classList.toggle("o", !i)));
  };
  const mm = document.getElementById("mm"), mmTop = document.querySelector("header.top");
  if (mm && mmTop && matchMedia("(hover: hover) and (pointer: fine)").matches) {
    const navA = [...mmTop.querySelectorAll("nav a[data-pg]")], panes = [...mm.querySelectorAll(".mm-in")];
    const still = () => H.getAttribute("data-motion") === "reduce" || matchMedia("(prefers-reduced-motion: reduce)").matches;
    let cur = null, tOpen = 0, tClose = 0, tHide = 0, byKey = null;  // byKey — 키보드 단추로 연 때 그 단추
    const kBtn = [...mmTop.querySelectorAll(".mmk")];
    // 칸 높이 = 그 쪽 칸 안 높이 — 높이가 커튼처럼 0.24초에 펼쳐지고(옮기면 새 칸 높이로 늘고 줆) · 안은 .go가 붙으면 4px 위에서 차례로 내려옴(CSS — 애플 실측)
    const show = k => {
      const p = panes.find(x => x.dataset.pg === k);
      if (!p) return null;
      xsFirst(p);
      p.querySelectorAll("img[data-src]").forEach(i => { i.src = i.dataset.src; i.removeAttribute("data-src"); });
      panes.forEach(x => { x.hidden = x !== p; x.classList.remove("go"); });
      return p;
    };
    const go = p => { requestAnimationFrame(() => requestAnimationFrame(() => p.classList.add("go"))); };  // 11/19 밤 토스식 — 높이 커튼 없이 판째 나타남(style.css .mm)
    const open = k => {
      if (!matchMedia("(min-width: 1024px)").matches || k === cur) return;
      const p = show(k);
      if (!p) return;
      navA.forEach(a => a.classList.toggle("hov", a.dataset.pg === k));
      kBtn.forEach(b => { b.setAttribute("aria-expanded", String(b.dataset.mk === k)); b.classList.toggle("kb", !!byKey && b.dataset.mk === k); });
      clearTimeout(tHide);
      if (!mm.classList.contains("vis")) {
        mm.style.top = Math.max(0, mmTop.getBoundingClientRect().bottom) + "px";
        mm.classList.add("vis"); void mm.offsetHeight;  // 보이게 한 뒤 한 번 재야 불투명 0에서 0.28초로 나타남
      }
      mm.removeAttribute("inert"); mm.removeAttribute("aria-hidden");  // 12/17 닫히는 0.3초 안(.vis가 아직 남은 때)에 다시 올려도 열리게 — 전엔 .vis가 남아 있으면 이 줄을 건너뛰어 판이 투명 · inert인 채였음
      go(p);
      cur = k;
    };
    const close = () => {
      clearTimeout(tOpen);
      if (!mm.classList.contains("vis") || cur === null) return;  // cur는 쪽 이름 — 소개는 빈 글자("")라 !cur로 보면 안 됨(11/15 소개 칸이 안 닫히던 결함)
      mm.setAttribute("inert", ""); mm.setAttribute("aria-hidden", "true");  // 11/23 동원 "토스 꺼 본받아보자"(toss.im/company 실측 — 닫을 때 안의 글은 그대로 · 판 전체만 0.3초 ease-in-out으로 사라짐) — 글을 먼저 0.16초에 되돌리던 것(.go 뗌)은 다 사라진 뒤로
      navA.forEach(a => a.classList.remove("hov")); cur = null;
      kBtn.forEach(b => { b.setAttribute("aria-expanded", "false"); b.classList.remove("kb"); });
      const back = byKey; byKey = null;
      if (back && mm.contains(document.activeElement)) back.focus();  // 칸 안에서 Esc로 닫으면 단추로 돌아감
      tHide = setTimeout(() => { if (cur === null) { mm.classList.remove("vis"); panes.forEach(x => x.classList.remove("go")); } }, still() ? 0 : 320);  // 불투명 0.3초로 사라진 뒤
    };
    const inside = el => el && (mmTop.contains(el) || mm.contains(el));
    // 11/29 동원 캡처 "이거 누른 다음에 페이지가 변하면 이거 마우스 오버 계속 그 상태로 있으면 아래에 펼쳐지는 거 안 나오게 … 보기가 가려서":
    // 메뉴 이름을 마우스로 누르면 칸을 닫고, 새 페이지에서도 마우스가 그 이름(또는 띠)에서 벗어날 때까지 열지 않음 — 누른 표시는 10초 안의 다음 페이지에만
    let hold = false;
    try { hold = Date.now() - (+sessionStorage.getItem("mm-hold") || 0) < 10000; sessionStorage.removeItem("mm-hold"); } catch (x) { /* 저장소가 막힌 창 */ }
    navA.forEach(a => {
      a.addEventListener("mouseenter", () => { if (hold) return; clearTimeout(tClose); clearTimeout(tOpen); tOpen = setTimeout(() => open(a.dataset.pg), cur !== null ? 60 : 150); });
      a.addEventListener("mouseleave", () => { clearTimeout(tOpen); hold = false; });  // 누른 이름에서 벗어나면 다시 평소대로(옆 메뉴로 옮기면 열림)
      a.addEventListener("click", ev => {
        if (!ev.detail) return;  // 키보드 Enter는 그대로
        hold = true; clearTimeout(tOpen); close();
        try { sessionStorage.setItem("mm-hold", String(Date.now())); } catch (x) { /* 저장소가 막힌 창 */ }
      });
    });
    mmTop.addEventListener("mouseleave", ev => { if (!inside(ev.relatedTarget)) hold = false; });
    [mmTop, mm].forEach(el => {
      el.addEventListener("mouseleave", ev => { if (!inside(ev.relatedTarget)) { clearTimeout(tOpen); tClose = setTimeout(close, 200); } });
      el.addEventListener("mouseenter", () => clearTimeout(tClose));
    });
    mmTop.querySelectorAll(".logo, .act").forEach(el => el.addEventListener("mouseenter", () => { clearTimeout(tOpen); clearTimeout(tClose); tClose = setTimeout(close, 200); }));
    addEventListener("keydown", ev => { if (ev.key === "Escape") close(); });
    addEventListener("scroll", () => { if (cur !== null) close(); }, { passive: true });
    addEventListener("resize", close);
    // 키보드(11/15 동원 "① 메뉴 펼침 키보드" — 애플 실측 꼴): 메뉴 링크 다음 Tab이면 ⌄ 단추(초점일 때만 보임) → Enter · Space로 그 쪽 칸 열고 닫음 ·
    // 연 채 Tab이면 칸 안 첫 카드로 · 칸 마지막에서 Tab이면 닫고 다음 메뉴로 · 칸 첫머리에서 Shift+Tab이면 단추로 · Esc면 닫고 단추로 · 띠의 다른 곳에 초점이 가면 닫힘
    const links = () => { const p = panes.find(x => !x.hidden); return p ? [...p.querySelectorAll("a")] : []; };
    kBtn.forEach(b => {
      b.addEventListener("focus", () => { const a = navA.find(x => x.dataset.pg === b.dataset.mk); if (a) { b.style.left = a.offsetLeft + a.offsetWidth / 2 - 6 + "px"; b.style.top = a.offsetTop + a.offsetHeight + 2 + "px"; } });
      b.addEventListener("click", () => { if (cur === b.dataset.mk) { byKey = null; close(); return; } clearTimeout(tClose); byKey = b; open(b.dataset.mk); });
      b.addEventListener("keydown", ev => {
        if (ev.key !== "Tab" || ev.shiftKey || cur !== b.dataset.mk) return;
        const f = links()[0];
        if (f) { ev.preventDefault(); f.focus(); }
      });
    });
    mm.addEventListener("keydown", ev => {
      if (ev.key !== "Tab") return;
      const L = links(), i = L.indexOf(document.activeElement);
      if (ev.shiftKey && i === 0) { ev.preventDefault(); const b = kBtn.find(x => x.dataset.mk === cur); if (b) b.focus(); }
      else if (!ev.shiftKey && i === L.length - 1) {
        ev.preventDefault();
        const k = navA.findIndex(x => x.dataset.pg === cur), nx = navA[k + 1] || mmTop.querySelector(".act button, .act a");
        byKey = null; close(); if (nx) nx.focus();
      }
    });
    mmTop.addEventListener("focusin", ev => { if (!ev.target.classList.contains("mmk") || ev.target.dataset.mk !== cur) { byKey = null; close(); } });
  }
  // 휴대폰 메뉴 단추(11/1 밤 동원 버튼 "B 메뉴 단추" — 방명록을 더하면 메뉴 다섯이 휴대폰 한 줄에 안 들어가, 명품 사이트 휴대폰 꼴로): 띠 왼쪽 '메뉴'를 누르면 띠 아래로 쪽 목록(#mnu).
  // 여는 동안 띠와 목록 밖은 inert(Tab이 목록 뒤로 새지 않게 — 찾기 창과 같은 꼴) · 쪽 스크롤 멈춤 · 다시 누르거나 Esc면 닫고 단추로 · 찾기를 열거나(돋보기 · ⌘K) 768px 위로 넓어지면 닫음
  const mb = document.querySelector(".top .mb"), mnu = document.getElementById("mnu");
  let closeMobileMenuForSearch = () => null;
  if (mb && mnu) {
    const head = mb.closest(".top");
    const menu = on => {
      if (on === !mnu.hidden) return;
      if (on) mnu.style.top = head.getBoundingClientRect().bottom + "px";  // 글 간격을 넓힌 읽기 도구로 띠가 높아져도 띠 바로 아래
      mnu.hidden = !on;
      mb.setAttribute("aria-expanded", on ? "true" : "false");
      mb.textContent = on ? mb.dataset.close : mb.dataset.open;
      H.classList.toggle("mnu-on", on);
      [...document.body.children].forEach(el => { if (el !== head && el !== mnu && el.tagName !== "SCRIPT") el.inert = on; });
    };
    closeMobileMenuForSearch = () => {
      if (mnu.hidden) return null;
      menu(false);
      return mb;
    };
    mb.addEventListener("click", ev => {
      const on = mnu.hidden;
      menu(on);
      if (on && !ev.detail) mnu.querySelector("a").focus({ preventScroll: true });  // 키보드로 열었을 때만 첫 쪽 이름으로(손가락 · 마우스는 단추에 그대로 — 첫 이름에 굵은 포커스 테두리가 뜨지 않게)
    });
    addEventListener("keydown", ev => {
      if (mnu.hidden) return;
      if (ev.key === "Escape") { menu(false); mb.focus(); }
    }, true);
    head.addEventListener("click", ev => { if (ev.target.closest(".sq")) menu(false); }, true);
    // 휴대폰 메뉴를 쓰는 조건(태블릿 포함 — 11/18 · style.css와 같은 조건): 넓은 창 메뉴 펼침 자리로 바뀌면 닫음
    on(matchMedia("(max-width:1023px), (hover:none) and (pointer:coarse)"), "change", m => { if (!m.matches) menu(false); });  // 11/21 떼기에 묶음
    addEventListener("pageshow", ev => { if (ev.persisted) menu(false); });  // 뒤로 가기로 돌아온 쪽(bfcache)이 열린 채 남지 않게
    // 휴대폰 메뉴 칸 펼침(11/18 동원 UX 넷 시안 ① 'A 누르면 칸 펼침 (권장)' — 기준/브랜드 시안/UX넷시안_v1): 이름 옆 화살표를 누르면 넓은 창 메뉴 펼침(#mm)과 같은 멘트 · 칸이 그 아래 옆으로 밀리게.
    // 칸은 #mm에서 복제(쪽 무게 그대로) · 그림은 처음 펼칠 때만 부름 · 하나를 열면 다른 것은 닫힘 · 같은 쪽 #자리로 가는 칸을 누르면 메뉴를 닫음
    const mmEl = document.getElementById("mm");
    if (mmEl) {
      const xs = [];
      let cur = null;
      mnu.querySelectorAll("li").forEach(li => {
        const a = li.querySelector("a[data-pg]"), k = a && a.dataset.pg;
        const row = a && mmEl.querySelector(`.mm-in[data-pg="${k}"] .mm-row`), mk = a && head.querySelector(`.mmk[data-mk="${k}"]`);
        if (!row || !mk) return;
        const id = "mx-" + (k || "me"), b = document.createElement("button"), box = document.createElement("div");
        b.type = "button"; b.className = "mxb"; b.setAttribute("aria-expanded", "false"); b.setAttribute("aria-controls", id); b.setAttribute("aria-label", mk.getAttribute("aria-label"));
        const svg = mk.querySelector("svg"); if (svg) b.append(svg.cloneNode(true));
        box.className = "mx"; box.id = id; box.hidden = true;
        li.classList.add("mxl"); li.append(b, box);
        const set = on => {
          if (on && !box.firstChild) {
            const r = row.cloneNode(true);
            r.querySelectorAll("img[data-src]").forEach(m => { m.src = m.dataset.src; m.removeAttribute("data-src"); m.loading = "lazy"; });
            box.append(r);
          }
          if (on) xsFirst(box);
          box.hidden = !on; b.setAttribute("aria-expanded", on ? "true" : "false");
        };
        xs.push(set);
        if (a.getAttribute("aria-current") === "page") cur = set;
        b.addEventListener("click", () => { const on = box.hidden; xs.forEach(f => f(false)); set(on); });
      });
      // 메뉴를 열면 지금 페이지 칸이 펼쳐진 채(11/18 동원 UX 다음 시안 ① 'A 펼쳐진 채 열림 (권장)' — 기준/브랜드 시안/UX다음넷시안_v1: '시집 뒷면'까지 두 번 → 한 번)
      if (cur) mb.addEventListener("click", () => { if (!mnu.hidden) { xs.forEach(f => f(false)); cur(true); } });
      mnu.addEventListener("click", ev => {
        const a = ev.target.closest(".mx a[href]");
        if (a && a.pathname === location.pathname && a.hash) menu(false);
      });
    }
  }
  // 화면 밝게 · 어둡게 · 시스템(10/26 동원 "웹사이트 화면에 화이트모드 다크모드 시스템설정 있으면 좋겠다" → A 먹 종이) — 판권면 세 단추.
  // 고른 것은 이 기기에만 기억(localStorage theme — 쿠키 아님), 처음은 밝게. 첫 그림 전에 머리 스크립트가 data-theme을 붙이고 여기서는 단추 · 브라우저 막대 색만
  // 움직임 줄이기(11/1 밤 명품 제안 ⑥ — 버튼 'A 스위치'): 켜면 html data-motion="reduce" — 기기의 '동작 줄이기'와 똑같이(빌드가 스타일 움직임을 그 조건으로 묶음 · motion_css).
  // 이 기기에만 기억(localStorage motion — 쿠키 아님) · 켜고 끄면 스타일 움직임은 바로, 스크립트 움직임(문 · 이름 치기 · 책 돌기 · 마우스 반응 · 쪽 전환)은 다음 쪽부터
  const mot = document.querySelector(".colo .mot input");
  if (mot) {
    const note = document.querySelector(".colo .mot small");
    const paintMo = () => {
      const on = H.getAttribute("data-motion") === "reduce";
      mot.checked = on;
      if (note) note.textContent = on ? note.dataset.on : note.dataset.off;
    };
    mot.addEventListener("change", () => {
      if (mot.checked) H.setAttribute("data-motion", "reduce"); else H.removeAttribute("data-motion");
      try { localStorage.setItem("motion", mot.checked ? "reduce" : "system"); } catch (x) { /* 사생활 모드 등 — 이번 쪽에만 */ }
      paintMo();
    });
    paintMo();
  }
  // 지난번 뒤 새로 생긴 것 점(11/3 '다정한 UX' ⑥ A — 칸 정의 기준/웹사이트 새것 점 칸 정의_v1.md): 빌드가 실은 쪽마다 지문(#nw)을 이 기기의 지난 지문(localStorage seen)과 견줌.
  // 처음 온 사람은 지금 것을 적어 두고 점 없음 · 지금 쪽은 열었으니 지금 것으로 · 다른 쪽 지문이 다르면 메뉴 이름 옆 먹 점(휴대폰은 '메뉴' 단추에도 하나) · 쿠키 아님 · 서버로 안 보냄
  const nwEl = document.getElementById("nw");
  if (nwEl) {
    try {
      const cur = JSON.parse(nwEl.textContent), hereA = document.querySelector('.top nav a[aria-current="page"]'), here = hereA && hereA.dataset.pg;
      let seen = null;
      try { seen = JSON.parse(localStorage.getItem("seen") || "null"); } catch (x) { /* 깨진 값 — 처음 온 사람처럼 */ }
      const first = !seen || typeof seen !== "object";
      if (first) seen = {};
      Object.keys(cur).forEach(p => { if (first || !(p in seen)) seen[p] = cur[p]; });
      if (here !== undefined && here !== null && here in cur) seen[here] = cur[here];
      let any = false;
      const dot = a => {
        const s = document.createElement("span"); s.className = "nwd"; s.setAttribute("aria-hidden", "true");
        const r = document.createElement("span"); r.className = "sr"; r.textContent = " " + uiText("nw_sr", "새 글 있음");
        a.append(s, r);
      };
      document.querySelectorAll(".top nav a[data-pg], .mnu a[data-pg]").forEach(a => {
        const p = a.dataset.pg;
        if (p in cur && seen[p] !== cur[p]) { dot(a); any = true; }
      });
      const mb = document.querySelector(".top .mb");
      if (any && mb) { const s = document.createElement("span"); s.className = "nwd"; s.setAttribute("aria-hidden", "true"); mb.append(s); }
      try { localStorage.setItem("seen", JSON.stringify(seen)); } catch (x) { /* 사생활 모드 등 — 이번 쪽에만 */ }
    } catch (x) { /* 표가 깨지면 점 없이 */ }
  }
  // 글자 크기(11/3 '다정한 UX' ④ A): 보통 · 크게 · 더 크게 — html data-fs="l" · "xl"(빌드 fs_css가 읽는 글자 크기에 --fs를 곱함) · 이 기기에만 기억(localStorage fs — 쿠키 아님) · 머리 스크립트가 첫 그림 전에 붙임
  // 12/17 마우스 모양(점 · 기본 화살표) — 이 기기에만 기억(localStorage cursor) · 점은 cursor.js가 data-cursor를 보고 바로 켜고 끔
  const ptr = document.querySelectorAll(".msp button[data-cur]");
  if (ptr.length) {
    const paintCur = () => ptr.forEach(b => b.setAttribute("aria-pressed", String(b.dataset.cur === (H.getAttribute("data-cursor") || "dot"))));
    ptr.forEach(b => b.addEventListener("click", () => {
      if (b.dataset.cur === "system") H.setAttribute("data-cursor", "system"); else H.removeAttribute("data-cursor");
      try { localStorage.setItem("cursor", b.dataset.cur); } catch (x) { /* 사생활 모드 등 — 이번 쪽에만 */ }
      paintCur();
    }));
    paintCur();
  }
  // 12/17 '설정 처음대로' — 화면 밝게 · 움직임 기기 설정 · 글자 보통 · 마우스 점(각 단추를 누른 것과 같게)
  const rst = document.querySelector(".colo .rst-b:not(.ksh-b)");  // 12/17 첫 `.rst-b`는 '단축키'(ksh-b)라 거기에 붙던 것을 진짜 '설정 처음대로'로
  if (rst) rst.addEventListener("click", () => {
    if (mot && mot.checked) mot.click();
    [".colo button[data-th=light]", ".colo button[data-fs=m]", ".colo button[data-cur=dot]"].forEach(q => { const b = document.querySelector(q); if (b) b.click(); });
  });
  const fsz = document.querySelectorAll(".fsz button[data-fs]");
  if (fsz.length) {
    const paintFs = () => { const v = H.getAttribute("data-fs") || "m"; fsz.forEach(b => b.setAttribute("aria-pressed", b.dataset.fs === v)); };
    fsz.forEach(b => b.addEventListener("click", () => {
      const v = b.dataset.fs;
      if (v === "m") H.removeAttribute("data-fs"); else H.setAttribute("data-fs", v);
      try { localStorage.setItem("fs", v); } catch (x) { /* 사생활 모드 등 — 이번 쪽에만 */ }
      paintFs();
    }));
    paintFs();
  }
  const thm = document.querySelectorAll(".thm button[data-th]"), tcol = document.querySelector('meta[name="theme-color"]');
  if (thm.length) {
    const sysDark = matchMedia("(prefers-color-scheme: dark)");
    const paint = () => {
      const th = H.getAttribute("data-theme") || "light";
      thm.forEach(b => b.setAttribute("aria-pressed", b.dataset.th === th));
      if (tcol) tcol.content = th === "dark" || (th === "system" && sysDark.matches) ? "#141414" : "#ffffff";
    };
    thm.forEach(b => b.addEventListener("click", () => {
      const th = b.dataset.th;
      const apply = () => {
        if (th === "light") H.removeAttribute("data-theme"); else H.setAttribute("data-theme", th);
        try { localStorage.setItem("theme", th); } catch (x) { /* 사생활 모드 등 — 이번 쪽에만 */ }
        paint();
      };
      // ⑦ 번쩍 대신 화면이 0.36초 겹쳐 바뀜(11/4 동원 'A 화면이 겹쳐 바뀜' — 갤러리UX열_v1 07 · philipphafner.com 실측) · 못 하는 브라우저 · 움직임 줄이기면 바로
      const still = H.getAttribute("data-motion") === "reduce" || matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (!document.startViewTransition || still) return apply();
      H.classList.add("thx");
      document.startViewTransition(apply).finished.finally(() => H.classList.remove("thx"));
    }));
    on(sysDark, "change", paint);  // 11/21 떼기에 묶음
    paint();
  }

  // 언어 바꾸기(10/24 영어판) — 보던 칸으로 이어서(예: 사진 칸에서 EN → 영어판 사진 칸)
  // 화면 위 1/3에 걸친 id 가운데 가장 작은 것으로(두 판의 id가 같음 — 차례 t · 시 행 l · 연표 y · 팔레트 …), 없으면 지금 칸(10/28 사용 편의 점검 ⑥ — 칸 머리로만 이어져 차례 · 시에서 읽던 줄을 잃었음)
  // 11/1 일본어판 — 다른 판 링크가 둘(한국어 · English · 日本語 가운데 지금 판 빼고)이라 모두에
  document.querySelectorAll(".colo .lang, .top .lang, .mnu .lang").forEach(swap =>  // 11/18 맨 위 줄 · 휴대폰 메뉴 언어도
    swap.addEventListener("click", ev => {  // 10/31 언어는 바닥글 판권면 '언어' 줄로(동원 "언어 설정 하단 푸터로 빼")
    const y = innerHeight / 3;
    const hit = [...document.querySelectorAll("main [id]")].filter(el => { const r = el.getBoundingClientRect(); return r.height && r.top <= y && r.bottom > y; })
      .sort((a, b) => a.getBoundingClientRect().height - b.getBoundingClientRect().height)[0];
    const to = hit ? "#" + hit.id : "";  // 같은 쪽의 다른 판으로(10/31 쪽 나누기 — 언어 단추가 그 쪽 주소를 가리킴)
    if (to) { ev.preventDefault(); const u = swap.getAttribute("href") + to; if (window.Turbo) window.Turbo.visit(u); else location.href = u; }  // 11/21 언어 바꾸기도 갈아 끼움(막히면 turbo:before-visit이 새로 받음)
  }));
  // 11/9 언어 고르기 펼침(<details>) — 바깥을 누르거나 Esc면 닫힘(Esc는 닫고 '🌐 KO'로 초점을 돌림 · 스크립트 없는 쪽은 다시 눌러 닫음)
  // 11/18 Esc로 닫을 때 초점 되돌림은 키보드로 열었을 때만(동원 캡처 'KOR 둘레 네모' → 시안 ⑱ 버튼 "A 마우스면 없음 · 키보드면 네모 (권장)"):
  // 마우스 · 손가락으로 열고 Esc면 초점을 거둠(네모 없음) · Enter · 스페이스로 열었으면 전처럼 'KOR'로 돌아와 네모(WCAG 2.4.7)
  document.querySelectorAll(".lsw").forEach(lsw => {  // 11/18 맨 위 줄 · 바닥글 둘 — 하나를 열면 다른 하나는 닫힘(바깥 누름과 같음)
    const sm = lsw.querySelector("summary");
    let byPtr = false;
    sm.addEventListener("pointerdown", () => { byPtr = true; });
    sm.addEventListener("keydown", ev => { if (ev.key === "Enter" || ev.key === " ") byPtr = false; });
    docOn("click", ev => { if (lsw.open && !lsw.contains(ev.target)) lsw.open = false; });
    lsw.addEventListener("keydown", ev => { if (ev.key === "Escape" && lsw.open) { lsw.open = false; if (byPtr) document.activeElement.blur(); else sm.focus(); } });
    // 11/23 동원 "처음에 페이지 들어오고 나서 마우스 오버했을 때 한 번만 그러네 … 다시 할 때는 그냥 일자로 쭉" — 새 크롬은 닫힌 <details> 안을 content-visibility로만 숨기고
    // 스타일을 다시 계산하지 않아 첫 열림의 움직임(lsw-li)이 '끝남'으로 남았음 → 열릴 때마다 판 · 줄 움직임을 처음부터 다시 틈
    lsw.addEventListener("toggle", () => { if (lsw.open) lsw.querySelectorAll("ul, li").forEach(el => el.getAnimations().forEach(a => { a.currentTime = 0; a.play(); })); });
    // 11/23 동원 "마우스 오버시 바로 이 6개 나오는 거 … 그래야 이게 번역인지 알 수 있는 거 같아서" — KOR은 마우스를 올리면 바로 펼침(나가면 0.25초 뒤 닫힘) ·
    // 맨 위 줄 · 바닥글 둘 다(바닥글은 동원 캡처 "이거는 안 됐잖아") · 올려서 열린 채 KOR을 누르면 닫지 않음(누름이 펼침을 되접던 것) · 키보드 · 손가락은 그대로 누름으로
    {
      let tm = 0, hov = false;
      const mouse = ev => ev.pointerType === "mouse" && matchMedia("(hover: hover)").matches;
      lsw.addEventListener("pointerenter", ev => { if (!mouse(ev)) return; clearTimeout(tm); if (lsw.classList.contains("out")) { lsw.classList.remove("out"); hov = true; } else if (!lsw.open) { lsw.open = true; hov = true; } });  // 사라지는 0.15초 사이에 돌아오면 그대로 펼침
      const shut = () => { if (!lsw.open) return; lsw.classList.add("out"); setTimeout(() => { if (!hov && lsw.classList.contains("out")) { lsw.classList.remove("out"); lsw.open = false; } }, matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 300); };  // 11/23 닫을 때도 0.3초 사라짐(style.css .out — 토스 GNB 닫힘 실측)
      lsw.addEventListener("pointerleave", ev => { if (!mouse(ev) || !hov) return; clearTimeout(tm); tm = setTimeout(() => { hov = false; shut(); }, 250); });
      sm.addEventListener("click", ev => { if (hov && lsw.open) ev.preventDefault(); });
      lsw.addEventListener("toggle", () => { if (!lsw.open) { hov = false; clearTimeout(tm); } });
    }
  });

  // 11/28 동원 "플러스 누를 때 너무 딱 나오니까 별로야 우리 gnb 누르면 나오는 내려오는 것처럼 부드럽게 … 내 페이지에는 툭툭 끊기는 결과물들이 없어야해"
  // 접고 펴는 칸(<details> — 자주 묻는 질문 .fq) — 펼 때: 높이 0.45초(GNB 판 곡선 .2,0,0,1) + 안 글은 10px 위 · 흐림 10px에서 0.45초 ease-in-out(GNB 판 글과 같은 값)
  // 접을 때: 안 글이 0.3초 ease-in-out으로 옅어지며 높이도 같이 줄고, 다 줄면 닫힘(토스 GNB 닫힘 실측 0.3초) · 움직임 줄이기면 그냥 열고 닫음
  window.ndwSmooth = d => {
    const sm = d.querySelector(":scope > summary");
    if (!sm || d.dataset.sm) return;
    d.dataset.sm = "1";
    let run = null;
    const kids = () => [...d.children].filter(c => c !== sm);
    sm.addEventListener("click", ev => {
      if (H.getAttribute("data-motion") === "reduce" || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      ev.preventDefault();
      const from = d.offsetHeight;
      if (run) { run.cancel(); run = null; }
      kids().forEach(k => k.getAnimations().forEach(a => a.cancel()));
      d.style.overflow = "clip";  // hidden은 BFC라 안 글의 아래 여백을 품어 끝에 16px 툭 줄었음 — clip은 여백 겹침을 그대로 둠
      const done = () => { d.style.overflow = ""; run = null; };
      if (!d.open || d.classList.contains("closing")) {
        d.classList.remove("closing"); d.open = true;
        const to = d.offsetHeight;
        run = d.animate({ height: [from + "px", to + "px"] }, { duration: 450, easing: "cubic-bezier(.2,0,0,1)" });
        kids().forEach(k => k.animate([{ opacity: 0, transform: "translateY(-10px)", filter: "blur(10px)" }, { opacity: 1, transform: "none", filter: "none" }], { duration: 450, easing: "ease-in-out" }));
        run.onfinish = done;
      } else {
        d.open = false; const to = d.offsetHeight; d.open = true;  // 닫힌 높이를 잰 뒤 다시 열어 둔 채 줄임
        d.classList.add("closing");
        kids().forEach(k => k.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300, easing: "ease-in-out", fill: "forwards" }));
        run = d.animate({ height: [from + "px", to + "px"] }, { duration: 300, easing: "ease-in-out" });
        run.onfinish = () => { d.classList.remove("closing"); d.open = false; kids().forEach(k => k.getAnimations().forEach(a => a.cancel())); done(); };
      }
    });
  };
  document.querySelectorAll("details.fq, .btoc details").forEach(window.ndwSmooth);  // 11/28 툭 끊김 전수 — 차례의 부 접힘(영 · 일 · 러 · 프 · 서판)도 같은 펼침
  // 11/28 동원 "연락하기 버튼도 토스 앱다운로드처럼 마우스 오버시 저렇게 동작" — 토스 실측(toss.im 머리 '앱 다운로드', 웨일 rAF): 배경 그대로 · 글자가 두 벌(위 · 아래)로 한 글자씩
  // 0.03초 차례로 위로 굴러(한 글자 0.7초 · 처음 빠르고 끝이 느림) 아래 벌이 올라와 자리를 채움 · 손 떼면 모두 한꺼번에 0.2초로 돌아옴 → 맨 위 '연락하기'(.cta)에 같은 짜임
  document.querySelectorAll(".top .act a.cta").forEach(a => {
    if (a.dataset.rl) return;
    const txt = a.textContent.trim();
    if (!txt) return;
    a.dataset.rl = "1";
    const esc = t => t.replace(/[&<>]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]);
    // 굴림 글자는 화면에만(::before content: attr(data-c)) — 버튼 글(textContent · innerText · 복사 · 찾기)은 '연락하기' 한 번만(11/28 점심 QA: 세 벌로 읽혀 메뉴 시험 여섯이 깨졌음)
    const row = cls => `<span class="${cls}" aria-hidden="true">${[...txt].map((ch, i) => `<i style="--i:${i}" data-c="${ch === " " ? "\u00a0" : esc(ch).replace(/"/g, "&quot;")}"></i>`).join("")}</span>`;
    a.innerHTML = `<span class="sr">${esc(txt)}</span><span class="rl">${row("rl-a")}${row("rl-b")}</span>`;
  });
  // 11/28 툭 끊김 전수 — 글자가 바뀌는 단추(복사 → 복사됨 · 공유 → 링크를 복사했습니다)는 새 글이 흐림 4px에서 0.28초에 또렷해짐(바로 바뀌던 것) · 움직임 줄이기면 그대로
  window.ndwFade = el => {
    if (!el || !el.animate || H.getAttribute("data-motion") === "reduce" || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    el.animate([{ opacity: .2, filter: "blur(4px)" }, { opacity: 1, filter: "none" }], { duration: 280, easing: "cubic-bezier(.2,0,0,1)" });
  };

  // 사진 칸의 한 장씩 · 모아 보기 · 3D 고리(10/24–11/1)는 11/3 흐르는 벽으로 바뀌며 뺌(11/4 정리 — git 기록 9cec51b 앞에 있음)

  // 영상 칸: 큰 한 편은 누르면 이 자리에서 재생 — 누르기 전에는 플레이어를 불러오지 않음(썸네일 그림만 · youtube-nocookie · IFrame API는 처음 누를 때 한 번).
  // 작은 재생기(A 아래 띠, 10/24): 재생 중에 영상이 화면에서 다 벗어나면 멈추고 아래 띠가 올라옴 → 띠를 누르면 영상 칸으로 돌아가 이어 재생.
  // 안 보이는 채로는 재생하지 않음(유튜브 정책 III.I.9 — 안 보일 때 재생이 시작돼도 바로 멈춤). 띠를 닫아도 영상은 멈춘 그대로
  const vbox = document.querySelector(".vbox[data-yt]");
  if (vbox) {
    const link = vbox.querySelector("a"), thumb = vbox.querySelector("img");
    const vt = document.querySelector("#video .vt"), cite = vt && vt.querySelector("cite");
    const title = ((vt && (vt.dataset.title || vt.textContent)) || "").trim();  // 재생 단추 · 플레이어 이름은 부호 없이(한 문장 전체가 아니라 제목만)
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "vplay";
    btn.setAttribute("aria-label", uiText("play", "{title} 재생", { title }));
    btn.append(thumb);
    btn.insertAdjacentHTML("beforeend", '<span class="play" aria-hidden="true"></span>');
    link.replaceWith(btn);
    const say = document.createElement("p");  // 멈췄다는 것을 화면 읽기 프로그램에 알림(띠는 숨겨져 있다가 뜨므로 바깥에 둠)
    say.className = "sr";
    say.setAttribute("role", "status");
    vbox.after(say);
    const api = () => new Promise((ok, no) => {
      if (window.YT && window.YT.Player) return ok();
      const prev = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => { if (prev) prev(); ok(); };
      const s = document.createElement("script");
      s.src = "https://www.youtube.com/iframe_api";
      s.onerror = no;
      document.head.append(s);
    });
    const clock = t => {  // 42 → 0:42, 3725 → 1:02:05
      t = Math.floor(t || 0);
      const h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60, s = String(t % 60).padStart(2, "0");
      return h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
    };
    let player = null, mini = null, seen = true, back = false, key = false;
    const hide = () => { if (mini) mini.classList.remove("on"); };
    const resume = () => {
      back = false;
      player.playVideo();
      if (key) player.getIframe().focus({ preventScroll: true });
    };
    const bar = () => {
      mini = document.createElement("div");
      mini.className = "mini";
      mini.setAttribute("role", "region");
      mini.setAttribute("aria-label", uiText("paused", "멈춘 영상"));
      mini.innerHTML = `<i class="pr"></i><button type="button" class="go"><img alt=""><span class="tx"><b></b><small></small></span><span class="pl" aria-hidden="true"></span></button><button type="button" class="x" aria-label="${uiText("close_mini", "작은 재생기 닫기")}">×</button>`;
      mini.querySelector("img").src = thumb.currentSrc || thumb.src;
      mini.querySelector("b").textContent = cite ? cite.textContent : title;  // 띠에 보이는 제목은 사이트 표기 그대로(〈 〉)
      mini.querySelector(".go").addEventListener("click", ev => {
        back = true;
        key = ev.detail === 0;  // 키보드로 눌렀으면 이어 재생한 뒤 커서를 영상으로
        hide();
        if (seen) return resume();  // 띠가 내려가는 중에 눌렀으면 영상이 이미 보이는 자리
        vbox.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "center" });
      });
      mini.querySelector(".x").addEventListener("click", () => { back = false; hide(); });
      document.body.append(mini);
    };
    // 멈추고 띠를 올림 — 멈춘 때 · 처음부터 멈춘 자리까지의 선
    const stop = () => {
      player.pauseVideo();
      if (!mini) bar();
      const t = player.getCurrentTime(), d = player.getDuration();
      const msg = uiText("paused_at", "{t}에서 멈춤 · 이어 보기", { t: clock(t) });
      mini.querySelector("small").textContent = msg;
      mini.querySelector(".pr").style.width = d ? `${Math.min(100, t / d * 100)}%` : "0";
      say.textContent = msg;
      H.classList.add("mini-used");
      requestAnimationFrame(() => mini.classList.add("on"));
    };
    btn.addEventListener("click", async ev => {
      const viaKey = ev.detail === 0;
      btn.disabled = true;
      const sp = spinEl("vsp");  // 불러오는 중 고리 — 재생기가 준비되면(onReady) 걷음 · 못 불러와도 걷음
      vbox.append(sp);
      try {
        await api();
      } catch {  // 유튜브를 못 불러오면 유튜브로 가는 링크로 되돌림(한 번 더 누르면 유튜브에서 열림)
        link.append(thumb);
        btn.replaceWith(link);
        sp.remove();
        return;
      }
      const spot = document.createElement("div");
      btn.replaceWith(spot);
      player = new YT.Player(spot, {
        host: "https://www.youtube-nocookie.com",
        videoId: vbox.dataset.yt,
        width: "100%",
        height: "100%",
        playerVars: { autoplay: 1, playsinline: 1, rel: 0 },
        events: {
          onReady: e => {
            sp.remove();
            const f = e.target.getIframe();
            f.title = title;
            if (viaKey) f.focus({ preventScroll: true });
            e.target.playVideo();
          },
          onStateChange: e => { if (e.data === YT.PlayerState.PLAYING && !seen) stop(); }
        }
      });
      if (!("IntersectionObserver" in window)) return;
      new IntersectionObserver(es => es.forEach(e => {
        seen = e.isIntersecting;
        if (seen) {
          hide();
          if (back && player.playVideo) resume();
        } else if (player.getPlayerState && [YT.PlayerState.PLAYING, YT.PlayerState.BUFFERING].includes(player.getPlayerState())) stop();
      }), { threshold: 0 }).observe(vbox);
    });
  }

  // 게시물 열어 보기(10/25 ⑤ A) — 띠의 사진 가운데 여러 장짜리 게시물('20장' 표시)을 누르면 그 게시물 안 사진을 옆으로 넘겨 보는 흰 창.
  // 사진은 열 때만 받음 · 열면 나머지 쪽은 inert(Tab이 창 안에서만) · Esc나 '닫기'로 닫고 포커스는 누른 사진으로 · 화살표 키로 넘김
  // 마우스로 보는 컴퓨터는 옆으로 밀 수 없어 양옆 넘기기 단추(10/26) — 끝 장에서는 흐리게(disabled를 쓰면 누르던 단추에서 포커스가 빠져 Esc가 안 먹음)
  const pv = document.querySelector(".pv"), postsEl = document.getElementById("posts");
  if (pv && postsEl) {
    const posts = JSON.parse(postsEl.textContent), view = pv.querySelector(".pvs"), cnt = pv.querySelector(".pvc"), foot = pv.querySelector(".pvf"), x = pv.querySelector(".pvx");
    const pcaps = [...document.querySelectorAll("#photo .cap")], prev = pv.querySelector(".pvp"), next = pv.querySelector(".pvn");
    // 11/23 넓은 창 오른쪽 글 칸(인스타그램 게시물 창 짜임 — build.py의 .pvi) — 칸이 보이는 동안(1024~)은 사진 칸 폭을 칸 몫만큼 줄여 잼
    const side = pv.querySelector(".pvi"), sideB = side && side.querySelector(".pvi-b"), sideF = side && side.querySelector(".pvi-f"), body = pv.querySelector(".pvb");
    const infoEl = document.getElementById("postinfo"), info = infoEl ? JSON.parse(infoEl.textContent) : [];
    const wide = () => !!side && getComputedStyle(side).display !== "none";
    const room = () => { const bs = getComputedStyle(body); return body.clientWidth - parseFloat(bs.paddingLeft) - parseFloat(bs.paddingRight) - side.offsetWidth; };
    let from = null, n = 0, cur = 0;
    const pid = i => (pcaps[i] && pcaps[i].dataset.pid) || String(i);  // 사진 한 장 링크의 이름 — 사진 파일 이름(12/13 — 전엔 인스타그램 게시물 주소 끝 조각)
    const others = on => [...document.body.children].forEach(el => { if (el !== pv && el.tagName !== "SCRIPT") el.inert = on; });
    // 11/4 동원 "화살표가 너무 먼 거 같아 … 바로 화살표 옆에 두고, 정확히 몇장 남았는지 표현하지말고 … 아래에 동그라미로" (인스타그램 사진 보기 그대로):
    // 넘기기 단추는 보이는 사진 안쪽 가장자리에, 몇째 장은 숫자 칩 대신 사진 아래 가운데 점(옅은 점 · 지금 장만 흰 점) — 화면 읽기는 맨 위 '2 / 20' 그대로
    const wrap = pv.querySelector(".pvw"), dots = document.createElement("div");
    dots.className = "pvd";
    dots.setAttribute("aria-hidden", "true");
    wrap.append(dots);
    const place = () => {  // 지금 장 사진의 자리(그 장 안에서의 자리라 넘기는 동안 흔들리지 않음)
      if (pv.hidden) return;
      const k = Math.round(view.scrollLeft / Math.max(1, view.clientWidth)), f = view.children[k], img = f && f.querySelector("img");
      if (!img || !img.naturalWidth) return;
      // 사진 칸(.pvs)이 창보다 좁을 수 있어(⑭) 칸의 자리(vr − wr)를 더함 — 그 장 안에서의 자리는 그대로라 넘기는 동안 흔들리지 않음
      const r = img.getBoundingClientRect(), fr = f.getBoundingClientRect(), vr = view.getBoundingClientRect(), wr = wrap.getBoundingClientRect();
      wrap.style.setProperty("--il", `${vr.left - wr.left + r.left - fr.left}px`);
      wrap.style.setProperty("--ir", `${wr.right - vr.right + fr.right - r.right}px`);
      wrap.style.setProperty("--ib", `${wr.bottom - vr.bottom + fr.bottom - r.bottom}px`);
      wrap.style.setProperty("--im", `${vr.top - wr.top + r.top - fr.top + r.height / 2}px`);
      pv.style.setProperty("--pvh", `${img.offsetHeight}px`);  // 오른쪽 글 칸 높이 = 사진 높이(확대 손짓의 transform은 빼고)
    };
    // ⑭ 사진 칸 안에서 넘김(11/5 동원 "오른쪽으로 넘길때 너무 크게 된쪽으로 빠진다 딱 사진 칸 안에서 왼쪽으로 넘어가는 느낌으로"):
    // 넘기는 칸(.pvs)의 폭을 지금 장 사진의 폭으로 줄여 가운데에 — 사진은 그 칸 안에서만 옆으로 밀려 들고 나감(넓은 창에서 화면 끝까지 가로지르지 않음).
    // 열 때 · 사진이 온 때 · 창 크기가 바뀔 때만 잼(넘기는 동안은 그대로) · 양옆은 휴대폰 20 · 넓은 창 64 띄움
    const fit = () => {
      if (pv.hidden || zm.z > 1) return;
      const k = Math.round(view.scrollLeft / Math.max(1, view.clientWidth)), f = view.children[k], img = f && f.querySelector("img");
      if (!img || !img.naturalWidth) return;
      const cs = getComputedStyle(f), padV = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom), gap = innerWidth >= 768 ? 64 : 20;
      const w = Math.max(160, Math.min(wide() ? room() : wrap.clientWidth - gap * 2, Math.round((view.clientHeight - padV) * img.naturalWidth / img.naturalHeight)));
      if (Math.abs(view.offsetWidth - w) > 1) { view.style.width = `${w}px`; view.scrollLeft = k * w; }
    };
    const upd = () => {
      const k = Math.min(n, Math.round(view.scrollLeft / Math.max(1, view.clientWidth)) + 1);
      cnt.textContent = `${k} / ${n}`;
      if (prev) { prev.setAttribute("aria-disabled", k <= 1); next.setAttribute("aria-disabled", k >= n); }
      [...dots.children].forEach((d, j) => d.classList.toggle("on", j === k - 1));
      place();
    };
    const step = d => view.scrollBy({ left: d * view.clientWidth, behavior: reduce ? "auto" : "smooth" });
    const pin = () => { fit(); place(); };  // 사진이 온 뒤 · 창이 보인 뒤 · 화면 크기가 바뀐 뒤
    addEventListener("resize", pin);
    pv.addEventListener("transitionend", e => { if (e.target === pv && e.propertyName === "transform") pin(); });  // 11/23 열림(커지며 0.22초)이 다 끝난 때 한 번 더 — 타이머(360ms)가 늦게 돌면 열리는 중 잰 자리(넘김 단추가 위로 치우침)가 남았음
    view.addEventListener("scroll", upd, { passive: true });
    view.addEventListener("scroll", () => {
      const k = Math.round(view.scrollLeft / Math.max(1, view.clientWidth));
      [k, k + 1].forEach(j => { const im = view.children[j] && view.children[j].querySelector("img"); if (im && im.dataset.src) { im.src = im.dataset.src; im.removeAttribute("data-src"); } });
    }, { passive: true });
    let shutT = 0;  // 닫기 끝손질 타이머
    const gone = () => { clearTimeout(shutT); shutT = 0; pv.hidden = true; view.textContent = ""; zm.img = null; zm.z = 1; pv.classList.remove("zoom", "zg"); };
    const open = (i, btn, start = 0) => {  // start: 흐르는 벽(11/3)에서 누른 그 사진부터
      const list = posts[i] || [];
      if (!list.length) return;  // 12/8 한 장짜리 게시물도 엶(전엔 2장 미만이면 돌아감)
      if (shutT) gone();  // 닫는 0.3초 사이에 다시 열면 끝손질을 먼저 마침 — 늦게 온 타이머가 새 창을 숨겨 쪽이 inert로 굳었음(12/14)
      n = list.length;
      from = btn;
      const cov = document.querySelector(`#photo .wt[data-i="${i}"][data-k="0"]`);
      const sceneAlt = cov?.dataset.sceneAlt;
      const sim = cov ? { alt: cov.getAttribute("aria-label").replace(/ — \d+ \/ \d+$/, ""), lang: cov.lang } : btn.querySelector("img") || {}, alt = sim.alt || "";
      view.textContent = "";
      list.forEach((src, k) => {
        const f = document.createElement("figure"), img = document.createElement("img");
        if (Math.abs(k - start) > 1 && k > 1) img.dataset.src = src; else img.src = src;  // 셋째 장부터는 넘길 때 한 장 앞씩(10/27 점검 — 열 때 여러 장을 한꺼번에 받아 둘째 장이 늦었음)
        // 첫 장만 그 사진의 설명, 둘째 장부터는 '게시물 사진 2 / 20' — 첫 장 설명을 되풀이하면 다른 사진을 설명하게 됨(10/27 점검 남은 것 가4 · 장마다 설명은 출간 뒤)
        img.alt = k ? uiText("post_photo", "게시물 사진 {k} / {n}", { k: k + 1, n }) : sceneAlt || `${alt} (1 / ${n})`;
        if (sim.lang && !k) img.lang = sim.lang;  // 영어판의 한국어 대체 글은 한국어로(띠의 사진과 같게)
        img.addEventListener("load", () => { f.classList.add("is-settled"); pin(f); });
        img.addEventListener("error", () => f.classList.add("is-settled"));
        f.append(img, spinEl());  // 불러오는 중 고리(11/6 'B 둥근 고리') — 0.3초 넘게 걸릴 때만 보임(CSS) · 사진이 오면 숨김
        if (img.complete && img.naturalWidth) f.classList.add("is-settled");
        view.append(f);
      });
      foot.innerHTML = pcaps[i] ? pcaps[i].innerHTML : "";
      cur = i;
      // ⑬ 사진 한 장 링크(11/5 동원 'B 아래 줄 링크 복사 (권장)' — 목업 사진한장링크시안_v1): '게시물 ↗' 옆 글 단추 · 주소는 photo/#v{게시물}-{장}
      // 휴대폰은 공유 시트, 없으면 복사하고 2초 동안 '링크를 복사했습니다'(쪽 공유 단추와 같은 손) · 받은 사람은 그 사진이 열린 채로 ·
      // 사진은 차례 번호가 아니라 파일 이름(.cap의 data-pid)으로 — 사진이 늘거나 차례가 바뀌어도 나눈 링크가 같은 사진을 엶(없으면 차례 번호)
      const linkBtn = (cls, lab) => {  // '링크 복사' 단추 — 아래 글 줄 · 오른쪽 글 칸 둘 다(lab: 글자가 들어갈 자리 — 칸은 그림 옆 span)
        const lk = document.createElement("button");
        lk.type = "button";
        lk.className = cls;
        const say = t => { (lab ? lk.querySelector("span") : lk).textContent = t; };
        if (lab) lk.innerHTML = lab;
        say(uiText("pv_link", "링크 복사"));
        // 11/23 동원 "초록색 동그라미 체크표시도 나오면서 확실하게 복사가 완료됐다는 걸" → 시안 기준/브랜드 시안/복사완료시안_v1 → 버튼 "A 초록 ✓ (권장)":
        // 복사되면 2초 동안 초록 동그라미 체크(종이비행기는 그대로 · 글자 뒤) — 성공 = 초록(애플 · 구글 · 깃허브 관례) · 채도 낮은 #1F9D55
        const okEl = () => { const o = document.createElement("span"); o.className = "ok-c"; o.setAttribute("aria-hidden", "true"); o.innerHTML = '<svg viewBox="0 0 16 16"><path d="M3.5 8.4 6.6 11.4 12.5 4.8"/></svg>'; return o; };
        const done = on => {
          const cur = lk.querySelector(".ok-c");
          if (on && !cur) lk.append(okEl()); else if (!on && cur) cur.remove();  // 동원 "종이 비행기는 계속 있는 게 좋지" — 비행기는 그대로, 체크는 글자 뒤
        };
        lk.addEventListener("click", async ev => {
          ev.stopPropagation();
          const k = Math.round(view.scrollLeft / Math.max(1, view.clientWidth));
          const url = ((document.querySelector('link[rel="canonical"]') || {}).href || location.origin + location.pathname).split("#")[0] + `#v-${pid(cur)}-${k + 1}`;
          const r = await shareOrCopy({ url }, matchMedia("(hover: none)").matches, "photo", `${pid(cur)}-${k + 1}`);
          if (r === "sheet") return;
          say(r === "shared" ? uiText("shared", "링크를 복사했습니다") : uiText("copy_fail", "복사하지 못했습니다"));
          if (r === "shared") done(true);
          setTimeout(() => { done(false); say(uiText("pv_link", "링크 복사")); }, 2000);
        });
        return lk;
      };
      // 12/13 밤 동원 "인스타그램에서 보기 다시 넣어줘 대신에 그 사진 페이지가 아니라 내 인스타그램 주소만" — 사진마다의 게시물이 아니라 계정 주소(links의 인스타그램 = 글 칸 머리 아이디의 주소)
      const prof = side && side.querySelector(".pvi-n");
      const igLink = () => { const a = document.createElement("a"); a.href = prof.href; a.target = "_blank"; a.rel = "noopener"; return a; };
      const fa = [...foot.querySelectorAll("a")].pop();
      if (fa) fa.after(document.createTextNode(" · "), linkBtn("pvl"));
      else {  // 12/13 글 없는 사진 — 아래 글 줄에도 '인스타그램에서 보기' · '링크 복사'는 그대로
        const line = document.createElement("p"), small = document.createElement("small");
        if (prof) { const a = igLink(); a.textContent = `${uiText("pv_ig", "인스타그램에서 보기")} ↗`; small.append(a, document.createTextNode(" · ")); }
        small.append(linkBtn("pvl"));
        line.append(small);
        foot.append(line);
      }
      if (side) {  // 오른쪽 글 칸 채우기 — 원문(줄바꿈 그대로) · 해시태그 줄 · 작품 정보 · 아래 칸(인스타그램에서 보기 · 링크 복사 · 날짜)
        const inf = info[i] || {}, cap = pcaps[i], ko = document.documentElement.lang !== "ko";
        sideB.textContent = "";
        sideF.textContent = "";
        const row = document.createElement("div"), av = side.querySelector(".pvi-av").cloneNode(), tx = document.createElement("div");
        row.className = "pvi-r";
        const p = document.createElement("p"), u = document.createElement("b");
        u.textContent = side.querySelector(".pvi-n").textContent;
        p.append(u, " ", inf.t || "");
        if (ko && /[가-힣]/.test(inf.t || "")) p.lang = "ko";  // 옮긴 판에서도 인스타그램 원문은 쓴 말 그대로(띠 캡션과 같은 규칙)
        tx.append(p);
        if (inf.g && inf.g.length) { const g = document.createElement("p"); g.className = "pvi-g"; g.textContent = inf.g.join(" "); if (ko) g.lang = "ko"; tx.append(g); }
        if (cap) cap.querySelectorAll(".aw, details.cd").forEach(el => tx.append(el.cloneNode(true)));
        row.append(av, tx);
        if ((inf.t || "").trim() || tx.children.length > 1) sideB.append(row);  // 11/23 동원 "아무것도 말 없는 게시물은 저 아래 nam_dong_won_ 빼도" — 글 · 해시태그 · 작품 정보가 다 없으면 본문 줄을 그리지 않음(머리의 아이디와 같은 말 두 번)
        const dt = cap && cap.querySelector("small");
        const acts = document.createElement("div");
        acts.className = "pvi-x";
        if (prof) {
          const a = igLink();
          a.className = "pvi-go";  // 11/23 동원 캡처 '게시물 홍보하기' "이런식으로 느낌" — 오른쪽 둥근 버튼(먹 — 공개 사이트 무채색)
          a.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4.2"/><circle cx="17.3" cy="6.7" r=".9" fill="currentColor" stroke="none"/></svg><span></span>';
          a.querySelector("span").textContent = uiText("pv_ig", "인스타그램에서 보기");  // 동원 "인스타그램에서 보기가 왼쪽 … 링크 복사는 바로 옆 … 인스타그램 이모지는" — 아이콘 + 글자 버튼을 왼쪽, 링크 복사는 바로 옆
          acts.append(a);
        }
        acts.append(linkBtn("pvi-l", '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 3 10 14"/><path d="M21 3 14.5 21 10 14 3 9.5z"/></svg><span></span>'));
        sideF.append(acts);
        const day = dt && (dt.textContent.split("·").map(x => x.trim()).find(x => /\d/.test(x)) || "");
        if (day) { const d = document.createElement("p"); d.className = "pvi-d"; d.textContent = day; sideF.append(d); }
      }
      dots.textContent = "";
      list.forEach(() => dots.append(document.createElement("i")));
      if (btn && btn.matches(".wt, .mp-stage")) {  // 누른 사진 자리에서 창이 커지며 열림(11/4 손반응열_v1 08 · 12/16 모바일 미리보기)
        const r = btn.getBoundingClientRect();
        pv.style.setProperty("--ox", `${r.left + r.width / 2}px`);
        pv.style.setProperty("--oy", `${r.top + r.height / 2}px`);
        pv.classList.add("fromt");
      } else pv.classList.remove("fromt");
      pv.classList.remove("bare");  // 열 때는 늘 단추가 보이게
      pv.classList.add("fit");
      view.style.width = "";  // 앞 게시물의 폭은 버리고 이 게시물 사진으로 다시 잼(⑭)
      pv.hidden = false;
      if (wide()) view.style.width = `${Math.max(160, room())}px`;  // 넓은 창은 칸 폭부터 잡아 둠(빈 폭이면 사진 칸이 0으로 접혀 열 장 자리를 못 잼) — 사진이 오면 fit이 사진 폭으로
      H.classList.add("pv-on");
      others(true);
      view.scrollLeft = start * view.clientWidth;
      upd();
      view.querySelectorAll("figure").forEach(pin);  // 이미 받아 둔 사진은 창이 보인 지금 자리를 잼
      setTimeout(pin, reduce ? 0 : 360);  // 창이 커지며 열리는 0.22초 동안 잰 자리는 비틀려 있어(⑭ 칸 폭을 바꾼 뒤 단추가 옛 자리에 남았음) 다 열린 뒤 한 번 더
      requestAnimationFrame(() => requestAnimationFrame(() => pv.classList.add("on")));
      x.focus();
    };
    const shut = () => {
      if (pv.hidden) return;
      pv.classList.remove("on");
      others(false);
      H.classList.remove("pv-on");
      clearTimeout(shutT);
      shutT = setTimeout(gone, reduce ? 0 : 300);
      if (from) from.focus();
    };
    document.querySelectorAll("#photo :is(.pop,.mp-stage)").forEach(b => b.addEventListener("click", () => open(+b.dataset.i, b, +(b.dataset.k || 0))));
    x.addEventListener("click", shut);
    if (body) body.addEventListener("click", e => { if (e.target === body && e.detail && zm.z <= 1) shut(); });  // 넓은 창 사진 · 글 칸 둘레 빈 바탕(11/23)
    wrap.addEventListener("click", e => { if (e.target === wrap && e.detail && zm.z <= 1) shut(); });  // 11/20 사진 칸 양옆 빈 바탕(넘김 단추 자리 밖)도 누르면 닫힘
    // ① 사진을 누르면 단추 · 글이 0.3초에 숨어 사진만 남고, 다시 누르면 돌아옴(11/4 동원 'A 누르면 숨김' — 갤러리UX열_v1 01 · 아이폰 사진 앱) · 키보드로 단추에 오면 늘 보임
    // 손가락으로 연 창만 두 번 톡을 기다림(0.28초) — 두 번째 톡이 오면 숨기기 대신 확대(아래 ⑫) · 마우스 · 키보드는 지금처럼 바로
    let ptype = "", tapT = 0, tapX = 0, tapY = 0;
    view.addEventListener("pointerdown", e => { ptype = e.pointerType; }, true);
    view.addEventListener("click", e => {
      if (e.detail && zm.z <= 1 && !e.target.closest("img,video,button,a")) { shut(); return; }  // 11/20 동원 "다른 곳 마우스 눌러도 나갈 수 있게 … 비슷한 거 있으면 전부 다" — 사진 밖 빈 바탕을 누르면 닫힘(사진을 누르면 지금처럼 단추 · 글 숨김)
      if (ptype !== "touch" || !e.detail) { pv.classList.toggle("bare"); return; }
      if (tapT && Math.hypot(e.clientX - tapX, e.clientY - tapY) < 30) { clearTimeout(tapT); tapT = 0; zoomAt(e.clientX, e.clientY); return; }
      tapX = e.clientX; tapY = e.clientY;
      tapT = setTimeout(() => { tapT = 0; pv.classList.toggle("bare"); }, 280);
    });
    pv.addEventListener("focusin", ev => { if (ev.target !== view) pv.classList.remove("bare"); });
    // ④ 손가락으로 사진을 아래로 끌면 사진만 작아지며 따라오고 바탕이 걷힘 → 120px 넘게 끌고 놓으면 닫힘, 덜 끌면 제자리(11/4 동원 'B 사진만 작아지며' — 갤러리UX열_v1 04 · 아이폰 사진 앱)
    // 처음 8px로 방향을 가름 — 옆으로면 지금처럼 넘김(.pvs는 touch-action:pan-x) · 위로면 그대로 · 끄는 동안 옆 사진은 숨김
    let py0 = null, px0 = 0, pdd = 0, pdrag = false, pfig = null;
    const pfigs = () => [...view.querySelectorAll("figure")];
    view.addEventListener("pointerdown", e => { if (e.pointerType !== "touch") return; py0 = e.clientY; px0 = e.clientX; pdd = 0; pdrag = false; });
    view.addEventListener("pointermove", e => {
      if (py0 == null) return;
      if (zm.z > 1) { py0 = null; return; }  // 커진 동안 끌기는 사진 안 둘러보기(⑫)
      const dy = e.clientY - py0, dx = e.clientX - px0;
      if (!pdrag) {
        if (Math.abs(dy) < 8 && Math.abs(dx) < 8) return;
        if (dy <= 0 || Math.abs(dx) > Math.abs(dy)) { py0 = null; return; }
        pdrag = true;
        pfig = pfigs()[Math.round(view.scrollLeft / view.clientWidth)] || null;
        pfigs().forEach(f => { if (f !== pfig) f.style.visibility = "hidden"; });
        pv.classList.add("drag");
      }
      pdd = Math.max(0, dy);
      if (pfig) pfig.style.transform = `translateY(${pdd}px) scale(${Math.max(.7, 1 - pdd / 900)})`;
      pv.style.setProperty("--pvbg", Math.max(0, 1 - pdd / 300).toFixed(3));
    });
    const pend = () => {
      if (py0 == null) return;
      py0 = null;
      if (!pdrag) return;
      pdrag = false;
      const f = pfig, done = () => { if (f) f.style.transform = ""; pfigs().forEach(g => { g.style.visibility = ""; }); pv.style.removeProperty("--pvbg"); };
      pv.classList.remove("drag");
      pfig = null;
      if (pdd > 120) { shut(); setTimeout(done, reduce ? 0 : 320); } else done();
    };
    view.addEventListener("pointerup", pend);
    view.addEventListener("pointercancel", pend);
    // ⑫ 사진 확대(11/5 동원 "편의 부분 또 없나" → 목업 기준/브랜드 시안/사진확대시안_v1_휴대폰_A·B.png → 'A 손짓만 (권장)' — 아이폰 사진 앱 · 인스타그램 앱 손짓):
    // 두 번 톡 = 그 자리로 2.5배 · 다시 두 번 톡 = 원래대로 · 두 손가락 벌리기 1–4배 · 커진 동안 한 손가락 끌기 = 사진 안 둘러보기(옆 넘김 · 아래로 끌어 닫기는 쉼).
    // 사진은 제 칸(원래 크기의 테두리) 밖으로 안쪽 가장자리가 들어오지 않게 묶음 · 1.05배 아래로 놓으면 원래대로 · 넘기면(창을 닫거나 크기가 바뀌면) 원래대로
    const zm = { z: 1, x: 0, y: 0, img: null, r: null, g: null };
    const zImg = () => { const f = pfigs()[Math.round(view.scrollLeft / Math.max(1, view.clientWidth))]; return f && f.querySelector("img"); };
    const zDraw = () => {
      const { img, r } = zm;
      if (!img) return;
      zm.x = Math.min(0, Math.max(r.width * (1 - zm.z), zm.x));
      zm.y = Math.min(0, Math.max(r.height * (1 - zm.z), zm.y));
      img.style.transform = zm.z > 1 ? `translate(${zm.x}px,${zm.y}px) scale(${zm.z})` : "";
      pv.classList.toggle("zoom", zm.z > 1);
    };
    const zStart = () => {  // 원래 크기일 때 그 장 사진의 자리를 잼(바꾼 크기는 이 자리 기준)
      if (zm.z > 1 && zm.img) return true;
      const img = zImg();
      if (!img || !img.naturalWidth) return false;
      zm.img = img; img.style.transform = ""; zm.r = img.getBoundingClientRect(); zm.x = zm.y = 0;
      return true;
    };
    const zReset = () => { if (zm.img) { zm.z = 1; zDraw(); zm.img = null; } };
    const zoomAt = (cx, cy) => {
      if (zm.z > 1) { zReset(); return; }
      if (!zStart()) return;
      const px = cx - zm.r.left, py = cy - zm.r.top;
      if (px < 0 || py < 0 || px > zm.r.width || py > zm.r.height) { zm.img = null; return; }  // 사진 밖 빈자리 두 번 톡은 그대로 둠
      zm.z = 2.5; zm.x = px * (1 - zm.z); zm.y = py * (1 - zm.z);
      pv.classList.add("bare");
      zDraw();
    };
    const tp = (t, r) => [t.clientX - r.left, t.clientY - r.top];
    view.addEventListener("touchstart", e => {
      if (e.touches.length === 2 && zStart()) {
        const [a, b] = [...e.touches].map(t => tp(t, zm.r));
        zm.g = { d: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, m: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], z: zm.z, x: zm.x, y: zm.y };
        pv.classList.add("zg");
      } else if (e.touches.length === 1 && zm.z > 1) {
        const [a] = [...e.touches].map(t => tp(t, zm.r));
        zm.g = { p: a, x: zm.x, y: zm.y };
        pv.classList.add("zg");
      }
    }, { passive: true });
    view.addEventListener("touchmove", e => {
      if (!zm.g) return;
      e.preventDefault();  // 커진 사진을 끄는 동안 · 두 손가락 동안은 옆 넘김을 막음
      const g = zm.g;
      if (e.touches.length === 2 && g.d) {
        const [a, b] = [...e.touches].map(t => tp(t, zm.r)), m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        zm.z = Math.min(4, Math.max(1, g.z * Math.hypot(a[0] - b[0], a[1] - b[1]) / g.d));
        const k = zm.z / g.z;  // 손가락 가운데 아래 점이 그대로 손가락을 따라오게
        zm.x = m[0] - (g.m[0] - g.x) * k;
        zm.y = m[1] - (g.m[1] - g.y) * k;
      } else if (e.touches.length === 1 && g.p) {
        const [a] = [...e.touches].map(t => tp(t, zm.r));
        zm.x = g.x + a[0] - g.p[0];
        zm.y = g.y + a[1] - g.p[1];
      }
      zDraw();
    }, { passive: false });
    const zEnd = e => {
      if (!zm.g) return;
      if (e.touches.length) { zm.g = null; if (e.touches.length === 1 && zm.z > 1) { const [a] = [...e.touches].map(t => tp(t, zm.r)); zm.g = { p: a, x: zm.x, y: zm.y }; } return; }  // 두 손가락 중 하나만 뗌 → 남은 손가락으로 둘러보기
      zm.g = null;
      pv.classList.remove("zg");
      if (zm.z < 1.05) zReset();
    };
    view.addEventListener("touchend", zEnd);
    view.addEventListener("touchcancel", zEnd);
    addEventListener("resize", zReset);
    if (prev) { prev.addEventListener("click", () => step(-1)); next.addEventListener("click", () => step(1)); }
    docOn("keydown", ev => {  // 창 안 빈자리를 눌러 포커스가 쪽 바탕으로 빠져도 Esc · 좌우 키가 듣게 문서에서 받음(10/28 점검 3 — 「탁본」 한 장과 같게)
      if (pv.hidden) return;
      if (ev.key === "Escape") shut();
      else if (ev.key === "ArrowRight" || ev.key === "ArrowLeft") {
        ev.preventDefault();
        step(ev.key === "ArrowRight" ? 1 : -1);
      }
    });
    const vh = /^#v-([\w-]+)-(\d+)$/.exec(location.hash);  // ⑬ 받은 사진 한 장 링크 — 그 게시물을 그 장에서 열고 주소의 #은 지움(나눈 주소가 다시 나뉘지 않게)
    const vi = vh ? posts.findIndex((_, i) => pid(i) === vh[1]) : -1;
    if (vi >= 0) {
      const b = document.querySelector(`#photo .pop[data-i="${vi}"]`);
      history.replaceState(history.state, "", location.pathname + location.search);
      if (b) open(vi, b, Math.min(posts[vi].length - 1, Math.max(0, +vh[2] - 1)));
    }
  }

  // 사이트 안 찾기(10/26 검색 A 전체 화면 창) — 맨 위 막대 돋보기(또는 ⌘K · Ctrl+K)로 흰 한 장을 열고, 빌드가 쪽에 넣은 찾을 거리(#sidx)에서 찾음.
  // 띄어쓰기 · 부호 · 영문 대소문자 무시 · 초성만 쳐도(ㅌㅂ → 탁본). 검색어는 이 기기 밖으로 나가지 않음 · 열면 나머지 쪽은 inert · Esc나 '닫기'로 닫고 포커스는 돋보기로
  let leaving = false;  // 찾기에서 사이트 안 다른 쪽으로 가는 중(10/31 쪽 나누기) — 창을 닫을 때 쌓아 둔 기록 칸을 뒤로 걷지 않음(그 뒤로 가기가 Enter로 시작한 이동을 취소했음)
  const sq = document.querySelector(".sq"), srch = document.querySelector(".srch"), sidx = document.getElementById("sidx");
  if (sq && srch && sidx) {
    const items = JSON.parse(sidx.textContent);  // [갈래, 글, 자리, 갈 곳] · 칸 이름만 다섯째에 그 칸의 낱말(약력 · 차례 …)
    const inp = srch.querySelector("input"), res = srch.querySelector(".sr-res"), none = srch.querySelector(".sr-none");
    const cnt = srch.querySelector(".sr-n"), lab = srch.querySelector(".sr-lab"), sug = srch.querySelector(".sug");
    const clr = srch.querySelector(".clr");  // 친 글 지우기(11/4 동원 '오른쪽 끝에 x 동그라미 … 누르면 글자 다 사라지는 거') — 글이 있을 때만
    const say = srch.querySelector('[role="status"]');  // 결과 수 · '없음'을 화면 읽기 프로그램에 — 늘 자리에 있는 한 줄에서 글만 바꿈(숨겼다 보이면 안 읽힘, 10/27 점검)
    let sayT = 0;
    const K = "ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ";
    const cho = s => [...s].map(c => { const k = c.charCodeAt(0) - 0xac00; return k >= 0 && k < 11172 ? K[Math.floor(k / 588)] : c; }).join("");
    const skip = /[\s·「」『』〈〉《》,.!?'"“”‘’\-—–()・、。（）：]/;  // 일본어판(11/1) 부호 ・、。（）： 도
    // 견줄 글(빈칸 · 부호를 뺀 소문자) + 원래 글의 자리 — 찾은 낱말을 원래 글에서 굵게 감쌀 때 씀
    const norm = s => { const o = [], m = []; [...s.normalize("NFC")].forEach((c, i) => { if (!skip.test(c)) { o.push(c.toLowerCase()); m.push(i); } }); return [o.join(""), m]; };
    const esc = s => s.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
    // 영어판 · 일본어판 결과의 한국어(시 행 · 원제 '탁본')는 한국어로 읽히게 감쌈 — 태그 사이 글만(10/27 점검 a11y 9)
    const ko = s => H.lang !== "ko" ? s.replace(/[가-힣ㄱ-ㅎ](?:[가-힣ㄱ-ㅎ\s·「」『』〈〉《》,.!?“”‘’()—–-]*[가-힣ㄱ-ㅎ」』〉》])?/g, w => `<span lang="ko">${w}</span>`) : s;
    // 11/18 한글 치는 도중(동원 — 시안 UX여섯째시안_v1/⑧): '탁ㅂ · 탁보'(→ 탁본) · '싲'(→ 시집) · '알'(→ 아름)처럼 받침이 다음 글자 첫소리로 넘어가는 동안 0건이 깜빡였음(실측)
    // → 마지막 글자만 자모로 풀어 다음 글자들의 자모 앞머리와 견줌(앞 글자들은 그대로 같아야 함 · 네이버 · 쿠팡 찾기의 자모 자동 완성 꼴)
    const JD = { "ㄳ": "ㄱㅅ", "ㄵ": "ㄴㅈ", "ㄶ": "ㄴㅎ", "ㄺ": "ㄹㄱ", "ㄻ": "ㄹㅁ", "ㄼ": "ㄹㅂ", "ㄽ": "ㄹㅅ", "ㄾ": "ㄹㅌ", "ㄿ": "ㄹㅍ", "ㅀ": "ㄹㅎ", "ㅄ": "ㅂㅅ", "ㅘ": "ㅗㅏ", "ㅙ": "ㅗㅐ", "ㅚ": "ㅗㅣ", "ㅝ": "ㅜㅓ", "ㅞ": "ㅜㅔ", "ㅟ": "ㅜㅣ", "ㅢ": "ㅡㅣ" };
    const JUN = "ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ", JON = ["", ..."ㄱㄲㄳㄴㄵㄶㄷㄹㄺㄻㄼㄽㄾㄿㅀㅁㅂㅄㅅㅆㅇㅈㅊㅋㅌㅍㅎ"];
    const jm = c => { const k = c.charCodeAt(0) - 0xac00; const d = x => JD[x] || x; return k >= 0 && k < 11172 ? K[Math.floor(k / 588)] + d(JUN[Math.floor(k % 588 / 28)]) + d(JON[k % 28]) : d(c); };
    const loose = (nt, nq) => {  // [자리, 맞은 글자 수] 또는 null — 마지막 글자가 한글일 때만
      const L = nq.slice(-1), P = nq.slice(0, -1);
      if (!/[가-힣ㄱ-ㅣ]/.test(L)) return null;
      const jl = jm(L);
      for (let i = nt.indexOf(P); i >= 0; i = nt.indexOf(P, i + 1)) {
        let r = "", n = 0;
        while (r.length < jl.length && i + P.length + n < nt.length) r += jm(nt[i + P.length + n++]);
        if (r.startsWith(jl)) return [i, P.length + n];
        if (!P) break;
      }
      if (!P) { for (let i = 1; i < nt.length; i++) { let r = "", n = 0; while (r.length < jl.length && i + n < nt.length) r += jm(nt[i + n++]); if (r.startsWith(jl)) return [i, n]; } }
      return null;
    };
    const find = q => {
      const [nq] = norm(q);
      if (!nq) return [];
      const ch = /^[ㄱ-ㅎ]+$/.test(nq), out = [];
      const one = (H.lang === "en" || H.lang === "es" || H.lang === "fr") && nq.length > 4 && nq.endsWith("s") ? nq.slice(0, -1) : "";  // 영어 복수형(films · poems)은 끝 s를 떼고 한 번 더(10/28 점검 5)
      items.forEach(it => {
        const [nt, map] = norm(it[1]), hay = ch ? cho(nt) : nt;
        let w = nq, at = hay.indexOf(nq);
        if (at < 0 && one) { w = one; at = hay.indexOf(one); }
        if (at < 0 && !ch) { const lz = loose(nt, nq); if (lz) { at = lz[0]; w = { length: lz[1] }; } }
        if (at < 0) {  // 칸 이름은 그 칸의 낱말로도('약력' → 소개) — 굵게 할 글자가 없어 이름 그대로, 앞부분이 맞은 것과 함께 위로
          // 낱말을 붙여 견줌('사는 곳'처럼 띄운 말도) · 초성만 쳤으면 낱말 첫머리만(ㅅㅈ → 사진은 맞고 메시지는 안 맞게)
          const [kw, ...als] = typeof it[4] === "string" ? it[4].split("¦") : [""];
          if (kw && (ch ? kw.split(" ").some(x => cho(norm(x)[0]).startsWith(nq)) : [nq, one].some(x => x && norm(kw)[0].includes(x)))) { out.push({ it, at: 0, html: esc(it[1]) }); return; }
          // 11/18 다른 판 이름 · 원제 · 로마자로 맞으면 결과 밑에 그 이름(그 판 낱말로 맞은 것이 먼저 · 로마자는 세 글자부터 — 'li'가 Living에 붙지 않게)
          const al = !ch && (nq.length >= 3 || /[^a-z]/.test(nq)) && als.find(x => [nq, one].some(y => y && norm(x)[0].includes(y)));
          if (al) out.push({ it, at: 0, html: esc(it[1]), al });
          return;
        }
        const cs = [...it[1].normalize("NFC")], a = map[at], b = map[at + w.length - 1] + 1;
        out.push({ it, at, html: esc(cs.slice(0, a).join("")) + "<b>" + esc(cs.slice(a, b).join("")) + "</b>" + esc(cs.slice(b).join("")) });
      });
      return out.sort((x, y) => (x.at > 0) - (y.at > 0));  // 최대 10개는 run()에서 최근 찾은 것을 앞으로 올린 뒤 자름(11/16) · 앞부분이 맞는 것부터, 같으면 갈래 차례(칸 · 시집 · 차례 · 시 · 소개 …)
    };
    // 11/18 오타(동원 — 시안 ⑩): 로마자 낱말이 결과가 없으면 찾을 거리의 낱말 가운데 한두 글자 차이(4~7자 1 · 8자 넘게 2 — Algolia · 구글 꼴)로 고쳐 찾음 · 알림은 한/영 자판 줄과 같은 꼴
    const VOC = (() => { const m = new Map(); items.forEach(it => [it[1], typeof it[4] === "string" ? it[4] : ""].join(" ").toLowerCase().split(/[^a-zà-ÿа-яё]+/).forEach(x => { if (x.length >= 4) m.set(x, (m.get(x) || 0) + 1); })); return m; })();
    const dist = (a, b, mx) => {  // 맞바꿈도 한 번으로 세는 편집 거리(다메라우) · mx를 넘으면 그만
      if (Math.abs(a.length - b.length) > mx) return mx + 1;
      const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
      for (let j = 1; j <= b.length; j++) d[0][j] = j;
      for (let i = 1; i <= a.length; i++) {
        let lo = 1e9;
        for (let j = 1; j <= b.length; j++) {
          const c = a[i - 1] === b[j - 1] ? 0 : 1;
          d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + c);
          if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
          lo = Math.min(lo, d[i][j]);
        }
        if (lo > mx) return mx + 1;
      }
      return d[a.length][b.length];
    };
    const fixTypo = t => {
      let changed = false;
      const out = t.split(/(\s+)/).map(w => {
        const lw = w.toLowerCase();
        if (lw.length < 4 || !/^[a-zà-ÿа-яё]+$/.test(lw) || VOC.has(lw)) return w;
        const mx = lw.length >= 8 ? 2 : 1;
        let best = null, bd = mx + 1, bn = 0;
        VOC.forEach((n, v) => { const dd = dist(lw, v, mx); if (dd < bd || (dd === bd && n > bn)) { best = v; bd = dd; bn = n; } });
        if (!best || bd > mx) return w;
        changed = true;
        return best;
      }).join("");
      return changed ? out : "";
    };
    // 방향키로 고른 줄(10/27 동원 요청 · 10/28 A 옅은 바탕) — 포커스는 입력 칸에 두고 고른 줄만 표시(aria-activedescendant) · 더 치면 그대로 이어서 찾음
    let act = -1, lastQ = null;
    const opts = () => [...(sug.hidden ? res : sug).querySelectorAll('[role="option"]')];
    const pick = k => {
      const o = opts();
      act = o[k] ? k : -1;
      o.forEach((el, i) => { el.classList.toggle("on", i === act); el.setAttribute("aria-selected", i === act ? "true" : "false"); });
      if (act < 0) inp.removeAttribute("aria-activedescendant");
      else { inp.setAttribute("aria-activedescendant", o[act].id); o[act].scrollIntoView({ block: "nearest" }); }
    };
    // 최근 찾은 말(11/6 동원 "아래에 남겨도 좋겠다 우리 검색어" · 무인양품 검색 창 → "웹은 왼쪽 오른쪽으로 보여달라니까? 앱은 최근 검색어가 위에"):
    // 넓은 창은 왼쪽 최근 찾은 말 · 오른쪽 추천 두 단, 휴대폰은 추천 위에 칩 한 줄 · 이 기기에만(localStorage srch-recent — 서버로 보내지 않음) · 최근 다섯 ·
    // 결과로 갈 때 친 글을 남김 · 누르면 그 말로 다시 찾음 · ×로 하나 · '모두 지우기' · 없으면 '최근 찾은 말이 없습니다'(무인양품 꼴) · 인기 검색어는 넣지 않음(검색어를 모아야 해서)
    const RK = "srch-recent", srh = document.createElement("div"), rc = document.createElement("div"), rec = document.createElement("div");
    srh.className = "srh"; rc.className = "rc"; rec.className = "sr-rec";
    lab.before(srh); rec.append(lab, sug); srh.append(rc, rec);
    const recent = () => { try { const a = JSON.parse(localStorage.getItem(RK) || "[]"); return Array.isArray(a) ? a.filter(x => typeof x === "string").slice(0, 5) : []; } catch (x) { return []; } };
    const keepR = a => { try { if (a.length) localStorage.setItem(RK, JSON.stringify(a.slice(0, 5))); else localStorage.removeItem(RK); } catch (x) { /* 저장소가 막힌 창 */ } };
    const remember = q => { q = q.trim().slice(0, 80); if (q) keepR([q, ...recent().filter(x => x !== q)]); };
    const RC_IC = '<svg class="ic" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" aria-hidden="true" focusable="false"><circle cx="10" cy="10" r="7"/><path d="M10 6v4l2.6 1.6"/></svg>';  // 최근 검색어 앞 시계(11/16 동원 구글 캡처 "최근 검색어는 돋보기 말고 이렇게 시계 표시") — 결과 돋보기와 같은 선 굵기
    const drawR = () => {
      const a = recent().filter(x => find(x).length);  // 12/13 화면에서 빠진 글의 옛 기록은 보이지 않음(눌러도 결과 없음)
      rc.innerHTML = `<div class="rc-h"><p class="sr-lab">${esc(uiText("recent_title", "최근 검색어"))}</p>` + (a.length ? `<button type="button" class="rc-x">${esc(uiText("recent_clear", "모두 지우기"))}</button>` : "") + "</div>" +
        (a.length ? '<ul class="rc-l">' + a.map(q => `<li><button type="button" class="rc-q" data-q="${esc(q)}">${RC_IC}<span>${esc(q)}</span></button><button type="button" class="rc-d" data-rm="${esc(q)}" aria-label="${esc(uiText("recent_del", "{q} 지우기", { q }))}"><svg viewBox="0 0 18 18" aria-hidden="true"><path d="M5 5l8 8M13 5l-8 8"/></svg></button></li>`).join("") + "</ul>"
          : `<p class="rc-n">${esc(uiText("recent_none", "최근 검색어가 없습니다"))}</p>`);
    };
    rc.addEventListener("click", ev => {
      const d = ev.target.closest(".rc-d, .rc-x");
      if (!d) return;
      ev.stopPropagation();
      keepR(d.classList.contains("rc-x") ? [] : recent().filter(x => x !== d.dataset.rm));
      drawR();
      inp.focus();
    });
    drawR();
    let gaT = 0;
    const gaSent = new Set();
    const gaSearch = (q, n) => {
      const t = q.trim().slice(0, 100);
      if (!t || gaSent.has(t) || /@|\d[\d\s-]{6,}\d/.test(t)) return;  // 메일 주소 · 전화번호 꼴은 보내지 않음(GA4 정책 — 개인 식별 정보 금지)
      gaSent.add(t);
      document.dispatchEvent(new CustomEvent("ndw-ga", { detail: { n: "search", q: t, r: n } }));
      // 11/29 사이트 검색어 데이터 설계(관리 화면 — 동원 "권장대로 1~4"): 결과가 0이면 search_empty도 — GA4 맞춤 측정기준 없이 이벤트 이름만으로 '결과 없음'을 셈
      if (n === 0) document.dispatchEvent(new CustomEvent("ndw-ga", { detail: { n: "search_empty", q: t } }));
    };
    // 결과 줄 누름(search_click) — 그때 칸의 검색어(같은 거르기) + 갈 곳(사이트 안은 경로 · 바깥은 주소 그대로) · 최근 검색어 줄 누름은 빼고 결과 줄만
    // 12/17 동원 '운영처럼 보내기' — NW-59 · 60의 검색어 뺌을 되돌림(어드민 '사이트 검색어'가 끊기지 않게)
    const gaClick = a => {
      const t = inp.value.trim().slice(0, 100);
      if (!t || /@|\d[\d\s-]{6,}\d/.test(t)) return;
      let u = a.getAttribute("href") || "";
      try { const l = new URL(a.href); if (l.origin === location.origin) u = l.pathname + l.hash; } catch (x) { /* 그대로 */ }
      clearTimeout(gaT); gaSearch(t, res.querySelectorAll("a").length);  // 1.5초 전에 눌러도 search가 먼저 남게(같은 말은 한 번)
      document.dispatchEvent(new CustomEvent("ndw-ga", { detail: { n: "search_click", q: t, u: u.slice(0, 200) } }));
    };
    const SR_IC = '<svg class="ic" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true" focusable="false"><circle cx="8.5" cy="8.5" r="6"/><path d="M13 13l5 5" stroke-linecap="round"/></svg>';  // 찾기 칸 돋보기와 같은 선
    // 페이지 줄(맨 위 메뉴의 칸)은 돋보기 대신 32px 사각 그림 + 설명 한 줄(11/16 시안 찾기결과그림시안_v1 A) — 그림 · 설명은 build.py가 여섯째 값으로
    const PG_IC = {
      mail: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.3" aria-hidden="true" focusable="false"><rect x="3" y="5" width="14" height="10" rx="1"/><path d="M3.5 5.5L10 11l6.5-5.5"/></svg>',
      pen: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M4 16l1-4 8-8 3 3-8 8z"/><path d="M11 6l3 3"/></svg>'
    };
    const pgTh = th => th[1] === "i" ? `<span class="th i">${PG_IC[th[0]] || ""}</span>` : `<img class="th${th[1] === "ct" ? " th-ct" : ""}" src="${esc(th[0])}" alt="" width="32" height="32" decoding="async">`;
    // 11/18 한/영 자판 실수(동원 버튼 "A 바꿔서 찾고 한 줄 (권장)" — 시안 기준/브랜드 시안/UX여섯째시안_v1/⑤ · 네이버 · 구글 한국어 검색 꼴): 영문 자판으로 친 말(xkrqhs)이
    // 결과가 없고 0.45초 멈추면 두벌식으로 짜 보아(탁본) 결과가 있으면 칸을 그 말로 바꾸고 위에 한 줄 '“탁본”으로 찾았어요 · xkrqhs 그대로 찾기'. 본래 말에 결과가 있으면 바꾸지 않음
    const KM = { q: "ㅂ", w: "ㅈ", e: "ㄷ", r: "ㄱ", t: "ㅅ", y: "ㅛ", u: "ㅕ", i: "ㅑ", o: "ㅐ", p: "ㅔ", a: "ㅁ", s: "ㄴ", d: "ㅇ", f: "ㄹ", g: "ㅎ", h: "ㅗ", j: "ㅓ", k: "ㅏ", l: "ㅣ", z: "ㅋ", x: "ㅌ", c: "ㅊ", v: "ㅍ", b: "ㅠ", n: "ㅜ", m: "ㅡ", Q: "ㅃ", W: "ㅉ", E: "ㄸ", R: "ㄲ", T: "ㅆ", O: "ㅒ", P: "ㅖ" };
    const KCH = "ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ", KJU = "ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ", KJO = ["", ..."ㄱㄲㄳㄴㄵㄶㄷㄹㄺㄻㄼㄽㄾㄿㅀㅁㅂㅄㅅㅆㅇㅈㅊㅋㅌㅍㅎ"];
    const KVV = { "ㅗㅏ": "ㅘ", "ㅗㅐ": "ㅙ", "ㅗㅣ": "ㅚ", "ㅜㅓ": "ㅝ", "ㅜㅔ": "ㅞ", "ㅜㅣ": "ㅟ", "ㅡㅣ": "ㅢ" }, KCC = { "ㄱㅅ": "ㄳ", "ㄴㅈ": "ㄵ", "ㄴㅎ": "ㄶ", "ㄹㄱ": "ㄺ", "ㄹㅁ": "ㄻ", "ㄹㅂ": "ㄼ", "ㄹㅅ": "ㄽ", "ㄹㅌ": "ㄾ", "ㄹㅍ": "ㄿ", "ㄹㅎ": "ㅀ", "ㅂㅅ": "ㅄ" };
    const kb2ko = str => {
      let o = "", c = "", v = "", f = "";
      const fl = () => { o += c && v ? String.fromCharCode(0xAC00 + (KCH.indexOf(c) * 21 + KJU.indexOf(v)) * 28 + KJO.indexOf(f)) : c + v + f; c = v = f = ""; };
      for (const ch of str) {
        const j = KM[ch] || KM[ch.toLowerCase()];
        if (!j) { fl(); o += ch; continue; }
        if (KJU.includes(j)) {
          if (f) { let nc = f; const sp = Object.keys(KCC).find(k => KCC[k] === f); if (sp) { f = sp[0]; nc = sp[1]; } else f = ""; fl(); c = nc; v = j; }  // 받침이 다음 글자 첫소리로(탁ㅂㅗ → 탁보)
          else if (v) { if (c && KVV[v + j]) v = KVV[v + j]; else { fl(); v = j; } }
          else v = j;
        } else if (c && v && !f && KJO.includes(j)) f = j;
        else if (f && KCC[f + j]) f = KCC[f + j];
        else { fl(); c = j; }
      }
      fl();
      return o;
    };
    const roJ = w => { const x = w.charCodeAt(w.length - 1) - 0xAC00; if (!(x >= 0 && x < 11172)) return /[aeiouyl]$/i.test(w) ? "로" : "으로"; const jo = x % 28; return jo && jo !== 8 ? "으로" : "로"; };  // 로마자 낱말은 끝 글자 소리로(lily → 로 · rubbing → 으로)  // 받침 있으면 '으로'(ㄹ 받침은 '로')
    const kbN = document.createElement("p"); kbN.className = "sr-kb"; kbN.hidden = true; cnt.before(kbN);
    let kbT = 0, kbTo = "", kbFrom = "", kbSkip = "";
    const kbTry = q => {
      clearTimeout(kbT);
      const t = q.trim();
      if (t === kbSkip || !/^[a-zA-Zà-ÿА-яЁё ]{2,}$/.test(t)) return;
      kbT = setTimeout(() => {
        if (inp.value.trim() !== t) return;
        let k = kb2ko(t);
        if (!/[가-힣]/.test(k) || /[a-zA-Z]/.test(k) || !find(k).length) k = fixTypo(t);  // 한/영 자판이 아니면 오타로(11/18)
        if (!k || !find(k).length) return;
        kbFrom = t; kbTo = k; inp.value = k; run();
      }, 450);
    };
    const run = () => {
      const q = inp.value;
      if (q === lastQ) return;  // 글자가 그대로면(한글 한 글자 마침 등) 다시 그리지 않음 — 고른 줄을 지킴
      lastQ = q;
      const empty = !q.trim(), showSug = empty;
      // 최근에 눌러 간 결과는 맨 위에 시계로(11/16 동원 "ㅁㅇ 를 검색하고 마지막 아침에를 눌러도 최근 검색어는 ㅁㅇ로 나오고 시계 표시도 안나온다" — 구글 예상 검색어 꼴) · 같은 제목이 둘이면 첫 줄만 · 그다음 최대 10개
      const rcs = empty ? [] : recent(), seen = new Set();
      if (q.trim() !== kbTo) kbTo = kbFrom = "";
      kbN.hidden = !kbTo;
      if (kbTo) {
        kbN.textContent = "";
        const lk = document.createElement("button"); lk.type = "button"; lk.textContent = uiText("kb_orig", "{q} 그대로 찾기", { q: kbFrom });
        lk.addEventListener("click", () => { kbSkip = kbFrom; kbTo = ""; inp.value = kbFrom; run(); inp.focus(); });
        kbN.append(uiText("kb_found", "“{k}”{ro} 찾았어요", { k: kbTo, ro: roJ(kbTo) }) + " · ", lk);
      }
      const hits = (empty ? [] : find(q)).map((h, k) => { const r = rcs.indexOf(h.it[1]); const on = r >= 0 && !seen.has(h.it[1]); if (on) seen.add(h.it[1]); return { ...h, rc: on ? r : 99, k }; })
        .sort((x, y) => x.rc - y.rc || x.k - y.k).slice(0, 10);
      // 같은 글이 두 곳(시집 카드 제목 = 「탁본」 첫 행 등)이면 둘 다 두고 제목 아래 작은 둘째 줄로 자리를 가름(11/16 동원 "문을 열고 나오면 두개 나오는 거 이상하잖아" → 시안 찾기결과겹침시안_v1 '③ 아래 둘째 줄') — 견줌은 부호 · 대소문자를 뺀 글(영어판 제목 꼴 · 행 꼴도 같게)
      const dupN = new Map(), dk = h => norm(h.it[1])[0];
      hits.forEach(h => dupN.set(dk(h), (dupN.get(dk(h)) || 0) + 1));
      const where = it => it[2] && it[2].length <= 14 ? `${it[0]} · ${it[2]}` : it[0];  // 갈래 + 짧은 자리(61–62쪽) — 책 설명처럼 긴 자리는 갈래만  // 추천은 빈 칸일 때만 — 찾는 글이 없으면 '결과 없음' 한 줄(11/4 동원 '추천으로 나오거든? 차라리 … 결과 없음' — 노션 꼴 · 전엔 10/28 점검 4로 추천을 함께)
      if (clr) clr.hidden = !q;
      lab.hidden = sug.hidden = srh.hidden = !showSug;
      if (showSug) drawR();
      cnt.hidden = true;  // '찾은 것 n'은 화면에 보이지 않게(11/16 동원 "찾은 것 12 이런 건 넣지 않아도 돼") — 화면 읽기 프로그램에는 아래 say로 그대로 읽어 줌
      cnt.textContent = uiText("search_count", "찾은 것 {n}", { n: hits.length });
      res.innerHTML = hits.map((h, i) => {
        const ext = /^https?:/.test(h.it[3]), th = Array.isArray(h.it[5]) ? h.it[5] : null, pd = th && (th[2] || h.it[2]);
        return `<li role="none"><a role="option" id="sr${i}" aria-selected="false"${th ? ' class="pg"' : ""} href="${esc(h.it[3])}" data-t="${esc(h.it[1])}"${ext ? ' target="_blank" rel="noopener"' : ""}>${h.rc < 99 ? RC_IC : th ? pgTh(th) : SR_IC}` +
          `<span class="tx">${ko(h.html)}${ext ? ` <span aria-hidden="true">↗</span><span class="sr">${esc(uiText("new_tab", " (새 창)"))}</span>` : ""}${h.al ? `<small class="sr-sub sr-al">${ko(esc(h.al))}</small>` : pd ? `<small class="sr-sub">${ko(esc(pd))}</small>` : dupN.get(dk(h)) > 1 ? `<small class="sr-sub">${ko(esc(where(h.it)))}</small>` : ""}</span></a></li>`;  // 11/16 동원: 앞에 돋보기(구글 예상 검색어 꼴) · 오른쪽 자리(61~62쪽 · 자주 묻는 질문 등)는 뺌 · 왼쪽 갈래(「탁본」 · 차례 · 이달)도 뺌(시안 찾기결과갈래시안_v1 'A 갈래 뺌 (권장)')  // 새 창은 끝에 ↗(10/28 점검 7 — 사이트 링크 규칙)
      }).join("");
      none.hidden = empty || hits.length > 0;
      if (!empty && !hits.length) kbTry(q); else clearTimeout(kbT);
      // 결과 없음(11/6 섬세한 배려 2차 ① — 동원 'A 친 말 + 길 한 줄' · 알라딘 · Toteme · 예스24): 친 말을 그 판의 따옴표로 되돌려 보이고 아래에 해 볼 길 한 줄 — 친 말은 글자로만(textContent)
      if (!none.hidden) none.firstElementChild.textContent = uiText("search_none_q", "“{q}”에 맞는 것이 없습니다.", { q: q.trim() });
      inp.setAttribute("aria-controls", showSug ? sug.id : res.id);
      inp.setAttribute("aria-expanded", opts().length ? "true" : "false");
      pick(-1);
      clearTimeout(sayT);
      // 입력 확정 시 결과 수만 보냄. 같은 창에서 같은 검색어의 중복은 기기 안에서만 거름.
      clearTimeout(gaT);
      if (!empty) gaT = setTimeout(() => gaSearch(q, hits.length), 1500);
      const msg = empty ? "" : (kbTo ? kbN.firstChild.textContent : "") + (hits.length ? cnt.textContent : none.firstElementChild.textContent);
      sayT = setTimeout(() => { if (say) say.textContent = msg; }, 400);  // 치는 동안 글자마다 읽지 않게 잠깐 멈춘 뒤
    };
    let from = null;
    // 문구가 칸보다 길면(좁은 휴대폰 · 긴 말) 짧은 말로 — 잘린 'namdongwon.com 검…' 대신 '검색하기'(11/15)
    const phL = inp.placeholder, phS = inp.dataset.phS || phL, phC = document.createElement("canvas").getContext("2d");
    const phFit = () => {
      const c = getComputedStyle(inp);
      phC.font = `${c.fontWeight} ${c.fontSize} ${c.fontFamily}`;
      inp.placeholder = phC.measureText(phL).width <= inp.clientWidth ? phL : phS;
    };
    addEventListener("resize", () => { if (!srch.hidden) phFit(); });
    const others = on => [...document.body.children].forEach(el => { if (el !== srch && el.tagName !== "SCRIPT") el.inert = on; });
    // 찾기 창이 열린 동안 아래 쪽을 묶어 둠(11/16 동원 아이폰 캡처 "스크롤 내리는 게 검색창이랑 따로 놀잖아 … 검색창은 독립적이어야 해"):
    // 아이폰은 자판이 올라오면 position:fixed 창이 쪽과 함께 밀리고, html overflow:hidden만으로는 쪽이 굴러 창 아래로 쪽이 비쳤음 → 몸을 그 자리에 고정(top:-y) · 닫을 때 같은 자리로 되돌림
    // 자판 높이만큼 창 안 아래 여백(--kb)을 더해 마지막 줄까지 자판 위로 올려 볼 수 있게
    let lockY = 0;
    const bs = document.body.style;
    const kbFit = () => { const v = window.visualViewport; srch.style.setProperty("--kb", v ? Math.max(0, Math.round(innerHeight - v.height - v.offsetTop)) + "px" : "0px"); };
    if (window.visualViewport) on(visualViewport, "resize", () => { if (!srch.hidden) kbFit(); });
    const unlock = () => {
      Object.assign(bs, { position: "", top: "", left: "", right: "", width: "" });
      H.dataset.srBack = "1";  // 되돌리는 스크롤 한 번은 '아래로 내림'이 아님 — 맨 위 띠를 숨기지 않게(sc가 읽고 지움)
      scrollTo({ top: lockY, behavior: "instant" });
    };
    addEventListener("pageshow", ev => { if (ev.persisted && bs.position === "fixed" && srch.hidden) unlock(); });
    const open = (returnTo = document.activeElement) => {
      if (!srch.hidden) return;
      gaSent.clear();
      from = returnTo;
      lockY = scrollY;
      Object.assign(bs, { position: "fixed", top: -lockY + "px", left: "0", right: "0", width: "100%" });
      srch.inert = false;
      srch.hidden = false;
      H.classList.add("sr-on");
      others(true);
      inp.value = "";
      lastQ = null;
      run();
      phFit();
      kbFit();
      inp.focus();
    };
    const shut = back => {
      if (srch.hidden) return;
      srch.hidden = true;
      H.classList.remove("sr-on");
      if (!leaving) unlock();  // 다른 쪽으로 떠나는 길이면 풀지 않음 — 떠나는 순간 쪽이 튀면 쪽 넘김 장면(View Transition)이 끊겼음 · 뒤로 가기로 돌아오면 pageshow에서 풂
      others(false);
      if (back) {
        // 검색 중 창이 넓어져 모바일 메뉴 단추가 사라졌다면 돋보기로 돌아감.
        const visibleFrom = from && from !== document.body && from.getClientRects().length
          && !from.closest("[inert]") && getComputedStyle(from).visibility === "visible";
        (visibleFrom ? from : sq).focus({ preventScroll: true });
      }
    };
    // 결과로 가기 — 사진은 그 장으로 넘기고, 나머지는 그 줄을 화면 가운데에 두고 잠깐 옅은 바탕
    const goTo = href => {
      if (!document.dispatchEvent(new CustomEvent("bx-goto", { detail: href, cancelable: true }))) return;  // 12/8 시집 A+D — 「탁본」 읽기 판 · 차례 카드 줄
      const p = /^#p(\d+)$/.exec(href);
      const el = document.querySelector(p ? "#photo" : href);
      if (!el) return;
      const fold = el.closest("details");  // '지난 소식'처럼 접힌 묶음 안이면 펼친 뒤에
      if (fold && !fold.open) fold.open = true;
      const sec = el.matches("section, article"), big = el.offsetHeight > innerHeight * 0.6;  // 칸 · 큰 덩어리(차례 전체)는 머리를 위에, 한 줄은 화면 가운데에
      el.scrollIntoView({ block: sec || big ? "start" : "center", behavior: reduce ? "auto" : "smooth" });
      if (p) {  // 흐르는 벽(11/3) — 그 게시물을 창으로 엶(첫 사진 단추에 포커스를 두고 누름 — 창을 닫으면 그 자리로)
        const b = document.querySelector(`#photo .wt[data-i="${+p[1]}"][data-k="0"]`);
        if (b) { b.focus({ preventScroll: true }); b.click(); }
        return;
      }
      if (!sec && !big) flashHit(el);
      if (!el.hasAttribute("tabindex")) el.setAttribute("tabindex", "-1");
      el.focus({ preventScroll: true });
    };
    if (/^#p\d+$/.test(location.hash)) goTo(location.hash);  // 다른 쪽 찾기 결과로 사진 쪽에 온 사람(10/31 쪽 나누기 — photo/#p3) — 그 장으로 넘김
    sq.addEventListener("click", () => open(sq));
    srch.querySelector(".x").addEventListener("click", () => shut(true));
    const sclose = srch.querySelector(".sr-close");  // 넓은 창 아래 '검색 닫기'(11/15 시안 A) — 위 닫기와 같게
    if (sclose) sclose.addEventListener("click", () => srch.querySelector(".x").click());
    if (clr) clr.addEventListener("click", () => { inp.value = ""; run(); inp.focus(); });
    // 빈 곳을 누르면 닫힘(11/4 동원 '검색에서 빈화면 클릭하면 나가지는 거로') — 누른 곳 · 뗀 곳이 모두 빈 곳일 때만(입력 칸에서 끌어 고르다 밖에서 떼면 그대로)
    const blank = el => el === srch || (el instanceof Element && el.matches(".srch .in, .sr-none, .sr-lab, .sr-n, .sug, .sr-res, .srch [role=status], .srh, .rc, .sr-rec, .rc-h, .rc-n, .rc-l"));
    let downBlank = false;
    srch.addEventListener("pointerdown", ev => { downBlank = blank(ev.target); });
    srch.addEventListener("click", ev => { if (downBlank && blank(ev.target)) shut(true); downBlank = false; });
    // ↑↓ — 맨 아래 다음 · 맨 위 앞은 입력 칸(고른 줄 없음)으로, 검색창 자동 완성처럼 돎. Tab으로 줄에 가 있었으면 그 줄에서 이어서
    srch.addEventListener("keydown", ev => {
      if ((ev.key !== "ArrowDown" && ev.key !== "ArrowUp") || ev.altKey || ev.metaKey || ev.ctrlKey || ev.shiftKey) return;
      const o = opts(), at = ev.target === inp ? act : o.indexOf(ev.target);
      if (!o.length || (ev.target !== inp && at < 0)) return;
      ev.preventDefault();
      let k = at + (ev.key === "ArrowDown" ? 1 : -1);
      if (k >= o.length) k = -1; else if (k < -1) k = o.length - 1;
      if (ev.target !== inp) inp.focus();
      pick(k);
    });
    inp.addEventListener("input", run);
    // 돋보기를 누르는 단추로(11/6 동원 "돋보기도 마우스 오버시 뭐 엔터기능이라던가 그런 게 없어") — 친 글이 있으면 Enter와 같게(고른 줄 · 없으면 첫 결과로) · 비어 있으면 입력 칸으로
    const glass = srch.querySelector(".bar > svg");
    if (glass) {
      const gb = document.createElement("button");
      gb.type = "button";
      gb.className = "sgo";
      gb.setAttribute("aria-label", uiText("search_go", "찾기"));
      glass.replaceWith(gb);
      gb.append(glass);
      gb.addEventListener("click", () => {
        const to = inp.value.trim() && (opts()[act] || res.querySelector("a"));
        if (to) to.click(); else inp.focus();
      });
    }
    inp.addEventListener("keydown", ev => {  // Enter(휴대폰 자판 '검색')면 고른 줄로, 고른 줄이 없으면 첫 결과로 — 한글을 짜는 중의 Enter는 글자 마침이라 건너뜀
      if (ev.key !== "Enter" || ev.isComposing || ev.keyCode === 229) return;
      if (inp.value.trim()) { clearTimeout(gaT); gaSearch(inp.value, res.querySelectorAll("a").length); }  // 엔터면 기다리지 않고 바로
      const to = opts()[act] || res.querySelector("a");
      if (to) { ev.preventDefault(); to.click(); }
    });
    srch.addEventListener("click", ev => {
      const a = ev.target.closest("a, button[data-q]");
      if (!a) return;
      if (a.dataset.q) { inp.value = a.dataset.q; run(); inp.focus(); return; }
      if (res.contains(a)) { gaClick(a); remember(a.dataset.t || inp.value); }  // 눌러 간 결과의 제목을 최근 검색어로(11/16 — 전엔 친 말 'ㅁㅇ'이 남았음)
      const href = a.getAttribute("href") || "";
      if (!href.startsWith("#") && a.target !== "_blank") {  // 사이트 안 다른 쪽(10/31 쪽 나누기 — book/#toc 등): 창을 닫고 쌓아 둔 기록 칸을 그 쪽 주소로 바꿔 옮김(뒤로 가기는 찾기 전 자리로)
        ev.preventDefault();
        leaving = true;
        shut(false);
        location.replace(a.href);
        return;
      }
      if (!href.startsWith("#")) { shut(true); return; }  // 밖으로 나가는 링크(교보 · 유튜브)는 새 창 그대로 · 포커스는 돋보기로(돌아왔을 때 쪽 맨 앞부터 다시가 아니게)
      ev.preventDefault();
      shut(false);
      goTo(href);
    });
    // ⌘K · Ctrl+K로 열기(10/27 동원 "A 조합 키" — 전엔 '/' 한 글자라 음성 입력 · 한 키 탐색에서 뜻하지 않게 열렸음, WCAG 2.1.4). 한글 자판이어도 K 자리(code)로
    docOn("keydown", ev => {
      if (ev.key === "Escape" && !srch.hidden) { shut(true); return; }  // Esc는 문서에서 — 창 안 빈자리를 눌러 포커스가 쪽 바탕으로 빠져도 닫힘(10/28 점검 3)
      const other = [...document.querySelectorAll('[aria-modal="true"]')].some(d => d !== srch && !d.hidden);  // 다른 창(게시물 · 「탁본」 한 장)이 열려 있으면 무시
      if ((ev.metaKey || ev.ctrlKey) && !ev.altKey && !ev.shiftKey && (ev.code === "KeyK" || (ev.key || "").toLowerCase() === "k") && srch.hidden && !other) {
        ev.preventDefault();
        open(closeMobileMenuForSearch() || document.activeElement);
      }
      // 12/17 동원 '1·2 넣어' — '/' 키로도 검색(글 칸에 쓰는 중 · 다른 창이 열린 때는 그냥 '/')
      if (ev.key === "/" && !ev.metaKey && !ev.ctrlKey && !ev.altKey && !ev.isComposing && srch.hidden && !other && !document.querySelector("dialog[open]")
        && !(ev.target instanceof Element && (ev.target.isContentEditable || ev.target.closest("input, textarea, select")))) {
        ev.preventDefault();
        open(closeMobileMenuForSearch() || document.activeElement);
      }
    });
  }

  // 「탁본」 한 장 — 시를 길게 누르면(2.2초) 검은 먹 종이가 올라오고 흰 글자로 전문이 한 줄씩 찍힘. 그 전에 떼면 되돌아감.
  // 안내 문구를 누르면(키보드·화면 읽기 프로그램도) 바로 열림 · Esc나 '닫기'로 닫음 · '동작 줄이기'면 움직임 없이 바로
  const poemBox = document.querySelector(".poem"), hint = document.querySelector(".hint"), sheet = document.querySelector(".sheet");
  if (poemBox && hint && sheet) {
    const lines = [...sheet.querySelectorAll(".sp .ln")];
    const keep = sheet.querySelector(".keep"), close = sheet.querySelector(".close"), kb = sheet.querySelector(".kb");
    const touch = document.createElement("i");
    touch.className = "touch";
    touch.setAttribute("aria-hidden", "true");
    document.body.append(touch);
    // viaKey: 키보드로 열었을 때만 닫은 뒤 커서를 안내로 돌려놓음(손가락·마우스로 열었으면 테두리가 남지 않게)
    let p = 0, pressing = false, auto = false, open = false, ticking = false, last = 0, back = hint, img = null, viaKey = false;
    // 진행의 앞 35%는 종이가 올라오고, 뒤 65%는 행이 차례로 찍힘
    const apply = q => {
      const s = Math.min(1, q / 0.35), e = 1 - Math.pow(1 - s, 3);
      sheet.style.transform = `translateY(${(1 - e) * 102}%)`;
      const n = q <= 0.35 ? 0 : Math.ceil((q - 0.35) / 0.65 * lines.length);
      lines.forEach((l, i) => l.classList.toggle("on", i < n));
    };
    // 다 열린 동안 종이 밖은 inert — Tab이 검은 종이 뒤 링크로 새지 않게(10/25 마지막 점검 ⑥). 닫기 시작할 때 먼저 풀어 포커스를 안내로 돌려놓을 수 있게
    const rest = on => [...document.body.children].forEach(el => { if (el !== sheet && el.tagName !== "SCRIPT") el.inert = on; });
    // 한 장에 맞춤(10/28 동원 'A 한 장에 맞춤' — 낮은 화면(375×667 · 사파리 548)에서 다 찍힌 뒤 첫 행이 제목 밑에 가려지던 것): 다 찍힌 모습(끝 두 줄까지)으로 재어
    // 종이가 화면보다 길면 연 사이 → 행간 → 글자(11px 바닥) → 위아래 여백(.tight) → 연 사이 한 번 더, 한 단씩 줄임. 그래도 넘치면 다 찍힌 뒤 맨 아래 대신 첫 행이 보이는 맨 위 그대로
    const sp = sheet.querySelector(".sp"), stanzas = [...sp.querySelectorAll("p")].slice(1);
    const gap = v => stanzas.forEach(x => { x.style.marginTop = v; });
    const FIT = [() => gap("1.2em"), () => gap(".8em"), () => { sp.style.lineHeight = "1.5"; }, () => { sp.style.fontSize = "11px"; }, () => sheet.classList.add("tight"), () => gap(".6em")];
    let fitOver = 0;
    const unfit = () => { gap(""); sp.style.lineHeight = sp.style.fontSize = ""; sheet.classList.remove("tight"); };
    const fit = () => {
      unfit();
      const was = sheet.classList.contains("done");
      sheet.classList.add("done");  // 끝 두 줄이 나온 높이로 잼 — 같은 순간에 되돌려 그려지지 않음
      const over = () => sheet.scrollHeight - sheet.clientHeight;
      for (const step of FIT) { if (over() <= 0) break; step(); }
      fitOver = over();
      if (!was) sheet.classList.remove("done");
    };
    let shutT = 0;  // 닫는 0.72초 타이머 — 그 사이에 다시 열면 먼저 마저 닫음(늦게 온 타이머가 새 종이를 숨겨 쪽이 inert로 굳었음, 12/14)
    const gone = () => { clearTimeout(shutT); shutT = 0; sheet.style.transition = ""; hide(); };
    const show = () => { if (shutT) gone(); sheet.hidden = false; H.style.overflow = "hidden"; fit(); };
    addEventListener("resize", () => { if (!sheet.hidden) fit(); }, { passive: true });  // 돌리거나 주소창이 접히면 다시 맞춤
    const hide = () => {
      sheet.hidden = true;
      unfit();
      H.style.overflow = "";
      rest(false);
      sheet.classList.remove("done");
      lines.forEach(l => l.classList.remove("on"));
      p = 0;
      keep.hidden = false;  // 다음에 열면 다시 '간직하기'부터
      if (kb) kb.hidden = true;
      sheet.scrollTop = 0;
      sheet.classList.remove("sc");
    };
    // 시가 위에 붙은 제목 밑으로 지나가는 동안만 제목 아래 그림자(10/27 숨 재기 6)
    sheet.addEventListener("scroll", () => sheet.classList.toggle("sc", sheet.scrollTop > 2), { passive: true });
    // 뜬 날(10/27 동원 'B 주소 줄 오른쪽' — 레퍼런스 제안 ④): 간직하는 그림의 주소 줄 오른쪽에 이 기기의 오늘 날짜(2026. 11. 1. 뜸 · Taken November 1, 2026)를 그려 넣음.
    // 자리는 build.py make_takbon의 주소 줄과 같은 기준선(1080×1920에서 오른쪽 끝 1010 · 기준선 1789) · 글꼴은 시집 이름 줄과 같은 고딕 300 · 27px · 회색. 그리기에 실패하면 날짜 없는 그림. 이름 · 정보는 받지 않음
    const dated = async () => {
      const plain = () => fetch(ASSET + "img/takbon.jpg").then(r => r.blob()).catch(() => null);
      try {
        const bmp = await createImageBitmap(await (await fetch(ASSET + "img/takbon.jpg")).blob());
        const sans = H.lang === "ja" ? "JGO, PTD" : H.lang === "ru" ? "RGO, PTD" : "PTD";  // 러시아어판(11/6)은 키릴 판 먼저  // 일본어판(11/1)은 Pretendard JP 판 먼저
        await document.fonts.load(`300 27px ${sans}`);
        const c = document.createElement("canvas");
        c.width = bmp.width;
        c.height = bmp.height;
        const g = c.getContext("2d");
        g.drawImage(bmp, 0, 0);
        const now = new Date();
        const d = H.lang === "en" ? now.toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" })
          : H.lang === "ja" ? now.toLocaleDateString("ja-JP", { year: "numeric", month: "long", day: "numeric" })  // 2026年11月1日(일본어판 날짜 꼴)
          : H.lang === "ru" ? now.toLocaleDateString("ru-RU", { year: "numeric", month: "long", day: "numeric" })  // 1 ноября 2026 г.(11/6)
          : H.lang === "es" ? now.toLocaleDateString("es-ES", { year: "numeric", month: "long", day: "numeric" })  // 1 de noviembre de 2026(11/10)
          : H.lang === "fr" ? now.toLocaleDateString("fr-FR", { year: "numeric", month: "long", day: "numeric" })  // 1 novembre 2026(11/10)
          : `${now.getFullYear()}. ${now.getMonth() + 1}. ${now.getDate()}.`;
        g.font = `300 27px ${sans}, -apple-system, sans-serif`;
        g.fillStyle = "#626262";
        g.textAlign = "right";
        g.textBaseline = "alphabetic";
        g.fillText(uiText("kept_on", "{d} 뜸", { d }), 1010, 1789);
        return (await new Promise(r => c.toBlob(r, "image/jpeg", 0.9))) || plain();
      } catch {
        return plain();
      }
    };
    // 끝 두 줄(인사 · 다리)이나 교보 단추로 아래 줄이 높아져 종이가 화면보다 길어지면 맨 아래로 — 시의 끝 줄이 아래 줄에 덮이지 않게(10/27 끝 화면 A)
    const toEnd = () => { if (sheet.scrollHeight > sheet.clientHeight + 1) sheet.scrollTo({ top: sheet.scrollHeight, behavior: reduce ? "auto" : "smooth" }); };
    const finish = () => {
      open = true;
      auto = false;
      apply(1);
      sheet.classList.add("done");
      rest(true);
      // '간직하기'를 누르는 순간 바로 건넬 수 있게 그림을 미리 만들어 둠(휴대폰 공유 창은 누른 직후에만 열림) — 뜬 날을 그린 그림
      img = img || dated();
      fit();  // 글꼴이 늦게 와 높이가 바뀌었을 수도 있어 한 번 더(같은 값이면 그대로)
      if (fitOver <= 0) toEnd();  // 한 장에 들어가면 그대로 · 맞춰도 넘치면 맨 위(첫 행이 보이게 — 10/28 A)
      close.focus({ preventScroll: true });
    };
    const loop = () => {
      const now = performance.now(), dt = (now - last) / 1000;
      last = now;
      if (!open) p = Math.max(0, Math.min(1, p + (pressing || auto ? dt / (auto ? 0.9 : 1.9) : -dt / 0.6)));
      apply(p);
      if (p >= 1 && !open) finish();
      if (!open && (pressing || auto || p > 0)) requestAnimationFrame(loop);
      else {
        ticking = false;
        if (!open && p === 0) hide();
      }
    };
    const run = () => { if (!ticking) { ticking = true; last = performance.now(); requestAnimationFrame(loop); } };
    let hold = 0, x0 = 0, y0 = 0;
    poemBox.addEventListener("pointerdown", ev => {
      if (open || (ev.pointerType === "mouse" && ev.button !== 0) || ev.target.closest(".end, a, button")) return;  // 12/8 읽기 판 끝 면 · 단추는 빼고
      pressing = true;
      viaKey = false;
      back = hint;
      x0 = ev.clientX;
      y0 = ev.clientY;
      touch.style.left = x0 + "px";
      touch.style.top = y0 + "px";
      touch.classList.add("on");
      clearTimeout(hold);
      hold = setTimeout(() => {
        if (!pressing) return;
        poemBox.classList.add("pressing");
        show();
        if (reduce) { p = 1; finish(); } else run();
      }, 300);
    });
    const up = () => {
      clearTimeout(hold);
      if (!pressing) return;
      pressing = false;
      touch.classList.remove("on");
      poemBox.classList.remove("pressing");
      if (p > 0 || ticking) run();
    };
    addEventListener("pointerup", up);
    addEventListener("pointercancel", up);
    addEventListener("pointermove", ev => { if (pressing && !open && Math.hypot(ev.clientX - x0, ev.clientY - y0) > 8) up(); }, { passive: true });
    poemBox.addEventListener("contextmenu", ev => { if (pressing) ev.preventDefault(); });
    hint.addEventListener("click", ev => {
      if (open) return;
      viaKey = ev.detail === 0;  // 키보드(Enter·Space)로 누르면 0
      back = hint;
      show();
      rest(true);  // 여는 0.9초 동안에도 종이 뒤로 Tab이 새지 않게(10/27 숨 재기 5) — 길게 누르는 길은 손가락이 닿아 있는 동안 inert가 터치를 끊을 수 있어 다 열린 뒤 그대로
      if (reduce) { p = 1; finish(); } else { auto = true; run(); }
    });
    const shut = () => {
      if (!open) return;
      open = false;
      rest(false);
      sheet.classList.remove("done");
      if (reduce) hide();
      else {
        sheet.style.transition = "transform .7s cubic-bezier(.65,0,.35,1)";
        sheet.style.transform = "translateY(102%)";
        shutT = setTimeout(gone, 720);
      }
      if (viaKey) back.focus();
      else if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    };
    close.addEventListener("click", shut);
    addEventListener("keydown", ev => { if (ev.key === "Escape") { if (open) viaKey = true; shut(); } });
    // 2차 ④ 맨 위에서 아래로 끌면 시트가 손을 따라 내려가고 120px 넘으면 닫힘, 덜 끌면 제자리(11/4 동원 'A 끌면 닫힘' — 갤러리UX열_v1 14 · 사진 보기와 같은 손짓 · drasa.uk 곡선)
    // 시를 내려 읽는 스크롤과 부딪치지 않게: 시트가 맨 위일 때 아래로 당기는 것만 — 터치 이벤트로 받아 그때만 스크롤을 막음
    let sy0 = null, sdy = 0;
    sheet.addEventListener("touchstart", e => { sy0 = open && sheet.scrollTop <= 0 && e.touches.length === 1 ? e.touches[0].clientY : null; sdy = 0; }, { passive: true });
    sheet.addEventListener("touchmove", e => {
      if (sy0 == null) return;
      sdy = e.touches[0].clientY - sy0;
      if (sdy <= 0) { if (sdy < -8) sy0 = null; return; }  // 위로 쓸면 시 읽기 스크롤
      e.preventDefault();
      sheet.style.transition = "none";
      sheet.style.transform = `translateY(${sdy}px)`;
    }, { passive: false });
    const sEnd = () => {
      if (sy0 == null) return;
      sy0 = null;
      if (sdy > 120) { shut(); return; }
      if (sdy > 0) {
        sheet.style.transition = "transform .3s cubic-bezier(.22,1,.36,1)";
        sheet.style.transform = "translateY(0%)";  // 열 때 자리(898줄과 같은 값) — 빈 값이면 CSS 기본 102%로 내려가 버림
        setTimeout(() => { sheet.style.transition = ""; }, 320);
      }
    };
    sheet.addEventListener("touchend", sEnd);
    sheet.addEventListener("touchcancel", sEnd);
    // 간직한 뒤(10/27 끝 화면 A) — '간직하기' 자리를 교보 단추로(나가는 길은 사기 · 닫기 둘). 포커스가 간직하기에 있었으면 교보 단추로 옮김
    const kept = () => {
      if (!kb || !open) return;
      const had = document.activeElement === keep;
      keep.hidden = true;
      kb.hidden = false;
      fit();  // 교보 단추로 아래 줄이 높아지면 다시 맞춤(10/28 A)
      if (fitOver <= 0) toEnd();
      if (had) kb.focus({ preventScroll: true });
    };
    // 간직하기 — 손가락 기기는 공유 창(사진 저장·인스타로 보내기), 마우스 기기나 공유가 안 되면 그림 파일 내려받기(10/27 숨 재기 7 — 맥 Chrome · Safari도 공유 창을 먼저 띄웠음).
    // 손가락 기기는 CSS의 길게 누르기와 같은 기준(hover:none). 공유 창을 닫기만 했으면(AbortError) '간직하기' 그대로
    const touchOnly = matchMedia("(hover: none)");
    const inApp = /Instagram|FBAN|FBAV|KAKAOTALK|NAVER\(inapp|Line\/|; wv\)/i.test(navigator.userAgent);  // 앱 안 브라우저(인스타그램 · 카카오톡 등)는 내려받기가 조용히 막혀 저장 없이 끝났음(10/28 사용 편의 점검 ②)
    keep.addEventListener("click", async () => {
      const name = uiText("file", "남동원_탁본.jpg");
      const blob = img ? await img : null;
      if (blob && navigator.canShare && touchOnly.matches) {
        const file = new File([blob], name, { type: "image/jpeg" });
        if (navigator.canShare({ files: [file] })) {
          try {
            await navigator.share({ files: [file], title: uiText("share", "「탁본」 — 남동원") });
            gaShare("web_share", "image", "takbon");
            kept();
            return;
          } catch (err) {
            if (err && err.name === "AbortError") return;
          }
        }
      }
      const url = blob ? URL.createObjectURL(blob) : ASSET + "img/takbon.jpg";  // 뜬 날을 그린 그림, 못 만들었으면 원래 그림
      if (inApp) {  // 그림을 종이 위에 띄우고 한 줄 — 길게 눌러 사진에 저장(교보 단추는 그 아래 그대로)
        let fig = sheet.querySelector(".kimg");
        if (!fig) {
          fig = document.createElement("figure");
          fig.className = "kimg";
          fig.append(document.createElement("figcaption"), document.createElement("img"));  // 안내가 먼저 — 읽고 나서 그림을 길게 누름
          sheet.querySelector(".sf").before(fig);  // 시 바로 아래 — 아래 줄(.sf)은 가로 칸이라 그 안이면 그림이 눌림
        }
        const im = fig.querySelector("img");
        im.src = url;
        im.alt = uiText("keep_alt", "뜬 「탁본」 한 장");
        fig.querySelector("figcaption").textContent = uiText("keep_hold", "그림을 길게 눌러 사진에 저장하세요");
        kept();
        // 그림을 다 불러온 뒤 제목 바로 아래로 — 그 전에 맞추면 그림 높이가 0이라 아래 단추 줄 뒤에 가려졌음
        const show = () => { const st = sheet.querySelector(".st").getBoundingClientRect().bottom - sheet.getBoundingClientRect().top; sheet.scrollTo({ top: Math.max(0, fig.offsetTop - st - 16), behavior: reduce ? "auto" : "smooth" }); };
        if (im.complete && im.naturalWidth) requestAnimationFrame(show); else im.addEventListener("load", show, { once: true });
        return;
      }
      const a = document.createElement("a");
      a.href = url;
      a.download = name;
      document.body.append(a);
      a.click();
      a.remove();
      gaShare("download", "image", "takbon");
      if (blob) setTimeout(() => URL.revokeObjectURL(url), 10000);
      kept();
    });
  }

  // 시를 복사하면 출처가 따라붙게(11/6 동원 'A 출처 따라붙음' — Apple Books 결): 「탁본」에서 세 줄 이상 고를 때만 끝에 빈 줄 + 출처 한 줄(build.py data-cite)
  // 한두 줄 · 다른 칸은 고른 그대로(짧은 인용까지 고치면 '멋대로 바꿨다'가 됨)
  const poemEl = document.querySelector(".poem[data-cite]");
  if (poemEl) poemEl.addEventListener("copy", ev => {
    const sel = getSelection(), txt = sel ? sel.toString() : "";
    if (!ev.clipboardData || txt.split("\n").filter(l => l.trim()).length < 3) return;
    ev.clipboardData.setData("text/plain", txt.replace(/\s+$/, "") + "\n\n" + poemEl.dataset.cite);
    ev.preventDefault();
  });

  // GA4 poem_read(11/7 관리 화면 이벤트 사전 — 동원 '넣기'): 시집 쪽 「탁본」 마지막 줄이 화면에 들어오면 쪽 보기마다 한 번 · 그 쪽 언어판 · 보내기는 consent.js(동의한 방문만)
  const lastLn = [...document.querySelectorAll(".poem .ln")].pop();
  if (lastLn && "IntersectionObserver" in window) {
    const io = new IntersectionObserver(es => {
      if (!es.some(e => e.isIntersecting)) return;
      io.disconnect();
      document.dispatchEvent(new CustomEvent("ndw-ga", { detail: { n: "poem_read", lang: H.lang } }));
    });
    io.observe(lastLn);
  }

  // 언어 안내 띠(11/6 동원 "이런 섬세한 ux" → 목업 언어안내시안_v1 → "A 헤더 아래 띠 (권장)"): 기기 언어(navigator.languages — 사는 곳이 아니라 기기에 정한 말)가
  // 이 쪽과 다른 판이면 그 사람의 말로 한 줄 · 자동으로 옮기지 않음(Google 다국어 지침) · 이 기기에서 한 번만(보인 순간 표시 — 닫거나 넘어가면 다시 안 뜸) · 서버로 보내는 것 없음
  // 글은 '안내받는 사람의 말'이라 쪽의 ui 글이 아닌 여기 넷 — 우리 판에 없는 말(독일어 등)이면 한국어판에서만 영어판을 안내
  (() => {
    const LS = { ko: ["한국어판이 있습니다", "열기", "닫기"], en: ["This site is also in English", "Open", "Close"],
      ja: ["日本語版があります", "開く", "閉じる"], ru: ["Есть русская версия сайта", "Открыть", "Закрыть"],
      es: ["Este sitio también está en español", "Abrir", "Cerrar"], fr: ["Ce site existe aussi en français", "Ouvrir", "Fermer"] };  // 스페인어 · 프랑스어판(11/10)
    const here = H.lang, hd = document.querySelector("header.top");
    try { if (!hd || localStorage.getItem("lsug")) return; } catch (x) { return; }
    const want = (navigator.languages || [navigator.language || ""]).map(l => String(l).toLowerCase().split("-")[0]);
    let to = want.find(l => l in LS);
    if (!to && want[0] && here === "ko") to = "en";
    // 가는 길은 쪽의 언어 줄 링크(상대 주소 — 스테이징에선 스테이징으로 · 누르면 그 링크를 눌러 '보던 칸으로'도 같게)
    const alt = to && to !== here && document.querySelector(`a.lang[hreflang="${to}"], a.oth[hreflang="${to}"]`);
    if (!alt) return;
    try { localStorage.setItem("lsug", "1"); } catch (x) { /* 못 적으면 다음에도 뜸 */ }
    const [say, go, close] = LS[to];
    const bar = document.createElement("div");
    bar.className = "lsug"; bar.lang = to; bar.setAttribute("role", "note");
    bar.innerHTML = `<span></span><a hreflang="${to}"></a><button type="button" class="lsx">×</button>`;
    bar.children[0].textContent = say;
    bar.children[1].textContent = go + " →"; bar.children[1].href = alt.getAttribute("href");
    bar.children[1].addEventListener("click", ev => { if (ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.button) return; ev.preventDefault(); alt.click(); });
    bar.children[2].setAttribute("aria-label", close);
    // 12/17 띠 높이를 --lsug로 — 휴대폰 첫 화면이 그만큼 인물을 줄여 '시집 보기'가 화면 밖으로 밀리지 않게
    const tall = () => H.style.setProperty("--lsug", (bar.isConnected ? bar.offsetHeight : 0) + "px");
    const drop = () => { bar.remove(); tall(); };
    bar.children[2].addEventListener("click", () => {
      if (reduce) { drop(); return; }
      bar.classList.add("out"); setTimeout(drop, 180);
    });
    hd.after(bar);
    tall();
    addEventListener("resize", tall, { passive: true });
    if (document.fonts) document.fonts.ready.then(tall);
    OFF.push(() => H.style.removeProperty("--lsug"));
  })();

  // 얇은 스크롤 막대(12/13 동원 "이 스크롤바도 최대한 얇게 … 대신에 마우스 대려고 하면 커지고") — 마우스가 있는 기기만: 브라우저 막대를 감추고 2px 막대를 그림 ·
  // 마우스가 오른쪽 끝 28px 안에 오면 8px로(0.2초에 이음) · 끌 수 있음 · 휠 · 키보드 넘김은 브라우저 그대로 · 창이 쪽을 묶으면(overflow hidden) 감춤
  (() => {
    if (!matchMedia("(hover: hover) and (pointer: fine)").matches) return;
    const old = document.querySelector(".osb-bar");
    if (old) old.remove();
    const bar = document.createElement("div"), th = document.createElement("i");
    bar.className = "osb-bar";
    bar.setAttribute("aria-hidden", "true");
    bar.append(th);
    document.body.append(bar);
    H.classList.add("osb");
    let drag = null, h = 40;
    const room = () => document.documentElement.scrollHeight - innerHeight;
    const place = () => {
      const off = room() <= 1 || getComputedStyle(H).overflowY === "hidden" || getComputedStyle(document.body).overflowY === "hidden";
      bar.classList.toggle("off", off);
      if (off) return;
      h = Math.max(40, innerHeight * innerHeight / document.documentElement.scrollHeight);
      th.style.height = h + "px";
      th.style.transform = `translateY(${(scrollY / room() * (innerHeight - h)).toFixed(1)}px)`;
    };
    addEventListener("scroll", place, { passive: true });
    addEventListener("resize", place, { passive: true });
    docOn("pointermove", ev => {
      if (drag) { scrollTo(0, drag.y + (ev.clientY - drag.my) / Math.max(1, innerHeight - h) * room()); return; }
      if (ev.pointerType === "mouse") bar.classList.toggle("near", ev.clientX > document.documentElement.clientWidth - 28);
    }, { passive: true });
    th.addEventListener("pointerdown", ev => { drag = { my: ev.clientY, y: scrollY }; th.setPointerCapture(ev.pointerId); bar.classList.add("drag"); ev.preventDefault(); });
    const end = () => { drag = null; bar.classList.remove("drag"); };
    th.addEventListener("pointerup", end);
    th.addEventListener("pointercancel", end);
    const ro = new ResizeObserver(place), mo = new MutationObserver(place);
    ro.observe(document.body);
    mo.observe(H, { attributes: true, attributeFilter: ["class", "style"] });
    mo.observe(document.body, { attributes: true, attributeFilter: ["class", "style"] });
    OFF.push(() => { ro.disconnect(); mo.disconnect(); });
    place();
  })();

  // 맨 위 띠: 넘기면 아래 선이 생기고 뒤가 흐리게 비침
  const top = document.querySelector(".top");
  if (top) {
    let ly = scrollY;
    let near = false;
    const homeStep = () => ((!!document.querySelector("#me.hub") && !!document.querySelector(".tk")) || !!document.querySelector(".bx-stage, #photo.wallp, #video.vx, #video.wait, #rococo.rca, #rococo.wait, #music, #guestbook, #contact.ct")) && matchMedia("(hover: hover) and (pointer: fine)").matches;  // 12/13 "미세하게 달라지는 것들 잡아" — 한 칸씩 넘기는 시집 · 사진도
    // 12/14 동원 "아래 대고 있으면 위에 gnb는 계속 나와야지 왜 사라지니": 메뉴 판이 열려 있는 동안(마우스가 판 위 — 띠 높이 + 40보다 아래)에는 띠를 숨기지 않음
    const mmOn = () => { const p = document.getElementById("mm"); return !!p && p.classList.contains("vis") && !p.hasAttribute("inert"); };
    docOn("pointermove", ev => {
      if (ev.pointerType !== "mouse" || scrollY <= 120 || !homeStep()) return;
      const want = mmOn() || ev.clientY < 24 || (near && ev.clientY < top.offsetHeight + 40);
      if (want === near) return;
      near = want; top.classList.toggle("hide", !near);
    }, { passive: true });
    const sc = () => {
      if (H.classList.contains("sr-on")) return;  // 찾기 창이 쪽을 묶은 동안(scrollY 0)은 띠를 건드리지 않음(11/16)
      const y = scrollY;
      if (H.dataset.srBack) { delete H.dataset.srBack; ly = y; top.classList.toggle("sc", y > 8); return; }  // 찾기 창을 닫고 제자리로 돌아온 한 번 — 숨기지 않음
      top.classList.toggle("sc", y > 8);
      if (homeStep()) {  // 12/13 동원 "스크롤 내려서 나올때랑 올려서 나올때 달라" — 소개(첫 화면)는 올릴 때도 띠를 숨긴 채(내려올 때와 같은 화면) · 맨 위 120px 안 · 마우스가 화면 위 끝에 오면 나타남
        if (y <= 120) top.classList.remove("hide"); else if (!near && !mmOn() && !top.contains(document.activeElement)) top.classList.add("hide");
        ly = y; return;
      }
      // ⑥ 아래로 내리면 띠가 숨고 조금이라도 올리면 나타남(11/4 동원 '넣기' — 손반응열_v1 06) · 맨 위 120px 안 · 띠 안에 초점이 있으면 늘 보임
      if (y > ly + 4 && y > 120 && !top.contains(document.activeElement)) top.classList.add("hide");
      else if (y < ly - 4 || y <= 120) top.classList.remove("hide");
      ly = y;
    };
    top.addEventListener("focusin", () => top.classList.remove("hide"));
    // 가장자리 안개(11/4 동원 'A 위 · 아래 안개' — dmcg.co): 위 안개는 띠 바로 밑(띠가 숨으면 화면 맨 위) · 맨 위에선 없음 · 아래 안개는 맨 아래에 닿으면 없음
    const fogT = document.createElement("i"), fogB = document.createElement("i");
    fogT.className = "fog t"; fogB.className = "fog b";
    fogT.setAttribute("aria-hidden", "true"); fogB.setAttribute("aria-hidden", "true");
    document.body.append(fogT, fogB);
    const fog = () => {
      const y = scrollY;
      fogT.classList.toggle("on", y > 8);
      fogT.classList.toggle("up", top.classList.contains("hide"));
      const cta = matchMedia("(max-width:767px)").matches && document.querySelector(".tk-btn");  // 12/17 휴대폰 첫 화면 '시집 보기'가 안개 자리에 있는 동안은 아래 안개를 걷음(단추가 덮여 안 보였음)
      fogB.classList.toggle("on", innerHeight + y < document.documentElement.scrollHeight - fogB.offsetHeight  // 맨 아래 줄(언어 · 저작권)이 보이기 시작하면 끔 — 덮인 채면 글자가 옅고 커서 원 안도 회색(11/10 동원 "이것도 흰색이 아니잖아")
        && !(cta && cta.getBoundingClientRect().bottom > innerHeight - fogB.offsetHeight));
    };
    const toph = () => H.style.setProperty("--toph", top.offsetHeight + "px");
    toph(); fog();
    if (document.fonts) document.fonts.ready.then(fog);  // 글꼴이 바뀌며 단추 자리가 달라진 뒤 한 번 더
    addEventListener("scroll", () => requestAnimationFrame(fog), { passive: true });  // 띠 숨김(sc)이 먼저 정해진 뒤에
    addEventListener("resize", () => { toph(); fog(); }, { passive: true });
    sc();  // 쪽 가운데에서 다시 열어도(새로 고침 · #주소) 처음부터 맞게 — 연락하기 상자의 테두리 · 먹 채움이 이 표시를 따름(10/29 고침 2)
    addEventListener("scroll", sc, { passive: true });
  }

  // 문의 폼: Formspree 주소가 들어가기 전에는 보내지 않고 안내만
  // 방명록 보내기(10/26 A — 설계 v2) — fetch로(쿠키 없이 · reCAPTCHA 없이), 보낸 뒤엔 '받았다'만 · 한도가 차면(429) 다음 달에 · 보내는 동안 단추를 잠금
  // 보낸 뒤 완료 화면(11/2 동원 예시 '메일을 성공적으로 발송하였습니다' → 버튼 'A 완료 화면 (권장)' — 목업 기준/브랜드 시안/보낸뒤화면시안_v1_휴대폰.png):
  // 쓰던 칸이 원 안 체크 · 굵은 한 줄 · 옅은 한 줄 · 가는 선 · '새로 쓰기' · '첫 화면으로'로 바뀜(두 번 보내기를 막음). whole이면 box의 안을 통째로(방명록 카드), 아니면 box 자리에(연락 폼)
  // '새로 쓰기'는 비운 칸을 되돌리고 글 칸에 초점 · 화면 읽기에는 굵은 줄로 초점(role=status)
  const done = (box, whole, title, sub) => {
    const kids = whole ? [...box.children] : [box];
    const ok = document.createElement("div");
    ok.className = "ok";
    ok.setAttribute("role", "status");
    ok.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10.5"/><path d="M7.6 12.3l3 3 5.8-6.2"/></svg>'
      + '<p class="ot" tabindex="-1"></p><p class="os"></p><div class="ob"><button type="button"></button><a></a></div>';
    ok.querySelector(".ot").textContent = title;
    ok.querySelector(".os").textContent = sub;
    const again = ok.querySelector("button"), home = ok.querySelector("a");
    again.textContent = uiText("done_again", "새로 쓰기");
    home.textContent = uiText("done_home", "첫 화면으로");
    home.href = (document.querySelector(".top .logo") || {}).href || "/";
    const folded = box.classList.contains("fold");  // ⑦ 접혀 올라간 뒤면 완료 화면이 떠오르며 원 → 체크가 그어짐
    if (folded) { box.classList.remove("fold"); ok.classList.add("in"); }
    if (whole) { kids.forEach(k => k.remove()); box.append(ok); } else box.replaceWith(ok);
    ok.querySelector(".ot").focus({ preventScroll: true });
    again.addEventListener("click", () => {
      if (whole) { ok.remove(); kids.forEach(k => box.append(k)); } else ok.replaceWith(box);
      const ta = box.querySelector("textarea");
      if (ta) ta.focus();
    });
  };

  const gbf = document.querySelector("form.gbf");
  // 12/8 방명록 E 한 장씩(동원 '방명록 E로 하자' — 시안 기준/브랜드 시안/방명록쪽시안_v1/E_한장씩): section.gx의 data-mode(empty · read · end)로 화면을 바꿈.
  // 쓰는 칸은 알약 하나 — 누르면 글 칸으로 펼침(0.55초) · 보내면 동그라미로 줄고 원이 그려진 뒤 '글을 보냈어요.' · 보내는 길(구글 폼 · 동의 · 오류)은 전과 같음
  const gx = document.querySelector("#guestbook.gx");
  const gbWorker = gx?.hasAttribute("data-worker");
  const gxCalm = () => H.getAttribute("data-motion") === "reduce" || matchMedia("(prefers-reduced-motion: reduce)").matches;
  const gxLater = (f, ms) => setTimeout(() => { if (!dead) f(); }, gxCalm() ? 0 : ms);
  // 낱말마다 24ms씩 늦게 올라오는 글(Lines 0.8초를 낱말 단위로) — 줄바꿈(br)은 그대로 · 30낱말 뒤는 함께
  const gxWords = (el, parts, dy) => {
    el.textContent = "";
    let i = 0;
    parts.forEach(p => {
      if (p === "\n") { el.append(document.createElement("br")); return; }
      p.split(/(\s+)/).forEach(w => {
        if (!w) return;
        if (/^\s+$/.test(w)) { el.append(" "); return; }
        const s = document.createElement("span");
        s.className = "gx-w"; s.style.setProperty("--i", Math.min(i++, 30)); s.textContent = w;
        el.append(s);
      });
    });
    el.style.setProperty("--dy", (dy || 10) + "px");
  };
  const gxReplay = el => { el.classList.remove("rise"); void el.offsetWidth; el.classList.add("rise"); };
  const gxAsk = gx && gx.querySelector(".gx-ask"), gxDone = gx && gx.querySelector(".gx-done");
  const gxAgain = gx && gx.querySelector(".gx-again"), gxPill = gx && gx.querySelector(".gx-pill");
  const gxEmptyTxt = gxAsk ? gxAsk.textContent : "";
  let gxSent = null;  // 보낸 뒤 그리기 — 아래 넘김 코드가 채움
  let openGuestbookComposer, scrollGuestbook;
  if (gbf) {
    const gbSend = gbf.querySelector(".send"), gbMsg = gbf.querySelector(".msg"), gbPromise = gbMsg.textContent;  // 단추 아래 상태 줄(평소엔 비어 있음 · 보내는 동안 상태를 적었다가 되돌림)
    // 글자 수(11/2 엽서 한 장) — 글 칸 아래 '0 / 200'을 켜고 칠 때마다 셈 · 보낸 뒤 비우면 다시 0
    const gbTa = gbf.querySelector("textarea"), gbCnt = gbf.querySelector(".cnt");
    // 쓰던 글 지켜 두기(11/3 동원 '다정한 UX 7가지' ① → 'A 조용히 되살림') → 11/5 되돌리기 화살표로 바꿈(동원 "화살표로 되돌리기라던가" → 목업 기준/브랜드 시안/방명록임시저장시안_v3_되돌리기.png
    // → 버튼 "C 되돌리기로 넣기 (권장)" · "쓰다가 지웠을때도"): 쓴 글은 이 기기의 브라우저 저장소(localStorage gb-draft — 쿠키 아님 · 서버로 보내지 않음)에 둠.
    // 다시 열면 칸은 비어 있고 '↶ 쓰던 글 되돌리기' — 누를 때만 글이 뜸(같이 쓰는 기기에서 다음 사람 화면에 바로 뜨지 않게 · Gmail 실행취소 · 아이폰 메모 되돌리기 꼴).
    // 12/17 동원 '바로 직전에 지운 거 되돌리기' — 지우면 '↶ 지운 글 되돌리기'(지우기 직전 글) · 새 글을 쓰면 사라짐(누르면 새 글이 덮이지 않게).
    // 지움은 자모 길이(NFD)로 셈 — 한글은 받침 · 모음부터 지워져 글자 수가 그대로일 수 있음.
    // 보내면(reset) 지움 · 7일 지나면 지움(같이 쓰는 PC 대비) · 저장소가 막힌 브라우저(사생활 보호 창 등)도 지운 글 되돌리기는 이 쪽에 있는 동안 됨
    // (12/8 E — 되돌리기 단추는 펼친 글 칸 아래 띠, 글자 수 옆)
    const DK = "gb-draft", WEEK = 7 * 864e5;
    const dSet = v => { try { if (v) localStorage.setItem(DK, JSON.stringify({ t: v, at: Date.now() })); else localStorage.removeItem(DK); } catch {} };
    let restoreGuestbookDraft = () => {};
    if (gbTa) {
      let snap = "";
      try {
        const d = JSON.parse(localStorage.getItem(DK) || "null");
        if (d && Date.now() - d.at < WEEK) snap = d.t || ""; else if (d) dSet("");
      } catch { dSet(""); }
      const back = document.createElement("button");
      back.type = "button";
      back.className = "gbback";
      back.hidden = true;
      back.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5.5 3.5 2.5 6.5l3 3"/><path d="M2.5 6.5h7a4 4 0 0 1 0 8H7"/></svg><span></span>';
      let fromPreviousVisit = false;
      const say = k => {
        fromPreviousVisit = k === "back";
        back.lastChild.textContent = k === "undo" ? uiText("gb_undo", "지운 글 되돌리기") : uiText("gb_back", "쓰던 글 되돌리기");
        back.hidden = false;
      };
      const row = document.createElement("div");
      row.className = "gbrow";
      (gbCnt || gbTa.closest("label") || gbTa).before(row);
      if (gbCnt) row.appendChild(gbCnt);
      row.appendChild(back);
      if (snap && !gbTa.value) say("back");
      const size = s => s.normalize("NFD").length;
      let prev = gbTa.value, cut = false;  // cut — 지우는 중(snap = 지우기 직전 글)
      gbTa.addEventListener("input", () => {
        const v = gbTa.value, d = size(v) - size(prev);
        if (d < 0 && !cut) { cut = true; snap = prev; }
        else if (d > 0) cut = false;
        prev = v;
        if (cut && snap && v !== snap) say("undo"); else back.hidden = true;
        if (!cut) snap = v || snap;
        dSet(v.trim() ? v : snap);  // 다시 열었을 때: 남겨 둔 글, 다 지웠으면 지우기 직전 글
      });
      const restore = () => {
        cut = false;
        gbTa.value = snap;
        gbTa.dispatchEvent(new Event("input", { bubbles: true }));
        back.hidden = true;
      };
      restoreGuestbookDraft = () => {
        if (fromPreviousVisit && !back.hidden && !gbTa.value) restore();
      };
      back.addEventListener("click", () => {
        restore();
        gbTa.focus({ preventScroll: true });
        gbTa.setSelectionRange(snap.length, snap.length);
      });
      gbf.addEventListener("reset", () => { snap = ""; prev = ""; cut = false; dSet(""); back.hidden = true; });
    }
    if (gbTa && gbCnt) {
      // 12/16 동원 '150자까지인데 151자까지 써진다' — 한글 조합 중에는 브라우저의 maxlength가 늦게 걸림 → 넘는 순간 조합을 끝내고 잘라냄
      const limit = +gbTa.getAttribute("maxlength") || 0;
      const clip = () => {
        if (!limit || gbTa.value.length <= limit) return;
        const typing = document.activeElement === gbTa;
        const at = typing ? gbTa.selectionStart : gbTa.value.length;  // 방금 친 자리 — 거기서 넘친 만큼만 뺌(가운데 끼울 때 맨 끝 글자가 지워지지 않게)
        if (typing) gbTa.blur();  // 조합을 끝내야 잘라낸 글자가 다시 들어오지 않음
        const v = gbTa.value;
        let from = Math.max(0, at - (v.length - limit));
        if (/[\uDC00-\uDFFF]/.test(v[from] || "")) from--;  // 그림 글자를 반으로 자르지 않게
        gbTa.value = v.slice(0, from) + v.slice(at);
        if (typing) { gbTa.focus({ preventScroll: true }); gbTa.setSelectionRange(from, from); }
        full();
      };
      // 12/16 동원 'A안' — 150자에서 막고, 더 쓰려 하면 아래 토스트로 알림(토스트는 guestbook-book.js가 띄움)
      const full = text => { if (gbWorker) gbf.dispatchEvent(new CustomEvent("gb:limit", { detail: text || "" })); };
      gbTa.addEventListener("beforeinput", ev => {
        if (limit && !ev.isComposing && /^insert(?!FromPaste|FromDrop)/.test(ev.inputType) && gbTa.value.length >= limit && gbTa.selectionStart === gbTa.selectionEnd) full();
      });
      const n = gbCnt.querySelector("span"), count = () => {
        clip();
        n.textContent = gbTa.value.length.toLocaleString(H.lang);
        if (gxPill) { gbSend.disabled = !gbTa.value.trim() || gxPill.classList.contains("sending") || (gbWorker && gbf.dataset.workerReady !== "1"); gxPill.classList.toggle("near", limit > 0 && gbTa.value.length >= limit - 15); }  // E — 비어 있으면 남기기 꺼짐 · 끝 15자부터 숫자가 먹
      };
      gbTa.addEventListener("input", count);
      gbf.addEventListener("reset", () => setTimeout(count));
      // 한도보다 길게 붙여 넣으면 조용히 잘리지 않게(11/6 섬세한 배려 ⑫ A — 동원 '1,000자' · GOV.UK '잘린 걸 모르게 하지 않기'): 잘린 글자 수를 약속 줄 자리에 알림 · 다시 고치면 약속 줄로
      const max = +gbTa.getAttribute("maxlength") || 0;
      gbTa.addEventListener("paste", ev => {
        const add = (ev.clipboardData && ev.clipboardData.getData("text")) || "";
        const over = gbTa.value.length - (gbTa.selectionEnd - gbTa.selectionStart) + add.length - max;
        if (!max || over <= 0) return;
        setTimeout(() => {
          const cut = uiText("gb_cut", "붙여 넣은 글 중 {max}자까지만 담겼습니다. 뒤의 {n}자는 메일로 보내 주세요.", { max: max.toLocaleString(H.lang), n: over.toLocaleString(H.lang) });
          if (gbWorker) { full(cut); return; }
          gbMsg.textContent = cut; gbMsg.classList.add("cut");
        });
      });
      gbTa.addEventListener("input", ev => { if (ev.inputType !== "insertFromPaste" && gbMsg.classList.contains("cut")) { gbMsg.textContent = gbPromise; gbMsg.classList.remove("cut"); } });
      count();
      gbCnt.hidden = false;
    }
    // 키보드가 '남기기'를 가리지 않게(11/14 — 402 실측: 글 칸을 누르면 남기기가 키보드 밑 130~150px): 키보드가 올라와 보이는 칸(visualViewport)이 줄면
    // 남기기 아래끝이 키보드 위 12px에 오도록 쪽을 내림 — 글 칸 위끝이 보이는 칸 위 16px 아래에 남는 만큼만(그래서 커서는 늘 보임) · 쓰는 동안 칸이 길어져도 같은 셈 · 위로는 올리지 않음
    let waitingToOpenComposer = false, fitGuestbookInput = () => {};
    if (gbTa && window.visualViewport) {
      const vv = visualViewport;
      let full = vv.height, tm = 0;
      const fit = smooth => {
        if (waitingToOpenComposer || document.activeElement !== gbTa || vv.height > full - 100) return;  // 키보드가 없으면(컴퓨터 · 하드웨어 자판) 그대로
        const top = vv.offsetTop, d = Math.min(gbSend.getBoundingClientRect().bottom + 12 - (top + vv.height), gbTa.getBoundingClientRect().top - (top + 16));
        if (d > 4) scrollBy({ top: d, behavior: smooth && !gxCalm() ? "smooth" : "auto" });
      };
      fitGuestbookInput = fit;
      on(vv, "resize", () => { if (document.activeElement !== gbTa) full = vv.height; clearTimeout(tm); tm = setTimeout(() => fit(true), 80); });
      gbTa.addEventListener("input", () => fit(false));
    }
    gbSend.addEventListener("touchstart", () => {}, { passive: true });  // 아이폰 누름 모양(문의 단추와 같음)
    // 알약 ↔ 글 칸(12/8 E): 누르거나 Tab으로 들어가면 펼침 · Esc나 빈 채로 밖으로 나가면 다시 알약 · 펼칠 때만 안내 한 줄 · 동의 칸이 내려옴
    const gxOpen = () => { if (!gxPill || waitingToOpenComposer) return; gxPill.classList.add("open"); gbf.classList.add("op"); };
    const gxClose = () => { if (gxPill && !gbTa.value.trim() && !gxPill.classList.contains("sending") && !gbf.contains(document.activeElement)) { gxPill.classList.remove("open"); gbf.classList.remove("op"); } };
    if (gxPill && gbTa) {
      gbTa.addEventListener("focus", gxOpen);
      gbf.addEventListener("focusout", () => setTimeout(gxClose, 150));
      gbTa.addEventListener("keydown", ev => { if (ev.key === "Escape") { ev.preventDefault(); gbTa.blur(); } });
      gxPill.addEventListener("click", ev => { if (!gxPill.classList.contains("open") && ev.target !== gbTa) gbTa.focus(); });
      const go = gbf.querySelector(".gx-go");
      if (go) go.addEventListener("click", () => gbTa.focus());
      if (gbWorker) {
        on(gxPill, "transitionend", event => {
          if (event.target === gxPill && event.propertyName === "height") fitGuestbookInput(false);
        });
        openGuestbookComposer = () => {
          if (waitingToOpenComposer) return;
          restoreGuestbookDraft();
          waitingToOpenComposer = true;
          // 터치 브라우저는 누르는 동작에 바로 초점을 줘야 화면 키보드를 띄울 수 있어요.
          if (matchMedia("(pointer: coarse)").matches) gbTa.focus({ preventScroll: true });
          scrollGuestbook(null, !gxCalm(), () => {
            waitingToOpenComposer = false;
            gxOpen();
            gbTa.focus({ preventScroll: true });
            fitGuestbookInput(false);
          });
        };
      }
    }
    // 보내는 동안: 칸이 56px 동그라미로 줄고 가는 원이 한 바퀴 그려진 뒤 사라짐(1.25초) · 못 보내면 다시 펼쳐 글을 돌려줌 · 움직임 줄이기면 바로
    const fold = () => {
      if (!gxPill) return Promise.resolve();
      gxPill.classList.add("sending"); gbf.classList.remove("op"); gbTa.readOnly = true; gbTa.blur();
      return new Promise(r => gxLater(r, 1250));
    };
    const unfold = () => { if (!gxPill) return; gxPill.classList.remove("sending"); gbTa.readOnly = false; gxOpen(); };
    // 11/18 빈 글 안내(동원 버튼 "A 글 칸 아래 한 줄 (권장)" — 시안 기준/브랜드 시안/UX여섯째시안_v1/⑥ · GOV.UK 오류 메시지 꼴): 브라우저 기본 말풍선(브라우저 말 · 회색) 대신
    // 글 칸 바로 아래 그 판의 말 한 줄 · 칸 밑줄 먹 · 초점은 글 칸 · 화면 읽기는 role=alert. 빈칸만 친 글도 막음(required는 빈칸을 글로 봄). 스크립트가 없으면 required 그대로
    // 11/18 ⌘+Enter(맥 밖은 Ctrl+Enter)로 남기기(동원 버튼 "방명록 ⌘+Enter로 남기기 (권장)" — GitHub · Slack · Gmail 댓글 칸 꼴) · 한글을 짜는 중의 Enter는 건너뜀 · 빈 글이면 남기기가 꺼져 있음(E)
    if (gbTa) gbTa.addEventListener("keydown", ev => { if (ev.key === "Enter" && (ev.metaKey || ev.ctrlKey) && !ev.isComposing && !gbSend.disabled) { ev.preventDefault(); gbf.requestSubmit(); } });
    const gbErr = document.createElement("p");
    if (gbTa) {
      gbf.noValidate = true;
      gbErr.className = "gb-err"; gbErr.id = "gb-err"; gbErr.setAttribute("role", "alert"); gbErr.hidden = true;
      gbTa.after(gbErr);
      gbTa.setAttribute("aria-describedby", [gbTa.getAttribute("aria-describedby"), "gb-err"].filter(Boolean).join(" "));
      gbTa.addEventListener("input", () => { if (!gbErr.hidden && gbTa.value.trim()) { gbErr.hidden = true; gbTa.removeAttribute("aria-invalid"); } });
    }
    const showGuestbookOutcome = requested => {
      const message = requested
        ? uiText("gb_requested", "전송을 요청했어요. 도착 여부는 확인할 수 없어요")
        : uiText("gb_ok", "글을 보냈어요.");
      gbf.reset();
      gbSend.disabled = true;
      gbMsg.textContent = gbPromise;
      if (!gx || !gxDone) { done(gbf, false, message, gbPromise); return; }
      gx.dataset.sent = "1";
      gxWords(gxDone, [message]);
      if (gxSent) gxSent();
      gxDone.focus({ preventScroll: true });
    };
    let submitting = false;
    const usesGoogleForm = gbf.dataset.kind === "gform";
    gbf.addEventListener("submit", async ev => {
      ev.preventDefault();
      if (gbWorker || submitting || gxPill?.classList.contains("sending")) return;
      if (gbTa && !gbTa.value.trim()) {
        gbErr.textContent = uiText("gb_empty_msg", "글을 한 줄 적어 주세요."); gbErr.hidden = false;
        gbTa.setAttribute("aria-invalid", "true"); gbTa.value = ""; gbTa.dispatchEvent(new Event("input")); gbTa.focus();
        return;
      }
      // 국외 이전 별도 동의(11/18 밤 · build.py .gba) — 안 고르면 그 칸 아래 한 줄 + 칸으로 초점(글은 그대로)
      const gbX = gbf.querySelector(".gba input");
      if (gbX && !gbX.checked) {
        let xe = gbf.querySelector(".gba-err");
        if (!xe) { xe = document.createElement("p"); xe.className = "gb-err gba-err"; xe.id = "gba-err"; xe.setAttribute("role", "alert"); gbMsg.after(xe); gbX.setAttribute("aria-describedby", "gba-err"); gbX.addEventListener("change", () => { if (gbX.checked) { xe.hidden = true; gbX.removeAttribute("aria-invalid"); } }); }
        xe.textContent = uiText("gb_xfer_msg", "보내려면 국외 이전에 동의해 주세요."); xe.hidden = false; gbX.setAttribute("aria-invalid", "true"); gbX.focus();
        return;
      }
      const sentTxt = gbTa ? gbTa.value : "";  // 11/18 '보낸 글' 칸에 쓸 글(reset 전에 잡아 둠)
      // 시험 서버(staging.* · *.pages.dev)에서는 보내지 않음 — 시험 글이 진짜 받은 글에 섞이지 않게
      if (/^staging\.|\.pages\.dev$/.test(location.hostname)) { gbMsg.textContent = uiText("gb_staging", "스테이징 서버라 보내지 않았습니다 — 운영 사이트에서만 보내집니다."); return; }
      if (usesGoogleForm && navigator.onLine === false) {
        gbMsg.textContent = uiText("gb_offline", "인터넷에 연결되지 않아 글을 보내지 못했어요.");
        return;
      }
      submitting = true;
      gbMsg.textContent = uiText("sending", "보내는 중…");
      gbSend.disabled = true;
      const folded = fold();
      try {
        if (usesGoogleForm) {
          // Google Forms에서는 응답을 읽을 수 없어 접수 여부를 확인할 수 없어요.
          const fd = new FormData(gbf), hp = gbf.querySelector(".hp");
          if (!(hp && hp.value)) {
            const body = new URLSearchParams();
            [...gbf.querySelectorAll("input[name^='entry.'], textarea[name^='entry.']")].forEach(x => body.append(x.name, fd.get(x.name) || ""));
            await fetch(gbf.dataset.endpoint, { method: "POST", mode: "no-cors", body });
            gbMine.add(sentTxt, true);
          }
          await folded;
          showGuestbookOutcome(true);
          return;
        }
        const r = await fetch(gbf.dataset.endpoint, { method: "POST", body: new FormData(gbf), headers: { Accept: "application/json" } });
        await folded;
        if (r.ok) { gbMine.add(sentTxt, false); showGuestbookOutcome(false); return; }
        unfold();
        gbMsg.textContent = r.status === 429 ? uiText("gb_full", "이번 달 받는 칸이 찼습니다. 다음 달에 다시 부탁드립니다.") : uiText("failed", "보내지 못했습니다. 잠시 뒤 다시 해 주세요.");
      } catch {
        await folded;
        unfold();
        gbMsg.textContent = usesGoogleForm
          ? uiText("gb_unconfirmed", "도착 여부를 확인하지 못했어요. 쓰신 글은 그대로 있어요.")
          : uiText("failed", "보내지 못했습니다. 잠시 뒤 다시 해 주세요.");
      } finally {
        submitting = false;
      }
      gbSend.disabled = !(gbTa && gbTa.value.trim());
    });
  }

  // 11/18 방명록 '내가 남긴 글'(동원 버튼 "B 기다림 줄 + 내 글 (권장)" — 시안 기준/브랜드 시안/UX여섯째시안_v1/④): 보낸 글은 이 기기에만(localStorage gb-mine · 서버로 안 보냄)
  // 실리기 전엔 목록 위에 '○월 ○일에 보낸 글' 칸(셋까지) · 실리면(보낸 글 앞 40자가 실린 글 안에 있으면 — 어드민이 끝을 다듬어도 찾게) 그 글 위에 '내가 남긴 글'.
  // 글은 실리거나 30일이 지나면 지우고, 실린 글의 짧은 지문(FNV-1a)만 남김(20개까지) — 개인정보 처리방침 '이 기기에 적어 두는 것'과 같게
  const gbMine = (() => {
    const MK = "gb-mine", MONTH = 30 * 864e5;
    const norm = x => String(x || "").replace(/\s+/g, "");
    const fp = x => { let h = 2166136261; for (const ch of norm(x)) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619) >>> 0; } return h.toString(36); };
    const get = () => { try { const v = JSON.parse(localStorage.getItem(MK) || "{}"); return { sent: Array.isArray(v.sent) ? v.sent : [], fps: Array.isArray(v.fps) ? v.fps : [], ...(v.tokens ? { tokens: v.tokens } : {}) }; } catch (x) { return { sent: [], fps: [] }; } };
    const put = v => { try { if (v.sent.length || v.fps.length || v.tokens) localStorage.setItem(MK, JSON.stringify(v)); else localStorage.removeItem(MK); } catch (x) { /* 못 적으면 표시만 없음 */ } };
    const box = document.querySelector("#guestbook.gx");  // 12/8 E — 실린 글은 .gx-src 목록 · 보낸 글은 알약 아래 .gx-wait(가장 최근 한 편)
    const paint = () => {
      if (!box || gbWorker) return;
      const v = get(), now = Date.now(), lis = [...box.querySelectorAll(".gx-src > li")];
      const txtOf = li => { const p = li.querySelector(".tx"); return p ? p.innerText : ""; };
      v.sent = v.sent.filter(x => x && typeof x.t === "string" && now - x.d < MONTH).filter(x => {
        const key = norm(x.t).slice(0, 40), hit = key && lis.find(li => norm(txtOf(li)).includes(key));
        if (!hit) return true;
        const f = fp(txtOf(hit)); if (!v.fps.includes(f)) v.fps.push(f);
        return false;
      });
      v.fps = v.fps.slice(-20); put(v);
      lis.forEach(li => {
        if (li.querySelector(".mine") || !v.fps.includes(fp(txtOf(li)))) return;
        const m = document.createElement("span"); m.className = "mine"; m.textContent = uiText("gb_mine", "내가 남긴 글"); li.prepend(m);
      });
      box.querySelectorAll(".gbw").forEach(x => x.remove());
      const list = box.querySelector(".gx-wait");
      if (!v.sent.length || !list) return;
      const fmt = new Intl.DateTimeFormat(H.lang || "ko", { month: "long", day: "numeric" });
      v.sent.slice(-1).forEach(x => {
        const w = document.createElement("div"), k = document.createElement("span"), p = document.createElement("p"), sm = document.createElement("span");
        w.className = "gbw"; k.className = "k"; p.className = "t"; sm.className = "s";
        const date = { d: fmt.format(new Date(x.d)) };
        k.textContent = (x.requested ?? (gbf?.dataset.kind === "gform"))
          ? uiText("gb_wait_requested", "{d}에 전송을 요청한 글이에요. 이 기기에서만 보여요.", date)
          : uiText("gb_wait_k", "{d}에 보낸 글 · 이 기기에서만 보여요", date);
        p.textContent = x.t; sm.textContent = uiText("gb_wait_s", "실리면 아래 목록에서 ‘내가 남긴 글’로 보여요.");
        w.append(k, p, sm); list.append(w);
      });
    };
    paint();
    return { add: (t, requested) => { t = String(t || "").trim(); if (!t) return; const v = get(); v.sent.push({ d: Date.now(), t: t.slice(0, 1000), requested }); put(v); paint(); } };
  })();

  // 12/8 방명록 E — 실린 글 한 편씩 종이 한 장(넘김 ← → · 키보드 · 휴대폰 밀기 · n / N + 칸 선 · 남은 장만큼 아래 더미 · 마지막 장 뒤 먹 끝 화면 + 알약)
  // 글은 빌드가 그린 목록(.gx-src — 스크립트가 없으면 그대로 보임)에서 옮김(글자는 textContent로만) · 1편이면 화살표 · 더미 · n / N 숨김(data-one — 권장안)
  // 메뉴 펼침 '글 남기기'(#write) · '최근 인사'(#recent) · '모든 인사'(#all)는 이 화면의 그 자리로
  if (gbWorker && window.mountGuestbookBook) window.mountGuestbookBook(gx, UI.guestbookBook, SIG, {
    openComposer: openGuestbookComposer,
    scrollTo: (...args) => scrollGuestbook(...args),
  });
  if (gx && !gbWorker) {
    const src = [...gx.querySelectorAll(".gx-src > li")], N = src.length;
    const sheets = gx.querySelector(".gx-sheets"), unders = [...gx.querySelectorAll(".gx-under")];
    const segs = gx.querySelector(".gx-segs"), prevB = gx.querySelector(".gx-prev"), nextB = gx.querySelector(".gx-next");
    const nowEl = gx.querySelector(".gx-count b"), pw = gx.querySelector(".gx-pw"), ta = gx.querySelector(".gx-pill textarea");
    let idx = 0, mode = gx.dataset.mode || (N ? "read" : "empty");
    const setMode = m => { mode = m; gx.dataset.mode = m; };
    const textParts = li => {  // 실린 글(.tx)의 글과 줄바꿈 차례
      const out = [];
      (li.querySelector(".tx") || li).childNodes.forEach(n => { if (n.nodeName === "BR") out.push("\n"); else out.push(n.textContent); });
      return out;
    };
    const makeSheet = (i, dir) => {
      const li = src[i], s = document.createElement("article"), body = document.createElement("div"), tx = document.createElement("p");
      const parts = textParts(li), len = parts.join("").length;
      s.className = "gx-sheet" + (dir > 0 ? " in-up" : dir < 0 ? " in-down" : "");
      s.dataset.len = len > 300 ? "xl" : len > 140 ? "l" : len > 60 ? "m" : "s";
      s.setAttribute("aria-label", uiText("gb_nth", "{n}번째 글", { n: (N - i).toLocaleString(H.lang) }) + " / " + N.toLocaleString(H.lang));  // 12/10 번호는 No.와 같은 기준 — 실린 차례(오래된 글이 1번째)
      const no = document.createElement("span"); no.className = "gx-no"; no.textContent = "No. " + (li.dataset.no || String(N - i).padStart(2, "0"));
      s.append(no);
      const mine = li.querySelector(".mine");  // 이 기기에서 보낸 글이 실렸으면 '내가 남긴 글'(11/18 · gbMine)
      if (mine) { const tg = document.createElement("span"); tg.className = "gx-tag"; tg.textContent = mine.textContent; s.append(tg); }
      body.className = "gx-body"; tx.className = "gx-txt";
      const src_tx = li.querySelector(".tx");
      if (src_tx && src_tx.lang) tx.lang = src_tx.lang;
      gxWords(tx, parts, dir < 0 ? -10 : 10);
      body.append(tx);
      if (li.dataset.d) { const m = document.createElement("p"); m.className = "gx-meta"; m.textContent = li.dataset.d; body.append(m); }
      const re = li.querySelector(".re");
      if (re) {
        const r = document.createElement("div"), w = document.createElement("span"), p = document.createElement("p");
        r.className = "gx-re"; w.className = "who"; p.className = "rp";
        w.textContent = (re.querySelector(".who") || {}).textContent || ""; p.textContent = (re.querySelector(".rp") || {}).textContent || "";
        r.append(w, p); body.append(r);
      }
      s.append(body);
      return s;
    };
    const paint = () => {
      const rem = N > 1 ? N - 1 - idx : 0;
      unders.forEach((u, k) => u.classList.toggle("on", k < Math.min(rem, 4)));
      if (nowEl) nowEl.textContent = (N - idx).toLocaleString(H.lang);  // 12/10 동원 "바꿔 줘" — 카드 No.와 같은 기준(최근 글 6 / 6 → 다음으로 갈수록 줄어듦)
      if (segs) [...segs.children].forEach((b, k) => { b.classList.toggle("on", k <= idx); b.setAttribute("aria-current", k === idx ? "true" : "false"); });
      if (prevB) prevB.disabled = idx === 0;
      if (nextB) nextB.setAttribute("aria-label", idx === N - 1 ? uiText("gb_next_end", "다 읽음 — 남기기로") : uiText("gb_next", "다음 글"));
    };
    const show = (i, dir) => {
      if (!sheets) return;
      sheets.querySelectorAll(".gx-sheet.out").forEach(x => x.remove());
      const old = sheets.querySelector(".gx-sheet");
      if (old) {
        if (gxCalm()) old.remove();
        else { old.classList.add("out", dir < 0 ? "out-down" : "out-up"); gxLater(() => old.remove(), 500); }
      }
      idx = i;
      sheets.append(makeSheet(i, dir));
      paint();
    };
    const inviteAs = text => {  // 가운데 큰 한 줄을 다시 쓰고 알약 칸을 처음 꼴로
      if (gxPill) gxPill.classList.remove("open", "sending", "near");
      if (pw) pw.classList.remove("op");
      if (ta) ta.readOnly = false;
      delete gx.dataset.sent;
      if (gxDone) gxDone.textContent = "";
      if (gxAsk) gxWords(gxAsk, [text]);
      if (pw) gxReplay(pw);
    };
    const toEnd = skipped => {
      if (mode !== "read") return;
      setMode("end");
      inviteAs(skipped ? uiText("gb_ask", "한 줄 남기시겠어요?") : uiText("gb_end", "다 읽으셨어요 — 한 줄 남기시겠어요?"));
    };
    const next = () => { if (mode !== "read") return; if (idx < N - 1) show(idx + 1, 1); else toEnd(false); };
    const prev = () => {
      if (mode === "end" && !gx.dataset.sent) { if (ta) ta.blur(); setMode("read"); paint(); return; }
      if (mode === "read" && idx > 0) show(idx - 1, -1);
    };
    const restart = () => { setMode("read"); inviteAs(uiText("gb_ask", "한 줄 남기시겠어요?")); if (sheets) sheets.textContent = ""; show(0, 1); };
    // 보낸 뒤 아래 단추 — 끝 화면이면 '처음부터 다시 읽기', 빈 화면이면 '새로 쓰기'
    gxSent = () => { if (gxAgain) gxAgain.textContent = mode === "end" ? uiText("gb_reread", "처음부터 다시 읽기") : uiText("done_again", "새로 쓰기"); };
    if (gxAgain) {
      gxAgain.hidden = false;
      gxAgain.addEventListener("click", () => {
        if (mode === "end" && N) { restart(); return; }
        inviteAs(gxEmptyTxt);
        if (ta) ta.focus({ preventScroll: true });
      });
    }
    if (N) {
      if (segs && N > 1 && N <= 12) {  // 칸 선은 12편까지(그보다 많으면 n / N만)
        for (let k = 0; k < N; k++) {
          const b = document.createElement("button");
          b.type = "button"; b.setAttribute("aria-label", uiText("gb_nth", "{n}번째 글", { n: (N - k).toLocaleString(H.lang) }));
          b.addEventListener("click", () => { if (mode === "read" && k !== idx) show(k, k > idx ? 1 : -1); });
          segs.append(b);
        }
      } else if (segs) segs.hidden = true;
      if (prevB) prevB.addEventListener("click", prev);
      if (nextB) nextB.addEventListener("click", next);
      const skip = gx.querySelector(".gx-skip");
      if (skip) skip.addEventListener("click", () => { toEnd(true); gxLater(() => { if (ta) ta.focus({ preventScroll: true }); }, 900); });
      setMode("read");
      show(0, 0);
      // 키보드 ← → — 글 칸 · 입력 칸 · 다른 창(찾기 · 메뉴)이 잡고 있을 땐 건너뜀 · 방명록이 화면에 보일 때만
      docOn("keydown", ev => {
        if (ev.altKey || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.defaultPrevented) return;
        if (ev.key !== "ArrowRight" && ev.key !== "ArrowLeft") return;
        const t = ev.target;
        if (t && t.closest && t.closest("input, textarea, select, [contenteditable], .srch, .mm, .mnu, dialog")) return;
        const r = gx.getBoundingClientRect();
        if (r.bottom < 80 || r.top > innerHeight - 80) return;
        ev.preventDefault();
        if (ev.key === "ArrowRight") next(); else prev();
      });
      // 휴대폰 밀기 — 48px 넘게 · 세로보다 1.4배 가로일 때만(쪽 올리기와 헷갈리지 않게)
      let sx = null, sy = 0;
      const stage = gx.querySelector(".gx-stage");
      on(stage, "touchstart", e => { if (e.target.closest("textarea, input, a, .gx-inv")) { sx = null; return; } sx = e.touches[0].clientX; sy = e.touches[0].clientY; }, { passive: true });
      on(stage, "touchend", e => {
        if (sx === null) return;
        const dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy; sx = null;
        if (Math.abs(dx) < 48 || Math.abs(dx) < Math.abs(dy) * 1.4) return;
        if (dx < 0) next(); else prev();
      }, { passive: true });
    } else if (pw) gxReplay(pw);
    if (gxAsk && gxAsk.textContent) gxWords(gxAsk, [gxAsk.textContent]);
    // 메뉴 펼침 · 깊은 링크 — #write 글 칸으로(읽는 중이면 끝 화면 '한 줄 남기시겠어요?') · #recent · #all 첫 장(가장 최근 글)으로
    const goHash = h => {
      if (h === "#write") {
        if (mode === "read") toEnd(true);
        gxLater(() => { if (ta && !gx.dataset.sent) ta.focus({ preventScroll: true }); }, mode === "end" ? 900 : 300);
      } else if ((h === "#recent" || h === "#all") && N) {
        if (mode === "end" && !gx.dataset.sent) { setMode("read"); paint(); }
        else if (mode === "end") restart();
        if (mode === "read" && idx !== 0) show(0, -1);
      }
    };
    if (/^#(write|recent|all)$/.test(location.hash)) goHash(location.hash);
    addEventListener("hashchange", () => goHash(location.hash));
    docOn("click", ev => {  // 같은 페이지 안에서 메뉴 칸을 누를 때(주소가 그대로면 hashchange가 없음)
      const a = ev.target.closest && ev.target.closest("a[href]");
      if (!a) return;
      const u = new URL(a.href, location.href);
      if (u.pathname === location.pathname && /^#(write|recent|all)$/.test(u.hash)) setTimeout(() => { if (!dead) goHash(u.hash); }, 0);
    }, true);
  }

  // 메일(10/26) — 쪽 원본에는 뒤집은 두 조각만 있음(주소를 긁어 가는 프로그램 대비) → 여기서 주소와 mailto를 이어 붙임
  document.querySelectorAll("a.ml[data-u]").forEach(a => {
    const m = [...a.dataset.u].reverse().join("") + "@" + [...a.dataset.d].reverse().join("");
    a.textContent = m;
    a.href = "mailto:" + m + "?subject=" + encodeURIComponent("[namdongwon.com] ");  // 11/18 제목 미리 채움(동원 고름) — 받는 쪽에서 사이트로 온 메일을 골라내기 쉽게 · 판과 상관없이 같은 머리
    // ③ 연락 쪽 메일 곁 '복사' 단추 — 누르면 주소를 복사하고 1.2초 동안 '복사됨 ✓'(11/4 동원 'B 곁에 복사 단추' — 갤러리UX열_v1 03 · dmcg.co) · 주소를 누르면 지금처럼 메일 앱
    if (!a.closest(".mail")) return;
    const b = document.createElement("button");
    b.type = "button"; b.className = "cp"; b.textContent = uiText("copy", "복사");
    a.after(b);
    const say = k => { b.textContent = uiText(k, k); b.classList.add("cpd"); window.ndwFade(b); setTimeout(() => { b.textContent = uiText("copy", "복사"); b.classList.remove("cpd"); window.ndwFade(b); }, 1200); };
    const old = () => {  // 클립보드 API가 없거나 막힌 곳(오래된 브라우저 · http) — 잠깐 고른 글을 복사
      const ta = Object.assign(document.createElement("textarea"), { value: m });
      ta.setAttribute("readonly", ""); ta.style.cssText = "position:fixed;opacity:0";
      document.body.append(ta); ta.select();
      let ok = false;
      try { ok = document.execCommand("copy"); } catch (x) { /* 못 함 */ }
      ta.remove();
      say(ok ? "copied" : "copy_fail");
    };
    b.addEventListener("click", () => {
      if (b.classList.contains("cpd")) return;
      if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(m).then(() => say("copied"), old);
      else old();
    });
  });

  // 12/14 연락하기 C(동원 'C로 가자' — 큰 Contact + 낱말 셋): 여기서 하는 일은 메일 복사뿐 — 올림 · 초점의 밑줄 · 값 떠오름은 style.css
  // 복사 = navigator.clipboard → 안 되면 execCommand · 둘 다 막히면 '길게 눌러 복사' 안내 + 주소를 골라 둠 · 화면 읽기에 알림
  const ct = document.querySelector("#contact.ct");
  if (ct) {
    const li = ct.querySelector('.ct-i[data-k="mail"]'), addr = ct.querySelector(".ct-addr");
    if (li && addr) {
      const m = [...addr.dataset.u].reverse().join("") + "@" + [...addr.dataset.d].reverse().join("");
      const hint = li.querySelector(".ct-hint"), said = li.querySelector(".ct-said"), was = hint.textContent;
      let tm = 0;
      const say = ok => {
        const msg = ok ? uiText("copied", "복사됨 ✓") : uiText("ct_copy_fail", "복사하지 못했어요 — 주소를 길게 눌러 복사해 주세요.");
        if (!ok) { const r = document.createRange(); r.selectNodeContents(addr); const s = getSelection(); s.removeAllRanges(); s.addRange(r); }
        li.classList.add("said"); li.classList.toggle("fail", !ok);
        hint.textContent = msg; said.textContent = msg; window.ndwFade(hint);
        clearTimeout(tm);
        tm = setTimeout(() => { if (dead) return; li.classList.remove("said", "fail"); hint.textContent = was; said.textContent = ""; window.ndwFade(hint); }, ok ? 1600 : 4000);
      };
      const old = () => {
        let ok = false;
        try {
          const ta = Object.assign(document.createElement("textarea"), { value: m });
          ta.setAttribute("readonly", ""); ta.style.cssText = "position:fixed;left:-9999px;opacity:0";
          document.body.append(ta); ta.select(); ok = document.execCommand("copy"); ta.remove();
        } catch (x) { ok = false; }
        say(ok);
      };
      li.querySelectorAll(".ct-copy").forEach(b => b.addEventListener("click", () => {
        if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(m).then(() => say(true), old);
        else old();
      }));
    }
  }

  // 12/8 시집 A+D(동원 "시집 페이지 맨 위에는 A 부분으로 하고 그 아래는 전부 D로" — 시안 기준/브랜드 시안/시집쪽시안_v1/A_고정덮기 · D_가로넘김)
  // ① 첫 화면(A) — 차례 판이 올라와 덮는 만큼 첫 화면이 물러남(위로 28px · 작아짐 .945 · 옅어짐) · 다 덮이면 숨김(뒤에서 비치지 않게) · 판은 반투명 → 불투명
  // ② 차례(D) — 판이 붙으면 세로 스크롤이 가로 넘김(부마다 머묾 0.5 + 넘김 1 · 3차 곡선 · 따라잡기 0.14) · 진행선 · 굴러가는 01/04 · 세로 책갈피 · 옆 카드 누르면 그 부로
  // ③ 「탁본」 펼쳐 읽기(D) — #poem이 온 화면 읽기 판: 누른 줄 크기에서 clip-path로 펼쳐짐 · 한 면 = 한 연 · 끌어 넘김(손가락) · ← → · 눈금 · Esc · 닫으면 그 줄로 접혀 돌아감
  // ④ 사기(D) — 화면에 22% 들어오면 뒤표지 · 책등이 엇갈려 맞물림 · 판 정보 줄이 차례로. 움직임 줄이기면 고정을 풀고 옆 넘김(스냅) · 모두 바로
  const bxs = document.querySelector(".bx-stage");
  if (bxs) {
    const calm = () => H.getAttribute("data-motion") === "reduce" || matchMedia("(prefers-reduced-motion: reduce)").matches;
    const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
    const io3 = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    const hero = bxs.querySelector("#home"), hi = hero && hero.querySelector(".bx-hi"), toc = bxs.querySelector("#toc");
    if (hi && toc) {  // 12/13 동원 'A안 네 단' — 차례는 네 단 한 화면(옆 넘김 · 고정 구간 없음) · 첫 화면은 차례가 올라오며 물러남
      const tocTop = () => toc.getBoundingClientRect().top + scrollY;
      const barH = () => { const bt = document.querySelector("nav.bt"); return bt ? bt.offsetHeight : 0; };
      const frame = () => {
        const tr = toc.getBoundingClientRect().top, pc = clamp(1 - tr / Math.max(1, innerHeight), 0, 1);
        if (!calm()) {
          hi.style.transform = `translate3d(0,${(-28 * pc).toFixed(2)}px,0) scale(${(1 - .055 * pc).toFixed(4)})`;
          hi.style.opacity = (1 - .6 * pc).toFixed(3);
        } else hi.style.transform = hi.style.opacity = "";
        hero.classList.toggle("bx-gone", tr <= barH() + 1);
      };
      let pend = false;
      const ask = () => { if (!pend) { pend = true; requestAnimationFrame(() => { pend = false; if (!dead) frame(); }); } };
      addEventListener("scroll", ask, { passive: true });
      addEventListener("resize", ask, { passive: true });
      // 차례 줄로 가는 길(찾기 결과 · 깊은 링크 #t23) — 차례 화면으로 가고 그 줄에 옅은 바탕 1.6초(낮은 창 · 긴 번역판은 그 줄까지)
      const goRow = (li, instant) => {
        const at = li.getBoundingClientRect().top + scrollY;
        let y = Math.max(0, tocTop() - barH());
        if (at + li.offsetHeight > y + innerHeight) y = at - innerHeight / 2;
        scrollTo({ top: y, behavior: instant || calm() ? "auto" : "smooth" });
        flashHit(li);
      };
      bxs.goRow = goRow;
      docOn("bx-goto", ev => {  // 찾기 결과 #t48 · #toc — 차례 화면 자리로(그 줄을 화면 가운데로 끌면 탭 줄 아래 한 화면이 어긋남)
        const id = (ev.detail || "").replace(/^#/, ""), row = document.getElementById(id);
        if (row && row.closest(".bx-part")) { ev.preventDefault(); goRow(row); }
        else if (id === "toc") { ev.preventDefault(); scrollTo({ top: tocTop() - barH(), behavior: calm() ? "auto" : "smooth" }); }
      });
      // 한 칸씩 멈출 자리 — 차례(화면보다 길면 끝자락 한 번 더) · 책 칸
      bxs.stops = () => {
        const bar = barH(), t = tocTop(), out = [t - bar], end = t + toc.offsetHeight - innerHeight;
        if (end > t - bar + 40) out.push(end);
        const bc = document.getElementById("bookcard");
        if (bc) out.push(bc.getBoundingClientRect().top + scrollY - bar);  // 책 칸은 탭 줄 아래를 한 화면으로(바닥글이 안 올라오게)
        return out;
      };
      frame();
      const h0 = location.hash && document.getElementById(decodeURIComponent(location.hash.slice(1)));
      if (h0 && h0.closest(".bx-part")) {  // 글꼴 · 그림이 다 온 뒤 한 번 더
        setTimeout(() => { if (!dead) goRow(h0, true); }, 0);
        const again = () => setTimeout(() => { if (!dead) goRow(h0, true); }, 120);
        if (document.readyState === "complete") again(); else addEventListener("load", again, { once: true });
        if (document.fonts && document.fonts.ready) document.fonts.ready.then(again);
      }
    }

    // ③ 「탁본」 펼쳐 읽기 — 같은 .poem · .ln을 면(한 연)으로 감싸 넘김(길게 눌러 탁본 뜨기 · 세 줄 복사 출처 · 각주 링크는 그대로)
    const pm = document.getElementById("poem"), box = pm && pm.querySelector(".poem"), pr = pm && pm.querySelector(":scope > .r");
    const readRow = toc && toc.querySelector(".bx-read");
    if (pm && box && pr) {
      const mk = (tag, cls, txt) => { const x = document.createElement(tag); if (cls) x.className = cls; if (txt != null) x.textContent = txt; return x; };
      const h2 = pr.querySelector(".h2"), hint = pr.querySelector(".hint"), title = h2 ? h2.textContent.trim() : "";
      pm.classList.add("bx-rd");
      pm.setAttribute("role", "dialog");
      pm.setAttribute("aria-modal", "true");
      pm.inert = true;
      const top = mk("div", "rd-top"), tt = mk("p", "rd-t");
      if (h2) tt.append(h2);
      tt.append(mk("span", "", pm.dataset.pages || ""));
      const x = mk("button", "x");
      x.type = "button";
      x.append(mk("span", "", uiText("bx_close", "닫기")), mk("i"));
      x.lastChild.setAttribute("aria-hidden", "true");
      top.append(tt);
      if (hint) top.append(hint);
      top.append(x);
      const body = mk("div", "rd-body"), rr = mk("aside", "rd-rail"), vt = mk("span", "rd-vt", ((document.getElementById("bx-bt") || {}).innerText || "").replace(/\s+/g, " ").trim());  // 줄바꿈(<br>)은 빈칸으로
      vt.setAttribute("aria-hidden", "true");
      const ticks = mk("ol", "ticks"), stage = mk("div", "stage");
      rr.append(vt, ticks);
      // 면 — 연(p) 하나가 한 면 · 첫 면엔 '3부의 첫 편' + 큰 제목 · 마지막은 끝 면(두 문장 · 사기 · 차례로 · 각주 · 읽은 사람의 한 줄 · 쪽)
      const sts = [...box.children].filter(n => n.tagName === "P");
      const faces = sts.map((p, k) => {
        const f = mk("div", "face"), fc = mk("p", "fc", `(${k + 1})`);
        fc.setAttribute("aria-hidden", "true");
        f.dataset.k = k;
        f.setAttribute("role", "group");
        f.setAttribute("aria-label", uiText("bx_stn", "{n}연", { n: k + 1 }));
        box.insertBefore(f, p);
        f.append(fc);
        let n0 = 0;
        if (k === 0) {
          const fk = mk("p", "fk", pm.dataset.first || ""), fh = mk("p", "fh", title);
          fh.setAttribute("aria-hidden", "true");
          f.append(fk, fh);
          n0 = 0;
        }
        f.append(p);
        p.classList.add("st");
        p.querySelectorAll(".ln").forEach((ln, i) => ln.style.setProperty("--i", i + n0));
        return f;
      });
      const end = mk("div", "face end");
      end.dataset.k = faces.length;
      end.setAttribute("role", "group");
      end.setAttribute("aria-label", uiText("bx_end", "끝"));
      const efc = mk("p", "fc", "(+)");
      efc.setAttribute("aria-hidden", "true");
      end.append(efc, mk("p", "en1", pm.dataset.end1 || ""), mk("p", "en2", pm.dataset.end2 || ""));
      if (pm.dataset.buyUrl) {
        const a = mk("a", "cta");
        a.href = pm.dataset.buyUrl; a.target = "_blank"; a.rel = "noopener";
        a.setAttribute("data-ga-click", pm.dataset.gaEnd || "책장에 꽂기-읽기끝");  // 판 꼬리(-ja …)는 빌드가 다른 교보 단추와 같은 규칙으로
        const ar = mk("span", "ar", "↗"); ar.setAttribute("aria-hidden", "true");
        const cts = mk("span", "cts", pm.dataset.where || ""); cts.append(ar);
        a.append(mk("span", "ctl", pm.dataset.buy || ""), cts);
        end.append(a);
      }
      const back = mk("button", "back", uiText("bx_back", "차례로 돌아가기"));
      back.type = "button";
      end.append(back);
      pr.querySelectorAll(":scope > .pnotes, :scope > .rdl, :scope > .pgno").forEach(n => end.append(n));
      box.append(end);
      faces.push(end);
      stage.append(box);
      body.append(rr, stage);
      const bot = mk("div", "rd-bot"), rc = mk("p", "rc"), rb = mk("b"), of = mk("span", "of", `/ ${String(sts.length).padStart(2, "0")}`);
      const pre = mk("span", "", uiText("bx_st", "연") + " ");
      rc.append(pre, rb, " ", of);
      const bar = mk("div", "bar"), bi = mk("i");
      bar.setAttribute("aria-hidden", "true");
      bar.append(bi);
      const nav = mk("div", "nav"), prev = mk("button", "", "←"), next = mk("button", "", "→");
      prev.type = next.type = "button";
      prev.setAttribute("aria-label", uiText("bx_prev", "앞 면"));
      next.setAttribute("aria-label", uiText("bx_next", "다음 면"));
      nav.append(prev, next);
      bot.append(rc, bar, nav);
      pr.prepend(top);
      pr.append(body, bot);
      const tk = faces.map((f, k) => {
        const li = mk("li"), b = mk("button");
        b.type = "button";
        b.setAttribute("aria-label", k < sts.length ? uiText("bx_stn", "{n}연", { n: k + 1 }) : uiText("bx_end", "끝"));
        if (k === sts.length) b.classList.add("tk-end");
        li.append(b); ticks.append(li);
        return b;
      });
      const NF = faces.length;
      let k = 0, from = null, isOpen = false;
      const faceX = i => faces[i].offsetLeft;
      const show = (i, instant) => {
        k = clamp(i, 0, NF - 1);
        stage.scrollLeft = stage.scrollTop = pm.scrollTop = pr.scrollTop = 0;  // 깊은 링크로 줄이 화면에 끌려와도 면 자리는 넘김이 정함
        if (instant) box.style.transition = "none";
        box.style.transform = `translate3d(${-faceX(k)}px,0,0)`;
        if (instant) { void box.offsetWidth; box.style.transition = ""; }
        faces.forEach((f, j) => { f.classList.toggle("on", j === k); f.inert = j !== k; });
        tk.forEach((b, j) => { b.classList.toggle("on", j === k); if (j === k) b.setAttribute("aria-current", "true"); else b.removeAttribute("aria-current"); });
        rb.textContent = k < sts.length ? String(k + 1).padStart(2, "0") : uiText("bx_end", "끝");
        pre.hidden = of.hidden = k >= sts.length;  // 끝 면은 '끝'만
        bar.style.setProperty("--f", ((k + 1) / NF).toFixed(4));
        prev.disabled = k === 0;
        next.disabled = k === NF - 1;
      };
      const rectInset = el => {
        const r = el.getBoundingClientRect();
        if (!r.width || r.bottom < 0 || r.top > innerHeight) return "inset(45% 45% 45% 45%)";
        return `inset(${Math.max(0, r.top)}px ${Math.max(0, innerWidth - r.right)}px ${Math.max(0, innerHeight - r.bottom)}px ${Math.max(0, r.left)}px)`;
      };
      let tmr = 0;
      const openReader = (el, at) => {
        clearTimeout(tmr);
        from = el && el.getBoundingClientRect && el.getBoundingClientRect().width ? el : readRow;
        const was = isOpen;
        isOpen = true;
        pm.inert = false;
        pm.classList.add("bx-on");
        H.classList.add("bx-lock");
        if (!was) { faces.forEach(f => f.classList.remove("on")); show(at || 0, true); } else show(at || 0);
        if (was) return;
        if (calm()) { pm.classList.add("bx-in"); x.focus({ preventScroll: true }); return; }
        pm.style.transition = "none";
        pm.style.clipPath = rectInset(from || pm);
        void pm.offsetWidth;
        pm.style.transition = "clip-path .8s cubic-bezier(.76,0,.24,1)";
        pm.style.clipPath = "inset(0px 0px 0px 0px)";
        requestAnimationFrame(() => pm.classList.add("bx-in"));
        tmr = setTimeout(() => { if (!dead) x.focus({ preventScroll: true }); }, 820);
      };
      const closeReader = () => {
        if (!isOpen) return;
        isOpen = false;
        clearTimeout(tmr);
        pm.classList.remove("bx-in");
        const done = () => {
          pm.classList.remove("bx-on");
          pm.inert = true;
          H.classList.remove("bx-lock");
          pm.style.clipPath = pm.style.transition = "";
          if (from && from.focus) from.focus({ preventScroll: true });
        };
        if (calm()) { done(); return; }
        pm.style.transition = "clip-path .7s cubic-bezier(.76,0,.24,1) .12s";
        pm.style.clipPath = rectInset(from || readRow || pm);
        tmr = setTimeout(() => { if (!dead) done(); }, 840);
      };
      bxs.openReader = openReader;
      x.addEventListener("click", closeReader);
      back.addEventListener("click", () => { closeReader(); });
      prev.addEventListener("click", () => show(k - 1));
      next.addEventListener("click", () => show(k + 1));
      tk.forEach((b, j) => b.addEventListener("click", () => show(j)));
      docOn("keydown", ev => {
        if (!isOpen || ev.defaultPrevented) return;
        const sh = document.querySelector(".sheet");
        if (sh && !sh.hidden) return;  // 탁본 한 장이 열려 있으면 그쪽 몫
        if (ev.key === "Escape") { ev.preventDefault(); closeReader(); }
        else if (ev.key === "ArrowRight" && !/^(INPUT|TEXTAREA)$/.test(ev.target.tagName)) { ev.preventDefault(); show(k + 1); }
        else if (ev.key === "ArrowLeft" && !/^(INPUT|TEXTAREA)$/.test(ev.target.tagName)) { ev.preventDefault(); show(k - 1); }
      });
      // 끌어 넘김 — 손가락 · 펜만(마우스로 끌면 글을 고름 — 세 줄 복사 출처) · 50px 넘으면 넘김 · 끝에서는 저항 0.3 · 짧게 톡 누르면 오른쪽 반 = 다음, 왼쪽 반 = 앞(줄 밖에서)
      let px = null, dx = 0, t0 = 0;
      stage.addEventListener("pointerdown", ev => {
        if (ev.target.closest("a, button") || (ev.pointerType === "mouse" && ev.button !== 0)) return;
        px = ev.clientX; dx = 0; t0 = performance.now();
      });
      stage.addEventListener("pointermove", ev => {
        if (px === null || ev.pointerType === "mouse") return;
        dx = ev.clientX - px;
        if (Math.abs(dx) < 8) return;
        stage.classList.add("drag");
        const edge = (k === 0 && dx > 0) || (k === NF - 1 && dx < 0);
        box.style.transform = `translate3d(${(-faceX(k) + dx * (edge ? .3 : 1)).toFixed(1)}px,0,0)`;
      }, { passive: true });
      const up = ev => {
        if (px === null) return;
        const quick = performance.now() - t0 < 280, drag = stage.classList.contains("drag");
        stage.classList.remove("drag");
        px = null;
        if (drag && Math.abs(dx) > 50) show(k + (dx < 0 ? 1 : -1));
        else if (!drag && quick && Math.abs(dx) < 6 && !ev.target.closest(".ln, a, button") && !(getSelection() && String(getSelection()))) {
          const r = stage.getBoundingClientRect();
          show(k + (ev.clientX - r.left > r.width / 2 ? 1 : -1));
        } else show(k);
      };
      stage.addEventListener("pointerup", up);
      stage.addEventListener("pointercancel", up);
      addEventListener("resize", () => { if (isOpen) show(k, true); }, { passive: true });
      // 여는 길 — 차례 「탁본」 줄 · 첫 화면 '시 「탁본」 읽기' · 탭 줄 · 메뉴 · 찾기(#l9 · #poem · 각주 #pn1) · 깊은 링크
      const faceOf = el => { const f = el && el.closest(".face"); return f ? faces.indexOf(f) : 0; };
      const want = id => { const el = id && document.getElementById(id); return el && (el === pm || pm.contains(el)) ? el : null; };
      docOn("click", ev => {
        const a = ev.target.closest && ev.target.closest('a[href*="#"]');
        if (!a || ev.button || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return;
        const u = new URL(a.href, location.href);
        if (u.pathname !== location.pathname) return;
        const el = want(decodeURIComponent(u.hash.slice(1)));
        if (!el) return;
        ev.preventDefault();
        openReader(pm.contains(a) ? null : a, faceOf(el));
        if (el !== pm) flashHit(el);
      });
      docOn("bx-goto", ev => {
        const el = want((ev.detail || "").replace(/^#/, ""));
        if (el) { ev.preventDefault(); openReader(null, faceOf(el)); }
        else {
          const row = document.getElementById((ev.detail || "").replace(/^#/, ""));
          if (row && row.closest(".bx-part") && bxs.goRow) { ev.preventDefault(); bxs.goRow(row); }
        }
      });
      const h1 = want(decodeURIComponent(location.hash.slice(1)));
      if (h1) setTimeout(() => { if (!dead) openReader(null, faceOf(h1)); }, 60);
    }

    // ④ 사기 — 화면에 22% 들어오면 맞물림
    const buy = document.querySelector(".bx-buy");
    if (buy) {
      if (calm() || !("IntersectionObserver" in window)) buy.classList.add("in");
      else { const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { buy.classList.add("in"); io.disconnect(); } }, { threshold: .22 }); io.observe(buy); }
    }
  }


  // 12/8 유튜브 E+C(동원 "유튜브는 편상세 e로 가자 · 근데 다음편이라는 마지막 세션은 c의 필름띠로 대체" — 시안 기준/브랜드 시안/영상쪽시안_v1/E_편상세 · C_필름띠)
  // ① 첫 화면 나타남(스틸 1.07 → 1 · 제목 가림막 · 조작 띠 선) ② 장 막대(머리 밑에 붙음 · 밑줄 · 01/05 · 진행선 · 누르면 부드럽게) ③ 재생 → 누른 자리에서 검정 원 패널(Esc · X)
  // ④ 스틸 띠(한 장씩 · 4.2초 자동 · 올리면 멈춤 · ← → · 짧은 선) ⑤ 다음 편 = C 필름 띠(핀 고정 · 세로 스크롤 → 가로 · 보간 0.05 · 진행선 · 편 눈금 · 굴러가는 001/020 · 호버 · 끌기 · 옆 휠 · ← →)
  // 커서는 사이트 커서 그대로(C의 64px '끌기' 원은 넣지 않음 — 12/8 사이트 고리 커서 규칙). 움직임 줄이기면 핀 · 자동 넘김 · 나타남 없이 같은 내용
  const vx = document.querySelector("#video.vx");
  if (vx) {
    const calm = () => H.getAttribute("data-motion") === "reduce" || matchMedia("(prefers-reduced-motion: reduce)").matches;
    const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
    const io3 = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    const hd = document.querySelector("header.top");
    const q = s => vx.querySelector(s), qa = s => [...vx.querySelectorAll(s)];
    const roll = (el, i) => { if (el) el.firstElementChild.style.transform = `translateY(${-i * el.offsetHeight}px)`; };
    const hdH = () => (hd && !hd.classList.contains("hide") ? hd.offsetHeight : 0);
    // ① 나타남 — 첫 그림이 오면(늦으면 0.8초에) · 아래 장은 화면에 들어올 때
    const ph = q(".vx-hero .ph img"), go = () => vx.classList.add("ld");
    if (calm() || (ph && ph.complete && ph.naturalWidth)) go();
    else { if (ph) ph.addEventListener("load", go, { once: true }); setTimeout(() => { if (!dead) go(); }, 800); }
    const countUp = c => {
      const to = +c.dataset.to || 0;
      if (calm()) { c.textContent = String(to).padStart(3, "0"); return; }
      const t0 = performance.now(), f = t => { if (dead) return; const p = Math.min(1, (t - t0) / 900); c.textContent = String(Math.round(to * (1 - Math.pow(1 - p, 3)))).padStart(3, "0"); if (p < 1) requestAnimationFrame(f); };
      c.textContent = "000"; requestAnimationFrame(f);
    };
    if (calm() || !("IntersectionObserver" in window)) { qa(".r").forEach(el => el.classList.add("in")); }
    else {
      const io = new IntersectionObserver(es => es.forEach(en => {
        if (!en.isIntersecting) return;
        en.target.classList.add("in"); io.unobserve(en.target);
        en.target.querySelectorAll(".cu").forEach(countUp);
      }), { rootMargin: "0px 0px 22% 0px" });
      qa(".r").forEach(el => io.observe(el));
    }
    // 부드러운 이동(손으로 넘기듯)
    const smooth = (y, ms = 1100) => {
      const el = document.scrollingElement, y0 = el.scrollTop, dy = clamp(y, 0, el.scrollHeight - innerHeight) - y0;
      if (calm() || !dy) { el.scrollTop = y0 + dy; return; }
      const t0 = performance.now(), f = t => { if (dead) return; const p = Math.min(1, (t - t0) / ms); el.scrollTop = y0 + dy * io3(p); if (p < 1) requestAnimationFrame(f); };
      requestAnimationFrame(f);
    };
    // ② 장 막대
    const chap = q(".vx-chap"), links = chap ? [...chap.querySelectorAll("ol a")] : [], ul = chap && chap.querySelector(".ul"), cRoll = chap && chap.querySelector(".cnt .roll"), cPg = chap && chap.querySelector(".pg");
    const secs = links.map(a => vx.querySelector(a.getAttribute("href")));
    let curC = -2, ctv = -1;
    const setUl = i => {
      if (i === curC) return;
      curC = i;
      links.forEach((a, k) => { a.classList.toggle("on", k === i); if (k === i) a.setAttribute("aria-current", "location"); else a.removeAttribute("aria-current"); });
      roll(cRoll, i + 1);
      if (i < 0) { ul.classList.remove("on"); return; }
      const a = links[i], ol = a.closest("ol");
      ul.style.width = a.offsetWidth + "px";
      ul.style.transform = `translateX(${a.offsetLeft - (ol.scrollLeft || 0) + ol.offsetLeft}px)`;
      ul.classList.add("on");
      if (ol.scrollWidth > ol.clientWidth + 1) ol.scrollTo({ left: Math.max(0, a.offsetLeft - 20), behavior: calm() ? "auto" : "smooth" });
    };
    const chapFrame = () => {
      const top = hdH();
      if (top !== ctv) { ctv = top; vx.style.setProperty("--vx-ct", top + "px"); }
      const cb = chap.getBoundingClientRect();
      chap.classList.toggle("stuck", cb.top <= top + 1 && scrollY > 10);
      vx.style.setProperty("--vx-pt", (top + chap.offsetHeight) + "px");
      let a = -1;
      secs.forEach((s, k) => { if (s && s.getBoundingClientRect().top - (top + chap.offsetHeight) <= innerHeight * .32) a = k; });
      if (innerHeight + scrollY >= document.documentElement.scrollHeight - 4) a = secs.length - 1;
      setUl(a);
      const s0 = chap.getBoundingClientRect().top + scrollY, max = document.documentElement.scrollHeight - innerHeight - s0;
      if (cPg) cPg.style.transform = `scaleX(${clamp((scrollY - s0 + top) / Math.max(1, max), 0, 1).toFixed(4)})`;
    };
    const secY = i => secs[i].getBoundingClientRect().top + scrollY - (hd ? hd.offsetHeight : 0) - chap.offsetHeight - (i === secs.length - 1 ? 0 : 22);
    links.forEach((a, k) => a.addEventListener("click", ev => { if (ev.metaKey || ev.ctrlKey || ev.shiftKey) return; ev.preventDefault(); smooth(secY(k)); }));
    qa("[data-go]").forEach(a => a.addEventListener("click", ev => { ev.preventDefault(); smooth(secY(+a.dataset.go)); }));
    // ③ 재생 → 공개 전 패널
    const pnl = q(".vx-pnl");
    let opener = null, pT = 0;
    const openP = btn => {
      if (!pnl) return;
      clearTimeout(pT);
      const r = btn.getBoundingClientRect();
      pnl.style.setProperty("--cx", r.left + r.width / 2 + "px");
      pnl.style.setProperty("--cy", r.top + r.height / 2 + "px");
      opener = btn;
      pnl.hidden = false;
      void pnl.offsetWidth;
      pnl.classList.add("open");
      H.classList.add("vx-lock");
      pT = setTimeout(() => { if (!dead) pnl.querySelector(".x").focus({ preventScroll: true }); }, calm() ? 0 : 300);
    };
    const closeP = () => {
      if (!pnl || !pnl.classList.contains("open")) return;
      clearTimeout(pT);
      pnl.classList.remove("open");
      H.classList.remove("vx-lock");
      if (opener) opener.focus({ preventScroll: true });
      pT = setTimeout(() => { if (!dead && !pnl.classList.contains("open")) pnl.hidden = true; }, calm() ? 0 : 820);
    };
    qa("[data-open]").forEach(b => b.addEventListener("click", () => openP(b)));
    if (pnl) pnl.querySelector(".x").addEventListener("click", closeP);
    docOn("keydown", ev => {
      if (!pnl || !pnl.classList.contains("open")) return;
      if (ev.key === "Escape") { ev.preventDefault(); closeP(); }
      else if (ev.key === "Tab") {  // 패널 안에서만 돎(X · 알림 받기)
        const f = [...pnl.querySelectorAll("button, a")], i = f.indexOf(document.activeElement);
        ev.preventDefault(); f[(i + (ev.shiftKey ? -1 : 1) + f.length) % f.length].focus();
      }
    });
    // 영상 틀 — 선 위에 마우스를 대면 그 자리까지 차고 '아직 영상이 없습니다'
    const film = q(".film"), ft = film && film.querySelector(".bar .t");
    if (film && ft) {
      film.addEventListener("mousemove", ev => { const r = ft.getBoundingClientRect(), x = clamp(ev.clientX - r.left, 0, r.width); ft.firstElementChild.style.width = x + "px"; ft.lastElementChild.style.left = x + "px"; ft.classList.add("on"); });
      film.addEventListener("mouseleave", () => { ft.firstElementChild.style.width = 0; ft.classList.remove("on"); });
    }
    // ④ 스틸 띠
    const trk = q(".trk2"), sls = qa(".sl"), dts = qa(".dots button"), stRoll = q(".st-cnt .roll"), stPg = q(".st-pg i"), strip2 = q(".strip2");
    const stills = q("#v-stills");
    let si = 0, auto = 0, stIn = false, stHov = false;
    const goS = (i, user) => {
      if (!sls.length) return;
      si = (i + sls.length) % sls.length;
      const w = sls[0].getBoundingClientRect().width + parseFloat(getComputedStyle(trk).columnGap || 22);
      trk.style.transform = `translateX(${(-si * w).toFixed(1)}px)`;
      sls.forEach((s, k) => s.classList.toggle("on", k === si));
      dts.forEach((d, k) => { d.classList.toggle("on", k === si); d.setAttribute("aria-pressed", String(k === si)); });
      roll(stRoll, si);
      if (user) startAuto();
    };
    const startAuto = () => {
      clearTimeout(auto);
      if (!stPg) return;
      stPg.classList.remove("run"); void stPg.offsetWidth;
      if (dead || calm() || document.hidden || !stIn || stHov || stills?.contains(document.activeElement)) return;
      stPg.classList.add("run");
      auto = setTimeout(() => { if (!dead && !calm()) goS(si + 1, true); }, 4200);
    };
    if (stills) {
      stills.addEventListener("focusin", startAuto);
      stills.addEventListener("focusout", () => queueMicrotask(startAuto));
      strip2?.addEventListener("mouseenter", () => { stHov = true; startAuto(); });
      strip2?.addEventListener("mouseleave", () => { stHov = false; startAuto(); });
      docOn("visibilitychange", startAuto);
      on(matchMedia("(prefers-reduced-motion: reduce)"), "change", startAuto);
      const motionObserver = new MutationObserver(startAuto);
      motionObserver.observe(H, { attributes: true, attributeFilter: ["data-motion"] });
      OFF.push(() => { motionObserver.disconnect(); clearTimeout(auto); });
      startAuto();
    }
    if (strip2 && "IntersectionObserver" in window) new IntersectionObserver(es => { stIn = es[0].isIntersecting; startAuto(); }, { threshold: .45 }).observe(strip2);
    const sp = q(".arw.sp"), sn = q(".arw.sn");
    if (sp) sp.addEventListener("click", () => goS(si - 1, true));
    if (sn) sn.addEventListener("click", () => goS(si + 1, true));
    sls.forEach((s, k) => s.addEventListener("click", () => goS(k, true)));
    dts.forEach((d, k) => d.addEventListener("click", () => goS(k, true)));
    goS(0);
    // ⑤ 다음 편 — C 필름 띠
    const reel = q(".vx-reel"), stg = reel && reel.querySelector(".vx-stg"), strip = reel && reel.querySelector(".strip"), track = reel && reel.querySelector(".track"), items = reel && reel.querySelector(".items");
    const cards = items ? [...items.querySelectorAll(".vx-card")] : [], endEl = items && items.querySelector(".end");
    let reelFrame = () => {};
    if (reel && cards.length > 1) {
      const mobileReel = matchMedia("(max-width: 767px)");
      let selectedCard = null;
      const N = cards.length, els = [...cards, endEl].filter(Boolean);
      const rule = reel.querySelector(".rule"), fill = reel.querySelector(".fill"), perfT = reel.querySelector(".perf.t"), odo = reel.querySelector(".odo"), sub = reel.querySelector(".sub"), toast = reel.querySelector(".toast");
      odo.innerHTML = [0, 1, 2].map(() => `<span class="dg"><i>${"0123456789".split("").map(n => `<b>${n}</b>`).join("")}</i></span>`).join("");
      const dgs = [...odo.querySelectorAll("i")];
      const marks = cards.map((c, i) => {
        const b = document.createElement("button");
        b.type = "button"; b.className = "mk"; b.setAttribute("aria-label", uiText("vx_goto", "{no} {title}", { no: c.dataset.no, title: c.dataset.t }));
        const em = document.createElement("em"); em.textContent = c.dataset.no; b.append(em);
        b.addEventListener("click", () => goE(i));
        rule.append(b); return b;
      });
      let idx = -1, L = [], W = [], P = [], travel = 0, cur = 0, last = -1, lastT = 0, raf = 0, pad = 20, vw = innerWidth;
      const setCount = i => {
        const s = cards[i].dataset.no;
        dgs.forEach((g, k) => { g.style.transform = `translateY(${-Number(s[k])}em)`; });
        sub.classList.add("swap");
        sub.firstElementChild.textContent = cards[i].querySelector(".k span").textContent.replace(/^\d+\s*·\s*/, "") + " · " + cards[i].querySelector(".st").textContent;
        requestAnimationFrame(() => requestAnimationFrame(() => sub.classList.remove("swap")));
        cards.forEach((c, k) => c.classList.toggle("now", k === i));
        marks.forEach((m, k) => m.classList.toggle("is-now", k === i));
      };
      const ptOf = () => parseFloat(getComputedStyle(stg).top) || 0;
      const reelTop = () => reel.getBoundingClientRect().top + scrollY;
      const layout = () => {
        vw = innerWidth;
        if (mobileReel.matches) {
          reel.style.height = "";
          track.style.transform = "";
          travel = 0;
          last = -1;
          return;
        }
        pad = 64;
        const sh = strip.clientHeight || 400;
        const Hh = Math.max(280, Math.min(sh - 44, 470));
        const CW = Math.round(Math.min(Hh * .68, vw - pad * 2 - 40));
        reel.style.setProperty("--H", Hh + "px"); reel.style.setProperty("--CW", CW + "px");
        L = els.map(e => e.offsetLeft); W = els.map(e => e.offsetWidth);
        travel = calm() ? 0 : Math.max(0, track.scrollWidth - vw);
        reel.style.height = calm() ? "" : (travel + stg.offsetHeight) + "px";
        P = cards.map((c, i) => travel ? clamp((L[i] - pad) / travel, 0, 1) : i / (N - 1));
        marks.forEach((m, i) => { m.style.left = (P[i] * 100) + "%"; });
        perfT.innerHTML = cards.map((c, i) => `<span class="maj" style="left:${L[i] - pad}px"><em>${c.dataset.no}</em></span>`).join("");
        last = -1;
      };
      const target = () => (travel ? clamp(scrollY - (reelTop() - ptOf()), 0, travel) : 0);
      const pick = x => {  // 지금 편 = 왼쪽 여백에 선 카드(재생 헤드는 그 카드 가운데 — 처음엔 001 · 눈금 · ← →와 같은 셈)
        const c = x + pad + (W[0] || 0) / 2;
        for (let i = 0; i < N; i++) if (c >= L[i] - 8 && c <= L[i] + W[i] + 8) return i;
        if (endEl && c > L[N] - 8) return N - 1;
        let b = 0, bd = 1e9;
        for (let i = 0; i < N; i++) { const d = Math.abs(L[i] + W[i] / 2 - c); if (d < bd) { bd = d; b = i; } }
        return b;
      };
      const loop = now => {
        if (dead) return;
        const dt = Math.min(64, now - (lastT || now)); lastT = now;
        const tg = target(), k = matchMedia("(hover: hover) and (pointer: fine)").matches ? 1 : 1 - Math.pow(1 - .05, dt / 16.67);  // 12/13 마우스 기기는 휠 넘김의 가속 하나만(뒤따라 끌림 없음)
        cur += (tg - cur) * k;
        if (Math.abs(tg - cur) < .05) cur = tg;
        if (cur !== last) {
          track.style.transform = `translate3d(${(-cur).toFixed(2)}px,0,0)`;
          fill.style.transform = `scaleX(${(travel ? cur / travel : 0).toFixed(4)})`;
          const i = pick(cur);
          if (i !== idx) { idx = i; setCount(i); }
          items.classList.toggle("fast", Math.abs(tg - cur) > 30);
          last = cur;
        }
        raf = cur !== tg ? requestAnimationFrame(loop) : 0;
      };
      reelFrame = () => { if (!mobileReel.matches && !calm() && !raf) { lastT = 0; raf = requestAnimationFrame(loop); } };
      const goE = i => {
        if (calm()) { strip.scrollTo({ left: Math.max(0, L[i] + W[i] / 2 - vw / 2), behavior: "auto" }); return; }
        smooth(reelTop() - ptOf() + P[i] * travel, 900);
      };
      // 호버 — 띠가 빠르게 흐르는 동안은 바꾸지 않음(깜빡임 없음)
      cards.forEach(c => {
        c.addEventListener("mouseenter", () => { if (items.classList.contains("fast")) return; c.classList.add("is-hover"); items.classList.add("has-hover"); });
        c.addEventListener("mouseleave", () => { c.classList.remove("is-hover"); items.classList.remove("has-hover"); });
      });
      // 누르면 아래 줄 알림(계획 단계) · 끌었으면 무시
      let down = null, dragged = false, tT = 0;
      items.addEventListener("click", ev => {
        const c = ev.target.closest(".vx-card");
        if (!c || dragged) return;
        if (mobileReel.matches) {
          if (selectedCard) {
            selectedCard.classList.remove("mp-sel");
            selectedCard.removeAttribute("aria-current");
          }
          c.classList.add("mp-sel");
          c.setAttribute("aria-current", "true");
          selectedCard = c;
        }
        toast.textContent = uiText("vx_toast", "{no} {title} — 아직 계획 단계입니다.", { no: c.dataset.no, title: c.dataset.t });
        toast.classList.add("on"); clearTimeout(tT); tT = setTimeout(() => { if (!dead) toast.classList.remove("on"); }, 3200);
      });
      strip.addEventListener("pointerdown", ev => { if (mobileReel.matches || ev.pointerType !== "mouse" || calm() || ev.button) return; down = { x: ev.clientX, y: scrollY }; dragged = false; });
      addEventListener("pointermove", ev => { if (!down) return; const dx = ev.clientX - down.x; if (Math.abs(dx) > 5) dragged = true; if (dragged) scrollTo(0, down.y - dx * 1.4); });
      addEventListener("pointerup", () => { down = null; setTimeout(() => { dragged = false; }, 0); });
      strip.addEventListener("wheel", ev => { if (mobileReel.matches || calm()) return; if (Math.abs(ev.deltaX) > Math.abs(ev.deltaY)) { ev.preventDefault(); scrollBy(0, ev.deltaX); } }, { passive: false });
      docOn("keydown", ev => {  // ← → 는 띠가 화면에 붙어 있을 때만 · 입력 칸 · 패널 · 다른 창이면 그쪽 몫
        if (mobileReel.matches || (ev.key !== "ArrowRight" && ev.key !== "ArrowLeft") || ev.defaultPrevented || ev.metaKey || ev.altKey || ev.ctrlKey) return;
        if ((pnl && pnl.classList.contains("open")) || /^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement || {}).tagName || "") || /(^| )(sr|mnu|pv)-on( |$)/.test(H.className)) return;
        const r = reel.getBoundingClientRect();
        if (r.top > ptOf() + 2 || r.bottom < innerHeight * .5) return;
        ev.preventDefault();
        goE(clamp(idx + (ev.key === "ArrowRight" ? 1 : -1), 0, N - 1));
      });
      if (calm()) strip.addEventListener("scroll", () => { if (mobileReel.matches) return; const i = pick(strip.scrollLeft); if (i !== idx) { idx = i; setCount(i); } }, { passive: true });
      on(mobileReel, "change", () => {
        if (mobileReel.matches && raf) { cancelAnimationFrame(raf); raf = 0; }
        if (!mobileReel.matches && selectedCard) {
          selectedCard.classList.remove("mp-sel");
          selectedCard.removeAttribute("aria-current");
          selectedCard = null;
        }
        layout();
        reelFrame();
      });
      // 12/13 동원 "유튜브 음악 로코코 방명록 소개 페이지처럼 … 한칸씩" — 필름 띠는 한 화면에 보이는 편 수만큼씩 넘김
      vx.reelStops = () => {
        if (!travel) return [];
        const k = Math.max(1, Math.floor((vw - pad * 2) / ((W[0] || 320) + 12))), out = [];
        for (let i = 0; i < N; i += k) out.push(reelTop() - ptOf() + P[i] * travel);
        out.push(reelTop() - ptOf() + travel);
        return out;
      };
      layout(); setCount(0); idx = 0;
      addEventListener("resize", () => { layout(); reelFrame(); goS(si); }, { passive: true });
      if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { if (!dead) { layout(); reelFrame(); } });
    }
    // 한 칸씩 멈출 자리 — 칸마다 장 줄(sticky) 아래 화면 가운데 · 화면보다 긴 칸은 끝자락 한 번 더 · 다음 편 띠는 reelStops
    vx.stops = () => {
      const top = chap ? chap.offsetHeight : 0, av = innerHeight - top, out = [];
      qa(".vx-cp").forEach(c => {
        if (c.querySelector(".vx-reel") && vx.reelStops) return;
        const t = c.getBoundingClientRect().top + scrollY, h = c.offsetHeight;
        out.push(t - top - Math.max(0, (av - h) / 2));
        if (h > av + 40) out.push(t - top + h - av);
      });
      return out.concat(vx.reelStops ? vx.reelStops() : []);
    };
    let pend = false;
    const frame = () => { pend = false; if (dead) return; if (chap) chapFrame(); reelFrame(); };
    const ask = () => { if (!pend) { pend = true; requestAnimationFrame(frame); } };
    addEventListener("scroll", ask, { passive: true });
    addEventListener("resize", () => { curC = -2; ask(); }, { passive: true });
    if (hd) new MutationObserver(ask).observe(hd, { attributes: true, attributeFilter: ["class"] });
    frame();
  }


  // 12/8 로코코 A '고정 폰'(동원 '로코코는 A로 하자' — 시안 기준/브랜드 시안/로코코소개시안_v2/A_고정폰)
  // 첫 화면 — 글은 흐려지며 위로 · 폰은 조금 더 빨리 올라옴(시차) · 넓은 창 고정 구간 — 진행만큼 지금 기능(먹) · 폰 화면 · 폰 밖 카드 · 01/05 · 눈금 · 기능 이름 ·
  // 폰이 1 → .955로 · 뒤 원이 커짐 · 끝 칸 회색 면이 펴짐(clip-path). 기능 제목을 누르면 그 자리로. 휴대폰은 고정 없이 카드가 화면에 들어올 때 또렷해짐
  const rca = document.querySelector("#rococo.rca");
  if (rca) {
    const calm = () => H.getAttribute("data-motion") === "reduce" || matchMedia("(prefers-reduced-motion: reduce)").matches;
    const wide = () => matchMedia("(min-width: 768px)").matches;
    const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
    const q = s => rca.querySelector(s), qa = s => [...rca.querySelectorAll(s)];
    const pin = q(".rca-pin"), feats = qa(".rca-feat"), shots = qa(".rca .shot"), pops = qa(".pop, .noti-ghost");
    const rno = q(".rno"), rnm = q(".rnm"), tickBox = q(".rca-rail .ticks"), copy = q(".rca-copy"), stage = q(".rca-stage");
    const mainPhone = q(".main-phone"), disc = q(".disc"), panel = q(".rca-panel"), N = feats.length, PER = 5;
    if (tickBox) for (let k = 0; k < N * PER; k++) { const t = document.createElement("i"); if (k % PER === 0) t.className = "major"; tickBox.append(t); }
    const ticks = tickBox ? [...tickBox.children] : [];
    let active = -1;
    const setActive = i => {
      if (i === active) return;
      active = i;
      feats.forEach((f, k) => f.classList.toggle("on", k === i));
      shots.forEach((s, k) => { s.classList.toggle("on", k === i); s.classList.toggle("past", k < i); });
      pops.forEach(p => p.classList.toggle("on", +p.dataset.i === i));
      if (rno) rno.style.transform = `translateY(${-i * 1.3}em)`;
      if (rnm) rnm.style.transform = `translateY(${-i * 1.5}em)`;
      ticks.forEach((t, k) => t.classList.toggle("grp", Math.floor(k / PER) === i));
    };
    let pend = false;
    const frame = () => {
      pend = false;
      if (dead) return;
      const vh = innerHeight, still = calm();
      const hr = q(".rca-hero").getBoundingClientRect(), s = clamp(-hr.top / vh);
      if (!still && copy) { copy.style.opacity = String(clamp(1 - s * 1.5)); copy.style.transform = `translate3d(0,${(-s * 48).toFixed(1)}px,0)`; }
      if (!still && stage) stage.style.transform = `translate3d(-50%,${(-s * vh * .16).toFixed(1)}px,0)`;
      if (wide() && pin) {
        const r = pin.getBoundingClientRect(), total = Math.max(1, pin.offsetHeight - vh), p = clamp(-r.top / total);
        setActive(Math.min(N - 1, Math.floor(p * N)));
        ticks.forEach((t, k) => t.classList.toggle("done", k / ticks.length < p - .001 || (k === 0 && r.top <= 0)));
        if (!still && mainPhone) { mainPhone.style.transform = `scale(${(1 - .045 * p).toFixed(4)})`; disc.style.transform = `scale(${(.92 + .12 * p).toFixed(4)})`; }
      } else if (active !== 0) setActive(0);
      if (!still && panel) {
        const er = panel.getBoundingClientRect(), e2 = clamp((vh - er.top) / (vh * .8)), side = wide() ? 64 : 16, rad = wide() ? 40 : 30;
        panel.style.clipPath = `inset(0 ${(side * (1 - e2)).toFixed(1)}px round ${(rad * (1 - e2)).toFixed(1)}px)`;
      } else if (panel) panel.style.clipPath = "";
    };
    const ask = () => { if (!pend) { pend = true; requestAnimationFrame(frame); } };
    addEventListener("scroll", ask, { passive: true });
    addEventListener("resize", () => { active = -1; ask(); }, { passive: true });
    // 12/13 한 칸씩 멈출 자리 — 고정 폰 구간은 기능마다 · 믿음 칸은 가운데 · 끝 칸
    rca.stops = () => {
      const at = el => el.getBoundingClientRect().top + scrollY, out = [];
      if (wide() && pin) { const t = at(pin), seg = (pin.offsetHeight - innerHeight) / N; for (let k = 0; k < N; k++) out.push(t + (k ? (k + .35) * seg : 0)); }
      else if (pin) out.push(at(pin));
      qa(".rca-trust, .rca-end").forEach(el => out.push(at(el) - Math.max(0, (innerHeight - el.offsetHeight) / 2)));
      return out;
    };
    // 기능 제목 → 그 기능 자리(넓은 창)
    feats.forEach((f, k) => f.querySelector("button.rca-fh").addEventListener("click", () => {
      if (!wide() || !pin) return;
      const top = pin.getBoundingClientRect().top + scrollY, seg = (pin.offsetHeight - innerHeight) / N;
      scrollTo({ top: top + (k + .35) * seg, behavior: calm() ? "auto" : "smooth" });
    }));
    const tt = q(".rca-top");
    if (tt) tt.addEventListener("click", ev => { ev.preventDefault(); scrollTo({ top: 0, behavior: calm() ? "auto" : "smooth" }); });
    // 나타남 — 첫 화면은 글꼴이 오면 · 나머지는 화면에 들어올 때
    const heroIn = () => { if (!dead) qa(".rca-hero .rv, .rca .hero-phone").forEach(el => el.classList.add("in")); };
    if (calm()) heroIn(); else Promise.race([document.fonts ? document.fonts.ready : Promise.resolve(), new Promise(r => setTimeout(r, 800))]).then(() => setTimeout(heroIn, 120));
    const later = qa(".rv, .rca-feat, .rca-tr").filter(el => !el.closest(".rca-hero"));
    if (calm() || !("IntersectionObserver" in window)) later.forEach(el => el.classList.add("in"));
    else { const io = new IntersectionObserver(es => es.forEach(en => { if (en.isIntersecting) { en.target.classList.add("in"); io.unobserve(en.target); } }), { threshold: .15, rootMargin: "0px 0px -6% 0px" }); later.forEach(el => io.observe(el)); }
    frame();
  }


  // 12/8 푸터 F '먹 바탕 빈 화면'(동원 "일단 F로 해봐봐") — 이름이 화면에 다 들어오면 자간이 모이며 한 번 나타남 · '설정 ∧'는 바닥 줄 위로 펼침(닫히면 inert) · 이름을 누르면 맨 위로
  const ffc = document.querySelector(".foot .colo.ff");
  if (ffc) {
    const nm = ffc.querySelector(".ff-nm"), st = ffc.querySelector(".ff-st"), fold = ffc.querySelector(".ff-fold"), lsw = ffc.querySelector(".lsw");
    const calmF = () => H.getAttribute("data-motion") === "reduce" || matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (calmF() || !("IntersectionObserver" in window)) ffc.classList.add("seen");
    else { const io = new IntersectionObserver(es => { if (es.some(en => en.isIntersecting)) { ffc.classList.add("seen"); io.disconnect(); } }, { threshold: .9 }); io.observe(nm); }
    const setSt = o => { st.setAttribute("aria-expanded", String(o)); fold.classList.toggle("open", o); fold.inert = !o; };
    if (st && fold) {
      setSt(false);
      st.addEventListener("click", () => { const o = st.getAttribute("aria-expanded") !== "true"; setSt(o); if (o && lsw) lsw.open = false; });
      if (lsw) lsw.addEventListener("toggle", () => { if (lsw.open) setSt(false); });
      // 12/18 동원 "설정도 마우스 대면 저 번역하는 것처럼 바로 나오게" — 언어(KOR)와 같은 방식: 마우스를 올리면 바로 펼침 · 단추와 펼친 칸을 한 구역으로 보고 벗어나면 0.25초 뒤 접음 ·
      // 올려서 열린 채 단추나 칸 안을 누르면 '고정'(누른 채 쓰는 중이라 마우스가 나가도 안 접음 — 다시 단추를 누르면 접음) · 키보드 · 손가락은 그대로 누름으로
      {
        let tm = 0, hov = false;
        const mouse = ev => ev.pointerType === "mouse" && matchMedia("(hover: hover)").matches;
        const zoneIn = ev => { if (!mouse(ev)) return; clearTimeout(tm); if (st.getAttribute("aria-expanded") !== "true") { setSt(true); hov = true; if (lsw) lsw.open = false; } };
        const zoneOut = ev => { if (!mouse(ev) || !hov) return; clearTimeout(tm); tm = setTimeout(() => { if (hov) { hov = false; setSt(false); } }, 250); };
        [st, fold].forEach(el => { el.addEventListener("pointerenter", zoneIn); el.addEventListener("pointerleave", zoneOut); });
        st.addEventListener("click", ev => { const was = hov && st.getAttribute("aria-expanded") === "true"; hov = false; clearTimeout(tm); if (was) ev.stopImmediatePropagation(); }, true);  // 올려서 열린 채 누르면 닫지 않고 고정
        fold.addEventListener("click", () => { hov = false; clearTimeout(tm); });
      }
      docOn("keydown", ev => { if (ev.key === "Escape" && st.getAttribute("aria-expanded") === "true" && ffc.contains(document.activeElement)) { setSt(false); st.focus(); } });
    }
    if (nm) nm.addEventListener("click", ev => { ev.preventDefault(); scrollTo({ top: 0, behavior: calmF() ? "auto" : "smooth" }); });
    // 화면 가장자리 흰 안개(.fog)는 먹 푸터 위에선 걷음 — 위 안개는 푸터가 화면 위까지 오면 · 아래 안개는 푸터가 보이면
    let fp = false;
    const fogs = () => { fp = false; if (dead) return; const r = ffc.getBoundingClientRect(); H.classList.toggle("ff-top", r.top < 120); H.classList.toggle("ff-vis", r.top < innerHeight); };
    addEventListener("scroll", () => { if (!fp) { fp = true; requestAnimationFrame(fogs); } }, { passive: true });
    fogs();
  }


  // 12/8 인스타그램 J 색 순서 띠(동원 "J 색 순서 띠 너무 좋다 이거로 하자") — 마우스가 가로지르면 그 자리 띠가 사진 한 장 너비로 넓어짐(나머지는 고르게 좁아짐 ·
  // 고르는 자리는 처음 고른 너비 기준이라 열린 띠가 늘 마우스 밑) · 아래 캡션 크로스페이드(날짜 · 캡션만) · 휴대폰은 첫 탭 펼침 · 둘째 탭 열기(옆으로 쓸면 훑어 봄) ·
  // 키보드 초점도 펼침 · 여는 것은 지금 게시물 창(.pop — 누른 띠 자리에서 커지며 누른 장부터)
  // 첫 화면 '사진' 칸을 눌렀다는 표시 — 사진 페이지가 한 번 읽고 지움(맨 위 메뉴로 들어오면 없음)
  docOn("click", ev => {
    const im = ev.target.closest && ev.target.closest("a.gp-photo") && ev.target.closest("a.gp-photo").querySelector("img");
    if (!im) return;
    try { sessionStorage.setItem("xs-peek", `${Date.now()}|${(im.getAttribute("src") || "").split("/").pop().split(".")[0]}`); } catch (x) { /* 저장소가 막힌 창 */ }
  }, true);
  const xbar = document.querySelector("#photo .xs-bar");
  const stage = document.querySelector("#photo .mp-stage");
  if (xbar && stage) {
    const strips = [...xbar.querySelectorAll(".xs-st")], capEl = document.querySelector("#photo .xs-cap"), cs = capEl ? [...capEl.children] : [];
    const idle = cs[0] ? cs[0].textContent : "";
    const mobile = matchMedia("(max-width:767px)"), mobileReduce = matchMedia("(prefers-reduced-motion: reduce)");
    const stageSource = stage.querySelector("source"), stageImage = stage.querySelector("img");
    const stageName = stage.querySelector("#mp-name"), mpNumber = document.querySelector("#photo .mp-n span");
    const mpPrev = document.querySelector("#photo .mp-prev"), mpNext = document.querySelector("#photo .mp-next");
    const scrub = document.querySelector("#photo .mp-scrub"), mark = scrub.querySelector("b");
    let mobileIndex = Math.max(0, strips.findIndex(s => s.classList.contains("mp-cur"))), warm = 0;
    const clampIndex = k => Math.max(0, Math.min(strips.length - 1, k));
    const showStage = () => {
      const src = new URL(stageSource.srcset, document.baseURI).href;
      if (stageImage.naturalWidth && stageImage.currentSrc === src) stageImage.classList.add("is-loaded");
    };
    stageImage.addEventListener("load", showStage);
    showStage();
    // 12/16 통합 모바일 시안 — 서둘러 띠를 끌 때는 지금 보는 사진만 교체하고, 멈춘 뒤 양옆을 받아 둠.
    const warmed = new Set();
    const warmNeighbors = () => {
      clearTimeout(warm);
      warm = setTimeout(() => {
        if (!mobile.matches || !xbar.isConnected) return;
        [strips[mobileIndex - 1], strips[mobileIndex + 1]].forEach(s => {
          if (!s || warmed.has(s.dataset.mpSrc)) return;
          const img = new Image();
          img.fetchPriority = "low";
          img.src = s.dataset.mpSrc;
          warmed.add(s.dataset.mpSrc);
        });
      }, 150);
    };
    OFF.push(() => clearTimeout(warm));
    const selectMobile = (index, center = true) => {
      const k = clampIndex(index), s = strips[k], old = strips[mobileIndex];
      if (s !== old) {
        old.classList.remove("mp-cur");
        old.removeAttribute("aria-current");
        mobileIndex = k;
        stage.style.setProperty("--mp-c", s.style.getPropertyValue("--c"));
        stage.dataset.i = s.dataset.i;
        stage.dataset.k = s.dataset.k;
        stageName.textContent = s.dataset.mpName;
        if (s.lang) stageName.lang = s.lang; else stageName.removeAttribute("lang");
        stageImage.classList.add("mp-switching");
        stageImage.classList.remove("is-loaded");
        stageSource.srcset = s.dataset.mpSrc;
        mpNumber.textContent = String(k + 1);
        mpPrev.disabled = k === 0;
        mpNext.disabled = k === strips.length - 1;
        scrub.setAttribute("aria-valuenow", String(k + 1));
        mark.style.left = (k + .5) / strips.length * 100 + "%";
      }
      s.classList.add("mp-cur");
      s.setAttribute("aria-current", "true");
      if (center) {
        const a = xbar.getBoundingClientRect(), b = s.getBoundingClientRect();
        const calm = mobileReduce.matches || H.dataset.motion === "reduce";
        xbar.scrollBy({ left: b.left + b.width / 2 - (a.left + a.width / 2), behavior: calm ? "auto" : "smooth" });
      }
      warmNeighbors();
    };
    mpPrev.addEventListener("click", () => selectMobile(mobileIndex - 1));
    mpNext.addEventListener("click", () => selectMobile(mobileIndex + 1));
    const pickScrub = e => {
      const r = scrub.getBoundingClientRect();
      selectMobile(Math.floor((e.clientX - r.left) / r.width * strips.length));
    };
    scrub.addEventListener("pointerdown", e => {
      if (!e.isPrimary || e.button !== 0) return;
      scrub.setPointerCapture(e.pointerId);
      pickScrub(e);
    });
    scrub.addEventListener("pointermove", e => { if (scrub.hasPointerCapture(e.pointerId)) pickScrub(e); });
    scrub.addEventListener("keydown", e => {
      const move = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, Home: -strips.length, End: strips.length }[e.key];
      if (typeof move !== "number") return;
      e.preventDefault();
      selectMobile(mobileIndex + move);
    });
    let on = -1, cur = 0, capKey = "idle", ptype = "mouse", pass = false, down = null;
    const setCap = (s, key) => {
      if (!cs.length || key === capKey) return;
      capKey = key;
      const a = cs[cur], b = cs[1 - cur];
      b.textContent = "";
      if (s) {
        const [d, t] = (s.dataset.xc || "").split("\t"), bb = document.createElement("b"), tt = document.createElement("span");
        bb.textContent = d || ""; tt.textContent = t || ""; tt.style.position = "static";
        if (s.dataset.xl) tt.lang = s.dataset.xl;
        b.append(bb, tt);
      } else b.textContent = idle;
      b.classList.remove("out"); a.classList.add("out"); cur = 1 - cur;
    };
    // 12/8 동원 "들어오면 왼쪽에서부터 조금씩 사진들이 보이거든? 이거 왼쪽에서부터 오른쪽 끝까지 해줘" — 전엔 쪽 열림(위 10개 차례로 또렷)에 앞 띠 몇 장만 우연히 끼어 왼쪽만 비쳤음
    // → 띠 전용 쪽 열림: 막대가 처음 보일 때 띠 사진이 왼쪽 끝부터 오른쪽 끝까지 물결처럼 비쳤다 사라짐(띠마다 0.7초 · 0.02초 차례 — 끝까지 약 2초) ·
    // 움직임 줄이기 · 문 장면이면 안 함 · 그 사이 마우스로 펼친 띠는 물결에서 빼서 바로 펼친 모습
    // 12/13 밤 동원 "마우스 오버 하지 않으면 한 5초 뒤에 똑같이" — 쉬는 동안 되풀이. 띠를 펼쳤거나(마우스 · 손가락 · 초점) 사진 창이 열렸거나
    // 막대가 화면 밖 · 탭이 가려졌으면 건너뛰고, 띠를 건드리면 5초를 다시 셈
    const sweep = [], REST = 5000, step = Math.min(20, 1440 / Math.max(1, strips.length - 1)), WAVE = 760 + step * (strips.length - 1);
    const reducedWave = () => mobileReduce.matches || H.dataset.motion === "reduce";
    const canWave = () => !mobile.matches && !reducedWave() && !H.classList.contains("intro");
    const waveImages = strips.map(s => s.querySelector(".xs-wave"));
    const detailImages = strips.map(s => s.querySelector(".xs-detail"));
    detailImages.forEach(im => im?.addEventListener("load", () => im.classList.add("is-loaded"), { once: true }));
    let again = 0;
    const play = () => waveImages.forEach((im, j) => {
      if (!im || j === on) return;
      sweep[j] = im.animate([{ opacity: 0 }, { opacity: 1, offset: .45 }, { opacity: 0 }], { duration: 700, delay: 60 + j * step, easing: "cubic-bezier(.2,0,0,1)", fill: "backwards" });  // 12/13 100장 — 끝까지 2초 안팎은 그대로
    });
    const later = ms => {
      clearTimeout(again);
      again = 0;
      if (dead || !canWave()) return;
      again = setTimeout(() => {
        again = 0;
        if (!xbar.isConnected || !canWave()) return;
        const r = xbar.getBoundingClientRect(), seen = Math.min(r.bottom, innerHeight) - Math.max(r.top, 0) >= r.height * .3;
        const busy = on >= 0 || document.hidden || H.classList.contains("pv-on") || !!xbar.querySelector(":focus-visible") || (matchMedia("(hover: hover)").matches && xbar.matches(":hover"));  // 초점은 키보드로 잡은 것만 — 사진 창을 닫고 돌아온 초점까지 세면 다시 안 흐름
        const go = seen && !busy;
        if (go && peek >= 0) {  // 첫 화면 '사진' 칸의 사진 — 딱 한 번 3초 펼쳤다 덮음
          const k = peek;
          peek = -1;
          peeking = true;
          grow(k);
          cover = setTimeout(() => { peeking = false; if (on === k) grow(-1); later(REST); }, 3000);  // 덮는 타이머는 따로 — 스침 · 세로 스크롤이 5초를 다시 세도 안 지워짐
          return;
        }
        if (go) play();
        later(go ? WAVE + REST : REST);
      }, ms);
    };
    // 12/13 밤 동원 "소개 페이지를 누른 사람들은 … 반짝이가 지나간 뒤에 이게 한 번 3초 나왔다가 다시 덮이게" — 첫 화면 '사진' 칸으로 들어온 때만,
    // 첫 물결 뒤에 그 칸에 실린 사진의 띠를 3초 펼쳤다 덮음. 이어서 "다른 게 열려도 5초동안 마우스 오버 안 하면 저 천장이 열리게 … 딱 한 번만" —
    // 누른 자리 때문에 다른 사진이 먼저 열려도 버리지 않고 기다렸다가, 띠에서 손을 뗀 지 5초 뒤에 한 번 펼침(보는 동안에는 끼어들지 않음)
    let waves = false, peek = -1, peeking = false, cover = 0;
    const hand = () => { clearTimeout(cover); peeking = false; };  // 일부러 띠를 펼친 때만 손에 맡김(마우스가 띠 위에서 움직임 · 손가락 탭 · 옆으로 쓸기 · 키보드 초점)
    try {
      const [at, stem] = (sessionStorage.getItem("xs-peek") || "").split("|");
      sessionStorage.removeItem("xs-peek");
      if (stem && Date.now() - at < 15000) peek = strips.findIndex(s => s.dataset.mpSrc.split("/").pop().split(".")[0] === stem);
    } catch (x) { /* 저장소가 막힌 창 */ }
    const waveObserver = IntersectionObserver && new IntersectionObserver(es => {
      if (!canWave() || !es.some(e => e.isIntersecting && e.intersectionRatio >= .3)) return;
      waveObserver.disconnect();
      waves = true;
      play();
      later(peek >= 0 ? WAVE : WAVE + REST);  // 칸의 사진이 있으면 물결이 지나가는 대로
    }, { threshold: .3 });
    if (waveObserver) {
      ["pointermove", "pointerdown", "pointerleave", "focusout"].forEach(k => xbar.addEventListener(k, ev => {
        if (mobile.matches) return;
        if (ev.pointerType && ev.pointerType !== "touch") hand();
        if (waves) later(REST);
      }, { passive: true }));
    }
    const grow = (k, force) => {
      if (k === on && !force) return;
      on = k;
      if (k >= 0 && sweep[k]) { sweep[k].cancel(); sweep[k] = null; }
      const detail = detailImages[k];
      if (detail && !detail.hasAttribute("src")) detail.src = strips[k].dataset.mpSrc;
      const W = xbar.clientWidth, Hh = xbar.clientHeight, n = strips.length;
      const want = Math.min(Hh * .75, W * .62);
      const nb = 1, rest = n - 1 - (k > 0) - (k < n - 1);
      const G = k < 0 ? 1 : want * (rest + nb * ((k > 0) + (k < n - 1))) / Math.max(1, W - want);
      strips.forEach((s, j) => {
        s.style.flexGrow = k < 0 ? "" : String(j === k ? G : 1);
        s.classList.toggle("on", j === k);
      });
      setCap(k < 0 ? null : strips[k], k < 0 ? "idle" : k);
    };
    const stopWave = () => {
      clearTimeout(again);
      again = 0;
      waveObserver?.disconnect();
      sweep.forEach(a => a?.cancel());
      sweep.length = 0;
    };
    const syncWave = () => {
      if (!waveObserver) return;
      if (!canWave()) {
        stopWave();
        if (reducedWave() && !mobile.matches) {
          peek = -1;
          if (peeking) { hand(); grow(-1); }
        }
        return;
      }
      if (waves) { if (!again) later(REST); }
      else waveObserver.observe(xbar);
    };
    new MutationObserver(syncWave).observe(H, { attributes: true, attributeFilter: ["data-motion"] });
    mobileReduce.addEventListener("change", syncWave, o_());
    OFF.push(() => { hand(); stopWave(); });
    if (mobile.matches) {
      selectMobile(peek < 0 ? mobileIndex : peek, peek >= 0);
      peek = -1;
    }
    mobile.addEventListener("change", () => {
      if (mobile.matches) {
        const selected = on;
        hand();
        grow(-1);
        selectMobile(selected < 0 ? mobileIndex : selected);
        showStage();
      } else {
        clearTimeout(warm);
        strips[mobileIndex].removeAttribute("aria-current");
      }
      syncWave();
    }, o_());
    syncWave();
    const pick = x => { const r = xbar.getBoundingClientRect(); return Math.max(0, Math.min(strips.length - 1, Math.floor((x - r.left) / r.width * strips.length))); };
    // 12/14 동원 "마우스 갖다대었을때 키보드로 오른쪽 왼쪽 누르면 사진 이동되면서 열리게" — 띠를 펼친 채 ← → 옆 사진 · Enter나 그 사진 클릭으로 크게
    let byKey = false, mx = 0;  // byKey: 키보드로 옮긴 뒤(마우스가 6px 넘게 움직이면 다시 마우스 자리) · mx: 마우스 가로 자리
    docOn("keydown", ev => {
      if (mobile.matches || on < 0 || H.classList.contains("pv-on") || ev.altKey || ev.ctrlKey || ev.metaKey || ev.shiftKey) return;
      const el = ev.target instanceof Element ? ev.target : null;
      if (el && el.closest("input, textarea, select, [contenteditable=true], .srch")) return;
      const d = ev.key === "ArrowRight" ? 1 : ev.key === "ArrowLeft" ? -1 : 0;
      if (d) {
        ev.preventDefault();
        hand();
        byKey = true;
        grow(Math.max(0, Math.min(strips.length - 1, on + d)));
        if (xbar.contains(document.activeElement)) strips[on].focus({ preventScroll: true });  // 초점이 띠에 있으면 함께 — Enter가 펼친 사진을 열게
      } else if (ev.key === "Enter" && byKey && !(el && el.closest("a, button, summary"))) { ev.preventDefault(); strips[on].click(); }
    });
    xbar.addEventListener("pointermove", ev => {
      if (mobile.matches) return;
      if (ev.pointerType !== "touch") {
        if (byKey && Math.abs(ev.clientX - mx) < 6) return;  // 키를 누르는 사이의 작은 떨림은 그대로 둠
        byKey = false; mx = ev.clientX;
        grow(pick(ev.clientX)); return;
      }
      const dx = down ? Math.abs(ev.clientX - down.x) : 0;
      if (down && (down.moved || (dx > 8 && dx > Math.abs(ev.clientY - down.y)))) { down.moved = true; hand(); grow(pick(ev.clientX)); }  // 손가락으로 옆으로 쓸면 훑어 봄(세로 스크롤은 아님)
    });
    xbar.addEventListener("pointerdown", ev => { if (!mobile.matches) { ptype = ev.pointerType; down = ev.pointerType === "touch" ? { x: ev.clientX, y: ev.clientY, moved: false } : null; } });
    xbar.addEventListener("pointerup", () => { setTimeout(() => { down = null; }, 0); });
    xbar.addEventListener("pointerleave", ev => { if (!mobile.matches && ev.pointerType !== "touch" && !H.classList.contains("pv-on")) grow(-1); });
    xbar.addEventListener("click", ev => {  // 게시물 창(.pop 단추마다 붙은 열기)보다 먼저 받음(잡는 차례)
      if (pass) return;
      const t = ev.target.closest(".xs-st");
      if (!t) return;
      let k = strips.indexOf(t);
      if (mobile.matches) {
        if (ev.detail && k !== mobileIndex) {
          ev.stopPropagation();
          ev.preventDefault();
        }
        selectMobile(k);
        return;
      }
      hand();
      if (ev.detail === 0) { grow(k); return; }  // 키보드 Enter · Space — 그 띠를 그대로 엶
      if (ptype === "touch") {
        if ((down && down.moved) || k !== on) { ev.stopPropagation(); ev.preventDefault(); if (!(down && down.moved)) grow(k); return; }  // 첫 탭은 펼치기 · 쓸고 뗀 것은 열지 않음
        return;
      }
      if (byKey && k === on) return;  // 키보드로 옮겨 펼친 사진을 누르면 그 사진(마우스 자리로 다시 고르지 않음)
      k = pick(ev.clientX);
      grow(k);
      if (strips[k] !== t) { ev.stopPropagation(); ev.preventDefault(); pass = true; strips[k].click(); pass = false; }  // 마우스 밑(고른 자리)의 띠를 엶
    }, true);
    // 초점 펼침은 키보드 초점만 — 손가락 탭의 초점이 click보다 먼저 펼쳐 첫 탭에 바로 사진 창이 열렸음(12/14)
    xbar.addEventListener("focusin", ev => {
      const t = ev.target.closest(".xs-st");
      if (!t || !t.matches(":focus-visible")) return;
      if (mobile.matches) selectMobile(strips.indexOf(t), false); else { hand(); grow(strips.indexOf(t)); }
    });
    xbar.addEventListener("focusout", ev => { if (!mobile.matches && !xbar.contains(ev.relatedTarget) && !H.classList.contains("pv-on")) grow(-1); });
    // 게시물 창을 닫았을 때 마우스가 이미 막대 밖이면(창이 막대를 덮는 동안 나가서 pointerleave가 안 옴) — 다음 움직임에 원래대로
    docOn("pointermove", ev => { if (!mobile.matches && on >= 0 && !peeking && ev.pointerType === "mouse" && !xbar.contains(ev.target) &&!H.classList.contains("pv-on") && !xbar.querySelector(":focus-visible")) grow(-1); }, { passive: true });
    addEventListener("resize", () => { if (!mobile.matches && on >= 0) grow(on, true); }, { passive: true });
  }
  // 12/8 인스타그램 메뉴 B '넓은 색 띠 하나'(동원 "B 넓은 띠 하나") — 메뉴 띠(build.py mm_xs)도 마우스가 지나가면 그 자리 띠가 펼침(페이지 띠와 같은 셈 — 고르는 자리는
  // 고른 너비 기준이라 열린 띠가 늘 마우스 밑) · 사진은 처음 펼칠 때 받음(넣고 한 번 잰 뒤 펼쳐야 투명 0에서 스며듦) · 떠나도 마지막 띠를 둠 · 휴대폰 메뉴 복제본도 같은 셈
  docOn("pointermove", ev => {
    if (ev.pointerType === "touch") return;
    const b = ev.target instanceof Element ? ev.target.closest(".mm-xs") : null;
    if (!b) return;
    const s = [...b.children], r = b.getBoundingClientRect(), t = s[Math.max(0, Math.min(s.length - 1, Math.floor((ev.clientX - r.left) / r.width * s.length)))];
    if (!t || t.classList.contains("o")) return;
    if (!t.firstChild && t.dataset.im) { const im = new Image(); im.alt = ""; im.decoding = "async"; im.src = t.dataset.im; t.append(im); void im.offsetWidth; }
    s.forEach(x => x.classList.toggle("o", x === t));
  }, { passive: true });


  // 누름 반응 하나로(10/28 ⑧ A) — 아이폰 Safari는 터치를 듣는 곳이 있어야 :active를 그림. 문서에 하나 두면 모든 링크 · 단추가 닿는 동안 옅어짐(style.css hover:none)
  docOn("touchstart", () => {}, { passive: true });

  const form = document.querySelector("form.ask");
  // 아이폰 Safari는 터치 이벤트가 붙은 요소에만 누름(:active) 모양을 보여 줌[MDN 호환성 자료] — '보내기'를 누르는 동안 먹으로(10/24 ⑨ A)
  const send = form && form.querySelector(".send");
  if (send) send.addEventListener("touchstart", () => {}, { passive: true });
  if (form) form.addEventListener("submit", async ev => {
    ev.preventDefault();
    const msg = form.querySelector(".msg");
    if (!form.dataset.endpoint) {
      msg.textContent = uiText("form_off", "아직 연결 전입니다. 인스타그램으로 연락해 주세요.");
      return;
    }
    msg.textContent = uiText("sending", "보내는 중…");
    try {
      const r = await fetch(form.dataset.endpoint, { method: "POST", body: new FormData(form), headers: { Accept: "application/json" } });
      msg.textContent = r.ok ? "" : uiText("failed", "보내지 못했습니다. 잠시 뒤 다시 해 주세요.");
      if (r.ok) { form.reset(); done(form, false, uiText("ask_ok", "메시지를 보냈습니다."), uiText("ask_ok_sub", "답장 드리겠습니다.")); }
    } catch {
      msg.textContent = uiText("failed", "보내지 못했습니다. 잠시 뒤 다시 해 주세요.");
    }
  });

  // 꼬리표 지우기(10/27 관리 화면 세션 부탁 → 동원 '넣어') — 방문 셈(GoatCounter)이 이 방문을 센 뒤 주소창에서 utm_*만 뺌(다른 값 · # · 기록 상태는 그대로).
  // 꼬리표 링크(예: 인스타 스토리)를 받은 사람이 주소창 주소를 그대로 다시 퍼뜨려도 그 방문이 같은 꼬리표로 쌓이지 않게(기준/관리 화면 꼬리표 링크 칸 정의_v1.md 4절).
  // count.js는 실행되자마자(쪽이 보이면) 셈 주소를 만들어 보내고, 숨은 탭이면 보이게 될 때 셈 — 셀 때의 location.search를 읽으므로 반드시 그 뒤에[출처 gc.zgo.at/count.js].
  // '실행되자마자'는 count.js 줄이 쪽 맨 끝(body 안, async — build.py gc_tag)이라 실행될 때 body가 있어서임. 줄 자리를 옮기면 이 차례를 다시 시험(scratch utm_check.py)
  // count.js를 못 받으면(막힘) 셀 일이 없으니 바로 뺌
  // 11/1(관리 화면 세션이 찾음 — GA4로 바뀌며 아래가 GoatCounter 줄이 있을 때만 돌아 꺼져 있었음): GA4 판(동의 창 #cz가 있는 쪽)은 consent.js가 한 곳에서 뺌
  // (셈 뒤 — config의 page_location에 처음 주소 · 거부면 바로 · 고르기 전엔 그대로). 여기는 동의 창이 없는 빌드만 — GoatCounter면 셈 뒤, 방문 셈이 아무것도 없으면 바로
  const gcs = document.querySelector("script[data-goatcounter]");
  if (!document.getElementById("cz") && /[?&]utm_/i.test(location.search)) {
    let untagged = false;
    const unTag = () => {
      if (untagged) return;
      untagged = true;
      const q = new URLSearchParams(location.search);
      [...q.keys()].filter(k => /^utm_/i.test(k)).forEach(k => q.delete(k));
      const s = q.toString();
      history.replaceState(history.state, "", location.pathname + (s ? "?" + s : "") + location.hash);
    };
    const after = () => {
      if (!("visibilityState" in document) || document.visibilityState === "visible") { unTag(); return; }  // count.js와 같은 조건
      // count.js가 먼저 단 visibilitychange가 먼저 돌아 셈이 나간 뒤에 뺌(같은 사건은 단 차례대로 돎)
      const v = () => { if (document.visibilityState === "visible") { document.removeEventListener("visibilitychange", v); setTimeout(unTag, 0); } };
      docOn("visibilitychange", v);
    };
    if (!gcs) unTag();  // 방문 셈이 없는 빌드 — 셀 일이 없으니 바로
    else if (window.goatcounter && typeof window.goatcounter.count === "function") after();
    else {
      gcs.addEventListener("load", after, { once: true });
      gcs.addEventListener("error", unTag, { once: true });
      // count.js가 이 스크립트보다 먼저 막혔으면(광고 차단 등) 위 사건은 이미 지나감 — 쪽을 다 받은 뒤(async 스크립트까지) 한 번 더 봄
      addEventListener("load", () => { if (!(window.goatcounter && typeof window.goatcounter.count === "function")) unTag(); }, { once: true });
    }
  }

  // 쪽 안에서 옮긴 뒤 주소창의 #은 지움 — 그 주소를 나누면 받은 사람이 문 · 첫 화면 없이 그 칸에서 시작했음(10/28 동원 'A 주소창의 # 지우기').
  // 깊은 링크로 들어온 첫 주소(#t23 등)는 그대로 · 뒤로 가기는 전처럼 앞 칸 차례로(기록 칸은 남고 주소만 바뀜)
  addEventListener("hashchange", () => { if (location.hash) history.replaceState(history.state, "", location.pathname + location.search); });
  // 접힌 묶음(영어판 차례의 부 · 지난 소식) 안의 줄로 가는 쪽 안 링크는 먼저 펼침 — 첫 화면 '이달의 한 줄'(#tN) 등(10/29 영어판 차례 접기)
  docOn("click", ev => {
    const a = ev.target.closest && ev.target.closest('a[href^="#"]'), id = a && a.getAttribute("href").slice(1);
    const el = id && document.getElementById(decodeURIComponent(id)), fold = el && el.closest("details");
    if (fold && !fold.open) fold.open = true;
  });
  // 깊은 링크(#t23 · #l9 · #n1 …)로 열면 그 줄에 찾기와 같은 옅은 바탕 1.6초(10/28 사용 편의 점검 ⑤ — 어느 줄로 왔는지 표시가 없었음)
  if (location.hash) {
    const hit = document.getElementById(decodeURIComponent(location.hash.slice(1)));
    const fold = hit && hit.closest("details");
    if (fold && !fold.open) { fold.open = true; hit.scrollIntoView({ block: "center" }); }  // 접힌 부 안의 줄이면 펼친 뒤 그 줄로
    if (hit && !hit.matches("section, article")) flashHit(hit);
  }

  // 뒤로 가기로 창 닫기(10/28 사용 편의 점검 ① — 찾기 · 「탁본」 한 장 · 게시물 사진 창을 연 채 뒤로 가면 사이트를 떠났음).
  // 창이 열리면 기록 한 칸을 쌓고, 뒤로 가기면 그 창의 닫기를 누름 · 닫기 · Esc · 찾기 결과로 닫히면 쌓은 칸을 걷음(옮긴 자리는 되돌리지 않게)
  // 12/14 유튜브 재생 패널도 같은 길 — 패널은 닫는 0.8초 동안 hidden이 아니라서 .open(class)으로 열림을 봄
  [[".srch", ".srch .x"], [".sheet", ".sheet .close"], [".pv", ".pvx"], [".vx-pnl", ".vx-pnl .x", "class"]].forEach(([w, x, by = "hidden"]) => {
    const el = document.querySelector(w), btn = document.querySelector(x);
    if (!el || !btn) return;
    const isOpen = () => (by === "class" ? el.classList.contains("open") : !el.hidden);
    let mine = false, popping = false;
    new MutationObserver(() => {
      if (isOpen() && (!mine || popping)) { mine = true; popping = false; history.scrollRestoration = "manual"; history.pushState({ layer: w }, ""); }  // popping — 뒤로 가기로 닫는 중에 다시 연 창은 기록 칸을 새로 쌓음
      else if (!isOpen() && mine) { mine = false; if (!popping && !leaving && history.state && history.state.layer === w) history.back(); popping = false; }
    }).observe(el, { attributes: true, attributeFilter: [by] });
    addEventListener("popstate", () => {
      setTimeout(() => { history.scrollRestoration = "auto"; }, 0);  // 되살리기는 이번 뒤로 가기가 끝난 뒤에 켬 — 바로 켜면 예전에 적어 둔 위치로 쪽이 옮겨졌음(찾기 2400 → 0)
      if (mine && isOpen()) { popping = true; btn.click(); }
    });
  });
  // ── 마우스 반응 열(11/1 동원 버튼 '권하는 묶음으로 (권장)' — 패스트캠퍼스 강의 쪽에서 고른 열, 시안 `기준/브랜드 시안/고른열시안_v1.mp4`)
  // 마우스로만 하는 것은 마우스 기기(hover:hover · pointer:fine)에서만 · 움직이는 것은 '동작 줄이기'면 빼고 · 라이브러리 없이
  const fine = matchMedia("(hover: hover) and (pointer: fine)").matches;

  // ② 시집 첫 화면 책 장면(← '스크롤에 따라 장면이 바뀌는 히어로' · Aube) — 넓은 화면 · 움직임 허용이면 #home에 .scene(style.css). 첫 화면을 지나 내려가는 동안
  //   책 칸이 붙어 있고 책이 가운데로 옮겨 가며(--sx · 처음 20%) 한 바퀴(--ry 26° → 386°) · 라벨이 차례로 곁에(박물관 라벨 .lab에서 작품 · 지은이를 뺀 사양 · (이달의 한 줄) · 재료 · 소장처 —
  //   글만 옮기고 링크 '팔레트 보기 ↓' 같은 말은 뺌 · 링크는 화면 밖에 남긴 .lab이 그대로 맡음)
  const sBk = home && home.querySelector(".bk"), sB = sBk && sBk.querySelector(".b"), sLab = home && home.querySelector(".lab");
  if (sB && sLab && motion && matchMedia("(min-width: 1024px)").matches) {
    home.classList.add("scene");
    const sR = sBk.closest(".r"), side = ["L", "R", "L", "R"], at = [.12, .3, .48, .66];
    const cos = [...sLab.querySelectorAll("dl > div")].slice(2, 6).map((d, i) => {
      const c = document.createElement("div"), dd = d.querySelector("dd").cloneNode(true);
      dd.querySelectorAll("a").forEach(a => a.remove());
      c.className = "bco " + side[i];
      c.setAttribute("aria-hidden", "true");
      const b = document.createElement("b");  // 글자로만 넣음(11/16 보안 점검 — 쪽 글자를 꺼내 HTML로 다시 넣던 곳 · innerHTML 대신 textContent)
      b.textContent = d.querySelector("dt").textContent;
      c.append(b);
      c.append(dd.textContent.replace(/\s*—\s*$/, "").trim());
      sR.appendChild(c);
      return c;
    });
    let geo = null, pend = false;
    const place = () => {
      sBk.style.setProperty("--sx", "0px");
      const rr = sR.getBoundingClientRect(), br = sBk.getBoundingClientRect(), mid = innerWidth / 2;
      geo = { sx: mid - (br.left + br.width / 2), max: Math.max(1, home.offsetHeight - innerHeight) };
      cos.forEach((c, i) => {
        c.style.top = (br.top - rr.top + br.height * (.14 + i * .2)) + "px";
        if (side[i] === "L") { c.style.right = (rr.left + rr.width - (mid - br.width / 2 - 52)) + "px"; c.style.left = "auto"; }
        else { c.style.left = (mid + br.width / 2 + 52 - rr.left) + "px"; c.style.right = "auto"; }
      });
    };
    const upd = () => {
      pend = false;
      if (!geo) place();
      const p = Math.min(1, Math.max(0, -home.getBoundingClientRect().top / geo.max)), q = Math.min(1, p / .2);
      sBk.style.setProperty("--sx", (geo.sx * q * q * (3 - 2 * q)).toFixed(1) + "px");
      if (p > 0) sB.style.setProperty("--ry", (26 + p * 360).toFixed(1) + "deg");  // 맨 위에서는 책 만지기(끌어 돌리기 · 누르기)가 정한 각 그대로
      home.classList.toggle("moved", p > .02);
      cos.forEach((c, i) => c.classList.toggle("on", p >= at[i]));
    };
    addEventListener("scroll", () => { if (!pend) { pend = true; requestAnimationFrame(upd); } }, { passive: true });
    addEventListener("resize", () => { geo = null; upd(); }, { passive: true });
    upd();
  }

  // ③ 「탁본」 칠(← '끌어서 하이라이트 커서') — 마우스로 끌어 고른 낱말이 손을 떼면 칠로 남음(고르는 동안의 선택 색 · 먹 바탕 + 흰 글과 같은 꼴). 복사는 그대로 · 칠한 낱말을 한 번 누르면 지움
  //   길게 누르기(탁본 한 장)는 8px 넘게 움직이면 풀리는 지금 규칙이라 겹치지 않음 · 낱말은 띄어쓰기 단위로 감쌈(행 id · 글은 그대로 — 찾기 · 깊은 링크 #l9 그대로)
  const verse = document.querySelector(".poem");
  if (verse && fine) {
    verse.querySelectorAll(".ln, .le").forEach(ln => {
      if (ln.children.length) return;  // 안에 다른 칸(기울임 등)이 있으면 그대로
      const parts = ln.textContent.split(/(\s+)/);
      ln.textContent = "";
      parts.forEach(w => {
        if (!w) return;
        if (/^\s+$/.test(w)) { ln.append(w); return; }
        const s = document.createElement("span");
        s.className = "w";
        s.textContent = w;
        ln.append(s);
      });
    });
    let down = null;
    verse.addEventListener("mousedown", ev => { if (ev.button === 0) down = [ev.clientX, ev.clientY]; });
    addEventListener("mouseup", ev => {
      if (!down) return;
      const far = Math.hypot(ev.clientX - down[0], ev.clientY - down[1]) > 6, sel = getSelection();
      down = null;
      if (!far) {
        const w = ev.target.closest && ev.target.closest(".poem .w.ink");
        if (w && sel.isCollapsed) w.classList.remove("ink");
        return;
      }
      if (sel.isCollapsed || !verse.contains(sel.anchorNode)) return;
      verse.querySelectorAll(".w").forEach(w => { if (sel.containsNode(w, true)) w.classList.add("ink"); });
    });
  }

  // ④ 「탁본」 읽기 진행(← '읽은 만큼 차오르는 진행 바') — 시 칸이 화면 위 30% 선을 지나는 동안 맨 위 띠 바로 아래 먹 줄이 차오름(모든 기기)
  const poemSec = document.querySelector("#poem");
  if (poemSec && !poemSec.classList.contains("bx-rd")) {  // 12/8 시집 A+D — 읽기 판(.bx-rd)이면 판 아래 진행 막대가 맡음
    const bar = document.createElement("i");
    bar.className = "rbar";
    bar.setAttribute("aria-hidden", "true");
    document.body.appendChild(bar);
    let pend = false;
    const upd = () => {
      pend = false;
      const r = poemSec.getBoundingClientRect(), y = innerHeight * .3;
      bar.style.transform = `scaleX(${Math.min(1, Math.max(0, (y - r.top) / Math.max(1, r.height - y))).toFixed(4)})`;
      bar.classList.toggle("on", r.top < y && r.bottom > 0);
    };
    addEventListener("scroll", () => { if (!pend) { pend = true; requestAnimationFrame(upd); } }, { passive: true });
    upd();
  }


  // ⑦ 유튜브 썸네일 스틸 넘김(← '올리면 재생되는 썸네일') — 마우스 기기에서 썸네일 위 커서의 가로 자리 = 몇째 장(보도 자료 스틸 · 영상 · 예고편은 쓰지 않음). 스틸은 처음 올릴 때 받음
  const nt = document.querySelector(".nt[data-stills]");
  // 11/19 스틸마다 대체 글(build.py data-stills-alt — 어드민 stills_alt · 비면 썸네일 글 그대로)
  const ntAlt0 = nt ? nt.querySelector("img").alt : "", ntAlts = nt && nt.dataset.stillsAlt ? nt.dataset.stillsAlt.split("|") : [];
  const ntAlt = n => (n >= 0 && ntAlts[n]) || ntAlt0;
  if (nt && fine) {
    const img = nt.querySelector("img"), first = img.getAttribute("src"), list = nt.dataset.stills.split("|");
    const bar = document.createElement("i");
    bar.className = "sbar";
    bar.style.setProperty("--n", list.length);
    nt.appendChild(bar);
    let got = false, k = -1;
    nt.addEventListener("mouseenter", () => { if (!got) { got = true; list.forEach(u => { new Image().src = u; }); } });
    nt.addEventListener("mousemove", ev => {
      const r = nt.getBoundingClientRect(), n = Math.max(0, Math.min(list.length - 1, Math.floor((ev.clientX - r.left) / r.width * list.length)));
      if (n !== k) { k = n; img.src = list[n]; img.alt = ntAlt(n); bar.style.setProperty("--k", n); }
      nt.classList.add("scrub");
    });
    nt.addEventListener("mouseleave", () => { k = -1; img.src = first; img.alt = ntAlt0; nt.classList.remove("scrub"); });
  }
  // 2차 ⑨ 휴대폰 — 손가락으로 가로로 쓸면 그 자리 장으로(컴퓨터의 마우스와 같은 규칙) · 떼면 1.2초 뒤 처음 썸네일로(11/4 동원 'A 떼면 처음으로' — 갤러리UX열_v1 19)
  // 가로로 8px 넘게 움직였을 때부터 — 탭 · 세로 스크롤(touch-action:pan-y는 브라우저에)엔 반응하지 않음
  if (nt && !fine) {
    const img = nt.querySelector("img"), first = img.getAttribute("src"), list = nt.dataset.stills.split("|");
    const bar = document.createElement("i");
    bar.className = "sbar";
    bar.style.setProperty("--n", list.length);
    nt.appendChild(bar);
    nt.style.touchAction = "pan-y";
    let x0 = null, on = false, k = -1, back = 0, got = false;
    const pick = ev => {
      const r = nt.getBoundingClientRect(), n = Math.max(0, Math.min(list.length - 1, Math.floor((ev.clientX - r.left) / r.width * list.length)));
      if (n !== k) { k = n; img.src = list[n]; img.alt = ntAlt(n); bar.style.setProperty("--k", n); }
      nt.classList.add("scrub");
    };
    nt.addEventListener("pointerdown", ev => {
      if (ev.pointerType !== "touch") return;
      x0 = ev.clientX; on = false;
      if (!got) { got = true; list.forEach(u => { new Image().src = u; }); }
    });
    nt.addEventListener("pointermove", ev => {
      if (x0 == null) return;
      if (!on && Math.abs(ev.clientX - x0) > 8) { on = true; clearTimeout(back); }
      if (on) pick(ev);
    });
    const end = () => {
      x0 = null;
      if (!on) return;
      on = false;
      back = setTimeout(() => { k = -1; img.src = first; img.alt = ntAlt0; nt.classList.remove("scrub"); }, 1200);
    };
    nt.addEventListener("pointerup", end);
    nt.addEventListener("pointercancel", end);
  }

  // ⑨ 연락 — '인스타그램 메시지로 남기기' 커서 쪽으로 다가옴(마그네틱 버튼)은 11/6 밤 뺌(동원 "이거 따라다니는 거 별로같아") — 올림 · 누름 반응은 사이트 공통 그대로

  // ⑩ 쪽 사이 원형 전환(11/1)은 11/19 뺌 — 동원 "시집 누르고 페이지 넘길때마다 이렇게 검은색으로 되는 거 … 없애거나 아니면 다른 거로 치환하자" → 시안 기준/브랜드 시안/쪽전환시안_v1(느린 망: 먹 화면을 거쳐 5초 · 뺀 뒤 3.5초) → 버튼 "A 원 빼기"
  //   쪽 사이는 이미 있는 0.25초 겹쳐 바뀜(@view-transition) + 늦을 때만 프리로더(머리 PL_JS)
  // 소개 첫 화면(11/1 첫 화면 TOKA식 A): 큰 이름의 글꼴이 오면 들어오는 차례를 켬(.go — 글자 → 사람 → 시각 → 한 문장 → 첫 시집 · 단추, style.css).
  // 글꼴은 0.8초까지만 기다림(문 장면과 같은 원칙 — 늦으면 대신 글꼴로 시작하고 온 뒤 바뀜). 구석 시각은 서울 시각을 30초마다 — 세 판 모두 영어(9:58 PM)
  const tk = document.querySelector(".tk");
  if (tk) {
    const w = tk.querySelector(".tk-w"), go = () => tk.classList.add("go");
    // 사람 사진은 글꼴을 기다리지 않고 사진이 오는 대로(11/14 'A 사람 먼저' — 느린 휴대폰 망에서 사진을 1.4초에 받고도 글꼴 0.8초 + 0.35초를 더 기다려 LCP 2.9초)
    const ph = tk.querySelector(".tk-p"), pgo = () => tk.classList.add("pgo");
    if (ph && !(ph.complete && ph.naturalWidth)) { ph.addEventListener("load", pgo, { once: true }); ph.addEventListener("error", pgo, { once: true }); } else pgo();
    if (w && document.fonts && document.fonts.load) Promise.race([document.fonts.load(`${getComputedStyle(w).fontWeight} 1em ${getComputedStyle(w).fontFamily}`, w.textContent), new Promise(r => setTimeout(r, 800))]).then(go, go);
    else go();
    const tm = tk.querySelector(".tk-c .tm");
    if (tm && window.Intl) {
      const fmt = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Seoul" });  // 세 판 모두 영어 9:58 PM(11/1 밤 동원 "시계는 그냥 차라리 영어로 … AM PM")
      // 2차 ⑦ 분이 바뀌면 바뀐 숫자만 아래에서 굴러 올라옴 0.45초(11/4 동원 'A 바뀐 숫자만 굴러감' — 갤러리UX열_v1 17 · NumberFlow) · 화면 읽기는 시각 통째(aria-label)
      // 분 경계에 맞춰 바뀜(전엔 30초마다 확인이라 최대 30초 늦었음) · 움직임 줄이기면 바로 바뀜
      const cell = ch => { const d = document.createElement("span"), i = document.createElement("span"); d.className = "d"; d.dataset.ch = ch; i.textContent = ch; d.append(i); return d; };
      const tick = () => {
        const s = fmt.format(new Date()), still = H.getAttribute("data-motion") === "reduce" || matchMedia("(prefers-reduced-motion: reduce)").matches;
        tm.setAttribute("aria-label", s);
        if (still || tm.children.length !== s.length) { tm.textContent = ""; [...s].forEach(ch => tm.append(cell(ch))); return; }
        [...s].forEach((ch, k) => {
          const d = tm.children[k];
          if (d.dataset.ch === ch) return;
          d.dataset.ch = ch;
          const o = d.firstChild, n = document.createElement("span");
          n.textContent = ch; n.className = "in";
          d.append(n);
          requestAnimationFrame(() => requestAnimationFrame(() => { o.classList.add("out"); n.classList.add("go"); }));
          setTimeout(() => { o.remove(); n.className = ""; }, 500);
        });
      };
      tick();
      setTimeout(() => { tick(); setInterval(tick, 60000); }, 60050 - Date.now() % 60000);
    }
  }

  // ① 사진이 받아지면 0.5초에 스며듦 · 받는 동안은 옅은 회색 자리(11/4 동원 '넣기' — 손반응열_v1 01 · recent.design) — 이미 받아 둔 사진은 그대로
  document.querySelectorAll("#video .nt img, #video img.big")  /* 12/9 인스타그램 벽 사진은 뺌(색 띠 사진은 펼칠 때만 보임 · 옛 흐르는 벽 정리) */.forEach(im => {
    if (im.complete && im.naturalWidth) return;
    im.classList.add("fi");
    const done = () => im.classList.add("ld");
    im.addEventListener("load", done, { once: true });
    im.addEventListener("error", done, { once: true });
  });
  // ⑤ 밑줄 단추 끝의 화살표(↗ · ↓)만 따로 — 손을 대면 그 방향으로 살짝(11/4 동원 '넣기' — 손반응열_v1 05)
  document.querySelectorAll(".buy").forEach(a => {
    const hid = [...a.children].find(c => c.getAttribute("aria-hidden") === "true" && /^[↗↓]$/.test(c.textContent));  // 11/19 새 창 링크는 빌드가 ↗를 이미 숨은 칸으로(new_tab_mark) — 그 칸에 꼴만
    if (hid) { hid.className = "ar " + (hid.textContent === "↗" ? "ne" : "dn"); return; }
    const last = a.lastChild;
    if (!last || last.nodeType !== 3 || !/[↗↓]\s*$/.test(last.textContent)) return;
    const ch = last.textContent.trim().slice(-1);
    last.textContent = last.textContent.replace(/[↗↓]\s*$/, "");  // 앞 빈칸은 남김 — 글자(읽기 도구 · 찾기)가 전과 같게
    const s = document.createElement("span");
    s.className = "ar " + (ch === "↗" ? "ne" : "dn");
    s.setAttribute("aria-hidden", "true");
    s.textContent = ch;
    a.append(s);
  });

  // 맨 위로(11/1 밤 — 고야드 실측): 360px 넘게 내리면 오른쪽 아래 동그라미가 나타나고, 누르면 맨 위로(동작 줄이기면 바로).
  // 키보드로 눌렀으면(detail 0) 맨 위 띠의 첫 링크로 초점을 옮겨 이어서 읽게. 자바스크립트가 없으면 숨은 채로(hidden)
  const toTop = document.querySelector(".totop");
  const footerControls = document.querySelector("footer.foot .ff-bot");
  if (toTop && footerControls && "IntersectionObserver" in window) {
    const mobile = matchMedia("(max-width: 767px)");
    let intersects = false;
    const showFooter = () => H.classList.toggle("ff-in", mobile.matches && intersects);
    const observer = new IntersectionObserver(entries => {
      intersects = entries[entries.length - 1].isIntersecting;
      showFooter();
    }, { rootMargin: "0px 0px -56px 0px" });
    observer.observe(footerControls);
    on(mobile, "change", showFooter);
    OFF.push(() => { observer.disconnect(); H.classList.remove("ff-in"); });
  }
  if (toTop) {
    toTop.hidden = false;
    const showTop = () => {
      toTop.classList.toggle("on", scrollY > 360);
      toTop.style.setProperty("--p", (scrollY / Math.max(1, document.documentElement.scrollHeight - innerHeight)).toFixed(3));  // ⑩A 테두리가 내린 만큼 채워짐(11/4)
    };
    addEventListener("scroll", showTop, { passive: true });
    showTop();
    toTop.addEventListener("click", ev => {
      scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
      if (!ev.detail) { const f = document.querySelector("header.top a"); if (f) f.focus({ preventScroll: true }); }
    });
  }
  // 맨 아래로(11/28 동원 "오른쪽에 맨 밑으로 내리는 것도" → 시안 맨밑으로단추시안_v1 "A" 두 단추 위아래): 맨 위로 바로 아래 같은 동그라미 · 화살표만 아래로.
  // 맨 위로와 함께 나타나고(360px 넘게 내림) 바닥까지 360px 안이면 물러남(더 내려갈 데가 없음) · 키보드로 눌렀으면 바닥글 첫 링크로 초점
  const toBot = document.querySelector(".tobot");
  if (toBot) {
    toBot.hidden = false;
    const showBot = () => {
      toBot.classList.toggle("on", scrollY > 360 && document.documentElement.scrollHeight - innerHeight - scrollY > 360);
      toBot.style.setProperty("--p", (scrollY / Math.max(1, document.documentElement.scrollHeight - innerHeight)).toFixed(3));  // 고리는 남은 만큼(CSS 1 - p)
    };
    addEventListener("scroll", showBot, { passive: true });
    addEventListener("resize", showBot, { passive: true });
    showBot();
    toBot.addEventListener("click", ev => {
      scrollTo({ top: document.documentElement.scrollHeight, behavior: reduce ? "auto" : "smooth" });
      if (!ev.detail) { const f = document.querySelector(".foot a"); if (f) f.focus({ preventScroll: true }); }
    });
  }

  // 느린 쪽 이동(11/6 'B') — 사이트 안 다른 쪽으로 가는 링크를 누르고 0.4초가 지나도 새 쪽이 안 오면 화면 아래 가운데에 고리 · 새 탭 · 수정 키 · 같은 쪽 안(#)은 그대로 · 뒤로 오면(bfcache) 걷음
  let navT = 0, navS = null;
  OFF.push(() => { clearTimeout(navT); if (navS) navS.remove(); });  // 갈아 끼울 때 고리를 걷음(새로 받을 때의 pageshow 대신)
  docOn("click", ev => {
    const a = ev.target.closest && ev.target.closest("a[href]");
    if (!a || ev.button !== 0 || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey || a.target === "_blank" || a.hasAttribute("download")) return;  // 맨 위 띠 메뉴는 원 전환이 누름을 먼저 가져가도(preventDefault) 결국 넘어가므로 그대로 셈
    const to = new URL(a.href, location.href);
    if (to.origin !== location.origin || (to.pathname === location.pathname && to.search === location.search)) return;
    clearTimeout(navT);
    navT = setTimeout(() => { if (!navS) { navS = spinEl("navsp"); document.body.append(navS); } }, 400);  // 11/19 원 전환을 빼서 0.4초부터 셈(전엔 맨 위 띠 링크면 원이 닫히는 0.55초를 더함)
  });
  addEventListener("pageshow", () => { clearTimeout(navT); if (navS) { navS.remove(); navS = null; } });

  // 연결 끊김 한 장(11/5 'A' — sw.js): 쪽을 열다 연결이 없으면 회색 오류 대신 우리 모양 안내 · 받아 두는 것은 없음
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});

  // 당겨서 새로 고침(11/5 동원 "아래로 당기면 새로고침 될 수 있게") — Safari · Chrome은 브라우저가 이미 해 주므로, 그게 없는 앱 안 브라우저(네이버 · 카카오톡 · 인스타그램 …)와
  // 홈 화면 앱(standalone)에서만. 맨 위에서 아래로 당기면 띠 아래 동그라미 테두리가 '맨 위로'와 같은 꼴로 채워지고, 다 찬 채 놓으면 새로 고침 · 덜 당기면 제자리.
  // 터치는 막지 않음(passive) — 앱의 고무줄 스크롤은 그대로 · 메뉴 · 사진 보기 · 찾기 · 쿠키 · 시 종이가 열려 있으면 하지 않음
  const ptrOn = /Instagram|FBAN|FBAV|KAKAOTALK|NAVER\(inapp|Line\/|; wv\)/i.test(navigator.userAgent) || matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  // 11/14 동원 "저 위 빈 공간에" + 레퍼런스(iOS 새로 고침 살) → 시안 당겨서새로고침시안_v1 "A 살 여덟 개": 아이폰 앱 안 브라우저는 당기면 띠까지 쪽 전체가 내려와
  // 위에 빈 칸이 생기는데, 고정 동그라미가 띠 쪽에 겹쳐 로고처럼 보였음 → 살 여덟 개를 그 빈 칸 가운데에 · 당긴 만큼 살이 하나씩 · 놓으면 돎 · 빈 칸이 닫히면 띠 아래에서 계속 돎
  // 빈 칸이 없는 곳(안드로이드 앱 안 · 홈 화면 앱)은 전처럼 띠 아래로 내려옴
  if (ptrOn && matchMedia("(hover: none)").matches) {
    const ring = document.createElement("div");
    ring.className = "ptr";
    ring.setAttribute("aria-hidden", "true");
    let svg = '<svg viewBox="0 0 26 26" width="26" height="26">';
    for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4, c = Math.sin(a), d = -Math.cos(a); svg += `<line x1="${(13 + c * 5.5).toFixed(2)}" y1="${(13 + d * 5.5).toFixed(2)}" x2="${(13 + c * 11).toFixed(2)}" y2="${(13 + d * 11).toFixed(2)}"/>`; }
    ring.innerHTML = svg + "</svg>";
    document.body.appendChild(ring);
    const spokes = [...ring.querySelectorAll("line")];
    const PULL = 72;  // 손가락 72px이면 다 참 — 네이티브 당겨서 새로 고침의 문턱과 비슷한 길이(추정)
    const iOS = /iPhone|iPad|iPod/.test(navigator.userAgent);
    const topH = () => (document.querySelector("header.top") || { offsetHeight: 56 }).offsetHeight;
    // 고무줄로 벌어진 빈 칸 높이 — 아이폰은 당기는 동안 scrollY가 음수(실측 값이 없으면 고무줄 식 1 - 1/(x·0.55/h + 1)로 어림) · 다른 곳은 null(빈 칸 없음)
    const gapOf = dy => scrollY < 0 ? -scrollY : iOS ? (1 - 1 / (dy * 0.55 / innerHeight + 1)) * innerHeight : null;
    let y0 = null, p = 0, last = 0;
    const place = g => {
      if (g !== null && g >= 30) { ring.style.top = (g / 2 - 13).toFixed(1) + "px"; ring.classList.toggle("on", true); }  // 빈 칸 가운데
      else if (g !== null) { ring.style.top = "0px"; ring.classList.toggle("on", false); }  // 빈 칸이 아직 좁음
      else { ring.style.top = (topH() + Math.min(1, p) * 36 - 26).toFixed(1) + "px"; ring.classList.toggle("on", p > 0.05); }  // 빈 칸 없음 — 띠 아래로 내려옴
    };
    const set = (v, g) => { p = v; spokes.forEach((l, i) => l.classList.toggle("in", v >= (i + 1) / 8)); place(g); };
    addEventListener("touchstart", e => {
      y0 = scrollY <= 0 && e.touches.length === 1 && !/(^| )(mnu|pv|sr|cz)-on( |$)/.test(H.className) && !e.target.closest(".sheet, .door") ? e.touches[0].clientY : null;
    }, { passive: true });
    addEventListener("touchmove", e => {
      if (y0 === null) return;
      const dy = e.touches[0].clientY - y0;
      if (dy <= 0 || scrollY > 0) { y0 = null; set(0, null); return; }
      last = gapOf(dy);
      set(dy / PULL / 2, last);
    }, { passive: true });
    const end = () => {
      if (y0 === null) return;
      y0 = null;
      if (p < 1) { set(0, null); return; }
      ring.classList.add("go");
      if (last === null) { location.reload(); return; }
      // 놓으면 빈 칸이 닫힘(0.4초 안팎) — 그동안 빈 칸 가운데를 따라가다, 닫히면 띠 아래에서 계속 돎
      const g0 = last, t0 = performance.now();
      const follow = n => {
        const g = scrollY < 0 ? -scrollY : g0 * Math.max(0, 1 - (n - t0) / 400);
        if (g > 0.5) { place(g); requestAnimationFrame(follow); }
        else { ring.style.top = (topH() + 10) + "px"; ring.classList.add("on"); }
      };
      requestAnimationFrame(follow);
      location.reload();
    };
    addEventListener("touchend", end, { passive: true });
    addEventListener("touchcancel", () => { y0 = null; set(0, null); }, { passive: true });
  }
  // 소개 · 시집(12/13) 페이지 한 화면씩 넘김(11/11 동원 hasy.co.kr "스크롤 내릴때 참고해서" → 시안 스크롤시안_v1 → "A 좋긴 한데 근데 먹반전은 하지마"):
  // 휠 한 번(또는 ↓ · PageDown · Space)이면 다음 칸 머리로 0.8초(ease-in-out — hasy fullPage scrollingSpeed 800 실측) · 칸이 한 화면보다 길면 한 화면씩 ·
  // 트랙패드 관성으로 두 칸 넘지 않게(넘긴 뒤 휠이 0.2초 멈출 때까지 버림) · 손가락 스크롤 · 움직임 줄이기 · 창 · 글 칸 입력 중엔 그대로 · 바탕 반전은 하지 않음
  (() => {
    const me = document.getElementById("me"), home = me && document.querySelector(".tk"), book = document.querySelector(".bx-stage");
    const page = document.querySelector("#photo.wallp, #video.vx, #video.wait, #rococo.rca, #rococo.wait, #music, #guestbook, #contact.ct");  // 연락하기도(12/13 동원 "연락하기도 똑같이") · '준비 중' 세 페이지도(12/17)
    if (!home && !(book && book.stops) && !page) return;  // 소개(첫 화면) · 시집 · 사진 · 유튜브 · 음악 · 로코코 · 방명록(12/13 동원 "소개 페이지처럼 … 한칸씩")
    const guestbook = page?.id === "guestbook" && document.querySelector("#gb3[data-worker]");
    const still = () => H.getAttribute("data-motion") === "reduce" || matchMedia("(prefers-reduced-motion: reduce)").matches;
    const ease = t => (t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
    const topH = () => (document.querySelector("header.top") || { offsetHeight: 0 }).offsetHeight;
    // 멈출 자리 = 칸 머리 — 내릴 땐 맨 위 띠가 숨으므로(⑥ 120px 아래 내리면 숨는 띠) 화면 맨 위에, 올릴 땐 띠가 나오므로 띠 바로 아래에(11/15 동원 "멈추는 자리가 어색" —
    // 실측: 내려 멈춘 소개 칸 위에 앞 화면 사람 사진 · SEOUL, KOREA가 띠 높이 64px만큼 남았음)
    // 11/23 밤 소개 허브(동원 "연표 스크롤이 답답하고 … 연표 끝난 부분의 스크롤 내림도 딱 안 맞춰져"): 멈출 자리 —
    // 연도 머리(.yr-n 위 끝) · 문 위 가는 선(.gate 위 끝)이 늘 '띠 아래 + 44px'(GAP — 내릴 땐 띠가 숨어 화면 맨 위 + 44) · 연표 안 한 몸짓은 화면 78% 안의 가장 아래 연도 머리까지(next)
    // 자리는 몸짓마다 그때 화면에서 다시 잼(글꼴 · 그림이 늦게 와 높이가 바뀌어도 맞음)
    const GAP = 44;
    let YS = new Set();  // 그중 연도 머리 자리
    const stops = (d = 1) => {
      const th = d > 0 ? 0 : topH(), at = el => el.getBoundingClientRect().top + scrollY;
      const s = [[0, ""]];
      if (!home) ((book && book.stops && book.stops()) || (page && page.stops && page.stops()) || []).forEach(v => s.push([v, ""]));
      else {
      s.push([me.offsetTop, ""]);  // 12/13 동원 "내려서 나올때랑 올려서 나올때 달라" — 소개 · 연표 · 다섯 칸은 어느 쪽에서 와도 같은 자리(올릴 때 나오는 맨 위 띠는 칸 위 여백에 얹힘)
      if (me.classList.contains("hub")) {
        me.querySelectorAll(".yt").forEach(n => s.push([at(n) - Math.max(th, (innerHeight - n.offsetHeight) / 2, 0), ""]));  // 12/13 연표 한 장이 화면 가운데 — 위 여백이 띠보다 좁은 낮은 창만 올릴 때 띠 아래로
        // 넓은 창(1024~)은 문 하나 = 화면 한 장(style.css · 칸 높이 = 화면) — 문 칸 맨 위가 화면 맨 위(내릴 때 띠 숨음) · 띠 바로 아래(올릴 때) → 이웃 문은 안 보임 · 좁은 창은 위 선이 띠 아래 + 44
        const one = innerWidth >= 768;
        me.querySelectorAll(".gps").forEach(g => {
          const r = g.querySelector(".gps-row"), off = r && one ? r.getBoundingClientRect().top - g.getBoundingClientRect().top : 0;  // 칸 위 여백(띠가 들어갈 자리)
          s.push([at(g) - Math.max(0, th - off) - (one ? 0 : GAP), ""]);
        });
      }
      let n = me.nextElementSibling;
      for (; n; n = n.nextElementSibling) if (n.offsetHeight > 120) s.push([n.offsetTop - th, ""]);
      }
      if (guestbook) {
        // The book scene reserves its own header space only while the header is visible.
        const top = at(guestbook), height = guestbook.offsetHeight;
        s.push([top, ""]);
        // 낮은 창에서도 책 아랫부분과 페이지 단추를 바닥글 전에 볼 수 있게 해요.
        if (height > innerHeight) {
          const bottom = top + height - innerHeight;
          for (let y = top + innerHeight; y < bottom; y += innerHeight) s.push([y, ""]);
          s.push([bottom, ""]);
        }
      }
      const f = document.querySelector("footer.foot, .colo"); if (f) s.push([f.getBoundingClientRect().top + scrollY - th, ""]);
      const max = document.documentElement.scrollHeight - innerHeight;
      s.push([max, ""]);
      // 페이지 끝보다 아래 자리(바닥글 머리 2009 > 끝 1694 — 11/15 실측)는 끝으로 — 맨 아래에서 한 번 더 내리면 보이지 않는 0.8초 넘김이 돌며 다음 몸짓과 엉키던 것
      const fix = v => Math.min(Math.max(0, max), Math.max(0, Math.round(v))), out = new Map();
      s.forEach(([v, k]) => { const x = fix(v); if (!out.has(x) || k) out.set(x, k); });
      YS = new Set([...out].filter(([, k]) => k === "y").map(([x]) => x));
      return [...out.keys()].sort((a, b) => a - b);
    };
    // 11/15 동원 "한 번 내리면 그 다음에 내릴 때는 작동을 안한다" — 실측: 트랙패드 관성(손 뗀 뒤 1~2초 휠이 이어짐) 중에 다시 밀면 0.2초 쉼이 없어 버려졌고(1초 간격 세 번 → 한 칸),
    // 넘기는 0.8초 동안 들어온 휠도 버려졌음(마우스 딸깍 0.35초 간격 세 번 → 한 칸). → 새 몸짓 알아보기에 '휠 값이 갑자기 커짐(관성은 줄기만 함) · 방향 바뀜'을 더하고,
    // 넘기는 중에 온 새 몸짓도 받음 — 아래 move가 지금 자리에서 이어 감(fullPage.js 가속 알아보기와 같은 생각)
    let busy = false, armed = true, lastWheel = 0, lastAbs = 0, lastDir = 0, movedAt = -1e9, raf = 0, target = 0, motionDir = 0, pend = 0;  // pend — 미끄러지는 중 받아 둔 다음 한 칸(11/24)
    let guestbookMoving = false;
    isStepScrolling = () => busy;
    // 넘기는 중에 새로 밀면(11/15 동원 "다시 올릴 때 버벅이는 느낌" — 실측: 내린 직후 위로 밀면 내려가던 0.8초를 다 마친 뒤 돌아섬 · 연달아 밀면 칸 끝에서 0까지 느려졌다 다시 빨라짐):
    // 지금 자리에서 바로 새 목표로 이어 감 — 같은 방향이면 다음 칸까지 멈추지 않고 · 반대면 그 자리에서 돌아섬 · 이어 갈 땐 처음부터 빠른 꼴(ease-out 0.7초)
    const easeOut = t => 1 - Math.pow(1 - t, 3);
    const go = (to, fn = ease, D = 800, arrived) => {
      cancelAnimationFrame(raf);
      busy = true; target = to; motionDir = Math.sign(to - scrollY);
      const from = scrollY, t0 = performance.now();
      const step = n => {
        const k = Math.min(1, (n - t0) / D);
        scrollTo(0, from + (to - from) * fn(k));
        if (k < 1) { raf = requestAnimationFrame(step); return; }
        busy = false;
        arrived?.();
        if (pend) { const d = pend; pend = 0; movedAt = performance.now(); move(d); }
      };
      raf = requestAnimationFrame(step);
    };
    const next = (y, d) => {
      const s = stops(d), tol = topH() + 4;  // 띠 높이만큼 차이 나는 두 자리(900 · 836)는 같은 칸 — 띠 높이만큼만 꿈틀 움직이지 않게
      // 페이지 끝은 거리와 상관없이 갈 수 있게(11/15 동원 "맨 아래 까지 안 내려가는 느낌" — 실측: 끝에 닿은 뒤 글꼴 · 그림이 늦게 와 18px 길어지면 띠 높이 안이라 '같은 칸'으로 버려졌음)
      const end = Math.max(0, document.documentElement.scrollHeight - innerHeight);
      const span = innerHeight * .78, reach = home ? innerHeight * 1.25 + topH() : Infinity;  /* 12/13 동원 "스크롤 내리면 바로 가득차야하는데 흰색" — 연표 한 장 ↔ 다섯 칸 사이(985px)가 화면+띠(938)보다 멀어 45px 덜 가 멈췄음 → 다음 자리가 화면의 1.25배 안이면 끝까지 */  // 한 몸짓 최대 거리 — 화면 + 띠(11/24 문 한 장: 칸 사이가 정확히 화면 높이라 띠 높이만큼 모자라면 낮은 창에서 9px씩 어긋난 채 이어졌음)  // 연표 안 한 몸짓 — 연도 하나씩(약 190px)이면 답답했음 → 화면 78% 안의 가장 먼 연도 머리까지(한 화면에 연도 서넛이 지나감)
      const rect = guestbook && guestbook.getBoundingClientRect();
      // 책 안의 짧은 마지막 구간도 양쪽 방향에서 각각 한 번씩 멈춰요.
      const inGuestbook = rect && (d > 0
        ? rect.top + scrollY <= y + 2 && rect.bottom + scrollY > y + innerHeight + 2
        : rect.top + scrollY < y - 2 && rect.bottom + scrollY > y);
      const gap = inGuestbook ? 2 : tol;
      if (d > 0) {
        let i = s.findIndex(v => v > y + gap);
        if (i < 0) return end > y + 1 ? Math.min(end, y + reach) : y;
        if (YS.has(s[i])) while (i + 1 < s.length && YS.has(s[i + 1]) && s[i + 1] <= y + span) i++;
        return Math.min(s[i], y + reach);
      }
      const up = s.filter(v => v < y - gap);
      if (!up.length) return Math.max(0, y - reach);
      let i = up.length - 1;
      if (YS.has(up[i])) while (i > 0 && YS.has(up[i - 1]) && up[i - 1] >= y - span) i--;
      return Math.max(up[i], y - reach);
    };
    const dur = to => Math.round(450 + 350 * Math.min(1, Math.abs(to - scrollY) / innerHeight));  // 넘김 시간은 거리에 비례 — 짧으면 0.45초 · 한 화면이면 0.8초(작은 칸을 0.8초로 끌지 않게)
    scrollGuestbook = (element, animate, arrived) => {
      const padding = element === guestbook ? 0 : parseFloat(getComputedStyle(H).scrollPaddingTop) || 0;
      const to = element ? Math.max(0, element.getBoundingClientRect().top + scrollY - padding) : 0;
      const finish = () => { guestbookMoving = false; arrived?.(); };
      guestbookMoving = true;
      pend = 0;
      armed = false;
      movedAt = performance.now();
      if (animate && Math.abs(to - scrollY) > 1) {
        go(to, ease, dur(to), finish);
      } else {
        cancelAnimationFrame(raf);
        busy = false;
        scrollTo({ top: to, behavior: "instant" });
        finish();
      }
    };
    const move = dir => {
      const d = Math.sign(dir);
      if (!d) return;
      if (busy) {
        const to = next(d === motionDir ? target : scrollY, d);
        if (to !== target && Math.abs(to - scrollY) > 1) go(to, easeOut, Math.min(700, dur(to)));
        return;
      }
      const to = next(scrollY, d);
      if (Math.abs(to - scrollY) > 1) go(to, ease, dur(to));
    };
    // 열린 창은 화면에 실제로 그려지는지로 봄 — 고정(fixed) 창은 offsetParent가 늘 null이라 뒤 페이지가 넘어갔음(12/14)
    const shown = d => !d.hidden && d.getClientRects().length > 0 && getComputedStyle(d).visibility !== "hidden";
    const blocked = t => still() || H.style.overflow === "hidden" || H.classList.contains("bx-lock") || [...document.querySelectorAll('[aria-modal="true"]')].some(shown)
      || (t instanceof Element && t.closest("input, textarea, select, [contenteditable=true], .lsw[open] ul, .srch"));
    addEventListener("wheel", e => {
      if (e.ctrlKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      if (guestbookMoving) {
        e.preventDefault();
        lastWheel = movedAt = performance.now();
        lastAbs = Math.abs(e.deltaY);
        lastDir = Math.sign(e.deltaY) || lastDir;
        return;
      }
      if (blocked(e.target)) return;
      e.preventDefault();
      const now = performance.now(), gap = now - lastWheel, a = Math.abs(e.deltaY), dir = Math.sign(e.deltaY);
      if (!dir) return;  // 휠 값 0(트랙패드 쓸기 처음 · 끝에 옴)은 몸짓으로 치지 않음 — 둘째 쓸기의 첫 0이 몸짓을 먹어 한 칸에서 멈추던 것(11/24)
      // 새 몸짓: 휠이 0.2초 넘게 쉼 · 방향 바뀜 · 줄어들던 휠 값이 1.5배 넘게 커짐(넘긴 지 0.3초 안은 같은 몸짓의 키움으로 봄)
      const fresh = gap >= 200 || (dir && dir !== lastDir) || (a >= 16 && a > lastAbs * 2.5 && !busy && now - movedAt > 300);  // 11/24 — 관성 중 다시 밀었다고 보는 건 멈춘 뒤 휠 값이 확 커질 때만(16 넘게 · 2.5배) — 관성 끝자락의 작은 흔들림(2 → 4)을 새 몸짓으로 받아 한 번에 두 칸 가던 것
      lastWheel = now; lastAbs = a; if (dir) lastDir = dir;
      if (fresh) armed = true;
      // 11/24 동원 "연속으로 하면 잘 안되네" — 휠을 쉬지 않고 돌리면(0.2초 쉼 없음) 모두 한 몸짓이라 한 칸에서 멈췄음 → 멈춘 뒤에도 같은 방향으로 휠 값이 큰(30 이상) 동안은 0.85초마다 한 칸 · 트랙패드 관성 끝자락(작은 값)은 해당 없음
      if (!armed && !busy && dir === lastDir && a >= 30 && now - movedAt > 850) armed = true;
      if (!armed) return;  // 한 몸짓(트랙패드 관성 포함)엔 한 칸만
      armed = false;
      if (dir !== motionDir) pend = 0;
      // 11/24 동원 "한 번에 두개 내려가고 그러네" — 미끄러지는 중(0.8초) 같은 방향 새 몸짓은 시작 0.6초 뒤부터만 이어 감(트랙패드 관성 · 연달아 딸깍이 한 몸짓에 두 칸이 되던 것) · 반대 방향은 바로
      if (busy && dir === motionDir && now - movedAt < 600) { pend = dir; return; }  // 버리지 않고 하나 받아 둠 — 멈추자마자 다음 칸(연달아 딸깍이 사이사이 먹히던 것)
      movedAt = now; move(e.deltaY);  // 넘기는 중이면 move가 지금 자리에서 새 목표로 이어 감
    }, { passive: false });
    addEventListener("keydown", e => {
      if (e.altKey || e.ctrlKey || e.metaKey || blocked(e.target)) return;
      const dir = e.key === "ArrowDown" || e.key === "PageDown" || (e.key === " " && !e.shiftKey) ? 1 : e.key === "ArrowUp" || e.key === "PageUp" || (e.key === " " && e.shiftKey) ? -1 : 0;
      if (!dir || (e.target instanceof Element && e.target.closest("button, a, summary") && e.key === " ")) return;
      e.preventDefault();
      if (!guestbookMoving) move(dir);
    });
  })();
  // 넓은 창 시집 첫 화면의 숨긴 박물관 라벨(#home.scene .lab — 화면 읽기용으로만 남김) 안 링크 둘은 Tab에서 뺌: 보이지 않는 곳에 초점이 두 번 멈췄음(11/18 키보드 점검) · 라벨이 보이는 폭에선 되돌림
  (() => {
    const lab = document.querySelector("#home .lab");
    if (!lab) return;
    const fix = () => {
      const cs = getComputedStyle(lab), hid = cs.display === "none" || cs.clipPath === "inset(50%)";
      lab.querySelectorAll("a").forEach(a => { if (hid) a.setAttribute("tabindex", "-1"); else a.removeAttribute("tabindex"); });
    };
    fix(); addEventListener("resize", fix, { passive: true });
  })();
  // '?' 키로 단축키 안내(11/18 동원 UX 셋째 시안 ④ "A 가운데 판" — 기준/브랜드 시안/UX셋째넷시안_v1 · GitHub · Gmail · YouTube 꼴): 사이트에 실제로 있는 단축키만
  // ⌘K(맥 밖은 Ctrl K) 검색 · Esc 닫기 · ← → 사진 넘기기 · ? 이 안내 — 글 칸에 쓰는 중이거나 다른 창(찾기 · 메뉴 · 사진)이 열려 있으면 열지 않음 · <dialog> 모달(Esc · 바깥 누르면 닫힘 · 닫으면 초점 되돌림)
  (() => {
    let dlg = null;
    const mac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
    const keys = [[mac ? "⌘" : "Ctrl", "K", "·", "/"], ["Esc"], ["←", "→"], [mac ? "⌘" : "Ctrl", "Enter"], ["?"]];  // 11/18 방명록 ⌘+Enter 한 줄
    const open = () => {
      if (!dlg) {
        dlg = document.createElement("dialog");
        dlg.className = "ksh";
        dlg.setAttribute("aria-labelledby", "ksh-t");
        const names = uiText("kb_items", "검색 열기|열린 창 닫기|사진 넘기기(사진 창에서)|이 안내").split("|");
        const box = document.createElement("div");
        const h = document.createElement("h2"); h.id = "ksh-t"; h.textContent = uiText("kb_title", "단축키");
        const ul = document.createElement("ul");
        keys.forEach((k, i) => {
          const li = document.createElement("li"), sp = document.createElement("span");
          li.append(names[i] || "");
          k.forEach(x => { if (x === "·") { sp.append(" · "); return; } const kb = document.createElement("kbd"); kb.textContent = x; sp.append(kb); });
          li.append(sp); ul.append(li);
        });
        const p = document.createElement("p"); p.textContent = uiText("kb_close", "Esc로 닫기");
        box.append(h, ul, p); dlg.append(box); document.body.append(dlg);
        dlg.addEventListener("click", ev => { if (ev.target === dlg) dlg.close(); });  // 판 바깥(배경)을 누르면 닫힘
      }
      if (!dlg.open) dlg.showModal();
    };
    const row = document.querySelector(".colo .ksh-b");  // 12/17 바닥글 설정의 '단축키'(마우스 · 키보드 기기)
    if (row) row.addEventListener("click", open);
    addEventListener("keydown", ev => {
      if (ev.key !== "?" || ev.metaKey || ev.ctrlKey || ev.altKey || ev.isComposing) return;
      const el = document.activeElement;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
      if (/(^| )(sr|mnu|pv|cz)-on( |$)/.test(H.className) || (dlg && dlg.open)) return;
      ev.preventDefault(); open();
    });
  })();
  // 시집 페이지 위 탭 줄(11/18 동원 UX 넷 시안 ② → 버튼 "B 탭 줄 넣기 (권장)" — 기준/브랜드 시안/UX넷시안_v1/②B_GNB자리.png · 애플 제품 페이지 짜임 ·
  // 같은 날 휴대폰판 'A 위 탭 줄 (권장)' — UX다음넷시안_v1: 휴대폰은 옆으로 밀리는 한 줄 · '시집' 이름은 뺌):
  // 넓은 창 · 휴대폰 모두 첫 화면 책 칸을 지나면 나타남 · 맨 위 띠(GNB)가 보이면 그 바로 아래, 내려서 띠가 숨으면(.top.hide) 같이 위로 · 지금 칸은 화면 40% 줄로 · 누르면 그 칸으로(탭 줄 아래 16px)
  (() => {
    // 12/8 시집 A+D — 탭 여섯: 처음 · 차례 · 시 「탁본」(읽기 판을 엶) · 이달의 한 줄 · 팔레트 · 사기 · 첫 화면이 붙어 있으니(sticky) 차례 판이 올라와 덮으면 나타남
    const hm = document.getElementById("home"), pm = document.getElementById("poem"), tc = document.getElementById("toc");
    const hd = document.querySelector("header.top"), bxs = document.querySelector(".bx-stage");
    if (!hm || !hd || !tc) return;
    const ph = pm && pm.querySelector("h2");  // 12/13 시 칸이 없으면 '시 「탁본」' 탭은 안 만듦
    const pairs = uiText("bt_items", "처음|차례|시 {poem}|이달의 한 줄|팔레트|사기", { poem: ph ? ph.textContent.trim() : "" }).split("|")
      .map((n, i) => [n, [hm, tc, pm, document.getElementById("mline"), document.getElementById("palette"), document.getElementById("bookcard")][i]]).filter(x => x[1]);
    const names = pairs.map(x => x[0]), els = pairs.map(x => x[1]);
    const bar = document.createElement("nav");
    bar.className = "bt";
    bar.setAttribute("aria-label", uiText("bt_label", "이 페이지 탭"));
    const pg = hd.querySelector("nav a[aria-current='page']");
    const b = document.createElement("b");
    b.textContent = pg ? pg.textContent.trim() : "";
    bar.append(b);
    const as = names.map((n, i) => { const a = document.createElement("a"); a.href = "#" + els[i].id; a.textContent = n; bar.append(a); return a; });
    // 12/17 동원 '스크롤 시 부드럽게 이어가야' — 탭마다 따로 긋던 밑줄(툭 건너뜀) 대신 한 줄이 지금 탭으로 미끄러짐
    const line = document.createElement("i");
    line.className = "bt-ul";
    line.setAttribute("aria-hidden", "true");
    bar.append(line);
    const under = a => {
      const first = !line.style.width;  // 처음 자리는 미끄러지지 않고 바로
      if (first) line.style.transition = "none";
      line.style.width = a.offsetWidth + "px";
      line.style.transform = `translateX(${a.offsetLeft}px)`;
      if (first) { void line.offsetWidth; line.style.transition = ""; }
    };
    hd.after(bar);
    const topOf = el => el.getBoundingClientRect().top + scrollY;
    const go = el => {
      if (el === pm && bxs && bxs.openReader) { bxs.openReader(as[els.indexOf(pm)]); return; }  // 「탁본」은 읽기 판으로
      const t0 = topOf(el), up = t0 < scrollY && !(document.querySelector(".bx-stage") && matchMedia("(hover: hover) and (pointer: fine)").matches);  // 위로 가면 GNB가 다시 나오므로 그 높이도 비움 — 마우스 기기 시집은 올릴 때도 띠를 숨김(12/13)
      const y = el === hm ? 0 : Math.max(0, t0 - bar.offsetHeight - (el === tc ? 0 : 16) - (up ? hd.offsetHeight : 0));  // 차례는 판이 붙는 자리 그대로(첫 부)
      scrollTo({ top: y, behavior: reduce ? "auto" : "smooth" });
    };
    let lastK = -1;
    b.addEventListener("click", () => go(hm));
    as.forEach((a, i) => a.addEventListener("click", ev => {
      if (ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.button) return;
      ev.preventDefault(); go(els[i]);
    }));
    let pend = false;
    const paint = () => {
      pend = false;
      bar.style.setProperty("--bt-y", hd.offsetHeight + "px");
      bar.classList.toggle("up", hd.classList.contains("hide"));
      const ft = document.querySelector("footer.foot, .colo");  // 12/13 동원 "푸터로 내리면 저 위에 바는 사라져야지" — 바닥글이 화면 절반을 넘으면 감춤
      const vis = tc.getBoundingClientRect().top <= (hd.classList.contains("hide") ? 0 : hd.offsetHeight) + 49 && (!ft || ft.getBoundingClientRect().top > innerHeight * .5);
      bar.classList.toggle("on", vis);
      if (vis) bar.removeAttribute("inert"); else bar.setAttribute("inert", "");
      // 「탁본」 읽기 진행 줄(.rbar — 맨 위 띠 바로 아래)을 탭 줄이 보이는 동안은 탭 줄 아래 선으로(가려지거나 탭 줄과 띠 사이에 끼지 않게)
      H.style.setProperty("--rbar-y", vis ? ((hd.classList.contains("hide") ? 0 : hd.offsetHeight) + bar.offsetHeight) + "px" : "");
      const y = scrollY + innerHeight * 0.4, end = scrollY + innerHeight >= document.documentElement.scrollHeight - 2;
      let k = 0;
      els.forEach((el, i) => { if (el !== pm && topOf(el) <= y) k = i; });
      if (end) k = els.length - 1;
      as.forEach((a, i) => { a.classList.toggle("on", i === k); if (i === k) a.setAttribute("aria-current", "location"); else a.removeAttribute("aria-current"); });
      under(as[k]);
      if (k !== lastK) {  // 휴대폰(탭이 옆으로 밀리는 줄)에서 지금 탭이 가려지면 보이게
        lastK = k;
        if (bar.scrollWidth > bar.clientWidth + 1) bar.scrollTo({ left: Math.max(0, as[k].offsetLeft - 20), behavior: reduce ? "auto" : "smooth" });
      }
    };
    const ask = () => { if (!pend) { pend = true; requestAnimationFrame(paint); } };
    addEventListener("scroll", ask, { passive: true });
    addEventListener("resize", ask, { passive: true });
    new MutationObserver(ask).observe(hd, { attributes: true, attributeFilter: ["class"] });
    paint();
    if (document.fonts) document.fonts.ready.then(ask);  // 글꼴이 오면 탭 폭이 달라짐 — 밑줄 다시 맞춤
  })();
  // 12/17 동원 '넣어' — 시집 뒤표지를 누르면 입체 책이 떠오르고 끌어서 돌려 봄(시안 기준/브랜드 시안/시집_입체책팝업_시안_v1.mp4)
  (() => {
    const open = document.querySelector("#bookcard button.obj");
    if (!open || typeof HTMLDialogElement !== "function") return;
    const thumb = open.querySelector("img.bk");
    let dlg = null, stage, box, shade, raf = 0, P = 0, ry = 180, rx = 0, ryT = 180, rxT = 0, spin = 0, anim = null, drag = null, BW = 0, BH = 0;
    const still = () => reduce || H.getAttribute("data-motion") === "reduce" || matchMedia("(prefers-reduced-motion: reduce)").matches;
    const mix = (a, b, k) => a + (b - a) * k, clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
    const size = () => {
      BW = Math.max(120, Math.round(Math.min(360, innerWidth * 0.62, (innerHeight - 230) * 128 / 188)));
      BH = Math.round(BW * 188 / 128);
      box.style.setProperty("--w", BW + "px"); box.style.setProperty("--h", BH + "px"); box.style.setProperty("--t", Math.round(BW * 9 / 128) + "px");
    };
    const render = () => {
      const a = thumb.getBoundingClientRect();
      const x = mix(a.left + a.width / 2, innerWidth / 2, P), y = mix(a.top + a.height / 2, innerHeight / 2 - 6, P), s = mix(a.height / BH, 1, P);
      stage.style.transform = `translate(${x}px,${y}px) scale(${s})`;
      box.style.transform = `rotateX(${rx}deg) rotateY(${ry}deg)`;
      shade.style.cssText = `width:${BW * s * 1.06}px;height:${BW * s * 0.12}px;transform:translate(${x - BW * s * 0.53}px,${y + BH * s / 2 + 6}px);opacity:${P}`;
    };
    const loop = now => {
      raf = 0;
      let more = !!drag;
      if (anim) {  // 떠오르기 · 돌아가기
        const k = clamp((now - anim.t0) / anim.ms, 0, 1), u = anim.back ? (k < .5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2) : 1 - Math.pow(1 - k, 3);
        P = mix(anim.p0, anim.p1, u); ry = ryT = mix(anim.ry0, anim.ry1, u); rx = rxT = mix(anim.rx0, 0, u);
        if (k < 1) more = true; else { const done = anim.done; anim = null; if (done) done(); }
      } else if (!drag) {
        if (Math.abs(spin) > 0.05) { ryT += spin; spin *= 0.93; more = true; } else spin = 0;  // 놓은 뒤 잠깐 더 돎
        ry += (ryT - ry) * 0.22; rx += (rxT - rx) * 0.22;
        if (Math.abs(ryT - ry) + Math.abs(rxT - rx) > 0.05) more = true; else { ry = ryT; rx = rxT; }
      }
      if (dlg && dlg.open) { render(); if (more) kick(); }
    };
    const kick = () => { if (!raf) raf = requestAnimationFrame(loop); };
    const fly = (p1, ry1, back, done) => {
      spin = 0;
      if (still()) { P = p1; ry = ryT = ry1; rx = rxT = 0; anim = null; render(); if (done) done(); return; }
      anim = { t0: performance.now(), ms: back ? 500 : 650, p0: P, p1, ry0: ry, ry1, rx0: rx, back, done }; kick();
    };
    const finish = () => { thumb.parentElement.querySelectorAll("img").forEach(i => { i.style.visibility = ""; }); drag = null; anim = null; cancelAnimationFrame(raf); raf = 0; };
    const close = () => {
      if (!dlg || !dlg.open || (anim && anim.back)) return;
      dlg.classList.remove("on");
      fly(0, 180 + 360 * Math.round((ry - 180) / 360), true, () => { dlg.close(); finish(); });  // 가까운 뒤표지 쪽으로 돌며 제자리로
    };
    const build = () => {
      dlg = document.createElement("dialog");
      dlg.className = "bk3";
      dlg.setAttribute("aria-modal", "true");  // 시집 페이지의 한 칸씩 넘김이 뒤에서 움직이지 않게
      dlg.setAttribute("aria-label", uiText("bk3_open", "책 돌려 보기"));
      const mk = (tag, cls, txt) => { const x = document.createElement(tag); x.className = cls; if (txt) x.textContent = txt; return x; };
      const dim = mk("div", "bk3-dim"), x = mk("button", "bk3-x", "×"), tt = mk("p", "bk3-tt"), h = mk("p", "bk3-h");
      shade = mk("div", "bk3-sh"); stage = mk("div", "bk3-stage"); box = mk("div", "bk3-box");
      ["f", "b", "s", "e", "t", "u"].forEach(c => box.append(mk("i", c)));
      stage.append(box);
      x.type = "button"; x.setAttribute("aria-label", uiText("bk3_close", "닫기"));
      const name = document.getElementById("bx-bt");
      tt.textContent = name ? name.innerText.replace(/[『』«»“”]/g, "").trim() : "";
      h.textContent = matchMedia("(hover: hover) and (pointer: fine)").matches ? uiText("bk3_hint", "끌어서 돌려 보세요 · ← → 키 · Esc 닫기") : uiText("bk3_swipe", "손가락으로 밀어 돌려 보세요");
      dlg.append(dim, shade, stage, x, tt, h);
      document.body.append(dlg);
      x.addEventListener("click", close);
      dlg.addEventListener("cancel", e => { e.preventDefault(); close(); });
      dlg.addEventListener("close", finish);
      dlg.addEventListener("wheel", e => { e.preventDefault(); e.stopPropagation(); }, { passive: false });
      dlg.addEventListener("keydown", e => {
        if (e.key === "Escape" || e.key === "Tab" || e.key === "Enter" || e.key === " ") { e.stopPropagation(); return; }
        const d = { ArrowLeft: [-30, 0], ArrowRight: [30, 0], ArrowUp: [0, 12], ArrowDown: [0, -12] }[e.key];
        e.stopPropagation();
        if (!d || anim) return;
        e.preventDefault(); spin = 0; ryT += d[0]; rxT = clamp(rxT + d[1], -35, 35); kick();
      });
      dlg.addEventListener("pointerdown", e => {
        if (e.button || anim || e.target === x) return;
        drag = { id: e.pointerId, x: e.clientX, y: e.clientY, ry, rx, last: e.clientX, moved: false, out: e.target === dim };
        spin = 0; dlg.setPointerCapture(e.pointerId); dlg.classList.add("drag");
      });
      dlg.addEventListener("pointermove", e => {
        if (!drag || e.pointerId !== drag.id) return;
        const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        if (Math.abs(dx) + Math.abs(dy) > 6) drag.moved = true;
        ry = ryT = drag.ry + dx * 0.5; rx = rxT = clamp(drag.rx - dy * 0.3, -35, 35);
        spin = still() ? 0 : clamp((e.clientX - drag.last) * 0.5, -14, 14); drag.last = e.clientX;
        kick();
      });
      const up = e => {
        if (!drag || e.pointerId !== drag.id) return;
        const tap = !drag.moved && drag.out && e.type === "pointerup";
        drag = null; dlg.classList.remove("drag");
        if (tap) close(); else kick();  // 책 밖 빈 곳을 그냥 누르면 닫힘
      };
      dlg.addEventListener("pointerup", up);
      dlg.addEventListener("pointercancel", up);
    };
    open.addEventListener("click", () => {
      if (!dlg) build();
      if (dlg.open) return;
      size(); P = 0; ry = ryT = 180; rx = rxT = 0;
      dlg.showModal();
      thumb.parentElement.querySelectorAll("img").forEach(i => { i.style.visibility = "hidden"; });
      render();
      void dlg.offsetWidth; dlg.classList.add("on");
      fly(1, 180, false);
    });
    addEventListener("resize", () => { if (dlg && dlg.open) { size(); render(); } }, { passive: true });
    OFF.push(() => { if (dlg) { if (dlg.open) dlg.close(); finish(); dlg.remove(); dlg = null; } });
  })();
  // 랜딩(소개) 페이지 칸 표시(11/16 동원 toss.im "이거 왼쪽에 있는 거 우리 랜딩페이지에 좀 넣어보자" → 시안 기준/브랜드 시안/랜딩목차시안_v1 'A 왼쪽 토스 꼴 (권장)'):
  // 2px 막대(짧게 · 지금 칸만 먹) · 올리면 가리킨 막대가 길어지고 이웃도 물결처럼 · 옆에 칸 이름
  // 넓은 창(1024~)에서만 · 첫 화면 사람 사진 위에서도 보이게 색 뒤집기(mix-blend difference) · 누르면 그 칸으로 · 키보드 초점도 올린 것과 같게
  (() => {
    const me = document.getElementById("me");
    if (!me || !document.querySelector(".tk")) return;
    const names = uiText("si_items", "처음|소개|지금|기록|다음 페이지").split("|");
    const hub = me.classList.contains("hub");
    // 11/24 동원 "예전에 우리 왼쪽에 선으로 되는 것들 … 왜 사라졌어 지금 있어야지" — 소개 허브의 칸으로 되살림: 처음 · 소개 · 연표 · 갈래 문 여섯(메뉴 이름 그대로)
    // 연혁 구간은 왼쪽 연도 롤(.rail)이 같은 몫이라 롤이 떠 있는 동안만 물러남(아래 hide)
    const items = hub
      ? [[names[0], null], [names[1], me], [(me.querySelector(".rail .rk") || {}).textContent || uiText("si_years", "연표"), me.querySelector(".chron")],
         ...[...me.querySelectorAll(".gps")].map(g => [g.dataset.si || "", g])].filter(([n, el], i) => i === 0 || (n && el))
      : names.map((n, i) => [n, [null, me, me.querySelector(".now"), me.querySelector(".rec"), document.querySelector(".nxp")][i]]).filter(([, el], i) => i === 0 || el);
    if (items.length < 3) return;
    const nav = document.createElement("nav");
    nav.className = "si";
    nav.setAttribute("aria-label", uiText("si_label", "이 페이지 칸"));
    const lab = document.createElement("span");
    lab.className = "si-l";
    lab.setAttribute("aria-hidden", "true");
    const as = items.map(([n]) => {
      const a = document.createElement("a");
      a.href = "#";
      a.setAttribute("aria-label", n);
      const b = document.createElement("span");
      b.className = "b";
      a.append(b);
      nav.append(a);
      return a;
    });
    const rail = hub && me.querySelector(".rail");  // 11/24 연도 롤을 뺀 뒤엔 없음 — 칸 표시가 연혁 구간에도 늘 보임
    if (rail) {  // 연도 롤이 뜨면 물러나고 롤이 들어가면 돌아옴
      const hide = () => nav.classList.toggle("off", rail.classList.contains("on") && getComputedStyle(rail).display !== "none");
      new MutationObserver(hide).observe(rail, { attributes: true, attributeFilter: ["class"] });
      addEventListener("resize", hide, { passive: true });
      requestAnimationFrame(hide);
    }
    document.body.append(nav, lab);  // 이름은 칸 표시 밖에 — 색 뒤집기(difference) 없이 먹 글자 + 바탕(첫 화면 글 위에 겹쳐도 깨끗하게)
    const topOf = el => (el ? el.getBoundingClientRect().top + scrollY : 0);
    let pend = false;
    const spy = () => {
      pend = false;
      const y = scrollY + innerHeight * 0.4, end = scrollY + innerHeight >= document.documentElement.scrollHeight - 2;
      let k = 0;
      items.forEach(([, el], i) => { if (topOf(el) <= y) k = i; });
      if (end) k = items.length - 1;  // 맨 아래에 닿으면 마지막 칸(짧은 끝 칸이 화면 40% 줄에 못 닿아도)
      as.forEach((a, i) => { a.classList.toggle("on", i === k); if (i === k) a.setAttribute("aria-current", "location"); else a.removeAttribute("aria-current"); });
      if (nav.classList.contains("hov")) { lab.classList.toggle("dk", darkBehind(lab)); dim(); }  // 12/15 이름 글자색도 바탕 따라 · 누르고 이동하는 동안 — 이름 줄 아래로 지나가는 글도 옅게
    };
    addEventListener("scroll", () => { if (!pend) { pend = true; requestAnimationFrame(spy); } }, { passive: true });
    addEventListener("resize", spy, { passive: true });
    spy();
    // 올림 · 초점(11/16 토스 다시 실측 — 동원 "마우스 오버하는 게 검정색으로 바뀌어야지 · 사이트 다시 보고 차이점"): 가리킨 자리를 가운데로 종 모양 물결 —
    // 거리 d(줄 단위)마다 .35 + .65 × e^(−d²/16.2)(토스 값 1 · .96 · .86 · .72 · .59 · .49) · 가장 가까운 막대는 먹 · 이름은 그 막대 높이 · 막대 끝에서 16px
    // 12/15 동원 "저 막대의 글자 색깔이 검정색이라 잘 안보여 · 화면이 검정색이면 글자가 흰색으로" — 이름 글자(.si-l)는 막대(차이 섞기)와 달리 먹 글자라, 이름 자리 바로 뒤 바탕이 어두우면(바닥글 · 어두운 모드 · 어두운 칸) 흰 글자로
    const darkBehind = el => {
      const r = el.getBoundingClientRect(), x = Math.min(innerWidth - 1, r.left + Math.min(24, r.width / 2)), y = r.top + r.height / 2;
      for (const e of document.elementsFromPoint(x, y)) {
        if (e === el || e.closest(".si")) continue;
        const m = getComputedStyle(e).backgroundColor.match(/rgba?\(([^)]+)\)/);
        if (!m) continue;
        const [R, G, B, A = 1] = m[1].split(",").map(parseFloat);
        if (A < 0.6) continue;
        return (0.2126 * R + 0.7152 * G + 0.0722 * B) < 120;
      }
      return false;
    };
    const wave = (yc, i) => {
      as.forEach((a, j) => { const d = (yc - (j + 0.5)); a.style.setProperty("--s", (0.35 + 0.65 * Math.exp(-(d * d) / 16.2)).toFixed(3)); a.classList.toggle("hv", j === i); });
      lab.textContent = items[i][0];
      const r = as[i].getBoundingClientRect();
      lab.style.top = Math.round(r.top + r.height / 2) + "px";
      lab.classList.toggle("dk", darkBehind(lab));
      lab.classList.add("on");
      nav.classList.add("hov");
      dim();
    };
    // 이름 줄과 겹치는 쪽 글은 올린 동안만 옅게(토스와 달리 우리 첫 화면은 왼쪽 64px부터 글이 있어 이름이 '시집 · 2026' 위에 얹혔음 — 바탕 판은 덮다 남은 글자 조각이 삐져나와 지저분)
    let dimmed = new Set();
    const dim = () => {
      const r = lab.getBoundingClientRect(), now = new Set();
      for (let x = r.left; x <= r.right + 48; x += 12) for (const y of [r.top + 2, r.top + r.height / 2, r.bottom - 2]) {
        const el = document.elementsFromPoint(x, y).find(e => e.closest("main") && e.children.length === 0 && e.textContent.trim());
        if (el) now.add(el);
      }
      dimmed.forEach(e => { if (!now.has(e)) e.classList.remove("si-dim"); });
      now.forEach(e => e.classList.add("si-dim"));
      dimmed = now;
    };
    const calm = () => { as.forEach(a => { a.style.removeProperty("--s"); a.classList.remove("hv"); }); nav.classList.remove("hov"); lab.classList.remove("on"); dimmed.forEach(e => e.classList.remove("si-dim")); dimmed = new Set(); };
    const syncNav = () => {
      nav.inert = nav.classList.contains("off") || !!mm?.classList.contains("vis");
      if (nav.inert && nav.classList.contains("hov")) calm();
    };
    const navVisibility = new MutationObserver(syncNav);
    navVisibility.observe(nav, { attributes: true, attributeFilter: ["class"] });
    if (mm) navVisibility.observe(mm, { attributes: true, attributeFilter: ["class"] });
    syncNav();
    nav.addEventListener("pointermove", e => {
      if (e.pointerType !== "mouse") return;
      const r = nav.getBoundingClientRect(), height = as[0].offsetHeight, row = (r.height - height) / (as.length - 1);
      const yc = (e.clientY - r.top + (row - height) / 2) / row;
      wave(yc, Math.max(0, Math.min(as.length - 1, Math.floor(yc))));
    });
    // 마우스가 떠나면 늘 가라앉음 — 키보드로 옮긴 초점(:focus-visible)일 때만 남김(11/16 동원 "버튼을 누르고 이동한다음에 마우스를 다른 곳에 해도 저게 계속 튀어나와있네" — 누른 막대에 초점이 남아 있었음)
    const kbFocus = () => as.some(a => a.matches(":focus-visible"));
    let inside = false;  // 마우스가 칸 표시 위에 있는 동안은 눌러도 물결 · 이름 그대로 — 빠질 때만 가라앉음(11/16 동원 "클릭해도 계속 남아 있어야지 마우스를 뺄 때 원래대로")
    nav.addEventListener("pointerenter", e => { if (e.pointerType === "mouse") inside = true; });
    nav.addEventListener("pointerleave", () => { inside = false; if (!kbFocus()) calm(); });
    as.forEach((a, i) => {
      a.addEventListener("focus", () => { if (a.matches(":focus-visible")) wave(i + 0.5, i); });
      a.addEventListener("blur", () => setTimeout(() => { if (!inside && !nav.contains(document.activeElement)) calm(); }, 0));
      a.addEventListener("click", e => {
        e.preventDefault();
        if (e.detail) a.blur();  // 마우스로 누르면 초점을 풀어 둠(키보드 Enter는 detail 0 — 초점 그대로)
        const el = items[i][1], up = topOf(el) < scrollY;
        // 12/13 동원 "연표 누르면 이상하게 뜨잖아" — 소개 허브의 칸 표시는 휠 한 번과 같은 자리로(연표 한 장은 화면 가운데 · 전엔 연표 윗선을 화면 맨 위에 붙여 머리 줄이 안개에 가렸음)
        const fine = hub && matchMedia("(hover: hover) and (pointer: fine)").matches, yt = fine && el && el.matches(".chron") && el.querySelector(".yt");
        const to = !el ? 0 : Math.max(0, yt ? topOf(yt) - Math.max(0, (innerHeight - yt.offsetHeight) / 2) : topOf(el) - (up && !fine ? ((document.querySelector("header.top") || {}).offsetHeight || 0) : 0));
        scrollTo({ top: to, behavior: reduce ? "auto" : "smooth" });
      });
    });
  })();

  // 음악 재생 줄(11/17 동원 "GNB에 음악 페이지도 하나 넣자" → 목업 음악페이지시안_v1 'A 목록 + 재생 줄'): 소리 한 칸(<audio>)을 곡마다 바꿔 끼움 —
  // 한 번에 한 곡 · 스스로 재생 없음 · 줄(곡 행)을 누르면 그 곡 가사 · 표지로 바뀌고 재생, 다시 누르면 멈춤 · 처음 누르면 화면 아래 재생 줄이 올라옴 · 다 들으면 다음 곡
  (() => {
    const sec = document.getElementById("music"), dock = sec && sec.querySelector(".ma-dock");
    if (!dock) return;
    const mobileDock = matchMedia("(max-width: 767px)");
    const syncDockHeight = () => {
      const height = mobileDock.matches && !dock.hidden ? dock.offsetHeight : 0;
      if (height) H.style.setProperty("--dock-h", height + "px");
      else H.style.removeProperty("--dock-h");
    };
    if ("ResizeObserver" in window) {
      const observer = new ResizeObserver(syncDockHeight);
      observer.observe(dock);
      OFF.push(() => observer.disconnect());
    }
    on(mobileDock, "change", syncDockHeight);
    syncDockHeight();
    OFF.push(() => H.style.removeProperty("--dock-h"));
    const au = dock.querySelector("audio"), rows = [...sec.querySelectorAll(".ma-ol li")];
    const btn = dock.querySelector(".mu-pl"), now = dock.querySelector(".ma-now"), cur = dock.querySelector(".ma-cur"), dur = dock.querySelector(".ma-dur"), seek = dock.querySelector(".ma-seek");
    const IC = { p: sec.dataset.icPlay, s: sec.dataset.icPause }, LB = { p: sec.dataset.play, s: sec.dataset.pause };
    const fmt = t => (t = Math.max(0, Math.floor(t || 0)), Math.floor(t / 60) + ":" + String(t % 60).padStart(2, "0"));
    const name = r => r.querySelector(".ma-ti").firstChild.textContent.trim();
    let k = -1, dragging = false;
    if (!dock.hidden) document.documentElement.classList.add("mu-on");  // 뒤로 와서 Turbo가 적어 둔 화면(재생 줄이 올라온 채)을 되살린 때 — 떠날 때 뗀 표시를 다시
    const paint = () => {
      const on = !au.paused;
      rows.forEach((r, i) => { const b = r.querySelector(".mu-pl"), p = on && i === k; b.innerHTML = p ? IC.s : IC.p; b.classList.toggle("on", p); b.setAttribute("aria-label", (p ? LB.s : LB.p) + ": " + name(r)); });
      btn.innerHTML = on ? IC.s : IC.p; btn.classList.toggle("on", on); btn.setAttribute("aria-label", on ? LB.s : LB.p);
    };
    // 11/23 음악 v3(시안 음악페이지시안_v3/AD_합침): 판 — 재생하면 그 곡이 든 판(.ma)의 레코드판이 표지 뒤에서 나와(.out) 돎(.play) · 멈추면 그 각도에서 섬
    // 가사 따라가기 — 줄 시간표가 있는 곡(.ma-ly.fol)만: 지금 시각의 줄만 먹(.act) · 그 줄이 창 위 35% 자리로 미끄러짐 · 줄을 누르면 그 자리부터 재생
    let lk = -1;
    const lyOf = i => sec.querySelector('.ma-ly.fol[data-i="' + i + '"]');
    const center = (box, j, act) => {
      const ls = [...box.querySelectorAll(".ma-ln")], L = ls[Math.max(0, j)], lt = box.querySelector(".ma-lt"), lw = box.querySelector(".ma-lw");
      if (!L || !lt || !lw) return;
      lt.style.transform = "translateY(" + (lw.clientHeight * .35 - L.offsetTop - L.offsetHeight / 2) + "px)";
      ls.forEach((l, n) => l.classList.toggle("act", act && n === j));
    };
    const follow = () => {
      const box = k >= 0 && lyOf(k);
      if (!box) return;
      const ls = [...box.querySelectorAll(".ma-ln")];
      let j = -1;
      ls.forEach((l, n) => { if (au.currentTime >= +l.dataset.t) j = n; });
      if (j !== lk) { lk = j; center(box, Math.max(0, j), j >= 0); }
    };
    const spin = () => sec.querySelectorAll(".ma").forEach(m => m.classList.toggle("play", !au.paused && k >= 0 && m === rows[k].closest(".ma")));
    const pick = i => {  // 가사 · 표지 · 고른 줄 표시만(소리는 그대로) — 앨범마다 한 판이라 그 곡이 든 판 안에서만 바꿈(11/17 앨범 꼴)
      const box = rows[i].closest(".ma"), c = rows[i].dataset.cover, cv = box.querySelector(".ma-cv"), lb = box.querySelector(".ma-vy b");
      box.querySelectorAll(".ma-ol li").forEach(r => r.classList.toggle("sel", r === rows[i]));
      box.querySelectorAll(".ma-ly").forEach(l => { l.hidden = +l.dataset.i !== i; });
      if (cv) cv.innerHTML = c ? '<img src="' + c + '" alt="" decoding="async">' : "";
      if (lb) lb.style.backgroundImage = c ? 'url("' + c + '")' : "";
      lk = -1;
      const ly = lyOf(i);
      if (ly) center(ly, 0, false);
    };
    const load = i => {
      k = i; pick(i);
      au.src = rows[i].dataset.src; now.textContent = name(rows[i]); cur.textContent = "0:00"; dur.textContent = rows[i].querySelector(".mu-tm").textContent; seek.value = 0;
      if ("mediaSession" in navigator) try { navigator.mediaSession.metadata = new MediaMetadata({ title: name(rows[i]), artist: document.querySelector(".top .logo") ? document.querySelector(".top .logo").textContent : "" }); } catch (e) { /* 없는 브라우저 */ }
    };
    const play = i => {
      if (i !== k) load(i);
      else if (!au.paused) { au.pause(); return; }
      if (dock.hidden) { dock.hidden = false; document.documentElement.classList.add("mu-on"); syncDockHeight(); }
      const p = au.play(); if (p && p.catch) p.catch(() => paint());
    };
    rows.forEach((r, i) => r.addEventListener("click", e => { if (e.target.closest("a")) return; play(i); }));
    btn.addEventListener("click", () => (k < 0 ? play(0) : au.paused ? play(k) : au.pause()));
    ["play", "pause", "ended"].forEach(v => au.addEventListener(v, paint));
    ["play", "pause", "ended"].forEach(v => au.addEventListener(v, spin));
    au.addEventListener("play", () => { if (k >= 0) rows[k].closest(".ma").classList.add("out"); });
    au.addEventListener("timeupdate", follow);
    au.addEventListener("seeked", follow);
    sec.querySelectorAll(".ma-ly.fol").forEach(ly => {
      const i = +ly.dataset.i;
      if (!ly.hidden) center(ly, 0, false);
      ly.querySelectorAll(".ma-ln").forEach(l => l.addEventListener("click", () => {
        const t = +l.dataset.t, go = () => { au.currentTime = t; follow(); };
        if (i !== k) { play(i); if (au.readyState >= 1) go(); else au.addEventListener("loadedmetadata", go, { once: true }); }
        else { go(); if (au.paused) play(k); }
      }));
    });
    addEventListener("resize", () => { const ly = k >= 0 && lyOf(k); if (ly) { const j = lk; lk = -2; if (j >= 0) center(ly, j, true); else center(ly, 0, false); lk = j; } });
    au.addEventListener("loadedmetadata", () => { const d = fmt(Math.round(au.duration)); if (!rows[k].querySelector(".mu-tm").textContent) rows[k].querySelector(".mu-tm").textContent = d; dur.textContent = rows[k].querySelector(".mu-tm").textContent; /* 길이는 목록과 같은 값(빌드는 반올림) */ });
    au.addEventListener("timeupdate", () => { if (dragging || !au.duration) return; cur.textContent = fmt(au.currentTime); seek.value = Math.round(au.currentTime / au.duration * 1000); seek.style.setProperty("--p", seek.value / 10 + "%"); });
    au.addEventListener("ended", () => { if (k + 1 < rows.length) play(k + 1); });
    seek.addEventListener("input", () => { dragging = true; seek.style.setProperty("--p", seek.value / 10 + "%"); if (au.duration) cur.textContent = fmt(seek.value / 1000 * au.duration); });
    seek.addEventListener("change", () => { dragging = false; if (au.duration) au.currentTime = seek.value / 1000 * au.duration; });
    if ("mediaSession" in navigator) try {
      navigator.mediaSession.setActionHandler("nexttrack", () => k + 1 < rows.length && play(k + 1));
      navigator.mediaSession.setActionHandler("previoustrack", () => k > 0 && play(k - 1));
    } catch (e) { /* 없는 브라우저 */ }
    const h = location.hash.match(/^#mu(\d+)$/);  // 찾기 결과 · 공유 주소(#mu3)로 오면 그 곡을 골라 둠(재생은 누를 때)
    if (h) { const i = rows.findIndex(r => r.id === "mu" + h[1]); if (i >= 0) pick(i); }
  })();
  // 링크 쪽지(11/19 UX 7차 동원 버튼 '링크 쪽지' — Gwern 링크 미리보기 · 시안 UX일곱째시안_v1/N1): 컴퓨터(마우스)에서 바닥글 '둘러보기' · '시집' 링크에
  // 0.35초 올려 두면 그 페이지의 그림 · 한 줄이 작은 쪽지로 뜨고 떠나면 사라짐. 글 · 그림은 메가 메뉴(.mm-in — 페이지마다 한 줄 + 칸 그림)를 그대로 읽음:
  // 따로 적은 글이 없어 메뉴를 고치면 같이 바뀜 · 링크와 같은 주소의 칸 그림이 먼저, 없으면 그 페이지 첫 그림 · 그림 없는 페이지는 글만 · 화면 읽기에는 숨김
  if (matchMedia("(hover: hover) and (pointer: fine)").matches) (() => {
    const panes = [...document.querySelectorAll(".mm-in[data-pg]")];
    if (!panes.length) return;
    const tip = document.createElement("div");
    tip.className = "lpop"; tip.hidden = true; tip.setAttribute("aria-hidden", "true");
    document.body.append(tip);
    const abs = h => { try { const u = new URL(h, location.href); return u.pathname + u.hash; } catch (e) { return h; } };
    const pageOf = a => { const p = new URL(a.href, location.href).pathname.replace(/^\/(en|ja|ru|es|fr)\//, "/"); return p.split("/").filter(Boolean)[0] || ""; };
    let tm = 0, cur = null;
    const hide = () => { clearTimeout(tm); cur = null; tip.classList.remove("on"); tm = setTimeout(() => { if (!cur) tip.hidden = true; }, 200); };
    // 11/21 동원 "교보문고에서 사기에서는 카드가 안나온다" · "개인정보 처리방침이나, 쿠키 설정도" · "연락하기도" — 메뉴 칸이 없는 링크는 빌드가 단 data-lp 한 줄(+ data-lp-pg 그 메뉴 칸 그림)
    const show = a => {
      const own = a.dataset.lp, pane = panes.find(p => p.dataset.pg === (own ? a.dataset.lpPg : pageOf(a)));
      if (!pane && !own) return;
      const cards = pane ? [...pane.querySelectorAll(".mm-c")] : [], me = a.href ? abs(a.getAttribute("href")) : "";
      const pic = (cards.find(c => abs(c.getAttribute("href")) === me && c.querySelector("img")) || (own && cards.find(c => c.querySelector(".mm-ct img"))) || cards.find(c => c.querySelector("img")) || {}).querySelector?.("img");
      const line = own || (pane.querySelector("p.sr") || {}).textContent || "";
      tip.textContent = "";
      if (pic) {
        const ph = document.createElement("span"), im = document.createElement("img");
        ph.className = "ph" + (pic.closest(".mm-ct") ? " ct" : ""); im.alt = ""; im.decoding = "async"; im.src = pic.currentSrc || pic.getAttribute("src") || pic.dataset.src;
        ph.append(im); tip.append(ph);
      }
      const tx = document.createElement("span"), b = document.createElement("b"), s = document.createElement("span");
      b.textContent = a.textContent.replace(/\s*[↗↓→]\s*$/, "").trim(); s.textContent = line.trim();
      tx.append(b, s); tip.append(tx);
      tip.hidden = false;
      // 11/21 동원 "둘러보기 항목을 볼 거니까, 팝업창 나오는거 아래보다는 오른쪽에" — 링크 오른쪽 16px · 링크 줄 가운데에 맞춤(아래 이웃 링크를 덮지 않음) ·
      // 오른쪽이 모자라면(맨 오른쪽 단) 왼쪽 · 둘 다 모자라면 전처럼 아래 · 위
      const r = a.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight, G = 16;
      const midTop = Math.min(Math.max(8, r.top + r.height / 2 - h / 2), innerHeight - h - 8);
      let left, top;
      if (r.right + G + w <= innerWidth - 8) { left = r.right + G; top = midTop; }
      else if (r.left - G - w >= 8) { left = r.left - G - w; top = midTop; }
      else { left = Math.min(Math.max(8, r.left), innerWidth - w - 8); top = r.bottom + 8 + h <= innerHeight - 8 ? r.bottom + 8 : Math.max(8, r.top - 8 - h); }
      tip.style.left = Math.round(left) + "px";
      tip.style.top = Math.round(top) + "px";
      requestAnimationFrame(() => { if (cur === a) tip.classList.add("on"); });
    };
    document.querySelectorAll(".foot .fcols a:not([target]), .foot .fcols [data-lp]").forEach(a => {
      if (!a.dataset.lp && (!/^(\.\.\/|[a-z]|$)/.test(a.getAttribute("href") || "") || a.getAttribute("href").startsWith("http") || a.getAttribute("href").startsWith("mailto"))) return;
      a.addEventListener("mouseenter", () => { clearTimeout(tm); cur = a; tm = setTimeout(() => cur === a && show(a), 350); });
      a.addEventListener("mouseleave", hide);
      a.addEventListener("click", hide);
    });
    addEventListener("scroll", hide, { passive: true });
  })();

  // 처리방침을 갈아 끼워 열었을 때(11/21 4단계) — 쪽 안 짧은 스크립트(build.py PPV_JS · PPB_JS)는 처음 받을 때만 돌므로 같은 일을 여기서:
  // 시행일 · 언어 고르개는 하나만 열림 · 바깥 누름 · Esc로 닫힘 / '돌아가기'는 우리 사이트에서 왔으니 뒤로 가기(보던 자리까지)
  if (via) {
    const D = [...document.querySelectorAll(".ppv-d")];
    D.forEach(d => d.addEventListener("toggle", () => { if (d.open) D.forEach(x => { if (x !== d) x.open = false; }); }));
    if (D.length) {
      docOn("click", ev => D.forEach(d => { if (d.open && !d.contains(ev.target)) d.open = false; }));
      docOn("keydown", ev => { if (ev.key === "Escape") D.forEach(d => { if (d.open) { d.open = false; d.querySelector("summary").focus(); } }); });
    }
    document.querySelectorAll(".ppt .ppb,.pp .back .buy").forEach(a => a.addEventListener("click", ev => {
      if (ev.button || ev.metaKey || ev.ctrlKey || ev.shiftKey || history.length < 2) return;
      ev.preventDefault(); history.back();
    }));
  }
  return () => {  // 떼기 — Turbo가 다음 페이지 body를 넣기 바로 앞(turbo:before-render)
    dead = true; AC.abort(); IV.forEach(i => clearInterval(i)); OB.forEach(o => o.disconnect());
    OFF.forEach(f => { try { f(); } catch (x) { /* 하나가 못 떼도 나머지는 뗌 */ } });
    H.classList.remove("sr-on", "pv-on", "mnu-on", "mini-used", "thx", "intro", "opened", "vx-lock", "bx-lock", "mu-on");  // 이 페이지 창 · 장면이 <html>에 남긴 표시(<html>은 페이지가 바뀌어도 그대로라)
    H.style.overflow = ""; H.style.removeProperty("--rbar-y"); delete H.dataset.srBack;
  };
  };
  let stop = boot();
  const H = document.documentElement;
  // ── Turbo 붙임(turbo.js가 있는 페이지만 — 메뉴 페이지 여덟 · 처리방침(지난 판 포함) · 404, 여섯 판 · 11/21 4단계부터 언어 바꾸기도)
  const T = window.Turbo;
  if (!T || !T.session) return;
  const PG = /^\/(?:(?:en|ja|ru|es|fr)\/)?(?:(?:book|photo|video|music|rococo|guestbook|contact|privacy(?:\/\d{4}-\d\d-\d\d)?)\/)?$/;  // 갈아 끼우는 곳 — 메뉴 페이지 · 처리방침(지난 판), 여섯 판(11/21 — 1단계 소개 · 시집 → 2단계 메뉴 → 4단계 처리방침 · 언어)
  const ok = url => {
    let to; try { to = new URL(url, location.href); } catch (x) { return false; }
    if (to.origin !== location.origin || !PG.test(to.pathname) || !document.querySelector('meta[name="ndw-build"]')) return false;  // 지금 페이지도 갈아 끼울 수 있는 꼴(머리 표시 — 404 포함)
    // 같은 페이지 안(# · ?)은 브라우저대로 · 지금 페이지를 가리키는 맨 링크(첫 화면에서 로고 · 지금 메뉴)는 갈아 끼움 — 12/12 동원 "로고 누르면 마우스가 원복" · "홈 화면 랜딩페이지가 나오게 해야지"
    // (전에는 새로 받아 마우스를 움직이기 전까지 점 대신 기본 화살표가 남았음)
    if (to.pathname === location.pathname && (to.search || to.href.includes("#"))) return false;
    if (history.state && history.state.layer) return false;  // 찾기 · 사진 창이 쌓은 기록 위에서는 새로 받음
    if (/\/book\/$/.test(to.pathname) && !H.classList.contains("seen")) { try { if (!localStorage.getItem("door")) return false; } catch (x) { return false; } }  // 시집 첫 방문의 문 장면은 새로 받아야 나옴
    return true;
  };
  T.config.forms.mode = "off";  // 폼(방명록 · 찾기)은 지금처럼 — Turbo가 가로채지 않음
  T.config.drive.progressBarDelay = 1e9;  // 위 파란 줄 대신 우리 '느린 쪽 이동' 고리(0.4초)
  document.addEventListener("turbo:click", e => { if (!ok(e.detail.url)) e.preventDefault(); });  // 막으면 브라우저가 보통대로 새 페이지를 받음
  document.addEventListener("turbo:before-visit", e => { if (!ok(e.detail.url)) { e.preventDefault(); location.href = e.detail.url; } });
  document.addEventListener("turbo:before-prefetch", e => { if (!ok(e.target.href)) e.preventDefault(); });  // 미리 받기도 두 페이지 사이만(나머지는 speculationrules가 맡음)
  // 뒤로 · 앞으로: 같은 페이지 안 기록(찾기 · 사진 창 · 책 #back이 쌓은 칸)은 Turbo가 손대지 않게 — 손대면 페이지를 다시 그리거나 기록 칸을 바꿔 써서 창 닫기가 안 됨.
  // 다른 페이지인데 Turbo 표시가 없는 칸(문 · 창이 쌓은 칸)이면 그 주소로 다시 그림
  const hist = T.session.history;
  if (hist && hist.onPopState) {
    window.removeEventListener("popstate", hist.onPopState, false);
    window.addEventListener("popstate", e => {
      const was = T.session.view.lastRenderedLocation, now = new URL(location.href);
      const same = was && was.pathname === now.pathname && was.search === now.search;
      if (same) return;
      if (!(e.state && e.state.turbo)) { if (PG.test(now.pathname)) T.visit(now.href, { action: "replace" }); else location.reload(); return; }
      hist.onPopState(e);
    }, false);
  }
  let gen = 0;  // 빠르게 두 번 넘기면 앞 것의 늦은 붙임은 건너뜀
  // Turbo가 여는 같은 문서 View Transition을 잡아 둠(끝난 뒤 다시 붙이려고) — 테마 바꾸기 등 다른 쓰임은 그대로 지나감
  let lastVT = null;
  if (document.startViewTransition) {
    const sVT = document.startViewTransition.bind(document);
    document.startViewTransition = (...a) => { const t = sVT(...a); lastVT = t; t.finished.then(() => { if (lastVT === t) lastVT = null; }, () => { if (lastVT === t) lastVT = null; }); return t; };
  }
  document.addEventListener("turbo:before-render", e => {
    gen++; stop(); stop = () => {};
    // 동의 창은 같은 판끼리만 그대로 남김 — 다른 판(언어 바꾸기)이면 그 판의 새 창을 받음(consent.js가 새 창에 다시 붙음)
    const cz0 = document.getElementById("cz"), cz1 = e.detail.newBody && e.detail.newBody.querySelector("#cz");
    if (cz0 && cz1 && cz0.dataset.lang !== cz1.dataset.lang) cz1.removeAttribute("data-turbo-permanent");
    // 11/23 동원 "gnb 옮길 때 공 안 튀기는데?" — 기능(점 · 밑줄 만들기)은 넘김 효과가 끝난 뒤에 붙여(11/21 c25fcfe9 — 끊김 고침) 효과가 새 페이지를 찍는 순간 점이 없었음
    // → 점이 옆으로 건너가지 못하고 옛 자리에서 튀고 새 자리에 그냥 나타남(웨일 실측 — group(ndw-dot) 움직임 없음 · new(ndw-ul) 없음) → 새 body의 메뉴에 점 · 밑줄을 미리 그 자리에(메뉴 자리는 페이지마다 같아 지금 화면에서 잼)
    const nv0 = document.querySelector(".top nav"), nv1 = e.detail.newBody && e.detail.newBody.querySelector(".top nav");
    const a1 = nv1 && !nv1.querySelector(":scope > .dt") && nv1.querySelector('a[aria-current="page"]:not(.cta)'), a0 = a1 && nv0 && nv0.querySelector(`a[data-pg="${a1.dataset.pg || ""}"]`);
    if (a0 && a0.offsetWidth) {
      const w = a0.offsetWidth - (parseFloat(getComputedStyle(a0).letterSpacing) || 0), ul = document.createElement("i"), dt = document.createElement("i");
      ul.className = "ul on"; dt.className = "dt on"; ul.setAttribute("aria-hidden", "true"); dt.setAttribute("aria-hidden", "true");
      ul.style.width = w + "px"; ul.style.transform = `translate(${a0.offsetLeft}px, 0px)`;
      dt.style.transform = `translate(${a0.offsetLeft + w / 2 - 2}px, ${a0.offsetTop}px)`;
      nv1.append(ul, dt);
    }
    H.classList.add("js");  // 처리방침 · 404(머리 시작 줄이 짧아 js · 글자 크기 표시가 없음)에서 메뉴 페이지로 올 때도 메뉴 페이지 머리 시작 줄과 같게
    try {
      if (localStorage.getItem("door")) H.classList.add("seen");  // 머리 시작 줄이 새로 받을 때 붙이던 '다시 온 방문' 표시 — 갈아 끼울 때도 같게
      const fs = localStorage.getItem("fs"); if (fs === "l" || fs === "xl") H.setAttribute("data-fs", fs);
    } catch (x) { /* 저장소를 막은 브라우저 */ }
  });
  // 갈아 끼운 바로 다음 화면에서 다시 붙임(turbo:render는 처음 열 때는 안 옴) — turbo:load는 넘김 효과(0.5초)가 끝난 뒤라 그동안 기능이 비었음 ·
  // 한 화면 늦추는 것은 Turbo가 스크롤 자리(맨 위 · 되살림)를 정한 뒤에 붙이려고
  document.addEventListener("turbo:render", () => {
    reveal();
    const g = gen;
    // 11/21 동원 "페이지 옮기면 공 튀어오르는 거 지금은 끊기는데?" — 다시 붙이기(main.js 전체)를 넘김 효과(점 0.45초 튐) 도중에 하면 그 사이 화면 그리기가 막혀 점이 끊김
    // → 넘김 효과가 끝난 뒤에 붙임(효과가 없으면 다음 화면) · 그동안 기능은 잠깐 비지만 손이 닿기 전에 붙음
    const vt = lastVT;
    const run = () => { if (g !== gen) return;
      stop = boot(true);
      const m = document.getElementById("main");
      if (m) { if (!m.hasAttribute("tabindex")) m.setAttribute("tabindex", "-1"); m.focus({ preventScroll: true }); }  // 읽기 도구 · 키보드가 새 본문 처음에서 시작
      ann.textContent = document.title;  // 읽기 도구에 '페이지 바뀜' 알림(새 페이지 제목)
    };
    if (vt && vt.finished) vt.finished.then(run, run); else window.requestAnimationFrame(run);
  });
  // 페이지 열림 토스식(11/19 동원 버튼 "C 토스식 차례로 또렷") — 새로 받을 때는 머리 스크립트(pagereveal)가 하던 것을 갈아 끼울 때도 같은 값으로
  const reveal = () => {
    if (H.classList.contains("intro") || H.getAttribute("data-motion") === "reduce" || matchMedia("(prefers-reduced-motion: reduce)").matches || !document.startViewTransition) return;
    const vh = innerHeight, seen = [], L = [];
    document.querySelectorAll("main h1,main h2,main h3,main p,main li,main img,main canvas,main figure,main dt,main dd").forEach(el => {
      if (el.closest(".xs-st")) return;  // 12/8 인스타그램 색 띠 사진은 띠 쪽 열림(왼쪽 끝 → 오른쪽 끝 물결)이 따로 함
      for (let q = el.parentElement; q; q = q.parentElement) if (seen.indexOf(q) >= 0) return;
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2 || r.top > vh || r.bottom < 0) return;
      seen.push(el); L.push([r.top, r.left, el]);
    });
    L.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    L.slice(0, 10).forEach((x, i) => x[2].animate([{ opacity: 0, filter: "blur(8px)" }, { opacity: 1, filter: "blur(0)" }], { duration: 600, delay: i * 60, easing: "cubic-bezier(.333,.667,.667,1)", fill: "backwards" }));
  };
  const ann = document.createElement("p");
  ann.className = "sr"; ann.setAttribute("aria-live", "polite"); ann.id = "ndw-ann";
  document.body.append(ann);
  document.addEventListener("turbo:before-render", e => { ann.textContent = ""; e.detail.newBody.append(ann); });
})();
