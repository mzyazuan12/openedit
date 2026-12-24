// Trash window: restore or delete for good; items go after 30 days.
import { useEffect, useState } from "react";
import { useEditor } from "../store.js";
import { homeApi } from "./api.js";
import { HomeIcon } from "./icons.jsx";
import { Modal, PopMenu, Confirm } from "./ui.jsx";
import { formatSize, formatDate, middleElide } from "./listing.js";

export function TrashDialog({ onClose }) {
  const [items, setItems] = useState([]);
  const [view, setView] = useState("grid");
  const [selection, setSelection] = useState(() => new Set());
  const [menu, setMenu] = useState(null);
  const [confirm, setConfirm] = useState(null);
  const [soonestFirst, setSoonestFirst] = useState(false);

  const refresh = () => homeApi.trashList().then(setItems).catch((e) => useEditor.getState().showToast(e.message));
  useEffect(() => { refresh(); }, []);

  const run = async (work) => {
    try {
      await work();
    } catch (error) {
      useEditor.getState().showToast(error.message);
    }
    setSelection(new Set());
    await refresh();
  };

  const askDelete = (ids, everything = false) => setConfirm({
    title: "Are you sure to delete?",
    message: "Do you want to delete selected projects? This action is irreversible.",
    onOk: () => run(() => (everything ? homeApi.emptyTrash() : homeApi.deleteForever(ids))),
  });

  useEffect(() => {
    const key = (e) => {
      if ((e.key === "Backspace" || e.key === "Delete") && selection.size && !confirm) askDelete([...selection]);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });

  const toggle = (id) => setSelection((old) => {
    const next = new Set(old);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });

  const itemMenu = (e, item) => {
    e.preventDefault();
    const ids = selection.has(item.id) ? [...selection] : [item.id];
    setMenu({
      x: e.clientX, y: e.clientY,
      items: [
        { label: "Delete", shortcut: "⌫", onClick: () => askDelete(ids) },
        { label: "Restore", onClick: () => run(() => homeApi.restore(ids)) },
      ],
    });
  };

  const shown = soonestFirst ? [...items].sort((a, b) => a.daysLeft - b.daysLeft) : items;
  const days = (item) => <span className={item.daysLeft <= 7 ? "hm-urgent" : ""}>{item.daysLeft} day{item.daysLeft === 1 ? "" : "s"}</span>;
  const all = items.length > 0 && selection.size === items.length;

  return (
    <>
      <Modal title="Trash" width={512} height={471} onClose={menu || confirm ? undefined : onClose}>
        <div className="hm-trash-top">
          <div className="hm-trash-row">
            <span>Recently moved ({items.length})</span>
            <span className="hm-grow" />
            <button className="hm-view" title="View" onClick={() => setView(view === "grid" ? "list" : "grid")}>
              <HomeIcon name={view} /><HomeIcon name="chevronDown" size={10} />
            </button>
            <button className="hm-icon24" title="Delete all" disabled={!items.length} onClick={() => askDelete([], true)}><HomeIcon name="trash" /></button>
          </div>
          <p>Items show the days remaining before deletion. After that time, they will be permanently deleted. Items can be kept here for up to 30 days.</p>
        </div>
        <div className="hm-trash-head">
          <button className={`hm-check ${all ? "on" : ""}`} title="All" onClick={() => setSelection(all ? new Set() : new Set(items.map((i) => i.id)))}>
            {all && <HomeIcon name="check" size={10} stroke={2.4} />}
          </button>
          <span>All</span>
          <span className="t-name">Name</span>
          <span className="hm-grow" />
          <span className="t-size">Size</span>
          <span className="t-moved">Move time</span>
          <button className="t-days" onClick={() => setSoonestFirst((v) => !v)}>Days remaining <HomeIcon name={soonestFirst ? "arrowUp" : "arrowDown"} size={12} /></button>
        </div>
        <div className="hm-trash-body">
          {!items.length ? (
            <div className="hm-trash-empty"><HomeIcon name="trash" size={48} stroke={0.8} /><span>Trash is empty</span></div>
          ) : view === "grid" ? (
            <div className="hm-trash-grid">
              {shown.map((item) => (
                <div key={item.id} className={`hm-trash-card ${selection.has(item.id) ? "selected" : ""}`} title={item.name} onClick={() => toggle(item.id)} onContextMenu={(e) => itemMenu(e, item)}>
                  <div className="hm-trash-cover">
                    {item.cover ? <img src={item.cover} alt="" /> : <HomeIcon name="templates" size={22} />}
                    {selection.has(item.id) && <span className="hm-check big on"><HomeIcon name="check" size={14} stroke={2.4} /></span>}
                  </div>
                  <div className="n">{middleElide(item.name, 13)}</div>
                  <div className="m">{formatSize(item.size)}</div>
                  <div className="m">{days(item)}</div>
                </div>
              ))}
            </div>
          ) : (
            shown.map((item) => (
              <div key={item.id} className={`hm-trash-line ${selection.has(item.id) ? "selected" : ""}`} onClick={() => toggle(item.id)} onContextMenu={(e) => itemMenu(e, item)}>
                <span className={`hm-check ${selection.has(item.id) ? "on" : ""}`}>{selection.has(item.id) && <HomeIcon name="check" size={10} stroke={2.4} />}</span>
                <div className="hm-thumb">{item.cover ? <img src={item.cover} alt="" /> : <HomeIcon name="templates" />}</div>
                <span className="t-name">{middleElide(item.name, 20)}</span>
                <span className="hm-grow" />
                <span className="t-size">{formatSize(item.size)}</span>
                <span className="t-moved">{formatDate(item.deletedAt)}</span>
                <span className="t-days">{days(item)}</span>
              </div>
            ))
          )}
        </div>
        {selection.size > 0 && (
          <div className="hm-selbar inside">
            <b>{selection.size} selected</b>
            <i />
            <button title="Restore" onClick={() => run(() => homeApi.restore([...selection]))}><HomeIcon name="arrowUp" /></button>
            <button title="Delete" onClick={() => askDelete([...selection])}><HomeIcon name="trash" /></button>
            <button title="Quit" onClick={() => setSelection(new Set())}><HomeIcon name="close" /></button>
          </div>
        )}
      </Modal>
      {menu && <PopMenu {...menu} onClose={() => setMenu(null)} />}
      {confirm && <Confirm {...confirm} onClose={() => setConfirm(null)} />}
    </>
  );
}
