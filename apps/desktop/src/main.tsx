import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "@snapshort/editor/styles.css";
import "./app.css";

class ErrorBoundary extends React.Component<{ children: React.ReactNode }, { error: string | null }> {
  state = { error: null as string | null };

  static getDerivedStateFromError(error: unknown) {
    return { error: error instanceof Error ? error.message : String(error) };
  }

  render() {
    if (this.state.error) {
      return (
        <div style={{ padding: 16, fontFamily: "Segoe UI, sans-serif" }}>
          <p>frostSnip hit a display error and stayed open.</p>
          <p style={{ color: "#64748b", fontSize: 13 }}>{this.state.error}</p>
          <button type="button" onClick={() => this.setState({ error: null })}>
            Back
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>,
);
