import { useEffect } from "react";
import { useEditor } from "./store.js";
import { bridge, pathsOf } from "./bridge.js";
import { Home } from "./Home.jsx";
import { TemplatesPage } from "./library/index.js";
import { Editor } from "./Editor.jsx";
import { ExportRunner } from "./ExportRunner.jsx";

export function App() {
  const screen = useEditor((s) => s.screen);
  const toast = useEditor((s) => s.toast);
  const exportJob = typeof location !== "undefined" ? location.hash.match(/^#\/export\/(.+)$/) : null;
  useEffect(() => {
    const onError = (event) => console.error(event.error || event.reason);
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onError);
    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onError);
    };
  }, []);
  // The window waits for this before it closes, so the last edits are kept.
  useEffect(() => {
    if (exportJob) return undefined;
    const off = bridge.on?.("app:flush", async () => {
      const state = useEditor.getState();
      if (state.screen === "editor" || state.savePending()) await state.saveNow();
      bridge.app?.flushed();
    });
    return () => typeof off === "function" && off();
  }, []);

  // Files dropped anywhere from Finder are added to the media panel.
  useEffect(() => {
    if (exportJob) return undefined;
    const isFiles = (e) => e.dataTransfer?.types.includes("Files");
    const over = (e) => isFiles(e) && e.preventDefault();
    const drop = (e) => {
      if (!isFiles(e) || e.defaultPrevented) return;
      e.preventDefault();
      const state = useEditor.getState();
      const paths = pathsOf(e.dataTransfer.files);
      if (state.screen === "editor" && paths.length) state.importPaths(paths);
    };
    window.addEventListener("dragover", over);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragover", over);
      window.removeEventListener("drop", drop);
    };
  }, []);
  if (exportJob) return <ExportRunner jobId={decodeURIComponent(exportJob[1])} />;
  return (
    <>
      {screen === "home" ? <Home TemplatesPage={TemplatesPage} /> : <Editor />}
      {toast && <div className="toast">{toast.message}</div>}
    </>
  );
}
