import type { Theme } from "vitepress";
import DefaultTheme from "vitepress/theme";
import ScribeDemo from "../../components/ScribeDemo.vue";

const theme: Theme = {
  extends: DefaultTheme,
  enhanceApp({ app }) {
    app.component("ScribeDemo", ScribeDemo);
  },
};

export default theme;
