(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("markdown-it"));
  else root.AnswerMarkdown = factory(root.markdownit);
})(typeof globalThis !== "undefined" ? globalThis : this, function (MarkdownIt) {
  "use strict";

  const markdown = new MarkdownIt({ html: false, breaks: true, linkify: true, typographer: false });
  // Answers are untrusted model output. Keep HTML inert and permit only web
  // links; Electron must never open a model-supplied file/custom protocol.
  markdown.validateLink = href => {
    try { return ["http:", "https:"].includes(new URL(href).protocol); }
    catch { return false; }
  };
  const linkOpen = markdown.renderer.rules.link_open || ((tokens, index, options, env, renderer) => renderer.renderToken(tokens, index, options));
  markdown.renderer.rules.link_open = (tokens, index, options, env, renderer) => {
    tokens[index].attrSet("target", "_blank");
    tokens[index].attrSet("rel", "noopener noreferrer");
    return linkOpen(tokens, index, options, env, renderer);
  };
  // Do not load remote images or tracking pixels while displaying an answer.
  markdown.renderer.rules.image = (tokens, index, options, env, renderer) =>
    markdown.utils.escapeHtml(renderer.renderInlineAsText(tokens[index].children || [], options, env));
  markdown.renderer.rules.table_open = () => '<div class="answer-table"><table>\n';
  markdown.renderer.rules.table_close = () => '</table></div>\n';

  return Object.freeze({ render: source => markdown.render(String(source || "")).trim() });
});
