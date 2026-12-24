// Material panel › Templates › My templates.

import { useState } from "react";
import { useEditor } from "../store.js";
import { projectDuration } from "../../engine/project.js";
import { SaveTemplateDialog } from "./TemplateDialogs.jsx";
import { TemplateList } from "./TemplateList.jsx";
import { Button } from "./ui.jsx";

export function TemplatesTab() {
  const [saving, setSaving] = useState(false);
  const hasClips = useEditor((s) => projectDuration(s.project) > 0);
  return (
    <div className="lib-root">
      <div className="lib-row">
        <Button primary disabled={!hasClips} onClick={() => setSaving(true)}>Save as template</Button>
        {!hasClips && <span className="lib-note">Add something to the timeline first.</span>}
      </div>
      <TemplateList empty="Templates you save from a project appear here." />
      {saving && <SaveTemplateDialog onClose={() => setSaving(false)} />}
    </div>
  );
}
