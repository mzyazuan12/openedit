// Small shared pieces: pop-up menu, modal frame, confirm and name dialogs.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { HomeIcon } from "./icons.jsx";
import "./ui.css";

// items: [{ label, onClick, disabled, checked, shortcut } | "-"]
export function PopMenu({ x, y, items, onClose, width = 137 }) {
  const ref = useRef(null);
  const [pos, setPos] = useState({ left: x, top: y });
  useLayoutEffect(() => {
    const box = ref.current.getBoundingClientRect();
    setPos({ left: Math.max(4, Math.min(x, window.innerWidth - box.width - 4)), top: Math.max(4, Math.min(y, window.innerHeight - box.height - 4)) });
  }, [x, y]);
  useEffect(() => {
    const outside = (e) => !ref.current?.contains(e.target) && onClose();
    const key = (e) => e.key === "Escape" && onClose();
    window.addEventListener("pointerdown", outside, true);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("pointerdown", outside, true);
      window.removeEventListener("keydown", key);
    };
  }, [onClose]);
  return (
    <div ref={ref} className="hm-menu" style={{ ...pos, minWidth: width }} role="menu" onContextMenu={(e) => e.preventDefault()}>
      {items.map((item, i) =>
        item === "-" ? (
          <div key={i} className="hm-menu-sep" />
        ) : (
          <button key={item.label} role="menuitem" disabled={item.disabled} onClick={() => { onClose(); item.onClick?.(); }}>
            {item.checked !== undefined && <span className="hm-menu-check">{item.checked && <HomeIcon name="check" size={14} />}</span>}
            <span className="hm-menu-label">{item.label}</span>
            {item.shortcut && <span className="hm-menu-key">{item.shortcut}</span>}
          </button>
        )
      )}
    </div>
  );
}

export function Modal({ title, width = 353, height, onClose, children, className = "" }) {
  useEffect(() => {
    const key = (e) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose?.();
      }
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [onClose]);
  return (
    <div className="hm-dim">
      <div className={`hm-dialog ${className}`} style={{ width, height }} role="dialog" aria-modal="true" aria-label={title || "Dialog"}>
        {title && (
          <div className="hm-dialog-title">
            <span>{title}</span>
            {onClose && <button className="hm-x" title="Close" onClick={onClose}><HomeIcon name="close" size={12} /></button>}
          </div>
        )}
        {children}
      </div>
    </div>
  );
}

export function Button({ primary, children, ...props }) {
  return <button className={`hm-btn ${primary ? "primary" : ""}`} {...props}>{children}</button>;
}

export function Confirm({ title, message, ok = "OK", cancel = "Cancel", onOk, onClose }) {
  const confirm = () => {
    onClose();
    onOk?.();
  };
  return (
    <Modal width={320} onClose={onClose}>
      <div className="hm-confirm">
        <h2>{title}</h2>
        {message && <p>{message}</p>}
        <div className="hm-confirm-buttons">
          {cancel && <Button onClick={onClose}>{cancel}</Button>}
          <Button primary autoFocus onClick={confirm}>{ok}</Button>
        </div>
      </div>
    </Modal>
  );
}

export function NameDialog({ title, initial = "", confirm = "OK", onSubmit, onClose }) {
  const [name, setName] = useState(initial);
  const valid = name.trim().length > 0;
  const submit = () => {
    if (!valid) return;
    onClose();
    onSubmit(name.trim());
  };
  return (
    <Modal title={title} width={320} onClose={onClose}>
      <div className="hm-namedlg">
        <textarea
          autoFocus
          rows={1}
          maxLength={50}
          value={name}
          onFocus={(e) => e.target.select()}
          onChange={(e) => setName(e.target.value.replace(/\n/g, ""))}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              submit();
            }
          }}
        />
        <div className="hm-namedlg-buttons">
          <Button onClick={onClose}>Cancel</Button>
          <Button primary disabled={!valid} onClick={submit}>{confirm}</Button>
        </div>
      </div>
    </Modal>
  );
}
