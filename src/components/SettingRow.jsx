/** One setting: what it is on the left, its control on the right. */
function SettingRow({ label, help, as = "div", children }) {
  const Tag = as;
  return (
    <Tag className="setting">
      <span className="setting-text">
        <strong>{label}</strong>
        {help ? <span className="panel-note">{help}</span> : null}
      </span>
      {children}
    </Tag>
  );
}

export default SettingRow;
