import BrandLogo from "../../../src/components/BrandLogo.jsx";

/** What stands in front of the console: the main site's login screen, with this step's form in the sheet. */
export default function Gate({ title, onSubmit, children }) {
  const Body = onSubmit ? "form" : "div";
  return (
    <main className="login">
      <div className="login-view">
        <div className="login-home">
          <BrandLogo />
        </div>
        <h1 key={title}>{title}</h1>
      </div>
      <div className="login-sheet">
        <Body className="login-form" onSubmit={onSubmit}>{children}</Body>
      </div>
    </main>
  );
}
