import { useEffect } from "react";
import { useEditor } from "./store.js";
import { Home } from "./Home.jsx";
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
  if (exportJob) return <ExportRunner jobId={decodeURIComponent(exportJob[1])} />;
  return (
    <>
      {screen === "home" ? <Home /> : <Editor />}
      {toast && <div className="toast">{toast.message}</div>}
    </>
  );
}
