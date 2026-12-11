// Use the native Zensical search and drawer state, with keyboard-accessible
// header controls. No reading progress or personal data is stored.
(() => {
  const drawer = document.getElementById("__drawer");
  const toggle = document.querySelector("[data-learning-drawer]");
  const navigation = document.querySelector(".md-nav--primary");
  const search = document.querySelector("[data-learning-search]");
  if (!drawer || !toggle || !navigation) return;
  navigation.id = "lesson-navigation";
  navigation
    .querySelector("a.md-nav__link--active")
    ?.setAttribute("aria-current", "page");

  const desktopMedia = matchMedia("(min-width: 76.25em)");
  const reflect = () => {
    toggle.setAttribute("aria-expanded", String(drawer.checked));
    toggle.setAttribute(
      "aria-label",
      drawer.checked ? "Close lesson navigation" : "Open lesson navigation",
    );
  };
  const transitionDrawer = (event) => {
    switch (event.type) {
      case "TOGGLE":
        if (desktopMedia.matches) return;
        drawer.checked = !drawer.checked;
        drawer.dispatchEvent(new Event("change", { bubbles: true }));
        if (drawer.checked)
          navigation.querySelector(".md-nav__list a")?.focus();
        break;
      case "ESCAPE":
        if (!drawer.checked) return;
        drawer.checked = false;
        drawer.dispatchEvent(new Event("change", { bubbles: true }));
        toggle.focus();
        break;
      case "VIEWPORT_DESKTOP":
        if (!drawer.checked) return;
        drawer.checked = false;
        drawer.dispatchEvent(new Event("change", { bubbles: true }));
        break;
    }
  };

  drawer.addEventListener("change", reflect);
  toggle.addEventListener("click", () => transitionDrawer({ type: "TOGGLE" }));
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") transitionDrawer({ type: "ESCAPE" });
  });
  search?.addEventListener("click", () =>
    document.querySelector(".md-search__button")?.click(),
  );
  desktopMedia.addEventListener("change", (event) => {
    if (event.matches) transitionDrawer({ type: "VIEWPORT_DESKTOP" });
  });
  reflect();
})();
