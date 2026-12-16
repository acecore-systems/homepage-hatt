// Acecore 0.2.1 — preserve the application's open, cancel and submit handlers.
if (typeof document !== "undefined" && !document.documentElement.hasAttribute("data-ace-interactions")) {
  document.documentElement.setAttribute("data-ace-interactions", "0.2.1");
  const modalSelector = '[role="dialog"][aria-modal="true"]:not(dialog),[role="alertdialog"][aria-modal="true"]:not(dialog)';
  const visible = el => el instanceof HTMLElement && el.getClientRects().length && !el.closest('[hidden],[inert],[aria-hidden="true"]') && getComputedStyle(el).visibility === 'visible';
  const focusable = el => [...el.querySelectorAll("button, a[href], input, select, textarea, [tabindex], summary, [contenteditable=true]")]
    .filter(item => visible(item) && item.tabIndex >= 0 && !item.matches(':disabled'));
  const returns = new WeakMap();
  let lastTarget;
  let modal;
  document.addEventListener("click", e => {
    if (e.target instanceof Element) lastTarget = e.target.closest('button,a[href],summary,[role="button"],[tabindex]');
  }, true);
  const refresh = () => {
    const next = [...document.querySelectorAll(modalSelector)].filter(visible).at(-1);
    if (modal === next) return;
    const previous = modal;
    modal = next;
    if (previous && !visible(previous)) {
      const trigger = returns.get(previous);
      if (visible(trigger) && (document.activeElement === document.body || previous.contains(document.activeElement))) trigger.focus({preventScroll:true});
      returns.delete(previous);
    }
    if (!next) return;
    if (lastTarget && !next.contains(lastTarget)) returns.set(next,lastTarget);
    if (!next.contains(document.activeElement) && !document.querySelector('dialog:modal')) {
      const first = next.querySelector("[autofocus]") || focusable(next)[0];
      if (visible(first)) first.focus({preventScroll:true});
    }
  };
  const observer = new MutationObserver(records => {
    if (modal || records.some(record => record.target.matches?.(modalSelector) || (record.type === 'attributes' && record.target.querySelector?.(modalSelector)) || [...record.addedNodes].some(el=>el.matches?.(modalSelector) || el.querySelector?.(modalSelector)))) refresh();
  });
  observer.observe(document.body, {subtree:true,childList:true,attributes:true,attributeFilter:["hidden","aria-hidden","aria-modal","open","class"]});
  refresh();
  document.addEventListener("keydown", e => {
    if (e.isComposing || e.defaultPrevented || document.querySelector("dialog:modal")) return;
    if (e.key === "Tab" && visible(modal)) {
      const items = focusable(modal);
      const index = items.indexOf(document.activeElement);
      if (!items.length) return;
      if (index === -1 || (e.shiftKey ? index === 0 : index === items.length-1)) {
        e.preventDefault();
        (e.shiftKey ? items.at(-1) : items[0]).focus();
      }
    }
    if (e.key !== "Escape" || modal || !(e.target instanceof Element)) return;
    const details = e.target.closest('header details[open], nav details[open], details.mobile-menu[open]');
    if (details) {
      details.open=false;
      details.querySelector('summary')?.focus();
      e.preventDefault();
      return;
    }
    const toggle = [...document.querySelectorAll('header button[aria-expanded="true"][aria-controls]')].find(button => {
      const panel = document.getElementById(button.getAttribute("aria-controls"));
      return visible(button) && visible(panel) && (button === e.target || panel.contains(e.target)) && !panel.matches('[role="dialog"],dialog');
    });
    if (toggle) {
      e.preventDefault();
      toggle.click();
      toggle.focus({preventScroll:true});
    }
  });
  const markCurrent = () => {
    const normalize = path => path.replace(/\/+$/, "") || "/";
    for (const nav of document.querySelectorAll('header nav, .portal-tabs, .admin-nav, [data-ace-navigation]')) {
      for (const link of nav.querySelectorAll('[data-ace-current]')) {
        link.removeAttribute('data-ace-current');
        link.removeAttribute('aria-current');
      }
      if (nav.querySelector('[aria-current]')) continue;
      const link = [...nav.querySelectorAll('a[href]')].find(a => a.origin===location.origin && !a.hash && !a.search && !a.getAttribute('href').startsWith('#') && normalize(a.pathname)===normalize(location.pathname));
      if (link) {
        link.setAttribute("aria-current","page");
        link.setAttribute("data-ace-current","");
      }
    }
  };
  markCurrent();
  if (window.navigation) window.navigation.addEventListener("navigatesuccess", () => requestAnimationFrame(markCurrent));
  document.addEventListener('astro:page-load',markCurrent);
  window.addEventListener('pageshow',markCurrent);
  window.addEventListener('popstate',()=>requestAnimationFrame(markCurrent));
}
