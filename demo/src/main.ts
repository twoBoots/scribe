import { createDemoController } from "./controller.js";
import { mountDemoView } from "./view.js";

const controller = createDemoController();
const disposeView = mountDemoView(document, controller);

window.addEventListener("beforeunload", () => {
  disposeView();
  void controller.destroy();
});
