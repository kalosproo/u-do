import logoMark from "../assets/udo-logo.png";

function BrandLogo() {
  return (
    <div className="brand">
      <img className="brand-mark" src={logoMark} alt="U.Do logo" />
      <span className="brand-name">U.Do</span>
    </div>
  );
}

export default BrandLogo;
