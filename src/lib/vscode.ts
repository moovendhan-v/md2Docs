//@ts-nocheck
/* The VS Code webview API may only be acquired once. */
export const getVsCodeApi = () => {
  if (typeof window === "undefined") return null;
  if (!window.__vscode_api__ && window.acquireVsCodeApi) window.__vscode_api__ = window.acquireVsCodeApi();
  return window.__vscode_api__ || null;
};
