/* 동의 창(11/1 동원 "고야드 식으로 하긴 하는데 좀 정확히 따라해봐" · 버튼 "안 1 — 고야드 문구 바탕") — GA4는 동의한 방문만 셈.
   세 단계(고야드 · Didomi와 같은 길): 첫 창 .cz-1('모두 수락' · '쿠키 설정' · 바깥 누르기 · Esc는 거절 — 12/28) → 동의 관리 .cz-2 → '파트너 보기' 파트너 선택 .cz-3
   고른 것은 이 기기 localStorage 'consent-ga'에만 {p1 콘텐츠 성과 측정, p2 기기에 정보 저장 및/또는 액세스, g Google Analytics Products, (c Clarity), (f Cloudflare Web Analytics — 12/17), at 고른 때, v 동의 문구 판 번호(11/19)}
   GA4는 p1 · p2 · g가 모두 동의일 때, namdongwon.com 주소에서만 받음
   창은 고르기 전에만 저절로 뜸(namdongwon.com · 이 맥 시험은 ?consent=show) · 시집 쪽 첫 방문은 문 장면이 끝난 뒤 · 처리방침 쪽은 저절로 뜨지 않음(읽고 고르시게)
   사람에게 보일 글자는 쪽 HTML(ui.json cz_…)에만 — 글꼴 줄이기가 쪽에서 글자를 모음 */
(() => {
  // 11/21 페이지 이어 받기(Turbo): 이 파일은 처음 한 번만 돌고, 동의 창(#cz)은 같은 판끼리는 그대로 남음(build.py data-turbo-permanent) ·
  // 다른 판으로 가거나(언어 바꾸기) 창이 없던 페이지(404)에서 오면 새 창이 들어오므로 그때 그 창에 다시 붙임(setup) — GA4를 받았는지(st)는 한 번만 셈
  const st = window.__ndwCz || (window.__ndwCz = { loaded: false, loadedC: false, loadedF: false, analyticsGranted: false, first: location.href });
  const KEY = "consent-ga";
  let unsaved = null;  // 저장 실패 당시의 값이 그대로인 동안만 이번 문서의 선택을 유지
  const stored = () => { try { return localStorage.getItem(KEY); } catch { return undefined; } };
  const canSendAnalytics = () => st.analyticsGranted && st.loaded && typeof window.gtag === "function";
  let api = null;
  const setup = w => {
  const H = document.documentElement, id = w.dataset.ga, cid = w.dataset.clarity || "";  // cid: Microsoft Clarity(11/3 — 파트너 줄 'M', 비면 파트너 하나 그대로)
  const fid = w.dataset.cf || "";  // fid: Cloudflare Web Analytics 비콘 토큰(12/17 — 파트너 줄 'C' · 제28조의8 제1항 제1호 별도 동의 · 쪽 HTML에는 비콘 줄이 없음)
  const KEYS = ["p1", "p2", "g", ...(cid ? ["c"] : []), ...(fid ? ["f"] : [])];
  const box = [w.querySelector(".cz-1"), w.querySelector(".cz-2"), w.querySelector(".cz-3")];
  const live = /^(www\.)?namdongwon\.com$/.test(location.hostname) && !navigator.webdriver;
  H.classList.add("cz-js");  // 바닥글 · 처리방침의 '쿠키 설정'은 이 파일이 돌 때만 보임
  const read = () => {
    const raw = stored();
    if (unsaved && (raw === undefined || raw === unsaved.previous)) return unsaved.choice;
    unsaved = null;  // 복원 전에 다른 탭이 바꾼 값은 storage 이벤트를 놓쳐도 다시 읽는다.
    try { const v = JSON.parse(raw); return v && typeof v === "object" ? v : null; } catch (x) { return null; }
  };
  const write = v => {
    try { localStorage.setItem(KEY, JSON.stringify(v)); unsaved = null; }
    catch (x) { unsaved = { choice: v, previous: stored() }; }
  };
  const ok = v => v?.p1 === true && v.p2 === true && v.g === true;
  const okC = v => !!(cid && v && v.p1 === true && v.p2 === true && v.c === true);  // Clarity도 두 목적 + 그 파트너를 인증했을 때만
  const okF = v => !!(fid && v && v.p1 === true && v.p2 === true && v.f === true);  // Cloudflare도 같음 — 옛 저장 값(f 없음)은 동의로 치지 않음
  let saved = read(), draft = {}, back = null;
  // 꼬리표 지우기(11/1 관리 화면 세션이 찾음 — GA4로 바뀌며 main.js의 GoatCounter 조건에 묶여 꺼져 있었음): 꼬리표 링크(utm_source · utm_medium · utm_campaign)를 받은 사람이
  // 주소창 주소를 다시 퍼뜨려도 같은 꼬리표로 쌓이지 않게, GA4가 이 방문을 꼬리표와 함께 받은 뒤(config의 page_location에 처음 주소) 또는 세지 않기로 한 때(거부)에 utm_*만 뺌.
  // 고르기 전(창이 떠 있는 동안)은 그대로 둠 · 다른 값 · # · 기록 상태는 그대로. GA4 판에서는 여기 한 곳에서만 뺌(main.js는 동의 창이 있으면 건너뜀)
  const first = st.first;  // 꼬리표가 붙은 처음 주소(갈아 끼운 페이지에서도 처음 연 주소)
  const unTag = () => {
    if (!/[?&]utm_/i.test(location.search)) return;
    const q = new URLSearchParams(location.search);
    [...q.keys()].filter(k => /^utm_/i.test(k)).forEach(k => q.delete(k));
    const s = q.toString();
    history.replaceState(history.state, "", location.pathname + (s ? "?" + s : "") + location.hash);
  };

  const load = () => {  // GA4 — 구글이 알려 준 꼴(gtag.js · 측정 ID)[출처 support.google.com/analytics/answer/9304153]
    if (st.loaded || !id) return;
    const cfg = { page_location: first };  // 꼬리표를 뺀 뒤에도 이 방문은 처음 주소(꼬리표 포함)로 셈[출처 developers.google.com/analytics/devguides/collection/ga4/views — page_location]
    w.dataset.config = JSON.stringify(cfg);  // 시험이 읽는 자리(이 맥 주소는 GA를 받지 않음) — 이 기기 안의 값일 뿐, 보내는 것 없음
    if (!live) { unTag(); return; }
    st.loaded = true;
    window.dataLayer = window.dataLayer || [];
    window.gtag = function () { window.dataLayer.push(arguments); };
    // 광고 쪽 신호는 늘 거부 — 동의 창은 광고 목적을 묻지 않음(11/1 동원 버튼 '통과하면 올려 (권장)' 때 함께 알림)[출처 developers.google.com/tag-platform/security/guides/consent]
    window.gtag("consent", "default", { ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied", analytics_storage: "granted" });
    window.gtag("js", new Date());
    window.gtag("config", id, cfg);
    unTag();
    const s = document.createElement("script");
    s.async = true;
    s.src = "https://www.googletagmanager.com/gtag/js?id=" + encodeURIComponent(id);
    document.head.appendChild(s);
  };
  const loadC = () => {  // Clarity — 공식 꼴(clarity.ms/tag/<프로젝트 ID>)[출처 learn.microsoft.com/clarity/setup-and-installation/clarity-setup] · 동의 뒤에만 받고 바로 consentv2(분석 저장 인증 · 광고 저장 거절)
    if (st.loadedC || !cid || !live) return;
    st.loadedC = true;
    window.clarity = window.clarity || function () { (window.clarity.q = window.clarity.q || []).push(arguments); };
    window.clarity("consentv2", { ad_Storage: "denied", analytics_Storage: "granted" });
    const s = document.createElement("script");
    s.async = true;
    s.src = "https://www.clarity.ms/tag/" + encodeURIComponent(cid);
    document.head.appendChild(s);
  };
  const loadF = () => {  // Cloudflare Web Analytics — 공식 꼴(beacon.min.js · type="module" · data-cf-beacon) · 동의 뒤에만 받음(쪽 HTML에 박지 않음 · 쿠키 · 기기 저장소는 쓰지 않음)
    if (st.loadedF || !fid) return;
    w.dataset.cfBeacon = JSON.stringify({ token: fid });  // 시험이 읽는 자리(이 맥 주소는 비콘을 받지 않음) — 이 기기 안의 값일 뿐, 보내는 것 없음
    if (!live) return;
    st.loadedF = true;  // 한 번만 — 페이지 이어 받기(Turbo)로 쪽이 바뀌어도 다시 받지 않음
    const s = document.createElement("script");
    s.type = "module";
    s.src = "https://static.cloudflareinsights.com/beacon.min.js";
    s.setAttribute("data-cf-beacon", JSON.stringify({ token: fid }));
    document.head.appendChild(s);
  };
  const wipeF = () => {  // 동의를 거두면 새로 받지 않음 — 이미 받은 비콘은 쪽을 다시 열 때(문서 새로 읽기)부터 끊김(Cloudflare가 거두기 신호를 주지 않음)
    delete w.dataset.cfBeacon;
  };
  const expireCookies = pattern => {
    const host = location.hostname.replace(/^www\./, "");
    let cookies;
    try { cookies = document.cookie; } catch { return; }  // 접근이 막혀도 거절과 창 닫기는 계속한다.
    for (const cookie of cookies.split(";")) {
      const name = cookie.split("=")[0].trim();
      if (!pattern.test(name)) continue;
      for (const domain of ["", ";domain=" + host, ";domain=." + host]) {
        try { document.cookie = name + "=;max-age=0;path=/" + domain; } catch { /* 다음 범위도 시도 */ }
      }
    }
  };
  const wipeC = () => {  // 동의를 거두면 Clarity 쿠키(_clck · _clsk)를 지우고 이번 쪽의 Clarity도 거절로[출처 learn.microsoft.com/clarity/setup-and-installation/consent-mode — clarity('consent', false)]
    if (st.loadedC && window.clarity) window.clarity("consent", false);
    expireCookies(/^_cl(ck|sk)$/);
  };
  const wipe = () => expireCookies(/^_ga/);
  const applyAnalytics = v => {
    if (!id) return;
    const granted = ok(v);
    const changed = granted !== st.analyticsGranted;
    // 이미 로드된 태그의 자동 전송도 끄고 나서 저장 동의 상태를 갱신해요.
    // https://developers.google.com/tag-platform/security/guides/privacy#turn_off_google_analytics
    window[`ga-disable-${id}`] = !granted;
    st.analyticsGranted = granted;
    if (st.loaded && changed && typeof window.gtag === "function") {
      window.gtag("consent", "update", { analytics_storage: granted ? "granted" : "denied" });
    }
    if (granted) load();
    else if (v || changed) { wipe(); unTag(); }
  };
  const refreshAnalytics = () => {
    saved = read();
    applyAnalytics(saved);
  };

  // 단추 짝(동의 안 함 · 동의 / 차단 · 인증) — 고른 쪽이 먹. '모든 파트너'는 파트너 모두(Google · Clarity)를 한꺼번에 — 둘이 같을 때만 그 값이 먹
  const groups = k => [...w.querySelectorAll(k === "all" ? ".cz-va .cz-rd" : `.cz-r[data-k="${k}"] .cz-rd`)];
  const partners = () => ["g", ...(cid ? ["c"] : []), ...(fid ? ["f"] : [])];
  const paint = () => {
    const all = partners().every(k => draft[k] === draft.g) ? draft.g : undefined;
    [...KEYS, "all"].forEach(k => groups(k).forEach(gr => {
      const rs = [...gr.querySelectorAll("[role=radio]")], v = k === "all" ? all : draft[k];
      rs.forEach(b => b.setAttribute("aria-checked", String(v !== undefined && String(+v) === b.dataset.v)));
      // 12/29 전체 점검 — 라디오 묶음 관례: Tab은 묶음에 한 번(고른 것 · 없으면 첫째) · 묶음 안은 화살표
      const stop = rs.find(b => v !== undefined && String(+v) === b.dataset.v) || rs[0];
      rs.forEach(b => { b.tabIndex = b === stop ? 0 : -1; });
    }));
    box[1].querySelector(".cz-sv").disabled = draft.p1 === undefined || draft.p2 === undefined;  // 고야드: 저장할 모든 환경설정을 설정해야 저장
  };
  w.querySelectorAll(".cz-rd [role=radio]").forEach(b => b.addEventListener("click", () => {
    const row = b.closest("[data-k]");
    if (row) draft[row.dataset.k] = b.dataset.v === "1";
    else partners().forEach(k => { draft[k] = b.dataset.v === "1"; });  // 모든 파트너
    paint();
  }));
  // 12/29 전체 점검 — 화살표 키: 옆 것으로 옮기며 고름(고르기만 — 저장 · 보내기는 '저장' 단추에서)
  w.addEventListener("keydown", ev => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[ev.key];
    const b = step && !ev.altKey && !ev.ctrlKey && !ev.metaKey && ev.target.closest?.(".cz-rd [role=radio]");
    if (!b) return;
    ev.preventDefault();
    ev.stopPropagation();  // 뒤 페이지의 화살표 넘김이 함께 돌지 않게
    const rs = [...b.parentElement.querySelectorAll("[role=radio]")], next = rs[(rs.indexOf(b) + step + rs.length) % rs.length];
    next.focus();
    next.click();
  });

  const info = p => {  // 사용자 정보 보기 — 이 기기에 저장한 선택을 굵은 이름표 줄로(고야드의 사용자 ID · 토큰 자리 · 이름 · 단추 글은 쪽에서 읽음)
    p.textContent = "";
    if (!saved) { p.textContent = p.dataset.none; return; }
    const name = k => w.querySelector(`.cz-r[data-k="${k}"] > .cz-e`).textContent.replace(/^[+-]/, "");
    const word = (k, v) => groups(k)[0].querySelector(`[data-v="${v ? 1 : 0}"]`).textContent;
    const line = (label, value) => { const d = document.createElement("div"), b = document.createElement("b"); b.textContent = label + ": "; d.append(b, value); p.append(d); };
    KEYS.forEach(k => line(name(k), word(k, saved[k])));
    line(p.dataset.at, (saved.at || "").replace("T", " ").slice(0, 16));
  };
  w.querySelectorAll(".cz-e").forEach(b => b.addEventListener("click", () => {  // '+' 펼침 — 바로 뒤의 .cz-d
    let d = b.nextElementSibling;
    while (d && !d.classList.contains("cz-d")) d = d.nextElementSibling;
    if (!d) return;
    const open = d.hidden;
    d.hidden = !open;
    b.setAttribute("aria-expanded", String(open));
    b.querySelector(".cz-pl").textContent = open ? "-" : "+";
    if (open && b.classList.contains("cz-u")) info(d);
    const row = b.parentElement;  // 목적 · 파트너 줄을 펼치면 단추 짝이 아래 자리(.cz-rr)로, 접으면 이름 옆으로 — 고야드와 같음
    if (row.matches(".cz-r[data-k]")) {
      const rd = row.querySelector(".cz-rd"), slot = row.querySelector(".cz-rr");
      if (rd && slot) { if (open) slot.appendChild(rd); else b.after(rd); }
    }
  }));

  // 열고 닫기 — 열린 동안 쪽 나머지는 inert(Tab이 창 안에서만) · 닫으면 연 단추로 포커스
  const rest = on => [...document.body.children].forEach(el => { if (el !== w && el.tagName !== "SCRIPT") el.inert = on; });
  const show = n => {
    box.forEach((b, i) => { b.hidden = i !== n - 1; });
    const b = box[n - 1];
    b.tabIndex = -1;
    b.scrollTop = 0;
    b.focus({ preventScroll: true });
  };
  const open = n => {
    if (w.hidden) { back = document.activeElement; w.hidden = false; rest(true); H.classList.add("cz-on"); }
    draft = saved ? Object.fromEntries(KEYS.map(k => [k, saved[k]])) : {};
    paint();
    show(n);
  };
  const close = () => {
    w.hidden = true;
    box.forEach(b => { b.hidden = true; });  // 닫은 뒤에도 상자 하나가 hidden이 아니면 main.js가 '다른 창 열림'으로 읽어 ⌘K 찾기가 막힘
    rest(false);
    H.classList.remove("cz-on");
    if (back && back.focus && document.contains(back)) back.focus({ preventScroll: true });
  };
  const decide = v => {
    v.at = new Date().toISOString();
    if (w.dataset.czv) v.v = w.dataset.czv;  // 11/19 동의 문구 판 번호(build.py czv — cz_ 문구 · 파트너 지문 8자) · 이 기기 안에만
    saved = v;
    write(v);
    applyAnalytics(v);
    if (okC(v)) loadC(); else wipeC();
    if (okF(v)) loadF(); else wipeF();
    close();
  };
  const all = x => Object.fromEntries(KEYS.map(k => [k, x]));
  box[0].querySelector(".cz-yes").addEventListener("click", () => decide(all(true)));  // 모두 수락
  box[0].querySelector(".cz-more").addEventListener("click", () => show(2));
  box[1].querySelector(".cz-vb").addEventListener("click", () => show(3));
  box[2].querySelector(".cz-bk").addEventListener("click", () => show(2));
  w.querySelectorAll(".cz-sv").forEach(b => b.addEventListener("click", () =>
    decide({ p1: draft.p1 === true, p2: draft.p2 === true, g: draft.g !== false, ...(cid ? { c: draft.c !== false } : {}), ...(fid ? { f: draft.f !== false } : {}) })));  // 파트너를 고르지 않았으면 목적 고른 대로
  const shut = () => (saved ? close() : show(1));  // 안쪽 두 창의 × · 바깥 · Esc — 고른 적이 없으면 첫 창으로(고야드와 같음)
  // 첫 창의 바깥 · Esc(12/28 동원이 고른 시안 — 거절 글 단추 없음): 고른 적이 없으면 거절로 저장하고 닫음 · 고른 적이 있으면(파트너가 늘어 다시 물을 때) 아무것도 바꾸지 않고 닫기만
  const dismiss = () => (saved ? close() : decide(all(false)));
  const leave = () => (box[0].hidden ? shut() : dismiss());
  w.querySelectorAll(".cz-c").forEach(b => b.addEventListener("click", shut));
  // 11/20 동원 "상자가 아니라 다른 곳 마우스 눌러도 나갈 수 있게 … 웹사이트에 이런 비슷한 거 있으면 전부 다": 상자 바깥 바탕을 누르면 ×와 같음
  // (누르기 시작과 끝이 모두 바탕일 때만 — 상자 안 글을 끌어 고르다 바깥에서 놓아도 닫히지 않게) · 12/28부터 첫 창도(leave)
  // 첫 창은 되돌릴 수 없는 거절이라 이어 누른 것(두 번 누르기 · 눌러둔 키 반복)은 세지 않음 — 안쪽 창에서 첫 창으로 돌아온 바로 그 손에 거절되지 않게
  let downW = false;
  w.addEventListener("pointerdown", ev => { downW = ev.target === w; });
  w.addEventListener("click", ev => { if (ev.target === w && downW && !(ev.detail > 1)) leave(); downW = false; });
  w.addEventListener("keydown", ev => { if (ev.key === "Escape") { ev.preventDefault(); ev.stopPropagation(); if (!ev.repeat) leave(); } });
  const sk = w.querySelector(".cz-sk");
  if (sk) sk.addEventListener("click", ev => { ev.preventDefault(); w.querySelector("#cz-sv3").focus(); });  // "저장"으로 건너뛰기 — 주소에 #를 남기지 않게

  if (okC(saved)) loadC();
  if (okF(saved)) loadF();
  const ask = !saved || (cid && saved.c === undefined) || (fid && saved.f === undefined);  // 파트너가 늘면(11/3 Clarity · 12/17 Cloudflare) 전에 고른 기기에도 한 번 다시 물음 — 동의 관리 도구(CMP)의 '파트너 목록이 바뀌면 다시 묻기' 관행
  applyAnalytics(saved);  // 다시 묻는 동안에도 GA4는 전에 고른 대로
  if (ask && (live || /[?&]consent=show\b/.test(location.search)) && !document.querySelector("main.pp")) {
    open(1);
  }
  return { open, close, refreshAnalytics, w };
  };
  const init = () => {
    const w = document.getElementById("cz");
    if (!w || w.__ndwCz) return;  // 같은 창(그대로 남은 것)이면 다시 붙이지 않음
    w.__ndwCz = true;
    api = setup(w);
  };
  init();
  document.addEventListener("turbo:render", init);
  window.addEventListener("storage", ev => {
    if (ev.storageArea === localStorage && (ev.key === KEY || ev.key === null)) {
      unsaved = null;
      api?.refreshAnalytics();
    }
  });
  window.addEventListener("pageshow", ev => { if (ev.persisted) api?.refreshAnalytics(); });
  // 창을 연 채 페이지가 바뀌면(뒤로 가기 등) 먼저 닫음 — 열림 표시(html.cz-on)와 바깥 inert가 새 페이지에 남지 않게
  document.addEventListener("turbo:before-render", () => { if (api && !api.w.hidden) api.close(); });
  // 바닥글 · 처리방침 '쿠키 설정' — 문서에서 받음(바닥글은 페이지마다 새것 · 창은 그대로 남거나 새로 붙음)
  document.addEventListener("click", ev => { if (api && ev.target.closest && ev.target.closest(".cz-open")) api.open(2); });
  // 교보 링크 누름 — 동의한 방문에서만 kyobo_click(spot: '책장에 꽂기-첫화면' 등, 관리 화면이 읽는 이름과 같음)
  document.addEventListener("click", ev => {
    const a = ev.target.closest && ev.target.closest("[data-ga-click]");
    if (a && canSendAnalytics()) window.gtag("event", "kyobo_click", { spot: a.dataset.gaClick });
  }, true);

  // 찾기 검색어 · 「탁본」 끝까지 읽음(11/7 관리 화면 이벤트 사전 — 동원 '넣기' 두 번) — main.js가 쏘는 ndw-ga 신호를 동의한 방문에서만 GA4로 · 이름은 GA4 권장 이름(search) · 우리 이름(poem_read)
  document.addEventListener("ndw-ga", ev => {
    const d = ev.detail || {};
    if (!canSendAnalytics()) return;
    if (d.n === "search") window.gtag("event", "search", { search_term: d.q, results: d.r });
    else if (d.n === "search_empty") window.gtag("event", "search_empty", { search_term: d.q });  // 11/29 관리 화면 사이트 검색어 — 결과 없음
    else if (d.n === "search_click") window.gtag("event", "search_click", { search_term: d.q, link_url: d.u });  // 11/29 — 누른 결과(사이트 안은 경로)
    else if (d.n === "poem_read") window.gtag("event", "poem_read", { lang: d.lang });
    else if (d.n === "share") window.gtag("event", "share", { method: d.m, content_type: d.t, item_id: d.id });  // 11/19 GA4 권장 share — page(쪽 공유) · photo(사진 링크) · image(「탁본」 그림)
  });

})();
