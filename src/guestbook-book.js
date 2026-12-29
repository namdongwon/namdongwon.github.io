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
    const write = (id, token, waiting = false) => {  // waiting: 보냈지만 아직 답을 못 받은 글
      if (token) cache.set(id, token);
      else cache.delete(id);
      const value = loaded();
      value.tokens = Object.assign(Object.create(null), value.tokens);
      if (token) value.tokens[id] = token;
      else delete value.tokens[id];
      if (!Object.keys(value.tokens).length) delete value.tokens;
      if (waiting) value.pending = id;
      else if (value.pending === id) delete value.pending;
      try { localStorage.setItem(key, JSON.stringify(value)); return true; }
      catch { return false; }
    };
    return { get, write, pending: () => loaded().pending };
  }

  // 12/30 글 번호와 지우기 열쇠를 보내기 전에 여기서 만들어요 — 답을 못 받아도(떠남 · 12초 넘김) 실린 글을 지울 수 있게
  function newIdentity() {
    const bytes = crypto.getRandomValues(new Uint8Array(48));
    bytes[6] = bytes[6] & 15 | 64;
    bytes[8] = bytes[8] & 63 | 128;
    const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
    return { id: hex.slice(0, 32).replace(/^(.{8})(.{4})(.{4})(.{4})/, "$1-$2-$3-$4-"), deleteToken: hex.slice(32) };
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
    let submitting = false, attempt = null;  // attempt: 답을 못 받은 글 — 같은 글을 다시 보내면 같은 번호로 보내 한 편만 실림
    // 12/19 동원 '안내 칸(동의하고 글 보기) 굳이 있어야 하나' → 없앰: 책을 열면 글을 바로 불러옴(처리방침 ③ — 글을 볼 때 접속 정보가 Cloudflare Workers로 처리 · 동의는 글을 남길 때 체크칸 하나). 12/17 L1(열 때 연결 막기)을 되돌린 것
    let reading = false, readState = "loading", pending = null, confirmation = null, gesture = null, skipTap = false;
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
      if (originalConsent.checked) originalConsent.removeAttribute("aria-invalid");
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
      // 12/29 전체 점검 — 목록을 못 읽은 동안엔 방금 남긴 내 글만 펼쳐 '이게 전부'처럼 보이지 않게(불러오는 중 · 실패 + 다시 시도)
      if (readState !== "ready") {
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

    function savedDraft() {
      try { return String(JSON.parse(localStorage.getItem("gb-draft"))?.t || "").trim(); }
      catch { return ""; }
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
        const landed = !submitting && posts.find(post => post.id === local.pending());
        if (landed) {  // 답을 못 받았던 글이 실려 있음 — 남은 임시 글이 같은 글이면 비움(다시 보내지 않게)
          local.write(landed.id, local.get(landed.id));
          if ((originalInput.value.trim() || savedDraft()) === landed.text) {
            originalForm.reset();
            send.disabled = true;
          }
        }
        const marker = get("gb3-hidden");
        marker.hidden = older ? marker.hidden && !isHidden : !isHidden;
        prompt.textContent = strings.promptHero;
        rebuild({ id, latestPage: !older });
        if (older) move(all ? 0 : index - step());
      } catch {
        if (!signal.aborted) {
          if (!older) {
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
    async function publish(text, turnstile, hp) {
      if (attempt?.text !== text) attempt = { ...newIdentity(), text, unsure: false };
      const { id, deleteToken } = attempt;
      local.write(id, deleteToken, true);
      let result;
      try {
        result = await request("/posts", "POST", {
          text, lang: document.documentElement.lang, consent: true, turnstile, hp, id, deleteToken,
        });
        if (!/^[\w-]{1,72}$/.test(result?.id || "") || typeof result.deleteToken !== "string" || !result.deleteToken) {
          throw new Error("response");
        }
      } catch (error) {
        const refused = error.status >= 400 && error.status < 500;
        if (!refused) attempt.unsure = true;  // 실렸을 수도 있음 → 열쇠를 남김
        else if (!attempt.unsure) {
          local.write(id, null);
          attempt = null;
        } else if (error.status === 409) attempt = null;
        throw error;
      }
      if (result.id !== id) local.write(id, null);  // 옛 서버는 번호 · 열쇠를 스스로 만듦
      attempt = null;
      return { id: result.id, saved: local.write(result.id, result.deleteToken) };
    }
    async function submit() {
      if (submitting) return;
      const form = originalForm, input = originalInput, checkbox = originalConsent, message = originalMsg;
      const text = input.value.trim();
      delete form.dataset.gb3Toasted;  // 다음 안내(동의 · 빈 글)는 칸 곁에 보이게
      const ready = () => {
        const failure = validate(text, checkbox);
        if (!failure) {
          checkbox.removeAttribute("aria-invalid");
          return true;
        }
        message.textContent = strings[failure];
        const control = failure === "needConsent" ? checkbox : input;
        control.setAttribute("aria-invalid", "true");
        control.focus({ preventScroll: true });
        return false;
      };
      if (!ready()) return;
      settle();
      submitting = true;
      send.disabled = true;
      input.readOnly = true;
      originalForm.dataset.workerReady = "0";
      showProgress("checking");
      try {
        const token = await challenge(form.querySelector(".gb3-challenge"), zone.dataset.sitekey, signal);
        // 확인을 기다리는 중에도 체크를 풀 수 있어 전송 직전에 다시 확인한다.
        if (signal.aborted || !ready()) { hideToast(); return; }
        showProgress("publishing");
        const { id, saved } = await publish(text, token, form.elements._gotcha?.value || "");
        if (signal.aborted) return;
        const post = { id, text };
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
        if (readState === "failed") load();  // 12/29 전체 점검 — 앞서 목록을 못 읽었으면 다시 읽어 봄(또 실패하면 '다시 시도'가 남음)
        status.textContent = saved ? "" : strings.storage;  // 읽어 주기용(화면엔 토스트) · 성공 말은 토스트 한 곳만
        scrollToBook();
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
    // 12/29 '4건 다' 3 — 판권면 '글자'(data-fs)를 바꾸면 장을 다시 나눔(글씨만 키우면 긴 글이 장 밖으로 넘침)
    if ("MutationObserver" in window) {
      const sized = new MutationObserver(() => reflow(true));
      sized.observe(document.documentElement, { attributes: true, attributeFilter: ["data-fs"] });
      signal.addEventListener("abort", () => sized.disconnect(), { once: true });
    }
    on(desktop, "change", () => reflow(true));
    on(motion, "change", () => { if (!effects()) settle(); });
    signal.addEventListener("abort", () => { clearTimeout(pending); }, { once: true });
    document.fonts?.ready.then(() => reflow(true));
    load();
  };
})();
