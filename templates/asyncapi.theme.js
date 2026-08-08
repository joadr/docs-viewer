(() => {
  const STORAGE_KEY = "docs-viewer.asyncapi.theme";
  const themes = [
    { id: "system", label: "System" },
    { id: "light", label: "Light" },
    { id: "dark", label: "Dark" },
  ];

  const root = document.documentElement;
  const switcher = document.querySelector("[data-theme-switcher]");
  const trigger = document.querySelector("[data-theme-trigger]");
  const menu = document.querySelector("[data-theme-menu]");

  if (!switcher || !trigger || !menu) {
    return;
  }

  const media = window.matchMedia("(prefers-color-scheme: dark)");

  function getStoredPreference() {
    try {
      const value = window.localStorage.getItem(STORAGE_KEY);
      return themes.some((theme) => theme.id === value) ? value : "system";
    } catch {
      return "system";
    }
  }

  function resolveTheme(preference) {
    if (preference === "light" || preference === "dark") {
      return preference;
    }

    return media.matches ? "dark" : "light";
  }

  function storePreference(preference) {
    try {
      window.localStorage.setItem(STORAGE_KEY, preference);
    } catch {
      // ignore storage failures
    }
  }

  function syncOptionState(preference) {
    menu.querySelectorAll("[data-theme-choice]").forEach((item) => {
      item.setAttribute("aria-pressed", item.getAttribute("data-theme-choice") === preference ? "true" : "false");
    });

    trigger.setAttribute("aria-label", `Theme: ${themes.find((theme) => theme.id === preference)?.label ?? "System"}`);
  }

  function applyTheme(preference, persist = true) {
    const resolved = resolveTheme(preference);
    root.dataset.theme = resolved;
    root.dataset.themePreference = preference;
    root.style.colorScheme = resolved;
    syncOptionState(preference);

    if (persist) {
      storePreference(preference);
    }
  }

  function closeMenu() {
    menu.hidden = true;
    trigger.setAttribute("aria-expanded", "false");
  }

  function openMenu() {
    menu.hidden = false;
    trigger.setAttribute("aria-expanded", "true");
  }

  function toggleMenu() {
    if (menu.hidden) {
      openMenu();
    } else {
      closeMenu();
    }
  }

  menu.innerHTML = themes
    .map(
      (theme) => `
        <button type="button" class="theme-option" data-theme-choice="${theme.id}" aria-pressed="false">
          <span>${theme.label}</span>
        </button>`,
    )
    .join("");

  const storedPreference = getStoredPreference();
  applyTheme(storedPreference, false);

  trigger.addEventListener("click", toggleMenu);

  menu.addEventListener("click", (event) => {
    const target = event.target instanceof Element ? event.target.closest("[data-theme-choice]") : null;
    if (!target) {
      return;
    }

    const preference = target.getAttribute("data-theme-choice") ?? "system";
    applyTheme(preference);
    closeMenu();
  });

  document.addEventListener("click", (event) => {
    if (!(event.target instanceof Node) || switcher.contains(event.target)) {
      return;
    }

    closeMenu();
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      closeMenu();
    }
  });

  const handleSystemThemeChange = () => {
    if (getStoredPreference() === "system") {
      applyTheme("system", false);
    }
  };

  if (typeof media.addEventListener === "function") {
    media.addEventListener("change", handleSystemThemeChange);
  } else if (typeof media.addListener === "function") {
    media.addListener(handleSystemThemeChange);
  }
})();
