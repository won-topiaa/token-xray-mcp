import { lang, setupSwitch } from "/i18n.js";
import "/ref.js";

// Both versions are in the page; show the one for the chosen language.
const page = location.pathname.startsWith("/terms") ? "terms" : "privacy";
function show() {
  document.querySelectorAll("[data-doc]").forEach(doc => { doc.hidden = doc.dataset.doc !== lang; });
}
setupSwitch(`${page}.title`, show);
show();
