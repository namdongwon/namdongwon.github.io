(() => {
  const copyText = async text => {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (error) { /* 아래에서 선택한 글로 복사 */ }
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
    }
  };
  const gaShare = (method, type, id) => document.dispatchEvent(new CustomEvent("ndw-ga", {
    detail: { n: "share", m: method, t: type, id: String(id || "").slice(0, 100) },
  }));
  const shareOrCopy = async (data, sheet, analytics) => {
    if (sheet && navigator.share) {
      try {
        await navigator.share(data);
        if (analytics) gaShare("web_share", ...analytics);
        return "sheet";
      } catch (error) {
        if (error?.name === "AbortError") return "sheet";
      }
    }
    if (!(await copyText(data.url))) return "copy_fail";
    if (analytics) gaShare("copy_link", ...analytics);
    return "shared";
  };

  document.addEventListener("click", async event => {
    const button = event.target.closest?.(".buy.shr");
    if (!button || button.dataset.busy) return;
    button.dataset.busy = "1";
    const title = document.querySelector('meta[property="og:title"]')?.content || document.title;
    const url = document.querySelector('link[rel="canonical"]')?.href || location.href;
    const result = await shareOrCopy({ title, url }, true, ["page", location.pathname]);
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
