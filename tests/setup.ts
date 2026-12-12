// Test setup (bunfig.toml [test] preload): Vite's import.meta.glob doesn't exist under bun test, so the one file that
// uses it (the exercise photo index) gets an empty object instead. Tests check the maths, not the pictures.
import { plugin } from "bun";

plugin({
  name: "vite-glob",
  setup(build) {
    build.onLoad({ filter: /src\/lib\/exercise-photos\.ts$/ }, async (args) => {
      const code = await Bun.file(args.path).text();
      return { contents: code.replace(/import\.meta\.glob(<[^>]*>)?\([^)]*\)/g, "({})"), loader: "ts" };
    });
  },
});
