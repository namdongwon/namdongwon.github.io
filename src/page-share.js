(() => {
  const copyText = async text => {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (error) { /* 아래에서 선택한 글로 복사 */ }
    const was = document.activeElement;  // 12/29 전체 점검 — 복사 뒤 누르던 곳으로 초점을 돌림
    let ring;
    try { ring = was.matches(":focus-visible"); } catch (error) { /* 모르는 브라우저 */ }
    const input = Object.assign(document.createElement("textarea"), { value: text, readOnly: true });
    input.style.cssText = "position:fixed;top:0;left:0;opacity:0;font-size:16px";
    document.body.append(input);
    input.select();
    input.setSelectionRange(0, text.length);
    try {
      return document.execCommand("copy");
    } catch (error) {
      return false;
    } finally {
      input.remove();
      was?.focus?.({ preventScroll: true, focusVisible: ring });
    }
  };
  const gaShare = (method, type, id) => document.dispatchEvent(new CustomEvent("ndw-ga", { detail: { n: "share", m: method, t: type, id: String(id || "").slice(0, 100) } }));
  const shareOrCopy = async (data, sheet, type, id) => {
    if (sheet && navigator.share) {
      try {
        await navigator.share(data);
        gaShare("web_share", type, id);
        return "sheet";
      } catch (error) {
        if (error?.name === "AbortError") return "sheet";
      }
    }
    if (!(await copyText(data.url))) return "copy_fail";
    gaShare("copy_link", type, id);
    return "shared";
  };

  document.addEventListener("click", async event => {
    const button = event.target.closest?.(".buy.shr");
    if (!button || button.dataset.busy) return;
    button.dataset.busy = "1";
    const title = document.querySelector('meta[property="og:title"]')?.content || document.title;
    const url = document.querySelector('link[rel="canonical"]')?.href || location.href;
    const result = await shareOrCopy({ title, url }, true, "page", location.pathname);
    if (result === "sheet") {
      delete button.dataset.busy;
      return;
    }
    const status = button.nextElementSibling;
    status.textContent = result === "shared" ? button.dataset.shared : button.dataset.copyFail;
    window.ndwFade?.(status);
    setTimeout(() => {
      status.textContent = "";
      delete button.dataset.busy;
    }, 2000);
  });
  window.ndwShare = { gaShare, shareOrCopy };
  document.documentElement.classList.add("share-ready");
})();
