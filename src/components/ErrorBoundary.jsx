import { Component } from "react";
import { reportError } from "../services/errorReporting";
import SunRidge from "./SunRidge";

/**
 * Catches a render-time crash so one broken page doesn't blank the whole app.
 * Data-fetch failures are handled inline by each page; this is the backstop for
 * everything else.
 */
class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error("Unhandled UI error:", error, info?.componentStack);
    reportError(error, { source: "render" });
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;

    return (
      <section className="page crash" role="alert">
        <SunRidge rise={0.15} />
        <h1 className="page-title">This page stopped working</h1>
        <p className="page-sub">
          The rest of the app is fine and your data is untouched. Reloading usually clears it.
        </p>
        <div className="crash-actions">
          <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>
            Reload
          </button>
          <button type="button" className="btn" onClick={() => this.setState({ error: null })}>
            Try again
          </button>
        </div>
      </section>
    );
  }
}

export default ErrorBoundary;
