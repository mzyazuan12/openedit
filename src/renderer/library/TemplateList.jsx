// The saved templates, as cards. Used by the material panel and by Home.

import { useState } from "react";
import { useEditor } from "../store.js";
import { US } from "../../engine/project.js";
import { templateStore } from "./api.js";
import { UseTemplateDialog, useTemplates } from "./TemplateDialogs.jsx";
import { Button, Card, Cards, Dialog, Search } from "./ui.jsx";

export function TemplateList({ empty }) {
  const list = useTemplates();
  const [query, setQuery] = useState("");
  const [using, setUsing] = useState(null);
  const [renaming, setRenaming] = useState(null); // { template, name }
  const [deleting, setDeleting] = useState(null);
  const act = (promise) => promise.catch((error) => useEditor.getState().showToast(error.message));
  if (!list) return <div className="lib-empty">Loading…</div>;
  const shown = list.filter((t) => t.name.toLowerCase().includes(query.trim().toLowerCase()));
  const rename = () => {
    if (renaming.name.trim()) act(templateStore.rename(renaming.template.id, renaming.name.trim()));
    setRenaming(null);
  };
  return (
    <>
      {list.length > 0 && <Search value={query} onChange={setQuery} placeholder="Search for templates" />}
      <Cards kind="template">
        {shown.map((template) => (
          <Card key={template.id} title={template.name} onClick={() => setUsing(template)}
            tools={<>
              <button type="button" onClick={() => setRenaming({ template, name: template.name })}>Rename</button>
              <button type="button" onClick={() => setDeleting(template)}>Delete</button>
            </>}>
            {template.thumbnail ? <img src={template.thumbnail} alt="" /> : <span className="lib-note">{template.slots.length} clips</span>}
          </Card>
        ))}
      </Cards>
      {!list.length && <div className="lib-empty">{empty}</div>}
      {list.length > 0 && !shown.length && <div className="lib-empty">No content</div>}
      {using && <UseTemplateDialog template={using} onClose={() => setUsing(null)} />}
      {renaming && (
        <Dialog title="Rename template" onClose={() => setRenaming(null)} footer={<><Button onClick={() => setRenaming(null)}>Cancel</Button><Button primary onClick={rename}>Rename</Button></>}>
          <input className="lib-input" autoFocus value={renaming.name} onChange={(e) => setRenaming({ ...renaming, name: e.target.value })} onKeyDown={(e) => e.key === "Enter" && rename()} />
        </Dialog>
      )}
      {deleting && (
        <Dialog title="Delete template" onClose={() => setDeleting(null)}
          footer={<><Button onClick={() => setDeleting(null)}>Cancel</Button><Button primary onClick={() => { act(templateStore.delete(deleting.id)); setDeleting(null); }}>Delete</Button></>}>
          <div>Delete "{deleting.name}" ({(deleting.duration / US).toFixed(1)} s)? Projects already made from it are not affected.</div>
        </Dialog>
      )}
    </>
  );
}
