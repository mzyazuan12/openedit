// Grid and list presentations of folders and projects.
import { useState } from "react";
import { HomeIcon } from "./icons.jsx";
import { formatSize, formatDuration, formatDate, middleElide, folderCount } from "./listing.js";

const countLabel = (n) => `${n} item${n === 1 ? "" : "s"}`;

function Cover({ project }) {
  return project.cover ? <img src={project.cover} alt="" draggable={false} /> : <HomeIcon name="templates" size={24} />;
}

function RenameField({ name, onDone }) {
  const [text, setText] = useState(name);
  return (
    <input
      className="hm-rename"
      autoFocus
      maxLength={50}
      value={text}
      onFocus={(e) => e.target.select()}
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => onDone(text)}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") onDone(null);
      }}
    />
  );
}

const dragProps = (project) => ({
  draggable: true,
  onDragStart: (e) => {
    e.dataTransfer.setData("application/x-openedit-project", project.id);
    e.dataTransfer.effectAllowed = "move";
  },
});

const dropProps = (folder, onDrop) => ({
  onDragOver: (e) => e.preventDefault(),
  onDrop: (e) => onDrop(folder.id, e),
});

export function ProjectGrid({ projects, folders, data, selection, renaming, onClick, onToggle, onMenu, onRename, onOpenFolder, onFolderMenu, onDropFolder }) {
  const selecting = selection.size > 0;
  return (
    <div className="hm-grid">
      {folders.map((folder) => {
        const count = folderCount(folder, data.projects, data.folders);
        return (
          <div key={folder.id} data-item className="hm-card" title={folder.name} onClick={() => onOpenFolder(folder.id)} onContextMenu={(e) => onFolderMenu(e, folder)} {...dropProps(folder, onDropFolder)}>
            <div className="hm-cover folder">
              <HomeIcon name="folder" size={48} stroke={1} />
              <button className="hm-more" title="More" onClick={(e) => onFolderMenu(e, folder)}><HomeIcon name="more" size={14} stroke={2.4} /></button>
            </div>
            <div className="hm-title">{middleElide(folder.name)}</div>
            <div className="hm-meta">{countLabel(count)}</div>
          </div>
        );
      })}
      {projects.map((p) => {
        const selected = selection.has(p.id);
        return (
          <div key={p.id} data-item data-project={p.id} className={`hm-card ${selected ? "selected" : ""}`} title={`${p.name}\nLast edited ${new Date(p.updatedAt).toLocaleString()}`} onClick={(e) => onClick(e, p)} onContextMenu={(e) => onMenu(e, p)} {...dragProps(p)}>
            <div className="hm-cover">
              <Cover project={p} />
              {selecting ? (
                <button className={`hm-check big ${selected ? "on" : ""}`} title="Select" onClick={(e) => { e.stopPropagation(); onToggle(p.id); }}>
                  {selected && <HomeIcon name="check" size={14} stroke={2.4} />}
                </button>
              ) : (
                <button className="hm-more" title="More" onClick={(e) => onMenu(e, p)}><HomeIcon name="more" size={14} stroke={2.4} /></button>
              )}
            </div>
            {renaming === p.id ? <RenameField name={p.name} onDone={(name) => onRename(p.id, name)} /> : <div className="hm-title">{middleElide(p.name)}</div>}
            <div className="hm-meta">{formatSize(p.size)} | {formatDuration(p.duration)}</div>
            <div className="hm-date">{formatDate(p.updatedAt)}</div>
          </div>
        );
      })}
    </div>
  );
}

export function ProjectList({ projects, folders, data, selection, renaming, onClick, onToggle, onMenu, onRename, onOpenFolder, onFolderMenu, onDropFolder, onSelectAll, sort, reversed, onSortModified }) {
  const selecting = selection.size > 0;
  const all = projects.length > 0 && selection.size === projects.length;
  const folderName = (id) => data.folders.find((f) => f.id === id)?.name || "";
  return (
    <div className={`hm-list ${selecting ? "selecting" : ""}`}>
      <div className="hm-row hm-head">
        {selecting && (
          <button className={`hm-check ${all ? "on" : ""}`} title="All" onClick={onSelectAll}>
            {all ? <HomeIcon name="check" size={10} stroke={2.4} /> : <span className="hm-dash" />}
          </button>
        )}
        <span className="c-all">All</span>
        <span className="c-name">Name</span>
        <span className="hm-grow" />
        <span className="c-loc">Position</span>
        <span className="c-size">Size</span>
        <span className="c-dur">Duration</span>
        <button className="c-date" onClick={onSortModified}>
          Last edited {sort === "modified" && <HomeIcon name={reversed ? "arrowUp" : "arrowDown"} size={12} />}
        </button>
      </div>
      {folders.map((folder) => (
        <div key={folder.id} data-item className="hm-row" onClick={() => onOpenFolder(folder.id)} onContextMenu={(e) => onFolderMenu(e, folder)} {...dropProps(folder, onDropFolder)}>
          <div className="hm-thumb"><HomeIcon name="folder" size={20} /></div>
          <span className="c-title">{folder.name}</span>
          <span className="hm-grow" />
          <span className="c-loc">{folderName(folder.parentId)}</span>
          <span className="c-size">{countLabel(folderCount(folder, data.projects, data.folders))}</span>
          <span className="c-dur" />
          <span className="c-date">{formatDate(folder.updatedAt)}</span>
        </div>
      ))}
      {projects.map((p) => {
        const selected = selection.has(p.id);
        return (
          <div key={p.id} data-item data-project={p.id} className={`hm-row ${selected ? "selected" : ""}`} onClick={(e) => onClick(e, p)} onContextMenu={(e) => onMenu(e, p)} {...dragProps(p)}>
            {selecting && (
              <button className={`hm-check ${selected ? "on" : ""}`} title="Select" onClick={(e) => { e.stopPropagation(); onToggle(p.id); }}>
                {selected && <HomeIcon name="check" size={10} stroke={2.4} />}
              </button>
            )}
            <div className="hm-thumb"><Cover project={p} /></div>
            {renaming === p.id ? <RenameField name={p.name} onDone={(name) => onRename(p.id, name)} /> : <span className="c-title" title={p.name}>{middleElide(p.name, 40)}</span>}
            <span className="hm-grow" />
            <span className="c-loc">{folderName(p.folderId)}</span>
            <span className="c-size">{formatSize(p.size)}</span>
            <span className="c-dur">{formatDuration(p.duration)}</span>
            <span className="c-date">{formatDate(p.updatedAt)}</span>
          </div>
        );
      })}
    </div>
  );
}
