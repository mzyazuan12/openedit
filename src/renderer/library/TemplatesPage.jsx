// Home › Templates.

import { TemplateList } from "./TemplateList.jsx";
import "./library.css";

export function TemplatesPage() {
  return (
    <div className="lib-page">
      <TemplateList empty="Templates you save from a project appear here. Open a project, then choose Templates › Save as template." />
    </div>
  );
}
