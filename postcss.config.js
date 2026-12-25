/**
 * Classes like start-3 and rounded-ss follow the reading direction, but phones with an old WebView (PIXEL Lite's)
 * don't know them. Those get the left-to-right side instead.
 */
const SIDES = {
  "inset-inline-start": "left", "inset-inline-end": "right",
  "border-start-start-radius": "border-top-left-radius", "border-start-end-radius": "border-top-right-radius",
  "border-end-start-radius": "border-bottom-left-radius", "border-end-end-radius": "border-bottom-right-radius",
};
const oldPhones = {
  postcssPlugin: "pixel-old-phones",
  OnceExit(root, { AtRule }) {
    root.walkRules((rule) => {
      const known = rule.nodes.filter((node) => node.type === "decl" && SIDES[node.prop]);
      if (!known.length || rule.parent.params === "not (inset-inline-start: 0)") return;
      const plain = rule.clone({ nodes: known.map((node) => node.clone({ prop: SIDES[node.prop] })) });
      rule.after(new AtRule({ name: "supports", params: "not (inset-inline-start: 0)", nodes: [plain] }));
    });
  },
};

export default { plugins: [(await import("tailwindcss")).default, (await import("autoprefixer")).default, oldPhones] };
