import SunRidge from "../../../src/components/SunRidge.jsx";

export default function Loading({ children }) {
  return (
    <div className="app-loading" role="status">
      <SunRidge />
      <p>{children}</p>
    </div>
  );
}
